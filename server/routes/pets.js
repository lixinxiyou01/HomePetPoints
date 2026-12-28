// 宠物模块：模板商城、我的宠物（结算）、领养、切换/改名、互动、穿戴、染色
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent, requireChild } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { withTransaction, postTransaction } = require('../services/account');
const { computeDecayedState, interact, getStage, isMaxLevel, MAX_LEVEL } = require('../services/pet');
const { PET_COLORS, isColor } = require('../services/petColor');
const asyncHandler = require('../utils/handler');
const { evaluateBadges } = require('../services/badge');
const { audit } = require('../utils/audit');
const shop = require('../services/shop');
const fun = require('../services/fun');
const { beijingDay } = require('../services/quiz');

// 首次登录可免费自选的十二生肖（不含 unicorn / panda / moonfox / turtle 等特殊宠物）
const ZODIAC_SPECIES = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'goat', 'monkey', 'rooster', 'dog', 'pig'];

// 套装化之后只剩一个穿戴位：body（一套套装 = 衣服+配饰一体的完整立绘）
const SLOTS = ['body'];
const SLOT_LABEL = { body: '套装' };
const slotLabel = (s) => SLOT_LABEL[s] || s;
const STAGE_CN = { 1: '幼年', 2: '少年', 3: '成年' };   // 展示形象提示文案

// 从背包扣 1 件道具（行锁），不足则抛错
async function takeOneFromInventory(conn, userId, itemId, itemName) {
  const [inv] = await conn.execute(
    'SELECT qty FROM inventory WHERE user_id = ? AND item_id = ? FOR UPDATE',
    [userId, itemId]
  );
  if (!inv.length || inv[0].qty < 1) {
    throw { code: Err.BAD, msg: `背包里没有「${itemName}」，请先去商城购买` };
  }
  await conn.execute('UPDATE inventory SET qty = qty - 1 WHERE user_id = ? AND item_id = ?', [userId, itemId]);
}

// 宠物商城（含是否已拥有标记）——价格与上下架一律取本家庭有效值
router.get('/templates', authenticate, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const tpls = await shop.petCatalog(pool, famId, { onlyEnabled: true });
  // 带上三阶段的等级区间：领养页要预览幼年/少年/成年并标注几级变身
  const [stageRows] = await pool.execute(
    'SELECT pet_template_id, stage, level_min, level_max FROM pet_stage ORDER BY pet_template_id, stage'
  );
  const stageMap = {};
  stageRows.forEach((s) => {
    (stageMap[s.pet_template_id] = stageMap[s.pet_template_id] || []).push({
      stage: s.stage, levelMin: s.level_min, levelMax: s.level_max,
    });
  });
  tpls.forEach((t) => { t.stages = stageMap[t.id] || []; });
  if (req.user.role === 'child') {
    const [owned] = await pool.execute('SELECT pet_template_id FROM user_pet WHERE user_id = ?', [req.user.userId]);
    const ownedSet = new Set(owned.map((o) => o.pet_template_id));
    tpls.forEach((t) => { t.owned = ownedSet.has(t.id); });
  }
  return ok(res, tpls);
}));

// 家长管理：全部宠物模板（含下架），带全局默认价与自定义标记
router.get('/admin', authenticate, requireParent, asyncHandler(async (req, res) => {
  return ok(res, await shop.petCatalog(pool, req.user.familyId, { onlyEnabled: false }));
}));

// 家长改本家庭的领养价 / 上下架（只写覆盖表，不动全局 pet_template）
router.patch('/admin/:id', authenticate, requireParent, asyncHandler(async (req, res) => {
  const petId = Number(req.params.id);
  const famId = req.user.familyId;
  const body = req.body || {};
  const [tpl] = await pool.execute('SELECT id, name FROM pet_template WHERE id = ?', [petId]);
  if (!tpl.length) return fail(res, Err.NOTFOUND, '宠物不存在');
  const current = await shop.petCatalogOne(pool, famId, petId);
  const patch = {};
  if (body.price !== undefined) {
    const n = Number(body.price);
    // 下限 1：0 分领养会产生 delta=0 的异常流水（流水约定禁止 0）
    if (!Number.isInteger(n) || n < 1 || n > 9999) return fail(res, Err.BAD, '价格须为 1~9999 的整数');
    patch.price = n;
  }
  if (body.enabled !== undefined) {
    if (![0, 1, true, false, '0', '1'].includes(body.enabled)) return fail(res, Err.BAD, '上下架参数不正确');
    patch.enabled = (body.enabled === true || body.enabled === 1 || body.enabled === '1') ? 1 : 0;
  }
  if (!Object.keys(patch).length) return fail(res, Err.BAD, '无更新字段');
  await withTransaction((conn) => shop.savePetOverride(conn, famId, petId, patch));
  const after = await shop.petCatalogOne(pool, famId, petId);
  await audit({
    familyId: famId, operatorId: req.user.userId, action: 'shop.update',
    targetType: 'pet_template', targetId: petId,
    before: { price: current.price, enabled: current.enabled },
    after: { price: after.price, enabled: after.enabled },
  });
  return ok(res, after, '已保存');
}));

// 恢复默认：删除本家庭的覆盖行（幂等）
router.delete('/admin/:id', authenticate, requireParent, asyncHandler(async (req, res) => {
  const petId = Number(req.params.id);
  const famId = req.user.familyId;
  await pool.execute('DELETE FROM family_pet_setting WHERE family_id = ? AND pet_template_id = ?', [famId, petId]);
  await audit({
    familyId: famId, operatorId: req.user.userId, action: 'shop.reset',
    targetType: 'pet_template', targetId: petId,
  });
  return ok(res, await shop.petCatalogOne(pool, famId, petId), '已恢复默认');
}));

// 我的宠物（进入即结算衰减并写回；含形态）
router.get('/mine', authenticate, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const uid = req.user.role === 'child'
    ? req.user.userId
    : (req.query.childId ? Number(req.query.childId) : req.user.userId);
  const [pets] = await pool.execute(
    'SELECT * FROM user_pet WHERE user_id = ? AND family_id = ? ORDER BY is_active DESC, id', [uid, famId]);
  const [fam] = await pool.execute('SELECT pet_decay_enabled, vacation_mode FROM family WHERE id = ?', [famId]);
  const decayOn = fam[0] ? fam[0].pet_decay_enabled === 1 : true;
  const holidayOff = fam[0] ? fam[0].vacation_mode === 1 : false; // 1 = 法定节假日不衰减
  // 升级曲线以 level_config 为准，随宠物一起下发，前端不要再自己按公式算
  const [lvRows] = await pool.execute('SELECT level, exp_need FROM level_config');
  const expNeedOf = {};
  for (const r of lvRows) expNeedOf[r.level] = Number(r.exp_need) || 0;
  const result = [];
  for (const pet of pets) {
    // 满级宠物不该占着「培养中」：老数据（满级前就在培养）在这里顺手纠正，
    // 否则它可以一直挂着让其他宠物的状态永远冻结
    const kickMax = isMaxLevel(pet.level) && Number(pet.is_active) === 1;
    if (kickMax) {
      await pool.execute('UPDATE user_pet SET is_active = 0 WHERE id = ?', [pet.id]);
      pet.is_active = 0;
    }
    const st = computeDecayedState(pet, Date.now(), decayOn, holidayOff);
    await pool.execute(
      'UPDATE user_pet SET satiety = ?, mood = ?, clean = ?, last_calc_at = NOW() WHERE id = ? AND version = ?',
      [st.satiety, st.mood, st.clean, pet.id, pet.version]
    );
    const [stage] = await pool.execute(
      'SELECT stage, avatar_key, unlock_desc FROM pet_stage WHERE pet_template_id = ? AND level_min <= ? AND level_max >= ?',
      [pet.pet_template_id, pet.level, pet.level]
    );
    const [tpl] = await pool.execute('SELECT name, species, rarity FROM pet_template WHERE id = ?', [pet.pet_template_id]);
    // 已穿戴的配饰（前端据此在立绘上叠加装饰）
    const [equipment] = await pool.execute(
      `SELECT e.slot, e.item_id, t.code, t.name, t.category, t.avatar_key
         FROM pet_equipment e JOIN item_template t ON t.id = e.item_id
        WHERE e.user_pet_id = ?`,
      [pet.id]
    );
    // 已解锁配色：买了染色剂的配色，之后切换不再消耗
    const [colors] = await pool.execute(
      'SELECT color_key FROM pet_color_unlock WHERE user_pet_id = ? ORDER BY id',
      [pet.id]
    );
    // 展示形象：已解锁（≤ 当前等级形态）的自选阶段；NULL / 越界都按当前形态
    const actualStage = stage[0] && stage[0].stage ? Number(stage[0].stage) : 1;
    const dsRaw = Number(pet.display_stage);
    const shownStage = dsRaw >= 1 && dsRaw <= actualStage ? dsRaw : actualStage;
    result.push({
      ...pet, satiety: st.satiety, mood: st.mood, clean: st.clean,
      exp_need: expNeedOf[pet.level] !== undefined ? expNeedOf[pet.level] : 0, // 升下一级所需经验（满级 0）
      stage: stage[0] || null, template: tpl[0] || null, equipment,
      display_stage: shownStage,   // 实际该展示的阶段（覆盖原始 NULL/脏值）
      unlocked_colors: colors.map((c) => c.color_key),
    });
  }
  return ok(res, result);
}));

// 首只免费自选：是否还能选 + 十二生肖选项（孩子端无宠物时展示）
router.get('/first-pick', authenticate, requireChild, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const [owned] = await pool.execute(
    'SELECT id FROM user_pet WHERE user_id = ? AND family_id = ? LIMIT 1',
    [req.user.userId, famId]
  );
  if (owned.length) return ok(res, { available: false, options: [] });
  const ph = ZODIAC_SPECIES.map(() => '?').join(',');
  const [rows] = await pool.execute(
    `SELECT id, code, species, name, rarity, description FROM pet_template
      WHERE enabled = 1 AND species IN (${ph}) ORDER BY id`,
    ZODIAC_SPECIES
  );
  return ok(res, { available: true, options: rows });
}));

// 首只免费领养（仅当该孩子名下没有任何宠物；不扣分、不写积分流水）
router.post('/first-pick', authenticate, requireChild, asyncHandler(async (req, res) => {
  const { petTemplateId } = req.body || {};
  if (!petTemplateId) return fail(res, Err.BAD, '请选择一只宠物');
  const famId = req.user.familyId;
  const uid = req.user.userId;
  const result = await withTransaction(async (conn) => {
    // 锁用户行，避免并发双击领到两只
    await conn.execute('SELECT id FROM user WHERE id = ? FOR UPDATE', [uid]);
    const [owned] = await conn.execute(
      'SELECT id FROM user_pet WHERE user_id = ? AND family_id = ? LIMIT 1',
      [uid, famId]
    );
    if (owned.length) return { owned: true };
    const ph = ZODIAC_SPECIES.map(() => '?').join(',');
    const [tpls] = await conn.execute(
      `SELECT id, name FROM pet_template
        WHERE id = ? AND enabled = 1 AND species IN (${ph})`,
      [petTemplateId, ...ZODIAC_SPECIES]
    );
    if (!tpls.length) return { invalid: true };
    const tpl = tpls[0];
    const [p] = await conn.execute(
      `INSERT INTO user_pet (family_id, user_id, pet_template_id, pet_name, level, exp, satiety, mood, clean, last_calc_at, is_active)
         VALUES (?, ?, ?, ?, 1, 0, 100, 100, 100, NOW(), 1)`,
      [famId, uid, tpl.id, tpl.name]
    );
    await conn.execute(
      "INSERT INTO pet_action_log (user_pet_id, user_id, action, exp_delta) VALUES (?, ?, 'adopt', 0)",
      [p.insertId, uid]
    );
    await fun.addMilestone(conn, {
      familyId: famId, userId: uid, kind: 'adopt', refKey: 'pet:' + p.insertId,
      title: `领养了「${tpl.name}」`, detail: '从今天起，它就是你的家人啦', icon: '🐾',
    });
    return { petId: p.insertId };
  });
  if (result.owned) return fail(res, Err.CONFLICT, '你已经有宠物啦');
  if (result.invalid) return fail(res, Err.BAD, '这只宠物不能免费选择，请选十二生肖');
  await audit({ familyId: famId, operatorId: uid, action: 'pet.first_pick', targetType: 'user_pet', targetId: result.petId });
  return ok(res, { petId: result.petId }, '宠物已到你家');
}));

// 领养（扣分；已有同类不可重复购买）
router.post('/adopt', authenticate, requireChild, asyncHandler(async (req, res) => {
  const { petTemplateId } = req.body || {};
  if (!petTemplateId) return fail(res, Err.BAD, '缺少宠物模板');
  const famId = req.user.familyId;
  const uid = req.user.userId;
  const result = await withTransaction(async (conn) => {
    const tpl = await shop.petCatalogOne(conn, famId, Number(petTemplateId));
    if (!tpl || tpl.enabled !== 1) return { notfound: true };
    const [owned] = await conn.execute('SELECT id FROM user_pet WHERE user_id = ? AND pet_template_id = ?', [uid, petTemplateId]);
    if (owned.length) return { owned: true };
    const [acc] = await conn.execute('SELECT balance FROM account WHERE user_id = ?', [uid]);
    if (acc[0].balance < tpl.price) return { insufficient: true, price: tpl.price, balance: acc[0].balance };
    const [p] = await conn.execute(
      `INSERT INTO user_pet (family_id, user_id, pet_template_id, pet_name, level, exp, satiety, mood, clean, last_calc_at, is_active)
         VALUES (?, ?, ?, ?, 1, 0, 100, 100, 100, NOW(), 0)`,
      [famId, uid, tpl.id, tpl.name]
    );
    const petId = p.insertId;
    const tx = await postTransaction(conn, {
      familyId: famId, userId: uid, delta: -tpl.price, type: 'buy', bizType: 'buy_pet', bizId: petId,
      remark: `领养 ${tpl.name} -${tpl.price}`, operatorId: uid, idempotencyKey: `adopt_${petId}_${uid}`,
    });
    await conn.execute("INSERT INTO pet_action_log (user_pet_id, user_id, action, exp_delta) VALUES (?, ?, 'adopt', 0)", [petId, uid]);
    await fun.addMilestone(conn, {
      familyId: famId, userId: uid, kind: 'adopt', refKey: 'pet:' + petId,
      title: `领养了「${tpl.name}」`, detail: '从今天起，它就是你的家人啦', icon: '🐾',
    });
    // 心愿单里的这只宠物已经带回家 → 自动移除
    await conn.execute("DELETE FROM wishlist WHERE user_id = ? AND kind = 'pet' AND ref_id = ?", [uid, tpl.id]);
    return { petId, balance: tx.balanceAfter };
  });
  if (result.notfound) return fail(res, Err.NOTFOUND, '宠物不存在');
  if (result.owned) return fail(res, Err.CONFLICT, '已拥有该宠物');
  if (result.insufficient) return fail(res, Err.BAD, `还差 ${result.price - result.balance} 分`);
  return ok(res, { petId: result.petId, balance: result.balance });
}));

// 切换出战
// 规则：只有出战的宠物衰减，休息中的不衰减。
//  - 被换下的那只：先按出战期间的时长结算一次，避免「临切换就洗掉衰减」；
//  - 新出战的那只：把 last_calc_at 拉到当下，休息期间不给它补算。
router.patch('/:id/active', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const uid = req.user.userId;
  const famId = req.user.familyId;
  const r = await withTransaction(async (conn) => {
    const [pets] = await conn.execute(
      'SELECT * FROM user_pet WHERE user_id = ? AND family_id = ? FOR UPDATE', [uid, famId]);
    const target = pets.find((p) => p.id === id);
    if (!target) throw { code: Err.NOTFOUND, msg: '宠物不存在' };

    // 满级宠物不能「再培养」：它本来就不再掉状态，挂在培养位等于给其他宠物按了暂停键
    if (isMaxLevel(target.level)) {
      if (Number(target.is_active) === 1) {
        await conn.execute('UPDATE user_pet SET is_active = 0 WHERE id = ?', [id]);
        return { autoRest: true, name: target.pet_name };
      }
      return { maxed: true, name: target.pet_name };
    }
    if (Number(target.is_active) === 1) return {};   // 已经是出战宠物，不用切

    const [fam] = await conn.execute('SELECT pet_decay_enabled, vacation_mode FROM family WHERE id = ?', [famId]);
    const decayOn = fam[0] ? fam[0].pet_decay_enabled === 1 : true;
    const holidayOff = fam[0] ? fam[0].vacation_mode === 1 : false;

    for (const p of pets) {
      if (Number(p.is_active) !== 1) continue;
      const st = computeDecayedState(p, Date.now(), decayOn, holidayOff);
      await conn.execute(
        'UPDATE user_pet SET is_active = 0, satiety = ?, mood = ?, clean = ?, last_calc_at = NOW() WHERE id = ?',
        [st.satiety, st.mood, st.clean, p.id]
      );
    }
    await conn.execute(
      'UPDATE user_pet SET is_active = 1, last_calc_at = NOW() WHERE id = ? AND user_id = ? AND family_id = ?',
      [id, uid, famId]
    );
    return {};
  });
  if (r.maxed) return fail(res, Err.CONFLICT, `「${r.name}」已经满级（Lv.${MAX_LEVEL}），不用再培养了，换一只继续吧`);
  if (r.autoRest) return ok(res, null, `「${r.name}」已经满级，已自动结束培养`);
  return ok(res, null, '已切换');
}));

// 改名（≤8 字）
router.patch('/:id/name', authenticate, requireChild, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { name } = req.body || {};
  if (!name || String(name).length > 8) return fail(res, Err.BAD, '名字≤8字');
  const [r] = await pool.execute('UPDATE user_pet SET pet_name = ? WHERE id = ? AND user_id = ? AND family_id = ?', [name, id, req.user.userId, req.user.familyId]);
  if (r.affectedRows === 0) return fail(res, Err.NOTFOUND, '宠物不存在');
  return ok(res, null, '已改名');
}));

// 展示形象：升级解锁往期形态后，孩子可以自选用哪个阶段的形象展示（纯外观）
//   - stage = 1/2/3：只能选已解锁的（≤ 当前等级形态）；选当前形态等价于「跟随等级」（存 NULL）
//   - stage = null / '' / 'auto'：清除自选，回到跟随当前形态
//   - 只改 user_pet.display_stage，不动等级/形态/衰减/穿戴限制（套装仍按真实形态校验）
router.patch('/:id/display-stage', authenticate, requireChild, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const raw = (req.body || {}).stage;
  const [pets] = await pool.execute(
    'SELECT id, level, pet_template_id FROM user_pet WHERE id = ? AND user_id = ? AND family_id = ?',
    [id, req.user.userId, req.user.familyId]
  );
  if (!pets.length) return fail(res, Err.NOTFOUND, '宠物不存在');
  const pet = pets[0];
  const actualStage = Number((await getStage(pool, pet.pet_template_id, pet.level)).stage) || 1;

  let pick = null;
  const isAuto = raw === null || raw === undefined || raw === '' || raw === 'auto';
  if (!isAuto) {
    const s = Number(raw);
    if (!Number.isInteger(s) || s < 1 || s > 3) return fail(res, Err.BAD, '展示形象参数不正确');
    if (s > actualStage) return fail(res, Err.BAD, `${STAGE_CN[s] || '这个'}形象还没解锁，升到对应等级就能换啦`);
    pick = s >= actualStage ? null : s;   // 选当前形态 = 跟随等级自动展示
  }
  await pool.execute('UPDATE user_pet SET display_stage = ? WHERE id = ?', [pick, id]);
  const shown = pick || actualStage;
  const msg = pick
    ? `已换成${STAGE_CN[pick] || '已解锁'}形象展示`
    : `${STAGE_CN[actualStage] || '当前'}形象（跟随等级）`;
  return ok(res, { display_stage: shown, actual_stage: actualStage, picked: pick }, msg);
}));

// 互动（抚摸/喂食/清洁/玩耍）
router.post('/:id/interact', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { action, itemId } = req.body || {};
  if (!['pat', 'feed', 'clean', 'play'].includes(action)) return fail(res, Err.BAD, '互动类型非法');
  const uid = req.user.userId;
  const famId = req.user.familyId;
  const result = await withTransaction(async (conn) => {
    const r = await interact({
      conn, userPetId: id, userId: uid, familyId: famId, action, itemId,
    });
    // 宠物今日心愿：用对应道具互动且正好是今天的心愿 → 标记实现 + 小额奖励
    let wishFulfilled = false;
    let wishReward = 0;
    if (['feed', 'clean', 'play'].includes(action) && itemId) {
      const w = await fun.fulfillWishIfMatch(conn, { familyId: famId, userId: uid, petId: id, itemId });
      wishFulfilled = w.fulfilled;
      wishReward = w.reward || 0;
    }
    // 成长回忆册：第一次升级 / 进化 / 满级
    const [prow] = await conn.execute('SELECT pet_name, pet_template_id FROM user_pet WHERE id = ?', [id]);
    const petName = prow[0] ? (prow[0].pet_name || '宠物') : '宠物';
    if (r.leveledUp) {
      await fun.addMilestone(conn, {
        familyId: famId, userId: uid, kind: 'level', refKey: 'first',
        title: '第一次升级！', detail: `「${petName}」升到了 Lv.${r.toLevel}`, icon: '⬆️',
      });
      if (r.stageChanged && prow[0]) {
        const stg = await getStage(conn, prow[0].pet_template_id, r.toLevel);
        const stgCn = { 1: '幼年', 2: '少年', 3: '成年' }[Number(stg.stage) || 1] || '新';
        await fun.addMilestone(conn, {
          familyId: famId, userId: uid, kind: 'evolve', refKey: 'stage:' + (Number(stg.stage) || 1),
          title: `「${petName}」进化到${stgCn}形态`, detail: `升到 Lv.${r.toLevel} 解锁新形象`, icon: '✨',
        });
      }
      if (isMaxLevel(r.toLevel)) {
        await fun.addMilestone(conn, {
          familyId: famId, userId: uid, kind: 'max', refKey: 'pet:' + id,
          title: `「${petName}」满级啦！`, detail: 'Lv.10 最强形态达成', icon: '🏆',
        });
      }
    }
    return Object.assign({}, r, { wishFulfilled, wishReward });
  });
  // 等徽章评估落库后再返回，前端回来拉 /badges/mine 就能看到未读成就
  await evaluateBadges(uid, famId).catch(() => {});
  return ok(res, result);
}));

// 穿戴套装：消耗背包 1 件；同一时间只穿一套，换装时旧套装自动退回背包
// 槽位以道具定义为准（不信任客户端传的 slot），并做库存行锁防止并发超卖
router.post('/:id/equip', authenticate, requireChild, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { itemId } = req.body || {};
  if (!itemId) return fail(res, Err.BAD, '缺少道具');

  const result = await withTransaction(async (conn) => {
    const [pets] = await conn.execute(
      'SELECT id, pet_name, level, pet_template_id FROM user_pet WHERE id = ? AND user_id = ? AND family_id = ?',
      [id, req.user.userId, req.user.familyId]
    );
    if (!pets.length) throw { code: Err.NOTFOUND, msg: '宠物不存在' };
    const pet = pets[0];

    // 套装图只生成了少年/成年两个阶段，幼年期穿了没有图可换
    const [stg] = await conn.execute(
      'SELECT stage FROM pet_stage WHERE pet_template_id = ? AND level_min <= ? AND level_max >= ?',
      [pet.pet_template_id, pet.level, pet.level]
    );
    if (!stg.length || stg[0].stage < 2) {
      throw { code: Err.BAD, msg: '幼年期还穿不了套装，进化到少年期再穿吧' };
    }

    // 下架只影响商城展示/购买；背包里已购买的套装仍可穿戴
    const [items] = await conn.execute(
      'SELECT * FROM item_template WHERE id = ? AND category = "wear"', [itemId]
    );
    if (!items.length) throw { code: Err.BAD, msg: '该道具不可穿戴' };
    const it = items[0];

    const [inv] = await conn.execute(
      'SELECT qty FROM inventory WHERE user_id = ? AND item_id = ? FOR UPDATE',
      [req.user.userId, itemId]
    );
    if (!inv.length || inv[0].qty < 1) {
      throw { code: Err.BAD, msg: `背包里没有「${it.name}」，请先去商城购买` };
    }

    // 已穿着其它套装 → 先退回背包再换（一只宠物同一时间只穿一套）
    const [old] = await conn.execute(
      'SELECT item_id FROM pet_equipment WHERE user_pet_id = ?', [id]
    );
    if (old.length && old[0].item_id !== itemId) {
      await conn.execute(
        'INSERT INTO inventory (user_id, item_id, qty) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE qty = qty + 1',
        [req.user.userId, old[0].item_id]
      );
      await conn.execute('DELETE FROM pet_equipment WHERE user_pet_id = ?', [id]);
    }

    await conn.execute(
      'UPDATE inventory SET qty = qty - 1 WHERE user_id = ? AND item_id = ?',
      [req.user.userId, itemId]
    );
    await conn.execute(
      'INSERT INTO pet_equipment (user_pet_id, item_id, slot) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE item_id = VALUES(item_id)',
      [id, itemId, it.slot]
    );
    await fun.addMilestone(conn, {
      familyId: req.user.familyId, userId: req.user.userId, kind: 'suit', refKey: 'item:' + itemId,
      title: `第一次穿上「${it.name}」`, detail: `给「${pet.pet_name || '宠物'}」穿上啦`, icon: '👕',
    });
    return { equipped: it.name, slot: it.slot };
  });

  return ok(res, result);
}));

// 卸下套装：退回背包
router.delete('/:id/equip/:slot', authenticate, requireChild, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const slot = String(req.params.slot || '');
  if (!SLOTS.includes(slot)) return fail(res, Err.BAD, '槽位不合法');

  const result = await withTransaction(async (conn) => {
    const [pets] = await conn.execute(
      'SELECT id FROM user_pet WHERE id = ? AND user_id = ? AND family_id = ?',
      [id, req.user.userId, req.user.familyId]
    );
    if (!pets.length) throw { code: Err.NOTFOUND, msg: '宠物不存在' };

    const [eq] = await conn.execute(
      'SELECT item_id FROM pet_equipment WHERE user_pet_id = ? AND slot = ?', [id, slot]
    );
    if (!eq.length) throw { code: Err.NOTFOUND, msg: '这只宠物没有穿套装' };

    await conn.execute('DELETE FROM pet_equipment WHERE user_pet_id = ? AND slot = ?', [id, slot]);
    await conn.execute(
      'INSERT INTO inventory (user_id, item_id, qty) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE qty = qty + 1',
      [req.user.userId, eq[0].item_id]
    );
    return { slot };
  });

  return ok(res, result);
}));

// 染色：染色剂「解锁」一种配色，解锁后该宠物可自由切换
//   - 首次使用某配色：必须持有染色剂，扣 1 个 → 写入 pet_color_unlock
//   - 已解锁：直接切换，不消耗道具
//   - colorKey = '' / 'original'：恢复原色，永远免费
router.post('/:id/color', authenticate, requireChild, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const raw = String((req.body || {}).colorKey || '').trim();
  const reset = raw === '' || raw === 'original';
  if (!reset && !isColor(raw)) return fail(res, Err.BAD, '没有这种配色');

  const result = await withTransaction(async (conn) => {
    const [pets] = await conn.execute(
      'SELECT id FROM user_pet WHERE id = ? AND user_id = ? AND family_id = ?',
      [id, req.user.userId, req.user.familyId]
    );
    if (!pets.length) throw { code: Err.NOTFOUND, msg: '宠物不存在' };

    if (reset) {
      await conn.execute('UPDATE user_pet SET color_key = NULL WHERE id = ?', [id]);
      return { colorKey: null, consumed: false, alreadyUnlocked: true };
    }

    const [unlocked] = await conn.execute(
      'SELECT id FROM pet_color_unlock WHERE user_pet_id = ? AND color_key = ?', [id, raw]
    );
    if (unlocked.length) {
      await conn.execute('UPDATE user_pet SET color_key = ? WHERE id = ?', [raw, id]);
      return { colorKey: raw, consumed: false, alreadyUnlocked: true };
    }

    // 下架只影响商城展示/购买；背包里已购买的染色剂仍可解锁配色
    const [dye] = await conn.execute(
      'SELECT id, code, name FROM item_template WHERE code = "dye" AND category = "appearance"'
    );
    if (!dye.length) throw { code: Err.FAIL, msg: '商城未上架染色剂' };
    await takeOneFromInventory(conn, req.user.userId, dye[0].id, dye[0].name);

    await conn.execute(
      'INSERT INTO pet_color_unlock (user_pet_id, color_key) VALUES (?, ?)', [id, raw]
    );
    await conn.execute('UPDATE user_pet SET color_key = ? WHERE id = ?', [raw, id]);
    return { colorKey: raw, consumed: true, alreadyUnlocked: false };
  });

  const name = (PET_COLORS.find((c) => c.key === result.colorKey) || {}).name;
  return ok(res, result, result.consumed ? `已解锁并染成「${name}」` : `已换成「${name || '原色'}」`);
}));

module.exports = router;
