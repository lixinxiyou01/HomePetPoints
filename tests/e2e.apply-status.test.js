/* 加分申请审批状态 E2E 回归（jsdom）
 *
 *  bug 背景：家长端「兑换审批」页的加分申请区块复用了兑换域的状态标签，
 *            把 approved 显示成「待发放」——但加分申请在后端是「通过即入账」，
 *            没有二次发放环节，家长看完以为分还没发。
 *
 * 覆盖：
 *   1) 孩子提交加分申请 → 家长通过 → 页面显示「已入账」且绝不显示「待发放」
 *   2) 积分确实当场入账（余额 +score），不存在待发放的中间态
 *   3) 兑换申请的 approved 仍显示「待发放」（两种域语义不能混）
 *   4) 拒绝的申请显示「已拒绝」
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.apply-status.test.js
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
  console.log('=== 加分申请审批状态测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 1. 家长 + 孩子 + 初始 0 分（便于观察入账）
  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const parentUser = reg.data.user || null;
  const parentFamily = reg.data.family;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小红', grade: 2, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;

  // 2. 建一条可申请的加分规则（100 分）
  const rule = await api('POST', '/rules', {
    name: '数学计算全对', category: 'study', direction: 'add', score: 100, daily_limit: 0, allow_apply: true,
  }, parentToken);
  check('创建可申请加分规则成功', rule.code === 0 && rule.data && rule.data.id, JSON.stringify(rule).slice(0, 120));

  const before = (await api('GET', '/points/summary', null, login.token)).data;
  check('初始余额为 0', before.balance === 0, before.balance);

  // 3. 孩子提交申请
  const sub = await api('POST', '/applies', { ruleId: rule.data.id, idempotencyKey: 'ap_' + ts }, login.token);
  check('孩子提交加分申请成功', sub.code === 0 && sub.data && sub.data.status === 'pending', JSON.stringify(sub).slice(0, 120));
  const applyId = sub.data && sub.data.id;

  // 4. 未审批时页面应显示「待审」
  let { w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/exchange');
  const apList = doc.getElementById('ap_list');
  check('加分申请区块渲染', !!apList, !!apList);
  check('待审时显示「待审」', apList && apList.textContent.includes('待审'), apList && apList.textContent.slice(0, 80));
  check('待审时有「通过」按钮', apList && !!apList.querySelector('[data-aa="' + applyId + '"]'), 'no data-aa');
  w.close();

  // 5. 家长通过
  const ap = await api('POST', '/applies/' + applyId + '/approve', {}, parentToken);
  check('审批接口返回 approved', ap.code === 0 && ap.data && ap.data.status === 'approved', JSON.stringify(ap).slice(0, 120));

  // 6. 关键回归：通过后必须是「已入账」，不能是「待发放」
  ({ w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/exchange'));
  const apList2 = doc.getElementById('ap_list');
  const apText = apList2 ? apList2.textContent : '';
  check('通过后显示「已入账」', apText.includes('已入账'), apText.slice(0, 120));
  check('通过后绝不显示「待发放」（核心 bug 回归）', !apText.includes('待发放'), apText.slice(0, 120));
  check('通过后无「通过/拒绝」按钮', apList2 && !apList2.querySelector('[data-aa]'), 'still has data-aa');
  check('页面无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  // 7. 积分确实当场入账（没有待发放的中间态）
  const after = (await api('GET', '/points/summary', null, login.token)).data;
  check('余额 +100（当场入账）', after.balance === before.balance + 100, `${before.balance} -> ${after.balance}`);

  // 8. 兑换申请的 approved 仍必须显示「待发放」（两种域语义不能混）
  const rw = await api('POST', '/rewards', { name: '测试奖励', cost: 50, stock: 5, weekly_limit: 0, need_fulfil: true }, parentToken);
  await api('POST', '/points/adjust', { childId: child.id, delta: 100, reason: '测试充值', idempotencyKey: 'rz_' + ts }, parentToken);
  const rd = await api('POST', '/redemptions', { rewardId: rw.data.id, idempotencyKey: 'rd_' + ts }, login.token);
  check('兑换单已创建', rd.code === 0 && rd.data && rd.data.id, JSON.stringify(rd).slice(0, 120));
  await api('POST', '/redemptions/' + rd.data.id + '/approve', {}, parentToken);
  ({ w, doc } = await renderPage(parentToken, parentUser, parentFamily, '#/p/exchange'));
  const rdText = doc.getElementById('rd_list') ? doc.getElementById('rd_list').textContent : '';
  check('兑换申请通过后仍显示「待发放」', rdText.includes('待发放'), rdText.slice(0, 120));
  check('兑换申请有「已发放」按钮', doc.getElementById('rd_list') && !!doc.getElementById('rd_list').querySelector('[data-rc]'), 'no data-rc');
  w.close();

  // 9. 拒绝的申请显示「已拒绝」
  const sub2 = await api('POST', '/applies', { ruleId: rule.data.id, idempotencyKey: 'ap2_' + ts }, login.token);
  check('第二次提交申请成功', sub2.code === 0 && sub2.data && sub2.data.id, JSON.stringify(sub2).slice(0, 120));
  await api('POST', '/applies/' + sub2.data.id + '/reject', {}, parentToken);
  ({ w, doc } = await renderPage(parentToken, parentUser, parentFamily, '#/p/exchange'));
  const apText3 = doc.getElementById('ap_list') ? doc.getElementById('ap_list').textContent : '';
  check('拒绝后显示「已拒绝」', apText3.includes('已拒绝'), apText3.slice(0, 120));
  w.close();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
