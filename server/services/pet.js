// 宠物养成服务：衰减结算、互动、升级、形态
const config = require('../config');
const { Err } = require('../utils/response');
const { parseEffect } = require('./shop');
const { countDecayHours } = require('./holiday');

const RULE = config.petDecay;
// 满级：不再衰减，也不能再占用「培养中」的位置（否则其他宠物永远不会消耗状态）
const MAX_LEVEL = Number(config.petMaxLevel) || 10;
function isMaxLevel(level) { return Number(level) >= MAX_LEVEL; }

// 计算衰减后的状态（纯函数，不写库）
// holidayOff = 家庭勾选「法定节假日不衰减」：周末 + 官方放假日跳过衰减（调休补班日不跳），
// 不再像旧的「假期模式」那样一勾选就全程暂停。
// 升满 10 级的宠物不再衰减（FR：满级豁免）
function computeDecayedState(pet, now, decayEnabled, holidayOff) {
  // 只有出战（is_active=1）的宠物才衰减；休息中的宠物状态冻结。
  // 切回出战时由 PATCH /pets/:id/active 把 last_calc_at 拉到当下，所以休息期间不会攒出补算。
  if (Number(pet.is_active) !== 1) {
    return { satiety: pet.satiety, mood: pet.mood, clean: pet.clean, hours: 0, resting: true };
  }
  const last = new Date(pet.last_calc_at).getTime();
  // 离线补算上限 72h 内按北京时间逐日切片，假期小时不计入
  let hours = countDecayHours(last, Number(now), { holidayOff: !!holidayOff, maxHours: RULE.maxHours });
  if (hours <= 0 || !decayEnabled) {
    return { satiety: pet.satiety, mood: pet.mood, clean: pet.clean, hours: 0 };
  }
  if (isMaxLevel(pet.level)) {
    return { satiety: pet.satiety, mood: pet.mood, clean: pet.clean, hours: 0 };
  }
  let satiety = pet.satiety - RULE.satiety * hours;
  let mood = pet.mood - RULE.mood * hours;
  let clean = pet.clean - RULE.clean * hours;
  const min = RULE.min;
  satiety = Math.max(min, Math.min(100, satiety));
  mood = Math.max(min, Math.min(100, mood));
  clean = Math.max(min, Math.min(100, clean));
  return {
    satiety: Math.round(satiety),
    mood: Math.round(mood),
    clean: Math.round(clean),
    hours: Math.round(hours * 10) / 10,
  };
}

// 互动（须在事务 conn 内调用）：结算衰减 -> 校验 -> 应用 -> 升级 -> 写日志
async function interact({ conn, userPetId, userId, familyId, action, itemId, now }) {
  const [pets] = await conn.execute(
    'SELECT * FROM user_pet WHERE id = ? AND user_id = ? AND family_id = ? FOR UPDATE',
    [userPetId, userId, familyId]
  );
  if (!pets.length) throw { code: Err.NOTFOUND, msg: '宠物不存在' };
  const pet = pets[0];

  const [fam] = await conn.execute(
    'SELECT pet_decay_enabled, vacation_mode FROM family WHERE id = ?',
    [familyId]
  );
  const decayEnabled = fam[0].pet_decay_enabled === 1;
  const holidayOff = fam[0].vacation_mode === 1; // 1 = 法定节假日不衰减

  const st = computeDecayedState(pet, now || Date.now(), decayEnabled, holidayOff);

  let expDelta = 0;
  let effect = {};
  let usedItem = null;

  if (action === 'pat') {
    const [cnt] = await conn.execute(
      `SELECT COUNT(*) AS c FROM pet_action_log
         WHERE user_pet_id = ? AND action = 'pat' AND DATE(created_at) = CURDATE()`,
      [userPetId]
    );
    if (cnt[0].c >= config.patDailyLimit)
      throw { code: Err.CONFLICT, msg: `今天摸够啦（${config.patDailyLimit}/${config.patDailyLimit}）` };
    expDelta = 2;
    // 抚摸加心情（config.patMoodGain，与饱食/清洁同口径：上限 100、下限 0）。
    // effect 里记实际生效值，心情已满时不会假报加分。
    const moodTo = Math.max(RULE.min, Math.min(100, st.mood + config.patMoodGain));
    const moodUp = moodTo - st.mood;
    st.mood = moodTo;
    effect = { exp: 2, mood: moodUp };
  } else {
    if (!itemId) throw { code: Err.BAD, msg: '请选择要使用的道具' };
    // 效果取本家庭有效值（家长可在「商城管理」里改消耗属性）
    const [items] = await conn.execute(
      `SELECT it.*, inv.qty,
              COALESCE(s.effect_json, it.effect_json) AS eff_json
         FROM item_template it
         JOIN inventory inv ON inv.item_id = it.id
         LEFT JOIN family_item_setting s ON s.item_id = it.id AND s.family_id = ?
        WHERE it.id = ? AND inv.user_id = ?`,
      [familyId, itemId, userId]
    );
    if (!items.length || items[0].qty <= 0) throw { code: Err.CONFLICT, msg: '没有该道具了' };
    const it = items[0];
    if (action === 'feed' && it.category !== 'food')
      throw { code: Err.BAD, msg: '喂食需选择食品' };
    if (action === 'clean' && it.category !== 'clean')
      throw { code: Err.BAD, msg: '清洁需选择清洁用品' };
    if (action === 'play' && it.category !== 'toy')
      throw { code: Err.BAD, msg: '玩耍需选择玩具' };
    if (it.category === 'wear' || it.category === 'appearance')
      throw { code: Err.BAD, msg: '该道具不能用于互动' };
    // 状态已满（100）时不能再用对应道具：饱食满不能喂、清洁满不能洗、心情满不能玩。
    // 抚摸不受此限制（pat 分支照常给经验，心情已满时只是不涨心情）。
    const FULL_HINT = {
      satiety: '宠物已经吃饱啦（饱食 100），等饿一点再喂吧',
      clean: '宠物已经干净啦（清洁 100），暂时不用再清洁',
      mood: '宠物现在心情满满（心情 100），先不用玩耍啦',
    };
    const mainStat = it.category === 'food' ? 'satiety' : it.category === 'clean' ? 'clean' : 'mood';
    if (st[mainStat] >= 100) throw { code: Err.CONFLICT, msg: FULL_HINT[mainStat] };
    const eff = parseEffect(it.eff_json);
    expDelta = eff.exp || 0;
    // 饥饿倍率：饱食<40 时，非喂食互动经验 ×0.5（FR-056）
    if (st.satiety < 40 && action !== 'feed') expDelta = Math.floor(expDelta * 0.5);
    effect = { ...eff, exp: expDelta };
    if (eff.satiety) st.satiety = Math.max(RULE.min, Math.min(100, st.satiety + eff.satiety));
    if (eff.mood) st.mood = Math.max(RULE.min, Math.min(100, st.mood + eff.mood));
    if (eff.clean) st.clean = Math.max(RULE.min, Math.min(100, st.clean + eff.clean));
    usedItem = it;
  }

  // 经验与升级（循环处理可能连升）
  let level = pet.level;
  let exp = pet.exp + expDelta;
  let leveledUp = false;
  const fromLevel = pet.level;
  while (true) {
    const [lc] = await conn.execute('SELECT exp_need FROM level_config WHERE level = ?', [level]);
    const need = lc[0].exp_need;
    if (need <= 0 || exp < need) break; // 满级或经验不足
    exp -= need;
    level += 1;
    leveledUp = true;
    if (level >= MAX_LEVEL) { level = MAX_LEVEL; exp = 0; break; }
  }

  await conn.execute(
    `UPDATE user_pet
        SET satiety = ?, mood = ?, clean = ?, level = ?, exp = ?, last_calc_at = NOW(), version = version + 1
      WHERE id = ? AND version = ?`,
    [st.satiety, st.mood, st.clean, level, exp, userPetId, pet.version]
  );

  // 养到满级就自动结束培养：满级宠物不能再占着培养位，否则其他宠物会一直处于「休息中」永不衰减
  let autoRest = false;
  if (isMaxLevel(level) && Number(pet.is_active) === 1) {
    await conn.execute('UPDATE user_pet SET is_active = 0 WHERE id = ?', [userPetId]);
    autoRest = true;
  }

  // 跨形态升级（如少年→成年）：清掉此前自选的往期展示形象，回到跟随当前形态，
  // 否则孩子刚看完进化演出，舞台上还停在旧形态。
  let stageChanged = false;
  if (leveledUp) {
    const before = await getStage(conn, pet.pet_template_id, fromLevel);
    const after = await getStage(conn, pet.pet_template_id, level);
    if (Number(before.stage) !== Number(after.stage)) {
      stageChanged = true;
      await conn.execute('UPDATE user_pet SET display_stage = NULL WHERE id = ?', [userPetId]);
    }
  }

  if (usedItem) {
    await conn.execute(
      'UPDATE inventory SET qty = qty - 1 WHERE user_id = ? AND item_id = ?',
      [userId, usedItem.id]
    );
  }

  await conn.execute(
    `INSERT INTO pet_action_log (user_pet_id, user_id, action, item_id, exp_delta, effect_json)
       VALUES (?, ?, ?, ?, ?, ?)`,
    [userPetId, userId, action, usedItem ? usedItem.id : null, expDelta, JSON.stringify(effect)]
  );

  if (leveledUp) {
    await conn.execute(
      `INSERT INTO pet_action_log (user_pet_id, user_id, action, exp_delta, effect_json)
         VALUES (?, ?, 'levelup', ?, ?)`,
      [userPetId, userId, expDelta, JSON.stringify({ from: fromLevel, to: level })]
    );
  }

  return {
    level, exp, expDelta,
    satiety: st.satiety, mood: st.mood, clean: st.clean,
    effect,
    leveledUp, fromLevel, toLevel: level,
    stageChanged,      // 本次升级跨了形态（如少年→成年），展示形象已重置为跟随当前形态
    autoRest,          // 刚养到满级：已自动结束培养，客户端可以提示一句
  };
}

// 取当前等级对应的形态
async function getStage(conn, petTemplateId, level) {
  const [s] = await conn.execute(
    `SELECT stage, avatar_key, unlock_desc FROM pet_stage
       WHERE pet_template_id = ? AND level_min <= ? AND level_max >= ?`,
    [petTemplateId, level, level]
  );
  return s[0] || { stage: 1, avatar_key: '', unlock_desc: '' };
}

module.exports = { computeDecayedState, interact, getStage, isMaxLevel, MAX_LEVEL };
