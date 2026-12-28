/* 每日登录盲盒 E2E（接口 + jsdom）
 * 覆盖：每天第一次进入弹盲盒、点击开启后随机获得商城道具、
 *       价格越高权重越低、同一天只发一次、背包入库、其他孩子独立、页面开启动画与结果
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.daily-box.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const conf = require('../server/config');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const ZODIAC = fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');
const fun = require('../server/services/fun');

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
async function renderPage(session, hash, waitMs) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + '/' + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: session.token, user: session.user, family: session.family }));
  // 关掉今日任务提醒，避免干扰盲盒弹层检查
  w.localStorage.setItem('hpp_quiz_nudge_' + session.user.id, String(Date.now()));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(waitMs || 1600);
  return { w, doc: w.document, errs };
}

(async () => {
  console.log('=== 每日登录盲盒 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'B' + ts, password: 'Admin@123', familyName: 'BB' + ts });
  const pt = reg.data.token;
  const invite = reg.data.family.inviteCode;
  const mkChild = async (nick, avatar) => {
    const ch = (await api('POST', '/members/child', { nickname: nick, grade: 2, avatarKey: avatar, guardianConsent: true }, pt)).data;
    const login = (await api('POST', '/auth/child-login', { inviteCode: invite, avatarKey: avatar })).data;
    return { ch, login };
  };
  const { ch: c1, login: l1 } = await mkChild('小盲盒', 'rat');
  const ct = l1.token;
  const shopItems = (await api('GET', '/items', null, ct)).data;
  const invQty = async (itemId, tk) => {
    const inv = (await api('GET', '/items/inventory', null, tk || ct)).data;
    const row = (inv || []).find((i) => Number(i.item_id) === Number(itemId));
    return row ? Number(row.qty) : 0;
  };

  // ---------- 权重：价格越高几率越低 ----------
  console.log('\n[1] 概率权重');
  const prices = [2, 4, 8, 10, 20, 50, 100];
  const ws = prices.map((p) => fun.boxWeight(p));
  check('权重随价格升高严格不增（2>4>8>10>20>50>100）', ws.every((w, i) => i === 0 || ws[i - 1] >= w) && ws[0] > ws[2] && ws[2] > ws[4], ws.join(','));
  check('最贵道具权重最低也有 1（仍有机会）', ws[ws.length - 1] >= 1, ws[ws.length - 1]);
  let seed = 20261228;
  const rng = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const fake = [
    { id: 1, name: '便宜', price: 2 }, { id: 2, name: '中等', price: 10 },
    { id: 3, name: '很贵', price: 50 }, { id: 4, name: '超贵', price: 100 },
  ];
  const cnt = { 1: 0, 2: 0, 3: 0, 4: 0 };
  for (let i = 0; i < 3000; i++) cnt[fun.pickBoxReward(fake, rng).id]++;
  check('3000 次抽样便宜道具明显最多', cnt[1] > 2000, JSON.stringify(cnt));
  check('贵道具（50/100 分）极少抽到', cnt[3] + cnt[4] < 300, JSON.stringify(cnt));
  check('空商城返回 null 不报错', fun.pickBoxReward([]) === null && fun.pickBoxReward(null) === null);

  // ---------- 接口：每日一次 ----------
  console.log('\n[2] 每日一次领取');
  const parentTry = await api('GET', '/fun/box', null, pt);
  check('家长端不能领孩子盲盒（403）', parentTry.code === 403, parentTry.code);
  let b0 = (await api('GET', '/fun/box', null, ct)).data;
  check('初始未拆：opened=false、reward=null、累计 0 天', b0.opened === false && b0.reward === null && b0.totalDays === 0, JSON.stringify(b0));
  const open1 = await api('POST', '/fun/box/open', null, ct);
  check('拆盲盒成功，拿到商城道具', open1.code === 0 && open1.data.opened === true && open1.data.reward && open1.data.reward.itemId > 0 && open1.data.reward.name, JSON.stringify(open1));
  const reward = open1.data.reward;
  const matched = shopItems.find((i) => Number(i.id) === Number(reward.itemId));
  check('奖励是商城里上架的道具且信息一致', !!matched && matched.name === reward.name && Number(matched.price) === Number(reward.price), JSON.stringify(reward));
  check('累计拆盒天数 1', open1.data.totalDays === 1, open1.data.totalDays);
  const q1 = await invQty(reward.itemId);
  check('道具已放进背包（库存 +1）', q1 === 1, q1);
  const open2 = await api('POST', '/fun/box/open', null, ct);
  check('同一天重复拆幂等：奖品相同、提示已拆过', open2.code === 0 && open2.data.reward.itemId === reward.itemId && open2.data.totalDays === 1 && /已经拆过/.test(open2.msg || ''), JSON.stringify(open2.msg));
  check('重复拆不重复发道具', (await invQty(reward.itemId)) === 1, await invQty(reward.itemId));
  const b1 = (await api('GET', '/fun/box', null, ct)).data;
  check('GET 显示今日已拆并返回同一奖品', b1.opened === true && b1.reward.itemId === reward.itemId && b1.totalDays === 1);
  const ms = (await api('GET', '/fun/milestones', null, ct)).data;
  check('成长回忆册记下「第一次拆开每日盲盒」', (ms.list || []).some((m) => m.kind === 'box'), (ms.list || []).map((m) => m.kind).join(','));

  // ---------- 同家庭其他孩子独立 ----------
  console.log('\n[3] 每个孩子各自一次');
  const { ch: c2, login: l2 } = await mkChild('小第二', 'cat');
  const ct2 = l2.token;
  const b2 = (await api('GET', '/fun/box', null, ct2)).data;
  check('另一个孩子今天还没拆过盲盒', b2.opened === false, JSON.stringify(b2));
  const openC2 = await api('POST', '/fun/box/open', null, ct2);
  check('另一个孩子也能拆自己的盲盒', openC2.code === 0 && openC2.data.opened === true && openC2.data.reward.itemId > 0, JSON.stringify(openC2));
  check('第一孩子的已拆状态不受影响', (await api('GET', '/fun/box', null, ct)).data.opened === true && (await api('GET', '/fun/box', null, ct)).data.reward.itemId === reward.itemId);

  // ---------- 页面：首次进入弹出盲盒 + 开启动画 + 结果 ----------
  console.log('\n[4] 孩子端弹层与开启动画');
  const { ch: c3, login: l3 } = await mkChild('小弹层', 'rabbit');
  const ui1 = await renderPage(l3, '#/c/pet', 1600);
  const d1 = ui1.doc;
  check('首次进入自动弹出每日盲盒', !!d1.querySelector('.box-ov') && !!d1.querySelector('#box_gift'), !!d1.querySelector('.box-ov'));
  check('盲盒弹层初始未开：结果与按钮隐藏', !!d1.querySelector('#box_result') && d1.querySelector('#box_result').hidden === true && d1.querySelector('#box_ok').hidden === true);
  check('打开前无脚本错误', ui1.errs.length === 0, ui1.errs.join(' | '));
  d1.querySelector('#box_gift').click();
  await sleep(1800);
  check('点击盲盒后播放开启态（opened）并展示结果', d1.querySelector('.box-ov').classList.contains('opened') && d1.querySelector('#box_result').hidden === false, d1.querySelector('.box-ov').className);
  const winName = (d1.querySelector('.box-win-name') || {}).textContent || '';
  const winText = (d1.querySelector('#box_result') || {}).textContent || '';
  check('结果显示道具名称/品级/价值', winName.length > 0 && /价值 \d+ 分/.test(winText), winText);
  check('拆开后撒花 + 出现「收下啦」按钮', d1.querySelectorAll('.box-fw').length > 0 && d1.querySelector('#box_ok').hidden === false, d1.querySelectorAll('.box-fw').length);
  const afterApi = (await api('GET', '/fun/box', null, l3.token)).data;
  check('页面结果与接口奖品一致', afterApi.opened === true && afterApi.reward.name === winName, `${winName} vs ${JSON.stringify(afterApi.reward && afterApi.reward.name)}`);
  d1.querySelector('#box_ok').click();
  await sleep(900);
  check('点「收下啦」关闭弹层', !d1.querySelector('.box-ov'));
  check('关闭后无脚本错误', ui1.errs.length === 0, ui1.errs.join(' | '));
  ui1.w.close();

  const ui2 = await renderPage(l3, '#/c/pet', 1600);
  check('同一天再次进入不再弹（已拆过）', !ui2.doc.querySelector('.box-ov'), !!ui2.doc.querySelector('.box-ov'));
  check('再次进入无脚本错误', ui2.errs.length === 0, ui2.errs.join(' | '));
  ui2.w.close();

  console.log(`\n=== 结果：${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('测试异常', e); process.exit(1); });
