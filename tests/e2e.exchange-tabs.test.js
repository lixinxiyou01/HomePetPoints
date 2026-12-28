/* 兑换审批页：双页签 + 待审数字气泡 E2E 回归（jsdom）
 *
 * 背景：审批页原来是两张上下堆叠的卡片，类型混在一起看不出来。
 *       重构为「兑换申请 / 加分申请」两个页签，各自带待审数量气泡；
 *       左侧导航「兑换审批」也挂总待审气泡，家长在其它页面也能看到有没有新审批。
 *
 * 覆盖：
 *   1) 两个页签存在且文案正确
 *   2) 每个页签的气泡数字 = 该类型 pending 数；无待审时不显示气泡
 *   3) 点页签切换面板显隐，且两个 #rd_list / #ap_list 始终在 DOM 里
 *   4) 侧边导航「兑换审批」气泡 = 两类待审之和
 *   5) 审批后气泡数字递减；在加分页签审批不会跳回兑换页签
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.exchange-tabs.test.js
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
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));

(async () => {
  console.log('=== 兑换审批页签 + 气泡测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 1. 家长 + 孩子 + 一条可申请加分规则 + 一个需履约奖励
  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const parentUser = reg.data.user || null;
  const parentFamily = reg.data.family;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小红', grade: 2, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 300, reason: '测试充值', idempotencyKey: 'tb_' + ts }, parentToken);

  const rule = await api('POST', '/rules', {
    name: '数学计算全对', category: 'study', direction: 'add', score: 100, daily_limit: 0, allow_apply: true,
  }, parentToken);
  // 后端有防刷守卫：同一规则 5 分钟内只允许 1 笔待审申请，所以造 3 笔要用 3 条不同规则
  const rule2 = await api('POST', '/rules', {
    name: '英语朗读达标', category: 'study', direction: 'add', score: 20, daily_limit: 0, allow_apply: true,
  }, parentToken);
  const rule3 = await api('POST', '/rules', {
    name: '主动做家务', category: 'chore', direction: 'add', score: 15, daily_limit: 0, allow_apply: true,
  }, parentToken);
  const rw = await api('POST', '/rewards', { name: '测试奖励', cost: 50, stock: 5, weekly_limit: 0, need_fulfil: true }, parentToken);
  check('造数据成功（3 条规则+奖励）', rule.code === 0 && rule2.code === 0 && rule3.code === 0 && rw.code === 0, JSON.stringify(rule).slice(0, 80));

  // 2. 造 2 笔待审兑换 + 3 笔待审加分
  const rd1 = await api('POST', '/redemptions', { rewardId: rw.data.id, idempotencyKey: 'r1_' + ts }, login.token);
  const rd2 = await api('POST', '/redemptions', { rewardId: rw.data.id, idempotencyKey: 'r2_' + ts }, login.token);
  check('2 笔兑换单待审', rd1.code === 0 && rd2.code === 0, JSON.stringify(rd1).slice(0, 90));
  const apIds = [];
  for (const [i, r] of [rule, rule2, rule3].entries()) {
    const s = await api('POST', '/applies', { ruleId: r.data.id, idempotencyKey: 'a' + i + '_' + ts }, login.token);
    if (s.code === 0 && s.data) apIds.push(s.data.id);
  }
  check('3 笔加分申请待审', apIds.length === 3, apIds.length);

  // 3. 打开审批页
  console.log('\n[1] 页签结构与气泡');
  let { w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/exchange');
  const tabs = Array.from(doc.querySelectorAll('#x_tabs .x-tab'));
  check('共 2 个页签', tabs.length === 2, tabs.length);
  const rdTab = tabs.find((t) => t.dataset.tab === 'rd');
  const apTab = tabs.find((t) => t.dataset.tab === 'ap');
  check('页签文案：兑换申请 / 加分申请',
    !!rdTab && !!apTab && /兑换申请/.test(rdTab.textContent) && /加分申请/.test(apTab.textContent),
    tabs.map((t) => t.textContent.trim()).join(' | '));
  const rdBadge = rdTab && rdTab.querySelector('.x-badge');
  const apBadge = apTab && apTab.querySelector('.x-badge');
  check('兑换页签气泡 = 2', !!rdBadge && rdBadge.textContent.trim() === '2', rdBadge && rdBadge.textContent);
  check('加分页签气泡 = 3', !!apBadge && apBadge.textContent.trim() === '3', apBadge && apBadge.textContent);

  // 4. 侧边导航气泡 = 两类之和（5）
  const navItem = doc.querySelector('.nav-item[data-h="#/p/exchange"]');
  const navBadge = navItem && navItem.querySelector('.nav-badge');
  check('侧边导航气泡 = 5（2+3）', !!navBadge && navBadge.textContent.trim() === '5', navBadge && navBadge.textContent);
  const tbBadge = doc.querySelector('.tabbar .tb[data-h="#/p/exchange"] .nav-badge');
  check('移动端底栏也有气泡', !!tbBadge && tbBadge.textContent.trim() === '5', tbBadge && tbBadge.textContent);

  // 5. 页签切换
  console.log('\n[2] 页签切换');
  const paneRd = doc.getElementById('pane_rd');
  const paneAp = doc.getElementById('pane_ap');
  check('默认展示加分面板', paneAp && paneAp.classList.contains('on') && !paneRd.classList.contains('on'));
  check('两个列表面板始终在 DOM 中', !!doc.getElementById('rd_list') && !!doc.getElementById('ap_list'));
  click(w, apTab);
  await sleep(120);
  check('点加分页签后切换到加分面板', paneAp.classList.contains('on') && !paneRd.classList.contains('on'));
  check('加分面板内容可见（待审标签在）', paneAp.textContent.includes('待审'), paneAp.textContent.slice(0, 80));
  click(w, rdTab);
  await sleep(120);
  check('点兑换页签后切回兑换面板', paneRd.classList.contains('on') && !paneAp.classList.contains('on'));
  check('页面无脚本错误', errs.length === 0, errs.join(' | '));

  // 6. 在加分页签审批：不应跳回兑换页签，且气泡递减
  console.log('\n[3] 审批后气泡递减且不跳页签');
  click(w, apTab);
  await sleep(120);
  const aaBtn = doc.querySelector('#ap_list [data-aa="' + apIds[0] + '"]');
  check('加分面板里有「通过」按钮', !!aaBtn, 'no data-aa');
  click(w, aaBtn);
  await sleep(1400);
  const apBadge2 = doc.querySelector('#x_tabs .x-tab[data-tab="ap"] .x-badge');
  check('加分气泡 3 → 2', !!apBadge2 && apBadge2.textContent.trim() === '2', apBadge2 && apBadge2.textContent);
  const navBadge2 = doc.querySelector('.nav-item[data-h="#/p/exchange"] .nav-badge');
  check('导航气泡 5 → 4', !!navBadge2 && navBadge2.textContent.trim() === '4', navBadge2 && navBadge2.textContent);
  check('审批后仍停在加分页签（不跳回）',
    doc.getElementById('pane_ap').classList.contains('on') && !doc.getElementById('pane_rd').classList.contains('on'));
  w.close();

  // 7. 全部审批完 → 气泡消失
  console.log('\n[4] 无待审时气泡消失');
  await api('POST', '/redemptions/' + rd1.data.id + '/approve', {}, parentToken);
  await api('POST', '/redemptions/' + rd2.data.id + '/approve', {}, parentToken);
  for (const id of apIds.slice(1)) await api('POST', '/applies/' + id + '/approve', {}, parentToken);
  ({ w, doc } = await renderPage(parentToken, parentUser, parentFamily, '#/p/exchange'));
  check('无待审时页签不显示气泡', doc.querySelectorAll('#x_tabs .x-badge').length === 0, doc.querySelectorAll('#x_tabs .x-badge').length);
  check('无待审时导航不显示气泡', doc.querySelectorAll('.nav-item[data-h="#/p/exchange"] .nav-badge').length === 0, 'still has badge');
  check('无待审时底栏不显示气泡', doc.querySelectorAll('.tabbar .tb .nav-badge').length === 0, 'still has badge');
  w.close();

  // 8. 概览页也能刷新导航气泡
  console.log('\n[5] 概览页同步气泡');
  const rd3 = await api('POST', '/redemptions', { rewardId: rw.data.id, idempotencyKey: 'r3_' + ts }, login.token);
  check('再造 1 笔待审兑换', rd3.code === 0, JSON.stringify(rd3).slice(0, 90));
  ({ w, doc } = await renderPage(parentToken, parentUser, parentFamily, '#/p/overview'));
  const navBadge3 = doc.querySelector('.nav-item[data-h="#/p/exchange"] .nav-badge');
  check('概览页也能算出导航气泡 = 1', !!navBadge3 && navBadge3.textContent.trim() === '1', navBadge3 && navBadge3.textContent);
  check('概览页无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
