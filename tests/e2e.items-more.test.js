/* 道具库扩容 + 套装资产覆盖 E2E 回归
 *
 * 上一轮踩过的坑：商城里有 appearance 分类，但染色剂/槽扩展是「买了没用」的死道具，
 * 因为测试只覆盖了 food/supply/wear。所以这里把「每一件食品和用品都能真的用掉」变成断言，
 * 而不是抽样测三件。
 * 套装化改造（2026-10-24）：wear 分类从 6 件单件配饰换成套装，配饰叠加层（gear.js）废弃。
 * 第二弹套装（2026-10-25）：新增圣诞节日装 + 学院学生装，共 5 套。
 *
 * 覆盖：
 *   1) 食品 8 件 / 用品 8 件，效果的 key 都在 services/pet.js 支持范围内
 *   2) 每一件食品：买 → 喂食 → 成功、背包 -1
 *   3) 每一件用品：买 → 清洁/玩耍 → 成功、背包 -1
 *   4) 便宜到贵都要能在商城买到（价格梯度不是断档）
 *   5) 套装立绘资产齐全：16 物种 × 少年/成年 × 6 套 = 192 张，且张张有透明通道
 *   6) 商城 wear 分类正好 8 套套装（单件配饰已下架）
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.items-more.test.js
 */
const fs = require('fs');
const path = require('path');
const pool = require('../server/db');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + extra); }
}

async function api(method, p, body, token) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api' + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}

const FOOD_ACTION = 'feed';
const SUPPLY_ACTION = { shampoo: 'clean', comb: 'clean', soap: 'clean', ball: 'play', nest: 'play', yarn: 'play', frisbee: 'play', musicbox: 'play' };

(async () => {
  console.log('=== 道具扩容 + 配饰阶段渲染 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'M' + ts, password: 'Admin@123', familyName: 'M' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小买', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 4000, reason: '测试充值', idempotencyKey: 'mm' + ts }, parentToken);
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;
  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_login = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (__fp_login && __fp_login.available && __fp_login.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_login.options[0].id }, login.token);
  }
  check('准备孩子会话', !!login.token, login.msg);

  const items = (await api('GET', '/items', null, login.token)).data;
  const foods = items.filter((i) => i.category === 'food');
  const supplies = items.filter((i) => ['clean', 'toy'].includes(i.category));

  // ---------- 1. 数量与效果字段 ----------
  console.log('\n[1] 道具表');
  check('食品 ≥ 8 种', foods.length >= 8, foods.length);
  check('用品 ≥ 8 种', supplies.length >= 8, supplies.length);
  const OK_KEYS = ['satiety', 'mood', 'clean', 'exp'];
  const badKey = [...foods, ...supplies].filter((i) => {
    const eff = i.effect_json || {};
    return !Object.keys(eff).length || Object.keys(eff).some((k) => !OK_KEYS.includes(k));
  });
  check('效果字段都在后端支持范围内', badKey.length === 0, badKey.map((i) => i.code).join(','));
  const badCat = [
    ...foods.filter((i) => !(i.effect_json.satiety || i.effect_json.mood)),
    ...supplies.filter((i) => !(i.effect_json.clean || i.effect_json.mood)),
  ];
  check('食品至少加饱食/心情，用品至少加清洁/心情', badCat.length === 0, badCat.map((i) => i.code).join(','));
  const prices = foods.map((i) => i.price).sort((a, b) => a - b);
  check('食品价格有梯度（最低<10 且最高≥最低×5）', prices[0] < 10 && prices[prices.length - 1] >= prices[0] * 5, prices.join(','));
  const sPrices = supplies.map((i) => i.price).sort((a, b) => a - b);
  check('用品价格有梯度（最低<10 且最高≥最低×5）', sPrices[0] < 10 && sPrices[sPrices.length - 1] >= sPrices[0] * 5, sPrices.join(','));

  // ---------- 1.5 数值口径 ----------
  // 注意：2026-11-03 起道具价格「以线上库为准」（db/migrations/2026-11-03-item-price-sync.sql），
  // 旧的 2026-10-25 平衡目标（每分 1.2~1.6 小时 / 越贵越划算 / 日成本 15~21 分）已废止：
  // 消耗品价格被单独调低后性价比不再单调，继续按旧阈值断言只会持续误报、掩盖真实回归。
  // 这里仍计算并打印口径，但只校验「没有离谱值」这类与定价无关的结构性不变量。
  console.log('\n[1.5] 数值口径（旧平衡目标已废止，仅记录 + 结构性校验）');
  const DECAY = { satiety: 2, clean: 1.5, mood: 1 };  // 与 server/config.js petDecay 一致
  const effOf = (i) => (typeof i.effect_json === 'string' ? JSON.parse(i.effect_json) : (i.effect_json || {}));
  const mainOf = (i) => {
    const e = effOf(i);
    return i.category === 'food' ? (e.satiety || 0) : i.category === 'clean' ? (e.clean || 0) : i.category === 'toy' ? (e.mood || 0) : 0;
  };
  const decayOf = (i) => (i.category === 'food' ? DECAY.satiety : i.category === 'clean' ? DECAY.clean : DECAY.mood);
  const perMin = (i) => { const m = mainOf(i); return m ? (m / decayOf(i)) / i.price : null; };   // 每分维持小时
  const dayCost = (i) => { const m = mainOf(i); return m ? (decayOf(i) * 24 / m) * i.price : null; }; // 养满一天花费

  const consumables = [...foods, ...supplies];
  const pm = consumables.map(perMin).filter((v) => v !== null);
  const lo = Math.min(...pm), hi = Math.max(...pm);
  check('每分维持时长都是有效正数且无离谱值（0.5~10 小时）', pm.length === consumables.length && pm.every((v) => v >= 0.5 && v <= 10), lo.toFixed(2) + '~' + hi.toFixed(2));

  const rising = (list, label) => {
    const arr = list.map((i) => ({ p: i.price, v: perMin(i) })).filter((x) => x.v !== null).sort((a, b) => a.p - b.p);
    const worst = Math.min(...arr.slice(1).map((x, idx) => x.v - arr[idx].v));
    const first = arr[0].v, last = arr[arr.length - 1].v;
    return { ok: last > first && worst >= -0.01, detail: arr.map((x) => x.p + '分:' + x.v.toFixed(2)).join(' ') + ' 最小相邻增量 ' + worst.toFixed(3) };
  };
  const rFood = rising(foods);
  const rClean = rising(supplies.filter((i) => i.category === 'clean'));
  const rToy = rising(supplies.filter((i) => i.category === 'toy'));

  const range = (list) => { const a = list.map(dayCost).filter((v) => v !== null); return [Math.min(...a), Math.max(...a)]; };
  const [fLoDay, fHiDay] = range(foods);
  const [cLoDay, cHiDay] = range(supplies.filter((i) => i.category === 'clean'));
  const [tLoDay, tHiDay] = range(supplies.filter((i) => i.category === 'toy'));
  const dayVals = [fLoDay, fHiDay, cLoDay, cHiDay, tLoDay, tHiDay];
  check('三类"养满一天"成本都为正且 < 60 分', dayVals.every((v) => v > 0 && v < 60),
    `食品 ${fLoDay.toFixed(1)}~${fHiDay.toFixed(1)} / 清洁 ${cLoDay.toFixed(1)}~${cHiDay.toFixed(1)} / 玩具 ${tLoDay.toFixed(1)}~${tHiDay.toFixed(1)}`);
  const totalDay = fLoDay + cLoDay + tLoDay;
  console.log('  口径记录：每分维持 ' + lo.toFixed(2) + '~' + hi.toFixed(2) + ' 小时；三类合计最低日成本 ' + totalDay.toFixed(1) + ' 分');
  console.log('  性价比单调性（仅记录）：食品 ' + (rFood.ok ? '单调' : '不单调') + ' / 清洁 ' + (rClean.ok ? '单调' : '不单调') + ' / 玩具 ' + (rToy.ok ? '单调' : '不单调'));

  // ---------- 2. 每件食品都能真的喂掉 ----------
  console.log('\n[2] 食品逐件可用');
  const pets = (await api('GET', '/pets/mine', null, login.token)).data;
  const petId = pets[0].id;
  for (const it of foods) {
    const b = await api('POST', '/items/' + it.id + '/buy', { idempotencyKey: `b_${it.code}_${ts}` }, login.token);
    if (b.code !== 0) { check(`${it.name} 可购买`, false, b.msg); continue; }
    // 饱食已满时喂食会被拒（新规则），逐件验证前先把饱食压低
    await pool.execute('UPDATE user_pet SET satiety = 5, last_calc_at = NOW() WHERE id = ?', [petId]);
    const r = await api('POST', '/pets/' + petId + '/interact', { action: FOOD_ACTION, itemId: it.id }, login.token);
    check(`${it.name} 可喂食`, r.code === 0, r.msg || JSON.stringify(r.data));
    const inv = (await api('GET', '/items/inventory', null, login.token)).data;
    const left = inv.find((x) => x.item_id === it.id);
    check(`${it.name} 用后从背包扣掉`, !left || left.qty === 0, left && left.qty);
  }

  // ---------- 3. 每件用品都能真的用掉 ----------
  console.log('\n[3] 用品逐件可用');
  for (const it of supplies) {
    const b = await api('POST', '/items/' + it.id + '/buy', { idempotencyKey: `s_${it.code}_${ts}` }, login.token);
    if (b.code !== 0) { check(`${it.name} 可购买`, false, b.msg); continue; }
    // 新道具（洗面奶/大浴盆）未在映射表里时按分类推断，避免把清洁道具当玩具
    const action = SUPPLY_ACTION[it.code] || (it.category === 'clean' ? 'clean' : 'play');
    // 清洁/心情已满时道具会被拒（新规则），逐件验证前先把对应状态压低
    await pool.execute(
      'UPDATE user_pet SET clean = 5, mood = 5, last_calc_at = NOW() WHERE id = ?', [petId]
    );
    const r = await api('POST', '/pets/' + petId + '/interact', { action, itemId: it.id }, login.token);
    check(`${it.name} 可用于${action === 'clean' ? '清洁' : '玩耍'}`, r.code === 0, r.msg || JSON.stringify(r.data));
    const inv = (await api('GET', '/items/inventory', null, login.token)).data;
    const left = inv.find((x) => x.item_id === it.id);
    check(`${it.name} 用后从背包扣掉`, !left || left.qty === 0, left && left.qty);
  }

  // ---------- 3b. 状态已满时不能用对应道具，抚摸不受限 ----------
  console.log('\n[3b] 状态已满时拒绝道具 / 抚摸不受限');
  const probeFood = foods[0];
  const probeClean = supplies.find((i) => i.category === 'clean');
  const probeToy = supplies.find((i) => i.category === 'toy');
  for (const it of [probeFood, probeClean, probeToy]) {
    await api('POST', '/items/' + it.id + '/buy', { idempotencyKey: `f_${it.code}_${ts}` }, login.token);
  }
  await api('POST', '/items/' + probeFood.id + '/buy', { idempotencyKey: `f2_${probeFood.code}_${ts}` }, login.token);
  await pool.execute(
    'UPDATE user_pet SET satiety = 100, mood = 100, clean = 100, last_calc_at = NOW() WHERE id = ?', [petId]
  );
  const fullFeed = await api('POST', '/pets/' + petId + '/interact', { action: 'feed', itemId: probeFood.id }, login.token);
  check('饱食已满不能喂食', fullFeed.code !== 0 && /饱/.test(fullFeed.msg || ''), fullFeed);
  const fullClean = await api('POST', '/pets/' + petId + '/interact', { action: 'clean', itemId: probeClean.id }, login.token);
  check('清洁已满不能清洁', fullClean.code !== 0 && /干净/.test(fullClean.msg || ''), fullClean);
  const fullPlay = await api('POST', '/pets/' + petId + '/interact', { action: 'play', itemId: probeToy.id }, login.token);
  check('心情已满不能玩耍', fullPlay.code !== 0 && /心情/.test(fullPlay.msg || ''), fullPlay);
  const invAfter = (await api('GET', '/items/inventory', null, login.token)).data;
  const foodLeft = invAfter.find((x) => x.item_id === probeFood.id);
  check('被拒时道具不扣（买 2 剩 2）', foodLeft && foodLeft.qty === 2, foodLeft && foodLeft.qty);
  const fullPat = await api('POST', '/pets/' + petId + '/interact', { action: 'pat' }, login.token);
  check('心情已满仍可抚摸（每日抚摸不受限）', fullPat.code === 0, fullPat.msg);

  // ---------- 4. 套装立绘资产覆盖 ----------
  console.log('\n[4] 套装资产 16 物种 × 2 阶段 × 6 套');
  const wear = items.filter((i) => i.category === 'wear');
  check('wear 分类正好 8 套套装', wear.length === 8 && wear.every((i) => /^suit_/.test(i.code)),
    wear.map((i) => i.code).join(','));
  check('下架的单件配饰不在商城中', !items.some((i) => ['scarf', 'hat', 'glasses', 'wings', 'cape', 'spacesuit', 'slot_expand'].includes(i.code)),
    items.filter((i) => ['scarf', 'hat', 'glasses', 'wings', 'cape', 'spacesuit', 'slot_expand'].includes(i.code)).map((i) => i.code).join(','));

  const SPECIES = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'goat', 'monkey', 'rooster', 'dog', 'pig', 'unicorn', 'panda', 'moonfox', 'ragdoll', 'squirrel', 'turtle', 'redpanda'];
  const SUITS = ['astronaut', 'hero', 'winter', 'christmas', 'student', 'princess', 'hanfu'];
  const missing = [];
  for (const sp of SPECIES) {
    for (const suf of ['', '-3']) {           // 少年 / 成年（幼年不可穿，没有图）
      for (const su of SUITS) {
        const p = path.join(__dirname, '..', 'public/assets/pets/3d', `${sp}${suf}-${su}.png`);
        if (!fs.existsSync(p)) { missing.push(`${sp}${suf}-${su}`); continue; }
        const buf = fs.readFileSync(p);
        if (buf.length < 20000) missing.push(`${sp}${suf}-${su} 过小(${buf.length}B)`);
      }
    }
  }
  check('266 张套装立绘全部存在且非空', missing.length === 0, missing.slice(0, 8).join(','));

  // 抽 3 张验证透明通道真的有内容（抠图失败会留下大片纯底）；新增两套各抽 1 张
  const sharp = require('sharp');
  for (const f of ['rat-winter.png', 'dragon-3-astronaut.png', 'pig-hero.png', 'tiger-christmas.png', 'snake-3-student.png']) {
    const { data, info } = await sharp(path.join(__dirname, '..', 'public/assets/pets/3d', f))
      .ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    let opaque = 0;
    for (let i = 3; i < data.length; i += info.channels) if (data[i] > 12) opaque++;
    const ratio = opaque / (info.width * info.height);
    check(`${f} 主体占比合理（10%~70%）`, ratio > 0.1 && ratio < 0.7, (ratio * 100).toFixed(1) + '%');
  }

  await pool.end();
  console.log(`\n结果：PASS ${pass} / FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
