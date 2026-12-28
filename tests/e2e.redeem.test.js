/* 奖励兑换 E2E 回归（jsdom）
 * 场景：家长发布奖励 + 开启孩子自主兑换 → 孩子商城出现「🎁 奖励兑换」区块 →
 *       点兑换 → 扣分 + 出现兑换单 → 「我的」页「我的兑换」显示记录（含时间与状态）
 * 回归：未开启自主兑换时按钮被后端拒绝；余额不足按钮禁用；幂等重放不重复扣分
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.redeem.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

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

async function renderPage(token, user, family, hash) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token, user, family }));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(1000);
  return { w, doc: w.document, errs };
}

(async () => {
  console.log('=== 奖励兑换测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 1. 造数据：家长 + 孩子 + 500 分
  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小红', grade: 2, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 500, reason: '测试', idempotencyKey: 'rd_' + ts }, parentToken);
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;

  // 2. 家长创建奖励（200 分，免审批额度默认内 → 自动通过）
  const rw = await api('POST', '/rewards', { name: '乐高积木', cost: 200, stock: 5, weekly_limit: 0, need_fulfil: true }, parentToken);
  check('家长创建奖励成功', rw.code === 0 && rw.data && rw.data.id, JSON.stringify(rw).slice(0, 100));

  // 3. 显式关掉自主兑换 → 后端拒绝（注册家庭默认开启，先关再验）
  const off = await api('PATCH', '/families/current', { allow_child_redeem: 0, auto_approve_cost: 0, pet_decay_enabled: 0, vacation_mode: 0 }, parentToken);
  check('家长关闭孩子自主兑换', off.code === 0, JSON.stringify(off).slice(0, 100));
  const deny = await api('POST', '/redemptions', { rewardId: rw.data.id, idempotencyKey: 'rdd_' + ts }, login.token);
  check('未开启自主兑换时提交被拒', deny.code !== 0 && /自主兑换/.test(deny.msg), deny.code + ' ' + deny.msg);

  // 4. 家长重新开启自主兑换 + 免审批额度调大到 9999（命中自动通过）
  const pf = await api('PATCH', '/families/current', { allow_child_redeem: 1, auto_approve_cost: 9999, pet_decay_enabled: 0, vacation_mode: 0 }, parentToken);
  check('家长开启孩子自主兑换', pf.code === 0, JSON.stringify(pf).slice(0, 100));

  // 5. jsdom 渲染商城页：兑换区块可见、余额不足的奖励按钮禁用
  let { w, doc, errs } = await renderPage(login.token, login.user, login.family, '/#/c/shop');
  check('商城页无 JS 错误', errs.length === 0, errs[0]);
  const rwList = doc.getElementById('rw_list');
  check('商城出现「奖励兑换」区块', !!rwList, !!rwList);
  check('区块显示奖励「乐高积木」', rwList && rwList.textContent.includes('乐高积木'), rwList && rwList.textContent.slice(0, 60));
  const btn = doc.querySelector('[data-redeem="' + rw.data.id + '"]');
  check('兑换按钮存在且可用（500 >= 200）', !!btn && !btn.disabled, btn && String(btn.disabled));

  // 6. 点兑换 → toast + 余额局部更新 + 兑换单生成
  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(600);
  check('兑换后 toast 提示', /兑换成功|已提交/.test(doc.getElementById('toast').textContent), doc.getElementById('toast').textContent);
  check('兑换成功用轻提示（纯状态反馈，不打断）', !doc.getElementById('toast').classList.contains('popup'), doc.getElementById('toast').className);
  check('余额局部更新为 300（不整页刷新）', (doc.getElementById('shop_balance') || {}).dataset
    && doc.getElementById('shop_balance').dataset.balance === '300',
    doc.getElementById('shop_balance') && doc.getElementById('shop_balance').dataset.balance);
  const list1 = (await api('GET', '/redemptions', null, login.token)).data;
  check('后端生成 1 笔兑换单', list1.length === 1 && list1[0].reward_name_snapshot === '乐高积木', JSON.stringify(list1).slice(0, 120));
  check('免审批额度内自动通过', ['approved', 'completed'].includes(list1[0].status), list1[0].status);
  const bal = (await api('GET', '/points/summary', null, login.token)).data;
  check('扣分正确（500-200=300）', bal.balance === 300, bal.balance);
  check('兑换次数统计为 1', bal.redeemCount === 1, bal.redeemCount);

  // 7. 「我的」页显示兑换记录
  ({ w, doc, errs } = await renderPage(login.token, login.user, login.family, '/#/c/mine'));
  check('我的页无 JS 错误', errs.length === 0, errs[0]);
  const mineCard = Array.from(doc.querySelectorAll('.card')).find((c) => c.textContent.includes('我的兑换'));
  check('「我的兑换」卡片存在', !!mineCard);
  check('显示兑换单「乐高积木」', mineCard && mineCard.textContent.includes('乐高积木'), mineCard && mineCard.textContent.slice(0, 80));
  check('显示消耗分「200 分」', mineCard && mineCard.textContent.includes('200 分'));
  check('显示状态标签（待发放/已完成）', mineCard && /待发放|已完成/.test(mineCard.textContent), mineCard && mineCard.textContent.slice(0, 100));
  check('不再显示「还没有兑换记录」', mineCard && !mineCard.textContent.includes('还没有兑换记录'));
  check('显示兑换时间（MM-DD HH:mm）', mineCard && /\d{2}-\d{2} \d{2}:\d{2}/.test(mineCard.textContent), mineCard && mineCard.textContent.slice(0, 120));
  check('兑换次数统计显示 1', Array.from(doc.querySelectorAll('.stat-box')).some((b) => b.textContent.includes('兑换次数') && b.textContent.trim().startsWith('1')),
    Array.from(doc.querySelectorAll('.stat-box')).map((b) => b.textContent.replace(/\s+/g, ' ').trim()).join(' | '));

  // 8. 再兑换一次（300→100），同幂等键重放不重复建单、不重复扣分
  const again = await api('POST', '/redemptions', { rewardId: rw.data.id, idempotencyKey: 'rde_' + ts }, login.token);
  check('第二笔兑换成功', again.code === 0, JSON.stringify(again).slice(0, 100));
  const replay = await api('POST', '/redemptions', { rewardId: rw.data.id, idempotencyKey: 'rde_' + ts }, login.token);
  check('同幂等键重放返回 duplicated', replay.code === 0 && replay.data && replay.data.duplicated === true,
    JSON.stringify(replay).slice(0, 120));
  const bal2 = (await api('GET', '/points/summary', null, login.token)).data;
  check('余额 300-200=100（重放未重复扣）', bal2.balance === 100, bal2.balance);
  const list2 = (await api('GET', '/redemptions', null, login.token)).data;
  check('重放不重复建兑换单（共 2 笔）', list2.length === 2, list2.length);

  // 9. 余额不足的奖励按钮禁用（重渲染商城验证 100 < 200）
  ({ w, doc } = await renderPage(login.token, login.user, login.family, '/#/c/shop'));
  const btn3 = doc.querySelector('[data-redeem="' + rw.data.id + '"]');
  check('余额不足时兑换按钮禁用', !!btn3 && btn3.disabled === true, btn3 && String(btn3.disabled));

  console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
