/* 趣味性 & 粘性 10 项玩法 E2E（接口 + jsdom）
 * 覆盖：宠物气泡/点击动作、今日 6 格打卡盘、心愿单、每日翻牌、错题小怪兽、
 *       宠物每日小事件、场景装扮、成长回忆册、宠物今日心愿、家长表扬卡
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.fun-stickiness.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const mysql = require('mysql2/promise');
const conf = require('../server/config');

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
async function dbExec(sql, params) {
  const conn = await mysql.createConnection({ ...conf.db });
  const [r] = await conn.execute(sql, params || []);
  await conn.end();
  return r;
}
async function renderPage(session, hash, waitMs) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + '/' + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: session.token, user: session.user, family: session.family }));
  // 关掉今日任务提醒，避免弹窗挡住检查
  w.localStorage.setItem('hpp_quiz_nudge_' + session.user.id, String(Date.now()));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(waitMs || 1500);
  return { w, doc: w.document, errs };
}

(async () => {
  console.log('=== 趣味性 & 粘性 10 项玩法 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'F' + ts, password: 'Admin@123', familyName: 'FF' + ts });
  const pt = reg.data.token;
  const invite = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小趣味', grade: 1, avatarKey: 'rat', guardianConsent: true,
  }, pt)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 600, reason: '测试充值', idempotencyKey: 'funpay' + ts }, pt);
  const login = (await api('POST', '/auth/child-login', { inviteCode: invite, avatarKey: 'rat' })).data;
  const ct = login.token;
  const fp = (await api('GET', '/pets/first-pick', null, ct)).data;
  const picked = await api('POST', '/pets/first-pick', { petTemplateId: fp.options[0].id }, ct);
  check('准备：领养首只宠物', picked.code === 0, picked.msg);
  const petId = picked.data.petId;
  const balanceOf = async (tk) => ((await api('GET', '/points/summary', null, tk || ct)).data || {}).balance;

  // ---------- 场景装扮 ----------
  console.log('\n[1] 场景装扮');
  let sc = (await api('GET', '/fun/scenes', null, ct)).data;
  check('默认 6 个场景，当前 meadow', sc.scenes.length === 6 && sc.active === 'meadow', JSON.stringify({ n: sc.scenes.length, a: sc.active }));
  check('meadow 免费已解锁，beach 需 20 分未解锁', sc.scenes[0].unlocked && !sc.scenes.find(s => s.key === 'beach').unlocked && sc.scenes.find(s => s.key === 'beach').price === 20);
  const actBefore = await api('POST', '/fun/scenes/beach/active', null, ct);
  check('未解锁场景不能直接切换', actBefore.code !== 0, JSON.stringify(actBefore));
  const bal0 = await balanceOf();
  const unlock = await api('POST', '/fun/scenes/beach/unlock', null, ct);
  check('解锁 beach 成功且自动切换', unlock.code === 0 && unlock.data.active === 'beach', JSON.stringify(unlock.msg));
  check('解锁扣 20 分', (await balanceOf()) === bal0 - 20, `${bal0} -> ${await balanceOf()}`);
  const unlockAgain = await api('POST', '/fun/scenes/beach/unlock', null, ct);
  check('已解锁重复点不重复扣分', unlockAgain.code === 0 && (await balanceOf()) === bal0 - 20);
  const backMeadow = await api('POST', '/fun/scenes/meadow/active', null, ct);
  check('切回默认场景 meadow 免费可用', backMeadow.code === 0 && backMeadow.data.active === 'meadow', JSON.stringify(backMeadow.data && backMeadow.data.active));
  await api('POST', '/fun/scenes/beach/active', null, ct);

  // 第二个孩子（0 分）：验证余额不足 + 7 天累计宝箱
  const child2 = (await api('POST', '/members/child', {
    nickname: '小测试', grade: 1, avatarKey: 'cat', guardianConsent: true,
  }, pt)).data;
  const login2 = (await api('POST', '/auth/child-login', { inviteCode: invite, avatarKey: 'cat' })).data;
  const ct2 = login2.token;
  const poor = await api('POST', '/fun/scenes/beach/unlock', null, ct2);
  check('余额不足解锁场景被拒并提示还差多少分', poor.code !== 0 && /还差 20 分/.test(poor.msg || ''), JSON.stringify(poor.msg));

  // ---------- 每日翻牌 ----------
  console.log('\n[2] 每日翻牌小惊喜（100% 贴纸 + 套组）');
  let fl = (await api('GET', '/fun/flip', null, ct)).data;
  check('初始未翻牌，累计 0 天，再翻 7 天开宝箱', fl.flipped === false && fl.totalDays === 0 && fl.nextChestIn === 7, JSON.stringify({ f: fl.flipped, t: fl.totalDays, n: fl.nextChestIn }));
  check('贴纸册 100 张默认都没收集', fl.stickers.all.length === 100 && fl.stickers.owned.length === 0);
  check('贴纸按套组分组：11 个套组覆盖 100 张且每张都有归属套组',
    Array.isArray(fl.sets) && fl.sets.length === 11 && fl.sets.reduce((s, x) => s + x.total, 0) === 100 && fl.stickers.all.every(s => s.set),
    JSON.stringify({ sets: (fl.sets || []).length, sum: (fl.sets || []).reduce((s, x) => s + x.total, 0) }));
  check('每个套组集齐奖励在 10~50 分之间', (fl.sets || []).every(s => s.reward >= 10 && s.reward <= 50), JSON.stringify((fl.sets || []).map(s => s.reward)));
  check('初始所有套组未集齐、未领奖', (fl.sets || []).every(s => s.done === false && s.claimed === false && s.owned === 0));
  const balF0 = await balanceOf();
  const flip1 = await api('POST', '/fun/flip', null, ct);
  check('翻牌 100% 得贴纸', flip1.code === 0 && flip1.data.flipped === true && flip1.data.reward && flip1.data.reward.kind === 'sticker', JSON.stringify(flip1.data && flip1.data.reward));
  check('翻到的贴纸已收进贴纸册（0→1）', flip1.data.stickers.owned.length === 1 && flip1.data.stickers.owned[0] === flip1.data.reward.value, JSON.stringify(flip1.data.stickers.owned));
  check('累计天数 1，下个宝箱还差 6 天', flip1.data.totalDays === 1 && flip1.data.nextChestIn === 6, `${flip1.data.totalDays}/${flip1.data.nextChestIn}`);
  const balF1 = await balanceOf();
  const flipBonus1 = (flip1.data.setBonuses || []).reduce((s, b) => s + b.reward, 0);
  check('单张翻牌不得积分（余额只可能加套组奖励）', balF1 === balF0 + flipBonus1, `${balF0}->${balF1} bonus=${flipBonus1}`);
  check('翻牌响应没有保底字段了', flip1.data.pity === undefined);
  const flip2 = await api('POST', '/fun/flip', null, ct);
  check('同一天重复翻牌幂等：不重复发奖、天数不变、不重复领套组奖',
    flip2.data.reward.text === flip1.data.reward.text && flip2.data.totalDays === 1 && (await balanceOf()) === balF1 && (flip2.data.setBonuses || []).length === 0);
  // 7 天宝箱：给第二个孩子灌 6 天历史翻牌记录，第 7 次应开宝箱 +5
  const dayStr = (offset) => {
    const d = new Date(Date.now() + 8 * 3600 * 1000 - offset * 86400000);
    return d.toISOString().slice(0, 10);
  };
  for (let i = 1; i <= 6; i++) {
    await dbExec(
      "INSERT INTO daily_flip (family_id, user_id, biz_date, reward_kind, reward_value, reward_text, icon) VALUES (?, ?, ?, 'sticker', ?, '贴纸', '⭐')",
      [reg.data.family.id, child2.id, dayStr(i), i % 8]
    );
  }
  const flipChest = await api('POST', '/fun/flip', null, ct2);
  check('累计第 7 天开宝箱 +5 分', flipChest.code === 0 && flipChest.data.totalDays === 7 && flipChest.data.chest && flipChest.data.chest.value === 5,
    JSON.stringify({ t: flipChest.data && flipChest.data.totalDays, c: flipChest.data && flipChest.data.chest }));
  const chestBonus = (flipChest.data.setBonuses || []).reduce((s, b) => s + b.reward, 0);
  check('宝箱 5 分已入账（叠加翻牌贴纸）', flipChest.data.reward.kind === 'sticker' && (await balanceOf(ct2)) === 5 + chestBonus, await balanceOf(ct2));

  // ---------- 宠物每日小事件 ----------
  console.log('\n[3] 宠物每日小事件');
  const ev1 = await api('GET', '/fun/event', null, ct);
  const ev2 = await api('GET', '/fun/event', null, ct);
  check('今日事件生成成功且有标题/文本/图标', ev1.code === 0 && ev1.data.title && ev1.data.text && ev1.data.icon, JSON.stringify(ev1.data));
  check('同一天事件不变（不刷新）', ev1.data.key === ev2.data.key && ev1.data.text === ev2.data.text);
  check('事件文本里宠物名已替换（无 {pet} 占位符）', !/\{pet\}/.test(ev1.data.text), ev1.data.text);
  const evRows = await dbExec('SELECT COUNT(*) c FROM daily_event WHERE user_id = ?', [child.id]);
  check('库里每人每天只存一条事件', Number(evRows[0].c) === 1, evRows[0].c);

  // ---------- 心愿单 + 购买自动移除 ----------
  console.log('\n[4] 心愿单');
  const catalogue = (await api('GET', '/items', null, ct)).data;
  const apple = catalogue.find(i => i.code === 'apple') || catalogue.find(i => i.category === 'food');
  const addW = await api('POST', '/fun/wishlist', { kind: 'item', refId: apple.id }, ct);
  check('把道具加入心愿单', addW.code === 0 && addW.data.added === true, JSON.stringify(addW));
  const addW2 = await api('POST', '/fun/wishlist', { kind: 'item', refId: apple.id }, ct);
  check('重复加入不报错且不重复', addW2.code === 0 && addW2.data.added === false);
  let wl = (await api('GET', '/fun/wishlist', null, ct)).data;
  check('心愿单列表带名称/价格/还差多少由前端算', wl.list.length === 1 && wl.list[0].name === apple.name && wl.list[0].price === apple.price && typeof wl.balance === 'number', JSON.stringify(wl.list[0]));
  // 买下它 → 自动从心愿单消失
  const balW0 = await balanceOf();
  const buy = await api('POST', '/items/' + apple.id + '/buy', { idempotencyKey: 'wbuy' + ts, qty: 1 }, ct);
  check('购买心愿道具成功', buy.code === 0, buy.msg);
  wl = (await api('GET', '/fun/wishlist', null, ct)).data;
  check('买到后心愿单自动移除该道具', wl.list.length === 0, JSON.stringify(wl.list));
  check('余额扣除道具价格', (await balanceOf()) === balW0 - apple.price, `${balW0} -> ${await balanceOf()}`);
  // 宠物心愿单：加一只宠物 + 领养后自动移除
  const allPets = (await api('GET', '/pets/templates', null, ct)).data;
  const ownedPetIds = new Set((await api('GET', '/pets/mine', null, ct)).data.map(p => p.pet_template_id));
  const curBal = await balanceOf();
  const targetPet = allPets.find(t => !ownedPetIds.has(t.id) && t.price <= curBal);
  check('准备：找到一只买得起的宠物', !!targetPet, 'no affordable pet');
  if (targetPet) {
    await api('POST', '/fun/wishlist', { kind: 'pet', refId: targetPet.id }, ct);
    wl = (await api('GET', '/fun/wishlist', null, ct)).data;
    check('宠物可加入心愿单', wl.list.length === 1 && wl.list[0].kind === 'pet' && wl.list[0].name === targetPet.name);
    const adopt = await api('POST', '/pets/adopt', { petTemplateId: targetPet.id }, ct);
    check('领养成功', adopt.code === 0, adopt.msg);
    wl = (await api('GET', '/fun/wishlist', null, ct)).data;
    check('领养后心愿单自动移除该宠物', wl.list.length === 0, JSON.stringify(wl.list));
  }
  // 删除心愿单（孩子端手动移除）
  await api('POST', '/fun/wishlist', { kind: 'item', refId: apple.id }, ct);
  const delW = await api('DELETE', '/fun/wishlist/item/' + apple.id, null, ct);
  check('可手动从心愿单移除', delW.code === 0 && ((await api('GET', '/fun/wishlist', null, ct)).data.list.length === 0));

  // ---------- 宠物今日心愿 + 互动实现 ----------
  console.log('\n[5] 宠物今日心愿');
  const wish1 = (await api('GET', '/fun/wish?petId=' + petId, null, ct)).data;
  const wish2 = (await api('GET', '/fun/wish?petId=' + petId, null, ct)).data;
  check('生成今日心愿（道具名/类别/奖励）', wish1 && wish1.itemId && wish1.name && ['food', 'clean', 'toy'].includes(wish1.category) && wish1.reward === 2, JSON.stringify(wish1));
  check('同一天同一只宠物心愿不变', wish2.itemId === wish1.itemId && wish2.name === wish1.name);
  // 让宠物状态非满 + 塞 1 个心愿道具
  await dbExec('UPDATE user_pet SET satiety = 50, mood = 50, clean = 50, last_calc_at = NOW() WHERE id = ?', [petId]);
  await dbExec('INSERT INTO inventory (user_id, item_id, qty) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE qty = qty + 1', [child.id, wish1.itemId]);
  const act = wish1.category === 'food' ? 'feed' : wish1.category === 'clean' ? 'clean' : 'play';
  const balBeforeWish = await balanceOf();
  const inter = await api('POST', '/pets/' + petId + '/interact', { action: act, itemId: wish1.itemId }, ct);
  check('用对道具互动 → 心愿实现并奖励 +2 分', inter.code === 0 && inter.data.wishFulfilled === true && inter.data.wishReward === 2, JSON.stringify({ c: inter.code, wf: inter.data && inter.data.wishFulfilled, wr: inter.data && inter.data.wishReward }));
  check('心愿奖励 2 分已入账', (await balanceOf()) === balBeforeWish + 2, `${balBeforeWish} -> ${await balanceOf()}`);
  const wishAfter = (await api('GET', '/fun/wish?petId=' + petId, null, ct)).data;
  check('心愿标记为已实现', wishAfter.fulfilled === true);
  const inter2 = await api('POST', '/pets/' + petId + '/interact', { action: act, itemId: wish1.itemId }, ct);
  check('已实现的心愿不重复发奖', inter2.code !== 0 || !inter2.data.wishFulfilled, JSON.stringify(inter2.msg || (inter2.data && inter2.data.wishFulfilled)));

  // ---------- 错题小怪兽 + 打卡盘 + 里程碑 ----------
  console.log('\n[6] 错题小怪兽 / 今日打卡盘');
  const qkey = require('../server/services/quiz').qkeyOf('math', '3 + 4 =');
  await dbExec(
    "INSERT INTO quiz_wrong (family_id, user_id, type, qkey, prompt, answer, wrong_count, status) VALUES (?, ?, 'math', ?, '3 + 4 =', '7', 1, 'new')",
    [reg.data.family.id, child.id, qkey]
  );
  const qst = (await api('GET', '/quiz/status', null, ct)).data;
  check('待复测错题变成小怪兽（最多 6 只）', Array.isArray(qst.monsters) && qst.monsters.length === 1 && qst.monsters[0].type === 'math' && qst.monsters[0].name === '算数怪', JSON.stringify(qst.monsters));
  const started = await api('POST', '/quiz/start', { type: 'math', fresh: true }, ct);
  check('口算出题成功且复测题排在第一题', started.code === 0 && started.data.questions[0].prompt === '3 + 4 =' && started.data.retestCount === 1, JSON.stringify(started.data && started.data.questions[0]));
  // 一年级口算：解析并全部答对 → 复测题答对 → 小怪兽清空
  const answers = started.data.questions.map(q => {
    const m = String(q.prompt).match(/^(\d+)\s*([+-])\s*(\d+)/);
    if (!m) return '';
    return String(m[2] === '+' ? Number(m[1]) + Number(m[3]) : Number(m[1]) - Number(m[3]));
  });
  const balM0 = await balanceOf();
  const sub = await api('POST', '/quiz/submit', { token: started.data.token, answers }, ct);
  check('交卷全对：错题复测答对 1 题', sub.code === 0 && sub.data.correct === 10 && sub.data.fixedNow === 1, JSON.stringify({ s: sub.code, c: sub.data && sub.data.correct, f: sub.data && sub.data.fixedNow, m: sub.msg }));
  check('小怪兽全部打败 → 小勇士奖励 +2 分', sub.data.monsterCleared === true && sub.data.monsterReward === 2, JSON.stringify({ mc: sub.data && sub.data.monsterCleared, mr: sub.data && sub.data.monsterReward }));
  check('积分含答题 +5 与小怪兽 +2', (await balanceOf()) === balM0 + 7, `${balM0} -> ${await balanceOf()} (+${(await balanceOf()) - balM0})`);
  const qst2 = (await api('GET', '/quiz/status', null, ct)).data;
  check('错题清空后小怪兽列表为空', (qst2.monsters || []).length === 0);
  check('答题后打卡盘类型共 6 类、至少 1 类已点亮', qst2.types.length === 6 && qst2.types.some(t => t.today && t.today.awarded > 0));

  // ---------- 家长表扬卡 ----------
  console.log('\n[7] 家长表扬卡');
  const childTryPraise = await api('POST', '/fun/praise', { childId: child.id, message: '自己夸自己' }, ct);
  check('孩子不能发家长表扬卡（403）', childTryPraise.code === 403, childTryPraise.code);
  const sent = await api('POST', '/fun/praise', { childId: child.id, message: '你真棒，今天很自觉！', icon: '👏' }, pt);
  check('家长发出表扬卡成功', sent.code === 0 && sent.data.id, JSON.stringify(sent));
  const pend = (await api('GET', '/fun/praise/pending', null, ct)).data;
  check('孩子端能收到待展示表扬卡', pend.list.length === 1 && pend.list[0].message === '你真棒，今天很自觉！' && pend.list[0].icon === '👏' && pend.list[0].parentName, JSON.stringify(pend.list[0]));
  const ack = await api('POST', '/fun/praise/' + sent.data.id + '/ack', null, ct);
  check('确认收到后不再重复弹', ack.code === 0 && (await api('GET', '/fun/praise/pending', null, ct)).data.list.length === 0);
  const otherAck = await api('POST', '/fun/praise/' + sent.data.id + '/ack', null, ct2);
  check('别的孩子不能冒充确认（不影响结果）', otherAck.code === 0 && otherAck.data.acked === false);

  // ---------- 成长回忆册 ----------
  console.log('\n[8] 成长回忆册');
  const ms = (await api('GET', '/fun/milestones', null, ct)).data;
  const kinds = new Set((ms.list || []).map(m => m.kind));
  check('回忆册已自动记录：领养/场景/翻牌/心愿/答题/小怪兽', ['adopt', 'scene', 'flip', 'wish', 'quiz', 'monster'].every(k => kinds.has(k)), [...kinds].join(','));
  check('回忆按时间倒序，含标题/图标/时间', ms.list.length >= 6 && ms.list[0].title && ms.list[0].icon && ms.list[0].time);
  const perfect = kinds.has('perfect');
  check('口算满分已记为回忆', perfect, [...kinds].join(','));

  // ---------- 页面 DOM ----------
  console.log('\n[9] 孩子端页面 DOM');
  const uiPet = await renderPage(login, '#/c/pet', 1500);
  const pd = uiPet.doc;
  check('宠物页无脚本错误', uiPet.errs.length === 0, uiPet.errs.join(' | '));
  check('宠物场景带场景 class（已切到 beach）', /sbg-beach/.test((pd.querySelector('.pet-scene') || {}).className || ''), (pd.querySelector('.pet-scene') || {}).className);
  check('场景工具条有「场景」按钮', !!pd.getElementById('btn_scene') && /海边/.test(pd.getElementById('btn_scene').textContent || ''));
  check('宠物说话气泡存在且有台词', !!pd.getElementById('pet_say') && (pd.getElementById('pet_say').textContent || '').length > 2, pd.getElementById('pet_say') && pd.getElementById('pet_say').textContent);
  check('趣味条有翻牌/心愿/心愿单入口', !!pd.getElementById('btn_flip') && !!pd.getElementById('btn_wish'));
  check('翻牌按钮显示今日已翻', /今日翻牌/.test(pd.getElementById('btn_flip').textContent || ''));
  // 点翻牌按钮 → 打开贴纸收集册（按套组分组）
  pd.getElementById('btn_flip').click();
  await sleep(250);
  const setsBox = pd.querySelector('.flip-sets');
  check('贴纸册按套组分组显示 11 个套组', pd.querySelectorAll('.flip-set').length === 11, pd.querySelectorAll('.flip-set').length);
  check('套组显示名称、进度与集齐奖励', !!setsBox && /小小心意/.test(setsBox.textContent || '') && /\/\d+/.test((pd.querySelector('.flip-set-p') || {}).textContent || '') && /集齐得 \+\d+ 分/.test((pd.querySelector('.flip-set-rw') || {}).textContent || ''),
    setsBox && setsBox.textContent.slice(0, 120));
  check('贴纸册顶部显示收集总进度与套组数', /已集 \d+\/100 张/.test((pd.querySelector('.flip-st-h') || {}).textContent || '') && /11 个套组/.test((pd.querySelector('.flip-st-h') || {}).textContent || ''), (pd.querySelector('.flip-st-h') || {}).textContent);
  const okModalBtn = pd.querySelector('#modal-actions .btn');
  if (okModalBtn) okModalBtn.click();
  await sleep(120);
  // 点击宠物 → 动作 class + 气泡换成随机台词
  const canvas = pd.querySelector('#pet-stage .pet-canvas');
  canvas.click();
  await sleep(80);
  check('点宠物触发随机动作动画', /tap-(hop|spin|wiggle)/.test(canvas.className), canvas.className);
  check('点宠物冒随机台词', /💬/.test(pd.getElementById('pet_say').textContent || ''), pd.getElementById('pet_say').textContent);
  // 场景弹窗
  pd.getElementById('btn_scene').click();
  await sleep(200);
  check('点场景按钮弹出 6 个场景卡', pd.querySelectorAll('.scn-card').length === 6, pd.querySelectorAll('.scn-card').length);
  check('当前 beach 高亮、未解锁标价格', !!pd.querySelector('.scn-card.on[data-scene="beach"]') && /25 分/.test((pd.querySelector('.scn-card[data-scene="snow"]') || {}).textContent || ''),
    (pd.querySelector('.scn-card[data-scene="snow"]') || {}).textContent);
  uiPet.w.close();

  const uiQuiz = await renderPage(login, '#/c/quiz', 1500);
  const qd = uiQuiz.doc;
  check('答题页无脚本错误', uiQuiz.errs.length === 0, uiQuiz.errs.join(' | '));
  check('今日打卡盘 6 个格子，口算格已点亮', qd.querySelectorAll('.qzb-cell').length === 6 && !!qd.querySelector('.qzb-cell.done'), qd.querySelectorAll('.qzb-cell').length);
  check('打卡盘显示已点亮 1/6', /已点亮 1\/6|全部点亮/.test((qd.getElementById('qz_board') || {}).textContent || ''), qd.getElementById('qz_board') && qd.getElementById('qz_board').textContent);
  check('小怪兽清空后不显示怪兽条', !qd.querySelector('.monster-bar'));
  uiQuiz.w.close();

  const uiShop = await renderPage(login, '#/c/shop', 1700);
  const sd = uiShop.doc;
  check('商城页无脚本错误', uiShop.errs.length === 0, uiShop.errs.join(' | '));
  check('商城道具卡片有 ☆ 心愿按钮', sd.querySelectorAll('#item_list .wish-btn').length > 0, sd.querySelectorAll('#item_list .wish-btn').length);
  const wbtn = sd.querySelector('#item_list .wish-btn');
  wbtn.click();
  await sleep(700);
  check('点击 ☆ 加入心愿单：变 ★ 且出现还差 X 分进度', wbtn.classList.contains('on') && wbtn.textContent === '★' && /还差|够啦/.test((sd.querySelector('[data-wish-hint]') || {}).textContent || ''), wbtn.textContent + ' | ' + (sd.querySelector('[data-wish-hint]') || {}).textContent);
  const wlNow = (await api('GET', '/fun/wishlist', null, ct)).data;
  check('心愿单接口同步了刚才点的道具', wlNow.list.length === 1, wlNow.list.length);
  uiShop.w.close();

  const uiMine = await renderPage(login, '#/c/mine', 1700);
  const md = uiMine.doc;
  check('我的页无脚本错误', uiMine.errs.length === 0, uiMine.errs.join(' | '));
  check('我的页有成长回忆册卡片与回忆条目', !!md.querySelector('.mb-card') && md.querySelectorAll('.mb-item').length > 0, md.querySelectorAll('.mb-item').length);
  uiMine.w.close();

  // ---------- 家长表扬卡孩子端烟花（放最后：会消费 pending） ----------
  console.log('\n[10] 家长表扬卡孩子端烟花');
  await api('POST', '/fun/praise', { childId: child.id, message: '烟花表扬测试！', icon: '🎉' }, pt);
  const uiPraise = await renderPage(login, '#/c/pet', 3300);
  const pdoc = uiPraise.doc;
  check('孩子页弹出表扬烟花层', !!pdoc.querySelector('.prz-ov') && !!pdoc.querySelector('.prz-fw'), !!pdoc.querySelector('.prz-ov'));
  check('表扬卡显示家长留言与图标', /烟花表扬测试/.test((pdoc.querySelector('.prz-msg') || {}).textContent || '') && /🎉/.test((pdoc.querySelector('.prz-icon') || {}).textContent || ''),
    pdoc.querySelector('.prz-msg') && pdoc.querySelector('.prz-msg').textContent);
  check('表扬卡里有宠物转动立绘', !!pdoc.querySelector('#prz_pet img'), !!pdoc.querySelector('#prz_pet img'));
  const okBtn = pdoc.querySelector('.prz-ok');
  if (okBtn) okBtn.click();
  await sleep(900);
  const pendingAfter = (await api('GET', '/fun/praise/pending', null, ct)).data;
  check('点「收到啦」后确认消费，不再重复弹', pendingAfter.list.length === 0, pendingAfter.list.length);
  check('表扬页无脚本错误', uiPraise.errs.length === 0, uiPraise.errs.join(' | '));
  uiPraise.w.close();

  // ---------- 家长端概况：表扬入口 ----------
  const uiParent = await renderPage({ token: pt, user: reg.data.user, family: reg.data.family }, '#/p/overview', 1600);
  check('家长概览孩子行有「表扬」按钮', uiParent.doc.querySelectorAll('[data-ov-praise]').length >= 1, uiParent.doc.querySelectorAll('[data-ov-praise]').length);
  const pbtn = uiParent.doc.querySelector('[data-ov-praise]');
  if (pbtn) pbtn.click();
  await sleep(300);
  check('点表扬弹出编辑窗（图标+输入框+快捷语）', !!uiParent.doc.getElementById('prs_msg') && uiParent.doc.querySelectorAll('[data-prs-ic]').length === 6 && uiParent.doc.querySelectorAll('.prs-ps').length >= 3);
  check('家长端无脚本错误', uiParent.errs.length === 0, uiParent.errs.join(' | '));
  uiParent.w.close();

  console.log(`\n=== 结果：${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('测试异常', e); process.exit(1); });
