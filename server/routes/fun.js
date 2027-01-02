// 趣味玩法路由：每日翻牌 / 宠物每日小事件 / 场景装扮 / 宠物今日心愿 /
//             心愿单 / 成长回忆册 / 家长表扬卡
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent, requireChild } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { withTransaction, postTransaction } = require('../services/account');
const asyncHandler = require('../utils/handler');
const fun = require('../services/fun');
const shop = require('../services/shop');

const today = () => fun.beijingDay();

// 该用户已领过奖励的贴纸套组（幂等键 stickerset:{uid}:{setKey} 存在即已领取）
async function claimedSetKeys(exec, uid) {
  const [rows] = await exec.execute(
    'SELECT idempotency_key FROM point_transaction WHERE user_id = ? AND idempotency_key LIKE ?',
    [uid, `stickerset:${uid}:%`]
  );
  return new Set(rows.map((r) => r.idempotency_key));
}

// 今天是否已翻牌 + 累计天数 + 贴纸收集/套组进度（GET / POST 共用）
async function flipState(uid, day) {
  const [acc] = await pool.execute('SELECT balance FROM account WHERE user_id = ?', [uid]);
  const [rows] = await pool.execute('SELECT * FROM daily_flip WHERE user_id = ? AND biz_date = ?', [uid, day]);
  const [cntRows] = await pool.execute('SELECT COUNT(*) AS c FROM daily_flip WHERE user_id = ?', [uid]);
  const totalDays = Number(cntRows[0].c) || 0;
  const [stRows] = await pool.execute(
    "SELECT reward_value FROM daily_flip WHERE user_id = ? AND reward_kind = 'sticker'", [uid]
  );
  const owned = [...new Set(stRows.map((r) => Number(r.reward_value)))];
  const claimed = await claimedSetKeys(pool, uid);
  const sets = fun.stickerSetsState(owned).map((s) => (
    Object.assign({}, s, { claimed: claimed.has(`stickerset:${uid}:${s.key}`) })
  ));
  const row = rows[0] || null;
  const chest = (totalDays > 0 && totalDays % fun.FLIP_CHEST_DAYS === 0)
    ? { value: fun.FLIP_CHEST_POINTS } : null;
  const stickers = {
    owned,
    all: fun.STICKERS.map((s, i) => ({ idx: i, key: s.key, name: s.name, icon: s.icon, set: s.set, owned: owned.includes(i) })),
  };
  return {
    flipped: !!row,
    reward: row ? { kind: row.reward_kind, value: Number(row.reward_value) || 0, text: row.reward_text, icon: row.icon } : null,
    chest: row ? chest : null,
    totalDays,
    nextChestIn: fun.nextChestIn(totalDays),
    sets,
    stickers,
    balance: acc.length ? acc[0].balance : 0,
  };
}

// ---------------- 每日翻牌小惊喜 ----------------
router.get('/flip', authenticate, requireChild, asyncHandler(async (req, res) => {
  return ok(res, await flipState(req.user.userId, today()));
}));

router.post('/flip', authenticate, requireChild, asyncHandler(async (req, res) => {
  const uid = req.user.userId;
  const famId = req.user.familyId;
  const day = today();
  const setBonuses = await withTransaction(async (conn) => {
    // 锁用户行：并发双击只有一次能插进 daily_flip
    await conn.execute('SELECT id FROM user WHERE id = ? FOR UPDATE', [uid]);
    const [rows] = await conn.execute('SELECT * FROM daily_flip WHERE user_id = ? AND biz_date = ?', [uid, day]);
    if (!rows.length) {
      const [stRows] = await conn.execute(
        "SELECT reward_value FROM daily_flip WHERE user_id = ? AND reward_kind = 'sticker'", [uid]
      );
      const owned = [...new Set(stRows.map((r) => Number(r.reward_value)))];
      // 每天翻牌 100% 得贴纸：没收集过的优先，100 张全齐后给重复贴纸
      const reward = fun.pickFlipReward({ ownedStickerIdx: owned });
      const rewardText = reward.text;
      await conn.execute(
        `INSERT INTO daily_flip (family_id, user_id, biz_date, reward_kind, reward_value, reward_text, icon)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [famId, uid, day, reward.kind, reward.value, rewardText, reward.icon]
      );
      const [cntRows] = await conn.execute('SELECT COUNT(*) AS c FROM daily_flip WHERE user_id = ?', [uid]);
      const totalDays = Number(cntRows[0].c) || 0;
      if (totalDays > 0 && totalDays % fun.FLIP_CHEST_DAYS === 0) {
        await postTransaction(conn, {
          familyId: famId, userId: uid, delta: fun.FLIP_CHEST_POINTS, type: 'bonus', ruleName: '翻牌宝箱',
          bizType: 'flip_chest', remark: `累计翻牌 ${totalDays} 天宝箱 +${fun.FLIP_CHEST_POINTS}`,
          operatorId: uid, idempotencyKey: `flipchest:${uid}:${day}`,
        });
        await fun.addMilestone(conn, {
          familyId: famId, userId: uid, kind: 'chest', refKey: `chest:${totalDays}`,
          title: `集满 ${totalDays} 天翻牌宝箱`, detail: '每天来翻一张，惊喜不断', icon: '🎁',
        });
      }
      await fun.addMilestone(conn, {
        familyId: famId, userId: uid, kind: 'flip', refKey: 'first',
        title: '第一次翻牌小惊喜', detail: `翻到了${rewardText}`, icon: '🎴',
      });
    }
    // 贴纸套组集齐奖励：把「已集齐但还没入账」的套组各发一次奖励（幂等键 stickerset:{uid}:{setKey}，
    // 顺带能兜底历史数据 / 手工补发的贴纸）。同一天重复 POST 不会重复发。
    const bonuses = [];
    const [stAll] = await conn.execute(
      "SELECT reward_value FROM daily_flip WHERE user_id = ? AND reward_kind = 'sticker'", [uid]
    );
    const owned = [...new Set(stAll.map((r) => Number(r.reward_value)))];
    const claimed = await claimedSetKeys(conn, uid);
    for (const st of fun.STICKER_SETS) {
      if (!st.idx.every((i) => owned.includes(i))) continue;
      const idem = `stickerset:${uid}:${st.key}`;
      if (claimed.has(idem)) continue;
      const tx = await postTransaction(conn, {
        familyId: famId, userId: uid, delta: st.reward, type: 'bonus', ruleName: `集齐${st.name}`,
        bizType: 'sticker_set', remark: `集齐贴纸套组「${st.name}」+${st.reward}`,
        operatorId: uid, idempotencyKey: idem,
      });
      if (tx.duplicated) continue;
      bonuses.push({ key: st.key, name: st.name, icon: st.icon, reward: st.reward });
      await fun.addMilestone(conn, {
        familyId: famId, userId: uid, kind: 'stickerset', refKey: `set:${st.key}`,
        title: `集齐「${st.name}」贴纸套组`, detail: `集齐 ${st.idx.length} 张贴纸，奖励 +${st.reward} 分`, icon: st.icon,
      });
    }
    return bonuses;
  });
  const state = await flipState(uid, day);
  state.setBonuses = setBonuses;
  return ok(res, state);
}));

// ---------------- 宠物每日小事件 ----------------
router.get('/event', authenticate, requireChild, asyncHandler(async (req, res) => {
  const uid = req.user.userId;
  const famId = req.user.familyId;
  const day = today();
  const ev = await withTransaction(async (conn) => {
    await conn.execute('SELECT id FROM user WHERE id = ? FOR UPDATE', [uid]);
    const [rows] = await conn.execute('SELECT * FROM daily_event WHERE user_id = ? AND biz_date = ?', [uid, day]);
    if (rows.length) return rows[0];
    const def = fun.pickEvent();
    const [pets] = await conn.execute(
      `SELECT id, pet_name, mood, is_active FROM user_pet
        WHERE user_id = ? AND family_id = ? ORDER BY is_active DESC, id LIMIT 1`, [uid, famId]
    );
    const pet = pets[0] || null;
    const petName = pet ? pet.pet_name : '小宠物';
    const text = def.text.replace(/\{pet\}/g, petName);
    let rewardKind = null;
    let rewardValue = 0;
    let rewardText = '';
    if (def.reward && def.reward.kind === 'points') {
      await postTransaction(conn, {
        familyId: famId, userId: uid, delta: def.reward.value, type: 'bonus', ruleName: '宠物小事件',
        bizType: 'event', remark: `${def.title} +${def.reward.value}`, operatorId: uid,
        idempotencyKey: `event:${uid}:${day}`,
      });
      rewardKind = 'points';
      rewardValue = def.reward.value;
      rewardText = `积分 +${def.reward.value}`;
    } else if (def.reward && def.reward.kind === 'mood') {
      if (pet && Number(pet.is_active) === 1) {
        await conn.execute('UPDATE user_pet SET mood = LEAST(100, mood + ?) WHERE id = ?', [def.reward.value, pet.id]);
        rewardKind = 'mood';
        rewardValue = def.reward.value;
        rewardText = `${petName} 心情 +${def.reward.value}`;
      }
    }
    try {
      await conn.execute(
        `INSERT INTO daily_event (family_id, user_id, biz_date, event_key, title, text, icon, reward_kind, reward_value, reward_text)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [famId, uid, day, def.key, def.title, text, def.icon, rewardKind, rewardValue, rewardText]
      );
    } catch (e) {
      if (e.code !== 'ER_DUP_ENTRY') throw e;
    }
    const [rows2] = await conn.execute('SELECT * FROM daily_event WHERE user_id = ? AND biz_date = ?', [uid, day]);
    return rows2[0];
  });
  return ok(res, {
    key: ev.event_key,
    title: ev.title,
    text: ev.text,
    icon: ev.icon,
    rewardKind: ev.reward_kind || null,
    rewardValue: Number(ev.reward_value) || 0,
    rewardText: ev.reward_text || '',
  });
}));

// ---------------- 场景装扮 ----------------
async function sceneList(uid) {
  const [rows] = await pool.execute('SELECT scene_key, active FROM user_scene WHERE user_id = ?', [uid]);
  const unlocked = new Set(['meadow', ...rows.map((r) => r.scene_key)]);
  const activeRow = rows.find((r) => Number(r.active) === 1);
  const active = activeRow ? activeRow.scene_key : 'meadow';
  return {
    active,
    scenes: fun.SCENES.map((s) => ({
      key: s.key, name: s.name, desc: s.desc, icon: s.icon, price: s.price,
      unlocked: unlocked.has(s.key), active: s.key === active,
    })),
  };
}

router.get('/scenes', authenticate, requireChild, asyncHandler(async (req, res) => {
  return ok(res, await sceneList(req.user.userId));
}));

// 解锁场景（扣分，幂等：已解锁不重复扣；解锁后自动切过去）
router.post('/scenes/:key/unlock', authenticate, requireChild, asyncHandler(async (req, res) => {
  const key = String(req.params.key || '');
  const sc = fun.sceneOf(key);
  if (!sc) return fail(res, Err.NOTFOUND, '没有这个场景');
  if (sc.price <= 0) return fail(res, Err.BAD, '这个场景本来就有啦');
  const uid = req.user.userId;
  const famId = req.user.familyId;
  const r = await withTransaction(async (conn) => {
    await conn.execute('SELECT id FROM user WHERE id = ? FOR UPDATE', [uid]);
    const [own] = await conn.execute('SELECT id FROM user_scene WHERE user_id = ? AND scene_key = ?', [uid, key]);
    if (own.length) {
      await conn.execute('UPDATE user_scene SET active = (scene_key = ?) WHERE user_id = ?', [key, uid]);
      return { already: true };
    }
    const [acc] = await conn.execute('SELECT balance FROM account WHERE user_id = ?', [uid]);
    const bal = acc.length ? Number(acc[0].balance) : 0;
    if (bal < sc.price) return { insufficient: true, short: sc.price - bal, price: sc.price };
    const tx = await postTransaction(conn, {
      familyId: famId, userId: uid, delta: -sc.price, type: 'buy', bizType: 'scene', bizId: null,
      remark: `解锁场景「${sc.name}」-${sc.price}`, operatorId: uid,
      idempotencyKey: `scene:${uid}:${key}`,
    });
    if (tx.duplicated) return { already: true };
    await conn.execute(
      'INSERT INTO user_scene (family_id, user_id, scene_key) VALUES (?, ?, ?)',
      [famId, uid, key]
    );
    await conn.execute('UPDATE user_scene SET active = (scene_key = ?) WHERE user_id = ?', [key, uid]);
    await fun.addMilestone(conn, {
      familyId: famId, userId: uid, kind: 'scene', refKey: key,
      title: `解锁新场景「${sc.name}」`, detail: sc.desc, icon: '🖼️',
    });
    return { balance: tx.balanceAfter };
  });
  if (r.insufficient) return fail(res, Err.BAD, `还差 ${r.short} 分，攒够了再来解锁吧`);
  const out = await sceneList(uid);
  return ok(res, out, r.already ? '已经解锁过啦，已切换到这个场景' : `解锁成功，已换成「${sc.name}」`);
}));

// 切换场景：默认 meadow 永远可用；其余需已解锁
router.post('/scenes/:key/active', authenticate, requireChild, asyncHandler(async (req, res) => {
  const key = String(req.params.key || '');
  const sc = fun.sceneOf(key);
  if (!sc) return fail(res, Err.NOTFOUND, '没有这个场景');
  const uid = req.user.userId;
  if (sc.price > 0) {
    const [own] = await pool.execute('SELECT id FROM user_scene WHERE user_id = ? AND scene_key = ?', [uid, key]);
    if (!own.length) return fail(res, Err.BAD, '这个场景还没解锁哦');
  }
  if (sc.price > 0) {
    await pool.execute('UPDATE user_scene SET active = (scene_key = ?) WHERE user_id = ?', [key, uid]);
  } else {
    await pool.execute('UPDATE user_scene SET active = 0 WHERE user_id = ?', [uid]);
  }
  return ok(res, await sceneList(uid), `已切换到「${sc.name}」`);
}));

// ---------------- 宠物今日心愿 ----------------
router.get('/wish', authenticate, requireChild, asyncHandler(async (req, res) => {
  const petId = Number(req.query.petId);
  if (!petId) return fail(res, Err.BAD, '请指定宠物');
  const w = await fun.ensurePetWish(pool, { familyId: req.user.familyId, userId: req.user.userId, petId });
  if (!w) return ok(res, null);
  return ok(res, {
    petId, petName: w.pet ? w.pet.pet_name : '',
    itemId: w.item_id, code: w.item_code, name: w.item_name, category: w.item_category,
    fulfilled: Number(w.fulfilled) === 1,
    reward: fun.WISH_REWARD,
  });
}));

// ---------------- 心愿单 ----------------
router.get('/wishlist', authenticate, requireChild, asyncHandler(async (req, res) => {
  const uid = req.user.userId;
  const famId = req.user.familyId;
  const [rows] = await pool.execute(
    'SELECT kind, ref_id FROM wishlist WHERE user_id = ? ORDER BY id DESC', [uid]
  );
  const [items, pets, acc] = await Promise.all([
    shop.catalog(pool, famId, { onlyEnabled: false }),
    shop.petCatalog(pool, famId, { onlyEnabled: false }),
    pool.execute('SELECT balance FROM account WHERE user_id = ?', [uid]),
  ]);
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const petMap = new Map(pets.map((p) => [p.id, p]));
  const list = [];
  for (const r of rows) {
    if (r.kind === 'item') {
      const it = itemMap.get(r.ref_id);
      if (!it) continue;
      list.push({
        kind: 'item', refId: it.id, name: it.name, price: it.price, category: it.category,
        avatarKey: it.avatar_key || '', enabled: it.enabled, rarity: it.rarity,
      });
    } else {
      const p = petMap.get(r.ref_id);
      if (!p) continue;
      list.push({
        kind: 'pet', refId: p.id, name: p.name, price: p.price, category: 'pet',
        species: p.species, rarity: p.rarity, enabled: p.enabled,
      });
    }
  }
  const balance = acc[0].length ? acc[0][0].balance : 0;
  return ok(res, { list, balance });
}));

router.post('/wishlist', authenticate, requireChild, asyncHandler(async (req, res) => {
  const { kind, refId } = req.body || {};
  if (!['item', 'pet'].includes(kind)) return fail(res, Err.BAD, '参数不正确');
  const id = Number(refId);
  if (!Number.isInteger(id) || id <= 0) return fail(res, Err.BAD, '参数不正确');
  const table = kind === 'item' ? 'item_template' : 'pet_template';
  const [exists] = await pool.execute(`SELECT id FROM ${table} WHERE id = ?`, [id]);
  if (!exists.length) return fail(res, Err.NOTFOUND, '要找的东西不存在');
  const [cnt] = await pool.execute('SELECT COUNT(*) AS c FROM wishlist WHERE user_id = ?', [req.user.userId]);
  if (Number(cnt[0].c) >= 30) return fail(res, Err.CONFLICT, '心愿单最多放 30 个，先删掉几个吧');
  const [r] = await pool.execute(
    'INSERT IGNORE INTO wishlist (user_id, family_id, kind, ref_id) VALUES (?, ?, ?, ?)',
    [req.user.userId, req.user.familyId, kind, id]
  );
  return ok(res, { added: r.affectedRows > 0 }, r.affectedRows > 0 ? '已加入心愿单' : '已经在心愿单里啦');
}));

router.delete('/wishlist/:kind/:refId', authenticate, requireChild, asyncHandler(async (req, res) => {
  const kind = String(req.params.kind || '');
  const id = Number(req.params.refId);
  if (!['item', 'pet'].includes(kind) || !id) return fail(res, Err.BAD, '参数不正确');
  await pool.execute('DELETE FROM wishlist WHERE user_id = ? AND kind = ? AND ref_id = ?', [req.user.userId, kind, id]);
  return ok(res, { removed: true }, '已从心愿单移除');
}));

// ---------------- 成长回忆册 ----------------
router.get('/milestones', authenticate, requireChild, asyncHandler(async (req, res) => {
  const uid = req.user.userId;
  const famId = req.user.familyId;
  await fun.ensureDerivedMilestones(uid, famId);
  const [rows] = await pool.execute(
    `SELECT kind, ref_key, title, detail, icon, created_at FROM user_milestone
      WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 100`, [uid]
  );
  return ok(res, {
    list: rows.map((r) => ({
      kind: r.kind, title: r.title, detail: r.detail, icon: r.icon, time: r.created_at,
    })),
    total: rows.length,
  });
}));

// ---------------- 家长表扬卡 ----------------
router.post('/praise', authenticate, requireParent, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const childId = Number(body.childId);
  const msg = String(body.message || '').trim();
  if (!childId) return fail(res, Err.BAD, '请选择孩子');
  if (!msg) return fail(res, Err.BAD, '写一句表扬的话吧');
  if ([...msg].length > 120) return fail(res, Err.BAD, '表扬内容最多 120 个字');
  const icon = fun.PRAISE_ICONS.includes(body.icon) ? body.icon : fun.PRAISE_ICONS[0];
  const [ch] = await pool.execute(
    "SELECT id, nickname FROM user WHERE id = ? AND family_id = ? AND role = 'child' AND status = 1",
    [childId, req.user.familyId]
  );
  if (!ch.length) return fail(res, Err.NOTFOUND, '孩子不存在');
  const [ins] = await pool.execute(
    'INSERT INTO parent_praise (family_id, parent_id, child_id, message, icon) VALUES (?, ?, ?, ?, ?)',
    [req.user.familyId, req.user.userId, childId, msg, icon]
  );
  await fun.addMilestone(pool, {
    familyId: req.user.familyId, userId: childId, kind: 'praise', refKey: `praise:${ins.insertId}`,
    title: '收到家长的表扬', detail: `${icon} ${msg}`, icon: '💌',
  });
  return ok(res, { id: ins.insertId, icon, message: msg }, '表扬卡已送出');
}));

router.get('/praise/pending', authenticate, requireChild, asyncHandler(async (req, res) => {
  const [rows] = await pool.execute(
    `SELECT p.id, p.message, p.icon, p.created_at, u.nickname AS parent_name
       FROM parent_praise p LEFT JOIN user u ON u.id = p.parent_id
      WHERE p.child_id = ? AND p.family_id = ? AND p.acked = 0 ORDER BY p.id ASC LIMIT 5`,
    [req.user.userId, req.user.familyId]
  );
  return ok(res, {
    list: rows.map((r) => ({ id: r.id, message: r.message, icon: r.icon, parentName: r.parent_name || '家长', time: r.created_at })),
  });
}));

router.post('/praise/:id/ack', authenticate, requireChild, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [r] = await pool.execute(
    'UPDATE parent_praise SET acked = 1, acked_at = NOW() WHERE id = ? AND child_id = ? AND family_id = ?',
    [id, req.user.userId, req.user.familyId]
  );
  return ok(res, { acked: r.affectedRows > 0 });
}));

// ---------------- 每日登录盲盒 ----------------
// 每个孩子每天第一次进入系统可以拆一次；随机获得一个商城上架道具（越贵几率越低）
function boxRewardOf(row) {
  if (!row) return null;
  return {
    itemId: row.item_id, code: row.item_code, name: row.item_name,
    category: row.item_category, price: Number(row.item_price) || 0,
    rarity: row.item_rarity || 'common', avatarKey: row.avatar_key || '',
  };
}

async function boxState(uid, day) {
  const [rows] = await pool.execute('SELECT * FROM daily_box WHERE user_id = ? AND biz_date = ?', [uid, day]);
  const [cnt] = await pool.execute('SELECT COUNT(*) AS c FROM daily_box WHERE user_id = ?', [uid]);
  return {
    opened: rows.length > 0,
    reward: boxRewardOf(rows[0]),
    totalDays: Number(cnt[0].c) || 0,
  };
}

router.get('/box', authenticate, requireChild, asyncHandler(async (req, res) => {
  return ok(res, await boxState(req.user.userId, today()));
}));

router.post('/box/open', authenticate, requireChild, asyncHandler(async (req, res) => {
  const uid = req.user.userId;
  const famId = req.user.familyId;
  const day = today();
  const r = await withTransaction(async (conn) => {
    // 锁用户行：同一孩子并发双击只会有一次真正拆开
    await conn.execute('SELECT id FROM user WHERE id = ? FOR UPDATE', [uid]);
    const [rows] = await conn.execute('SELECT * FROM daily_box WHERE user_id = ? AND biz_date = ?', [uid, day]);
    if (rows.length) return { row: rows[0], duplicated: true };
    const items = await shop.catalog(conn, famId, { onlyEnabled: true });
    const it = fun.pickBoxReward(items);
    if (!it) return { none: true };
    try {
      await conn.execute(
        `INSERT INTO daily_box (family_id, user_id, biz_date, item_id, item_code, item_name, item_category, item_price, item_rarity, avatar_key)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [famId, uid, day, it.id, it.code || '', it.name, it.category || '', Number(it.price) || 0,
          it.rarity || 'common', it.avatar_key || '']
      );
    } catch (e) {
      if (e.code === 'ER_DUP_ENTRY') {
        const [r2] = await conn.execute('SELECT * FROM daily_box WHERE user_id = ? AND biz_date = ?', [uid, day]);
        return { row: r2[0], duplicated: true };
      }
      throw e;
    }
    // 发放到背包（与商城购买同一张 inventory 表，堆叠 +1）
    await conn.execute(
      'INSERT INTO inventory (user_id, item_id, qty) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE qty = qty + 1',
      [uid, it.id]
    );
    await fun.addMilestone(conn, {
      familyId: famId, userId: uid, kind: 'box', refKey: 'first',
      title: '第一次拆开每日盲盒', detail: `拆到了「${it.name}」`, icon: '🎁',
    });
    const [r3] = await conn.execute('SELECT * FROM daily_box WHERE user_id = ? AND biz_date = ?', [uid, day]);
    return { row: r3[0], duplicated: false };
  });
  if (r.none) return fail(res, Err.BAD, '商城里暂时没有可以发放的道具');
  const state = await boxState(uid, day);
  return ok(res, state, r.duplicated ? '今天的盲盒已经拆过啦' : `拆到啦：「${r.row.item_name}」`);
}));

module.exports = router;
