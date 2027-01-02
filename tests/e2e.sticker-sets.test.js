/* 每日翻牌 100% 贴纸 + 贴纸套组集齐奖励 E2E（接口 + 服务 + jsdom）
 * 覆盖：套组定义完整性（100 张全覆盖、每套奖励 10~50）、翻牌必得贴纸、
 *       套组进度/领取状态、集齐发奖幂等、全部集齐一次补齐、贴纸册按套组分组、揭晓弹窗奖励提示
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.sticker-sets.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const conf = require('../server/config');
const fun = require('../server/services/fun');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const ZODIAC = fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
async function dbAll(sql, params) {
  const conn = await mysql.createConnection({ ...conf.db });
  const [r] = await conn.execute(sql, params || []);
  await conn.end();
  return r;
}
const dayStr = (offset) => {
  const d = new Date(Date.now() + 8 * 3600 * 1000 - offset * 86400000);
  return d.toISOString().slice(0, 10);
};
// 给某个孩子灌历史翻牌记录（每人每天一条，offset 从 1 开始保证是过去日期且不与今天冲突）
async function seedFlips(familyId, userId, idxs) {
  const conn = await mysql.createConnection({ ...conf.db });
  const rows = idxs.map((idx, i) => {
    const s = fun.STICKERS[idx];
    return [familyId, userId, dayStr(i + 1), 'sticker', idx, `贴纸「${s.name}」`, s.icon];
  });
  if (rows.length) {
    await conn.query('INSERT INTO daily_flip (family_id, user_id, biz_date, reward_kind, reward_value, reward_text, icon) VALUES ?', [rows]);
  }
  await conn.end();
}
async function renderPage(session, hash, waitMs) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + '/' + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: session.token, user: session.user, family: session.family }));
  w.localStorage.setItem('hpp_quiz_nudge_' + session.user.id, String(Date.now()));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(waitMs || 1600);
  return { w, doc: w.document, errs };
}

(async () => {
  console.log('=== 每日翻牌 100% 贴纸 + 贴纸套组 ===');

  // ---------- 1. 套组定义 ----------
  console.log('\n[1] 贴纸套组定义');
  const sets = fun.STICKER_SETS;
  const allKeys = fun.STICKERS.map((s) => s.key);
  const inSets = sets.flatMap((s) => s.stickers);
  check('100 张贴纸、11 个套组', fun.STICKERS.length === 100 && sets.length === 11, `${fun.STICKERS.length}/${sets.length}`);
  check('每张贴纸恰好归属一个套组，无遗漏无重复',
    inSets.length === 100 && new Set(inSets).size === 100 && allKeys.every((k) => inSets.includes(k)) &&
    fun.STICKERS.every((s) => !!s.set),
    `inSets=${inSets.length} uniq=${new Set(inSets).size}`);
  check('每张贴纸的 set 字段与所属套组一致',
    sets.every((st) => st.stickers.every((k) => fun.STICKERS.find((s) => s.key === k).set === st.key)));
  check('每套奖励都在 10~50 分之间', sets.every((st) => st.reward >= 10 && st.reward <= 50), sets.map((s) => s.reward).join(','));
  check('套组至少 5 张、最多 12 张', sets.every((st) => st.stickers.length >= 5 && st.stickers.length <= 12), sets.map((s) => s.stickers.length).join(','));
  check('套组奖励随套组张数大致递增（最大套组奖励最高）',
    sets.reduce((a, b) => (b.reward > a.reward ? b : a)).stickers.length === Math.max(...sets.map((s) => s.stickers.length)));
  const totalReward = sets.reduce((s, st) => s + st.reward, 0);

  // 抽奖函数：100% 贴纸、未收集优先
  let kinds = new Set();
  let hitOwned = false;
  let pickRange = new Set();
  for (let i = 0; i < 300; i++) {
    const r = fun.pickFlipReward({ ownedStickerIdx: [] });
    kinds.add(r.kind);
    pickRange.add(r.value);
    if (r.duplicate) hitOwned = true;
  }
  check('pickFlipReward 永远返回贴纸', kinds.size === 1 && kinds.has('sticker'), [...kinds].join(','));
  check('空册子抽奖覆盖到多种贴纸且不标重复', pickRange.size > 30 && !hitOwned, pickRange.size);
  hitOwned = false;
  for (let i = 0; i < 300; i++) {
    const r = fun.pickFlipReward({ ownedStickerIdx: fun.STICKERS.map((_, k) => k).filter((k) => k < 60) });
    if (r.value < 60 || r.duplicate) hitOwned = true;
  }
  check('还有没收集的贴纸时只抽未收集的', !hitOwned);
  const dupOnce = fun.pickFlipReward({ ownedStickerIdx: fun.STICKERS.map((_, k) => k) });
  check('100 张全齐后仍出贴纸并标注「重复」', dupOnce.kind === 'sticker' && dupOnce.duplicate === true && /（重复）/.test(dupOnce.text), JSON.stringify(dupOnce));

  // ---------- 账号准备 ----------
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'S' + ts, password: 'Admin@123', familyName: 'SS' + ts });
  const pt = reg.data.token;
  const familyId = reg.data.family.id;
  const invite = reg.data.family.inviteCode;
  const mkChild = async (nick, avatar) => {
    const ch = (await api('POST', '/members/child', { nickname: nick, grade: 2, avatarKey: avatar, guardianConsent: true }, pt)).data;
    const login = (await api('POST', '/auth/child-login', { inviteCode: invite, avatarKey: avatar })).data;
    // 领养首只宠物（宠物页才有趣味条/翻牌入口）
    const fp = (await api('GET', '/pets/first-pick', null, login.token)).data;
    await api('POST', '/pets/first-pick', { petTemplateId: fp.options[0].id }, login.token);
    return { ch, login };
  };
  const { ch: c1, login: l1 } = await mkChild('小贴纸一', 'rat');
  const { ch: c2, login: l2 } = await mkChild('小贴纸二', 'cat');
  const { ch: c3, login: l3 } = await mkChild('小贴纸三', 'dog');
  const balanceOf = async (tk) => ((await api('GET', '/points/summary', null, tk)).data || {}).balance;

  // ---------- 2. 翻牌 100% 贴纸 ----------
  console.log('\n[2] 翻牌 100% 得贴纸');
  const bal1 = await balanceOf(l1.token);
  const f0 = (await api('GET', '/fun/flip', null, l1.token)).data;
  check('初始 11 套都未集齐、未领奖', f0.sets.length === 11 && f0.sets.every((s) => !s.done && !s.claimed && s.owned === 0));
  check('贴纸册列表每张带 set 与 owned 字段', f0.stickers.all.length === 100 && f0.stickers.all.every((s) => s.set && s.owned === false));
  const r1 = await api('POST', '/fun/flip', null, l1.token);
  check('翻牌结果固定为贴纸', r1.code === 0 && r1.data.reward.kind === 'sticker' && /^贴纸「/.test(r1.data.reward.text), JSON.stringify(r1.data && r1.data.reward));
  const gotIdx = r1.data.reward.value;
  const gotSticker = fun.STICKERS[gotIdx];
  const gotSet = sets.find((s) => s.stickers.includes(gotSticker.key));
  check('翻到的贴纸记入收集册，所属套组进度 +1',
    r1.data.stickers.owned.includes(gotIdx) && r1.data.sets.find((s) => s.key === gotSet.key).owned === 1,
    JSON.stringify(r1.data.sets.find((s) => s.key === gotSet.key)));
  check('单张翻牌不加积分', (await balanceOf(l1.token)) === bal1 && (r1.data.setBonuses || []).length === 0);
  const r1b = await api('POST', '/fun/flip', null, l1.token);
  check('同一天重复翻牌幂等（同一张、天数不变、不再发奖）',
    r1b.data.reward.value === gotIdx && r1b.data.totalDays === 1 && (await balanceOf(l1.token)) === bal1);

  // ---------- 3. 集齐一个套组 → 领奖励一次 ----------
  console.log('\n[3] 集齐套组发奖励（幂等）');
  const love = sets.find((s) => s.key === 'love');   // 小小心意 5 张 reward 10
  await seedFlips(familyId, c2.id, love.idx);         // 历史记录里把这 5 张集齐（还没领奖）
  const bal2a = await balanceOf(l2.token);
  const r2 = await api('POST', '/fun/flip', null, l2.token);
  check('翻牌拿到的是还没收集的贴纸（不在已集齐套组里）', r2.data.reward.kind === 'sticker' && !love.idx.includes(r2.data.reward.value));
  check('集齐套组触发奖励：setBonuses 含小小心意 +10', (r2.data.setBonuses || []).length === 1 && r2.data.setBonuses[0].key === 'love' && r2.data.setBonuses[0].reward === 10,
    JSON.stringify(r2.data.setBonuses));
  check('奖励积分已入账（余额只加套组奖励；第 6 天不开宝箱）', (await balanceOf(l2.token)) === bal2a + 10, `${bal2a}->${await balanceOf(l2.token)}`);
  const loveState = r2.data.sets.find((s) => s.key === 'love');
  check('该套组标记 done + claimed，进度 5/5', loveState.done === true && loveState.claimed === true && loveState.owned === 5 && loveState.total === 5, JSON.stringify(loveState));
  check('其他套组仍未集齐、未领奖', r2.data.sets.filter((s) => s.key !== 'love').every((s) => !s.done && !s.claimed));
  const txRows = await dbAll("SELECT delta, type, biz_type, idempotency_key, remark FROM point_transaction WHERE user_id = ? AND biz_type = 'sticker_set'", [c2.id]);
  check('积分流水有 1 条 sticker_set 记录（+10，幂等键带套组 key）',
    txRows.length === 1 && Number(txRows[0].delta) === 10 && txRows[0].idempotency_key === `stickerset:${c2.id}:love`,
    JSON.stringify(txRows));
  const msRows = await dbAll("SELECT title, detail, icon FROM user_milestone WHERE user_id = ? AND kind = 'stickerset'", [c2.id]);
  check('成长回忆册记下「集齐小小心意贴纸套组」', msRows.length === 1 && /小小心意/.test(msRows[0].title) && /\+10/.test(msRows[0].detail), JSON.stringify(msRows));
  const r2b = await api('POST', '/fun/flip', null, l2.token);
  check('同一天再 POST 不重复领奖', (r2b.data.setBonuses || []).length === 0 && (await balanceOf(l2.token)) === bal2a + 10);
  const f2 = (await api('GET', '/fun/flip', null, l2.token)).data;
  check('GET /fun/flip 状态一致：love claimed=true，共收集 6 张', f2.sets.find((s) => s.key === 'love').claimed === true && f2.stickers.owned.length === 6, f2.stickers.owned.length);

  // ---------- 4. 贴纸册按套组分组（DOM） ----------
  console.log('\n[4] 贴纸收集册按套组分组（DOM）');
  const ui2 = await renderPage(l2, '#/c/pet', 1600);
  const d2 = ui2.doc;
  check('宠物页无脚本错误', ui2.errs.length === 0, ui2.errs.join(' | '));
  const flipBtn2 = d2.getElementById('btn_flip');
  check('翻牌按钮显示今日已翻的贴纸', !!flipBtn2 && /今日翻牌：贴纸「/.test(flipBtn2.textContent || ''), flipBtn2 && flipBtn2.textContent);
  flipBtn2.click();
  await sleep(300);
  check('点开贴纸册按套组分组：11 组', d2.querySelectorAll('.flip-set').length === 11, d2.querySelectorAll('.flip-set').length);
  check('贴纸册顶部显示已集张数与套组统计', /已集 6\/100 张/.test((d2.querySelector('.flip-st-h') || {}).textContent || '') && /11 个套组 · 已集齐 1 套 · 已领奖 1 套/.test((d2.querySelector('.flip-st-h') || {}).textContent || ''),
    (d2.querySelector('.flip-st-h') || {}).textContent);
  const loveEl = d2.querySelector('.flip-set[data-set="love"]');
  check('已领奖套组高亮并标「已集齐 · 已领 +10 分」',
    !!loveEl && loveEl.classList.contains('claimed') && /已集齐 · 已领 \+10 分/.test(loveEl.textContent || ''), loveEl && loveEl.textContent.slice(0, 80));
  check('该套组 5 张贴纸全部点亮、进度 5/5',
    loveEl.querySelectorAll('.flip-st').length === 5 && loveEl.querySelectorAll('.flip-st.on').length === 5 && /5\/5/.test(loveEl.querySelector('.flip-set-p').textContent || ''));
  const petsEl = d2.querySelector('.flip-set[data-set="pets"]');
  const petsOwned = f2.sets.find((s) => s.key === 'pets').owned;
  check('未集齐套组显示「集齐得 +25 分」与实时进度（萌宠朋友 10 张）',
    !!petsEl && !petsEl.classList.contains('claimed') && /集齐得 \+25 分/.test(petsEl.querySelector('.flip-set-rw').textContent || '') &&
    petsEl.querySelectorAll('.flip-st').length === 10 && petsEl.querySelector('.flip-set-p').textContent === `${petsOwned}/10` &&
    petsEl.querySelectorAll('.flip-st.on').length === petsOwned,
    petsEl && petsEl.textContent.slice(0, 100));
  const fruitEl = d2.querySelector('.flip-set[data-set="fruit"]');
  check('12 张的缤纷水果套组奖励 +50 分、12 个格子', !!fruitEl && fruitEl.querySelectorAll('.flip-st').length === 12 && /\+50 分/.test(fruitEl.querySelector('.flip-set-rw').textContent || ''));
  ui2.w.close();

  // ---------- 5. 全部集齐：翻牌揭晓弹窗逐套发奖 ----------
  console.log('\n[5] 全部集齐：揭晓弹窗显示套组奖励');
  const keyIdx = fun.STICKERS.findIndex((s) => s.key === 'key');   // 小小心意里缺的「小钥匙」
  const ninetyNine = fun.STICKERS.map((_, i) => i).filter((i) => i !== keyIdx);
  await seedFlips(familyId, c3.id, ninetyNine);
  const ui3 = await renderPage(l3, '#/c/pet', 1700);
  const d3 = ui3.doc;
  check('宠物页无脚本错误（全收集前）', ui3.errs.length === 0, ui3.errs.join(' | '));
  const flipBtn3 = d3.getElementById('btn_flip');
  flipBtn3.click();                 // 触发真 POST /fun/flip → 3D 揭晓弹窗
  await sleep(1100);
  check('揭晓弹窗亮出最后一张贴纸「小钥匙」', (d3.getElementById('flipFrontName') || {}).textContent === '小钥匙', (d3.getElementById('flipFrontName') || {}).textContent);
  check('揭晓弹窗显示翻牌结果文案含「小钥匙」', /贴纸「小钥匙」/.test((d3.getElementById('flipRewardText') || {}).textContent || ''), (d3.getElementById('flipRewardText') || {}).textContent);
  const bonusEl = d3.getElementById('flipSetBonus');
  check('揭晓弹窗出现套组集齐奖励区（一次集齐 11 套压成一行汇总）',
    !!bonusEl && bonusEl.hidden === false && /集齐 11 个贴纸套组/.test((bonusEl.textContent || '')),
    bonusEl && bonusEl.textContent);
  check('汇总行带奖励金额合计 +' + totalReward + ' 分', new RegExp('\\+' + totalReward + ' 分').test((bonusEl || {}).textContent || ''), (bonusEl || {}).textContent);
  ui3.w.close();
  const bal3 = await balanceOf(l3.token);
  // 宠物页首次加载会生成今日小事件，可能随机带 +1 分（小宝藏），不算在套组奖励里
  const evRows = await dbAll('SELECT reward_kind, reward_value FROM daily_event WHERE user_id = ?', [c3.id]);
  const eventBonus = evRows.filter((e) => e.reward_kind === 'points').reduce((s, e) => s + Number(e.reward_value || 0), 0);
  check('11 个套组奖励全部入账（合计 ' + totalReward + ' 分 + 小事件 ' + eventBonus + ' 分，第 100 天不开宝箱）', bal3 === totalReward + eventBonus, `${bal3}/${totalReward}+${eventBonus}`);
  const tx3 = await dbAll("SELECT idempotency_key, delta FROM point_transaction WHERE user_id = ? AND biz_type = 'sticker_set'", [c3.id]);
  check('每个套组各一条 sticker_set 流水（11 条、金额合计一致）',
    tx3.length === 11 && tx3.reduce((s, r) => s + Number(r.delta), 0) === totalReward, tx3.length);
  const f3 = (await api('GET', '/fun/flip', null, l3.token)).data;
  check('全部贴纸已收集（100/100），11 套全部 done+claimed',
    f3.stickers.owned.length === 100 && f3.sets.every((s) => s.done && s.claimed), `${f3.stickers.owned.length}`);
  const r3b = await api('POST', '/fun/flip', null, l3.token);
  check('全部领完后重复 POST 不再发奖', (r3b.data.setBonuses || []).length === 0 && (await balanceOf(l3.token)) === bal3);

  console.log(`\n=== 结果：${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('测试异常', e); process.exit(1); });
