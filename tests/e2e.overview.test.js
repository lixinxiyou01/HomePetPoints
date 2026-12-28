/* 家长端「概览页重构」E2E 回归（jsdom）
 *
 * 本轮重构点：
 *   1) 概览头部标题改为家庭名称（pageTitle）
 *   2) 周/月/全部 周期分段切换；收入/支出大卡内显示「今日」积分数
 *   3) 按收支项做双环形图（收入构成 / 支出构成）
 *   4) 家庭信息（家庭名称/家庭码/孩子自主兑换）从概览挪到「设置」页
 *
 * 覆盖：无代办/有代办两种形态、孩子概况字段、周期切换、扇形图区块、设置页家庭信息
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.overview.test.js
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
  await sleep(1100);
  return { w, doc: w.document, errs };
}

(async () => {
  console.log('=== 家长端概览页重构测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const parentUser = reg.data.user || null;
  const parentFamily = reg.data.family;
  const inviteCode = reg.data.family.inviteCode;

  const hong = (await api('POST', '/members/child', {
    nickname: '小红', grade: 2, avatarKey: 'rabbit', guardianConsent: true,
  }, parentToken)).data;
  const lan = (await api('POST', '/members/child', {
    nickname: '小蓝', grade: 4, avatarKey: 'panda', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', { childId: hong.id, delta: 300, reason: '测试', idempotencyKey: 'ov_' + ts }, parentToken);
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rabbit' })).data;

  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_login = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (__fp_login && __fp_login.available && __fp_login.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_login.options[0].id }, login.token);
  }
  // 小红改名宠物，制造可辨识数据
  const mine = (await api('GET', '/pets/mine', null, login.token)).data;
  await api('PATCH', '/pets/' + mine[0].id + '/name', { name: '小雪' }, login.token);

  const rule = await api('POST', '/rules', {
    name: '数学计算全对', category: 'study', direction: 'add', score: 100, daily_limit: 0, allow_apply: true,
  }, parentToken);
  const rw = await api('POST', '/rewards', { name: '游乐场一日游', cost: 50, stock: 5, weekly_limit: 0, need_fulfil: true }, parentToken);
  check('造数据成功（规则+奖励）', rule.code === 0 && rw.code === 0, JSON.stringify(rule).slice(0, 90));

  // ---------- 1. 无代办形态 ----------
  console.log('\n[1] 无代办形态');
  let { w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/overview');
  check('收入/支出 2 个大卡', doc.querySelectorAll('.stat-grid .stat-box').length === 2, doc.querySelectorAll('.stat-grid .stat-box').length);
  check('周期分段控件存在（周/月/全部）', !!doc.getElementById('ov_seg') && doc.querySelectorAll('#ov_seg .seg-b').length === 3, doc.querySelectorAll('#ov_seg .seg-b').length);
  check('默认选中「周」', (() => { const on = doc.querySelector('#ov_seg .seg-b.on'); return on && on.dataset.r === 'week'; })(), 'default not week');
  const monthBtn = doc.querySelector('#ov_seg .seg-b[data-r="month"]');
  if (monthBtn) monthBtn.click();
  await sleep(800);
  check('切换「月」后标题显示「本月收入」', /本月收入/.test(doc.getElementById('screen').textContent), doc.getElementById('screen').textContent.slice(0, 80));
  const allBtn = doc.querySelector('#ov_seg .seg-b[data-r="all"]');
  if (allBtn) allBtn.click();
  await sleep(800);
  check('切换「全部」后标题显示「累计收入」', /累计收入/.test(doc.getElementById('screen').textContent), doc.getElementById('screen').textContent.slice(0, 80));
  const ovScreen = doc.getElementById('screen');
  check('大卡内显示「今日」积分数', /今日/.test(ovScreen.textContent), 'no today sub-line');
  check('积分统计（按收支项）区块存在', /积分统计（按收支项）/.test(ovScreen.textContent), 'no donut section');
  check('收入构成 / 支出构成双图', /收入构成/.test(ovScreen.textContent) && /支出构成/.test(ovScreen.textContent), 'missing donut title');
  check('无代办时不渲染待办格', !doc.getElementById('ov_todo'), 'todo chip rendered');
  check('无代办时不出现「暂无待办」文案', !/暂无待办/.test(ovScreen.textContent), '暂无待办 still present');
  check('不再渲染「净结余」卡片', !/净结余/.test(ovScreen.textContent) && !doc.querySelector('.ov-net'), 'net card still present');
  check('无代办时不渲染待办卡片', !/需要你处理/.test(ovScreen.textContent), 'todo card rendered');
  check('无代办时没有「去处理」死按钮', !Array.from(doc.querySelectorAll('#screen button')).some((b) => /去处理/.test(b.textContent)), 'has 去处理 btn');
  check('无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  // ---------- 2. 造代办 ----------
  console.log('\n[2] 有代办形态');
  const rd1 = await api('POST', '/redemptions', { rewardId: rw.data.id, idempotencyKey: 'r1_' + ts }, login.token);
  const rd2 = await api('POST', '/redemptions', { rewardId: rw.data.id, idempotencyKey: 'r2_' + ts }, login.token);
  const ap = await api('POST', '/applies', { ruleId: rule.data.id, idempotencyKey: 'a_' + ts }, login.token);
  check('2 笔兑换待审 + 1 笔加分待审', rd1.code === 0 && rd2.code === 0 && ap.code === 0, JSON.stringify(rd1).slice(0, 90));
  await api('POST', '/redemptions/' + rd1.data.id + '/approve', {}, parentToken);   // rd1 → 待履约发放
  ({ w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/overview'));

  // 顶部的「⚠️ N 项待处理」窄卡已按需求去掉，只保留下面这张明细卡，避免同一件事提示两遍
  check('有待办时也不再渲染顶部窄卡', !doc.getElementById('ov_todo'), 'todo chip still rendered');
  const screen = doc.getElementById('screen');
  check('待办卡片渲染', /需要你处理/.test(screen.textContent), 'no todo card');
  check('待办卡片显示 3 项', /3 项/.test(screen.textContent), 'count label missing');
  check('列出兑换待审明细', /兑换待审/.test(screen.textContent) && /游乐场一日游/.test(screen.textContent), screen.textContent.slice(0, 200));
  check('列出加分申请明细', /加分申请/.test(screen.textContent) && /数学计算全对/.test(screen.textContent), 'no apply row');
  check('列出待履约发放明细', /待履约发放/.test(screen.textContent), 'no fulfil row');
  check('有待办时才有「去处理」按钮', Array.from(screen.querySelectorAll('button')).some((b) => /去处理/.test(b.textContent)), 'no 去处理 btn');
  check('无脚本错误', errs.length === 0, errs.join(' | '));

  // ---------- 3. 孩子概况 ----------
  console.log('\n[3] 孩子概况');
  const kidRows = Array.from(doc.querySelectorAll('.kid-row'));
  check('2 个孩子行', kidRows.length === 2, kidRows.length);
  const hongRow = kidRows.find((r) => /小红/.test(r.textContent));
  const lanRow = kidRows.find((r) => /小蓝/.test(r.textContent));
  check('小红行存在', !!hongRow, kidRows.map((r) => r.textContent.slice(0, 12)).join(' | '));
  check('小蓝行存在', !!lanRow, kidRows.map((r) => r.textContent.slice(0, 12)).join(' | '));
  check('孩子行不再显示头像图标', hongRow && !hongRow.querySelector('.kid-av'), hongRow && hongRow.textContent.slice(0, 20));
  check('显示宠物名字「小雪」', hongRow && hongRow.textContent.includes('小雪'), hongRow && hongRow.textContent.slice(0, 60));
  check('显示宠物等级', hongRow && /Lv\.\d+/.test(hongRow.textContent), hongRow && hongRow.textContent.slice(0, 60));
  check('显示形态徽章', hongRow && !!hongRow.querySelector('.stage-badge'), 'no stage-badge');
  check('显示出战中徽章', hongRow && !!hongRow.querySelector('.tag-ok'), 'no active tag');
  check('徽章文案为「正在培养」', hongRow && /正在培养/.test(hongRow.textContent) && !/出战中/.test(hongRow.textContent), hongRow && hongRow.textContent.slice(0, 60));
  const hongSum = (await api('GET', '/points/summary?childId=' + hong.id, null, parentToken)).data;
  check('显示积分余额', hongRow && hongRow.textContent.includes(String(hongSum.balance)) && /积分/.test(hongRow.textContent),
    hongRow && hongRow.textContent.slice(-40) + ' | expect ' + hongSum.balance);
  check('有「记分」快捷入口', hongRow && /记分/.test(hongRow.textContent), 'no score btn');
  check('有「宠物」快捷入口', hongRow && /宠物/.test(hongRow.textContent), 'no pet btn');
  const badgeBtn = hongRow && hongRow.querySelector('[data-ov-badge]');
  check('有「徽章」快捷入口', !!badgeBtn && /徽章/.test(badgeBtn.textContent), 'no badge btn');
  check('徽章按钮绑定当前孩子 id', badgeBtn && String(badgeBtn.dataset.ovBadge) === String(hong.id), badgeBtn && badgeBtn.dataset.ovBadge);
  if (badgeBtn) {
    badgeBtn.click();
    await sleep(900);
    const mtxt = (doc.getElementById('modal') || {}).textContent || '';
    check('点徽章弹出该孩子徽章墙', /小红 的徽章|小红的徽章/.test(mtxt) && /已解锁/.test(mtxt), mtxt.slice(0, 60));
    const closeBtn = doc.querySelector('#modal [data-modal-close], #modal .btn-ghost');
    if (closeBtn) closeBtn.click();
    await sleep(300);
  }
  check('小蓝也有宠物行', lanRow && !!lanRow.querySelector('.kid-pet'), lanRow && lanRow.textContent.slice(0, 60));
  check('孩子概况标题', /孩子概况/.test(screen.textContent), 'no section title');

  // ---------- 4. 家庭信息（已融合到设置页） ----------
  console.log('\n[4] 家庭信息（设置页）');
  ({ w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/settings'));
  const setScreen = doc.getElementById('screen');
  check('设置页含「家庭信息」卡', /家庭信息/.test(setScreen.textContent) && /家庭名称/.test(setScreen.textContent) && /家庭码/.test(setScreen.textContent), 'missing family info in settings');
  check('设置页展示孩子自主兑换状态', /孩子自主兑换/.test(setScreen.textContent), 'missing redeem status');
  // 4b. 家庭名称可编辑（支持 emoji）
  const newFamName = '🌟 ' + parentFamily.name + '🏠';
  const nameInput = doc.getElementById('s_famname');
  check('家庭名称输入框存在', !!nameInput, 'no #s_famname');
  if (nameInput) {
    nameInput.value = newFamName;
    doc.getElementById('s_save').click();
    await sleep(900);
    const cur = await api('GET', '/families/current', null, parentToken);
    check('改名(含 emoji)接口落库', cur.data && cur.data.name === newFamName, cur.data && cur.data.name);
    const reInput = doc.getElementById('s_famname');
    check('保存后输入框回显新名称', reInput && reInput.value === newFamName, reInput && reInput.value);
    // 还原原名，保持用例幂等
    const restore = doc.getElementById('s_famname');
    if (restore) { restore.value = parentFamily.name; doc.getElementById('s_save').click(); await sleep(800); }
    const cur2 = await api('GET', '/families/current', null, parentToken);
    check('改名后还原为原名', cur2.data && cur2.data.name === parentFamily.name, cur2.data && cur2.data.name);
  }
  check('设置页无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
