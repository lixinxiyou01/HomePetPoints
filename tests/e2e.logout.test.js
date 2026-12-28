/* 前端退出登录 E2E 回归（jsdom，真实执行页面脚本并模拟点击）
 *
 * 前置：后端已启动（默认 http://localhost:3200）
 * 运行：NODE_PATH=<含 jsdom 的 node_modules> node tests/e2e.logout.test.js
 * 覆盖：家长端设置页退出、孩子端「我的」退出、接口失败仍可退出、连点只弹一次、
 *       退出不新增可回退历史、预览页「返回应用 / 退出登录」
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const H = { 'Content-Type': 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name, extra === undefined ? '' : '-> ' + extra); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + extra); }
}

async function newSession() {
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  let r = await fetch(BASE + '/api/auth/register', { method: 'POST', headers: H, body: JSON.stringify({ nickname: 'E' + ts, password: 'Admin@123', familyName: 'E' + ts }) });
  const parent = (await r.json()).data;
  return { parent };
}

async function newChildSession(parent) {
  await fetch(BASE + '/api/members/child', {
    method: 'POST', headers: { ...H, Authorization: 'Bearer ' + parent.token },
    body: JSON.stringify({ nickname: '豆豆', grade: 3, avatarKey: 'bear', guardianConsent: true }),
  });
  const r = await fetch(BASE + '/api/auth/child-login', { method: 'POST', headers: H, body: JSON.stringify({ inviteCode: parent.family.inviteCode, avatarKey: 'bear' }) });
  return (await r.json()).data;
}

// 用 jsdom 打开 SPA，注入会话，返回 window
async function openApp(session, fetchPatch) {
  const dom = new JSDOM(fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8'), { url: BASE + '/', runScripts: 'outside-only', pretendToBeVisual: true });
  const w = dom.window;
  const errs = [];
  w.addEventListener('error', (e) => errs.push(e.message));
  w.fetch = (u, o) => (fetchPatch && fetchPatch(u, o)) || fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify(session));
  w.eval(fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8'));
  w.eval(fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8'));
  await sleep(850);
  return { w, errs, doc: w.document };
}

// 点击退出 → 点「确定」
async function clickLogoutAndConfirm(doc) {
  const btn = doc.querySelector('[data-logout]');
  if (!btn) return false;
  btn.click();
  await sleep(140);
  const acts = doc.querySelectorAll('#modal-actions button');
  if (acts.length < 2) return false;
  acts[1].click();
  await sleep(450);
  return true;
}

(async () => {
  console.log('== 1. 家长端：设置页退出 ==');
  const { parent } = await newSession();
  let { w, errs, doc } = await openApp({ token: parent.token, user: parent.user, family: parent.family });
  w.location.hash = '#/p/settings';
  await sleep(750);
  check('设置页渲染出退出按钮', !!doc.querySelector('[data-logout]'));
  await clickLogoutAndConfirm(doc);
  check('localStorage 已清空', w.localStorage.getItem('hpp_store') === null);
  check('回到登录页', w.location.hash === '#/login' && !!doc.querySelector('.auth-wrap'));
  check('无脚本错误', errs.length === 0, errs.join(';'));

  console.log('== 2. 孩子端：我的页退出 ==');
  const child = await newChildSession(parent);
  ({ w, errs, doc } = await openApp({ token: child.token, user: child.user, family: child.family }));
  w.location.hash = '#/c/mine';
  await sleep(750);
  check('大屏侧边导航已渲染（4 项）', doc.querySelectorAll('.sidebar .nav-item[data-h]').length >= 4, doc.querySelectorAll('.sidebar .nav-item[data-h]').length + ' 项');
  check('侧边栏含退出入口', !!doc.querySelector('#clogout'));
  check('我的页渲染出退出按钮', !!doc.querySelector('[data-logout]'));
  check('底部 Tab 也保留', doc.querySelectorAll('.tabbar .tb[data-h]').length === 5);
  await clickLogoutAndConfirm(doc);
  check('localStorage 已清空', w.localStorage.getItem('hpp_store') === null);
  check('回到登录页', w.location.hash === '#/login' && !!doc.querySelector('.auth-wrap'));
  check('无脚本错误', errs.length === 0, errs.join(';'));

  console.log('== 3. 边界：数据接口失败时仍能退出 + 连点防抖 + 历史 ==');
  const child2 = await newChildSession(parent);
  const failing = (u) => (String(u).includes('/points/summary')
    ? Promise.resolve({ status: 500, json: () => Promise.resolve({ code: 500, msg: '模拟接口失败' }) })
    : null);
  ({ w, errs, doc } = await openApp({ token: child2.token, user: child2.user, family: child2.family }, failing));
  w.location.hash = '#/c/mine';
  await sleep(750);
  check('接口失败时退出按钮仍存在', !!doc.querySelector('[data-logout]'));
  const histBefore = w.history.length;
  const btn = doc.querySelector('[data-logout]');
  btn.click(); btn.click();
  await sleep(150);
  const acts = doc.querySelectorAll('#modal-actions button');
  check('连点两次弹窗仍只一套按钮', acts.length === 2, 'buttons=' + acts.length);
  acts[1].click();
  await sleep(450);
  check('退出成功', w.localStorage.getItem('hpp_store') === null && w.location.hash === '#/login');
  check('未新增可回退历史', w.history.length === histBefore, histBefore + ' -> ' + w.history.length);
  check('无脚本错误', errs.length === 0, errs.join(';'));

  console.log('== 4. 预览页：返回应用 + 退出登录 ==');
  const vc = new VirtualConsole();
  const vErrs = [];
  let called = null;
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) vErrs.push(e.message); });
  const pv = await JSDOM.fromURL(BASE + '/pets-preview.html', {
    resources: 'usable', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      win.fetch = (u, o) => { called = { url: String(u) }; return Promise.resolve({ json: () => Promise.resolve({ code: 0 }) }); };
    },
  });
  await sleep(900);
  const pd = pv.window.document;
  // 数量跟物种表走（预览页按 Zodiac.species 渲染），以后加宠物不用再改这里
  const spCount = pv.window.Zodiac ? pv.window.Zodiac.species.length : 16;
  check('全部宠物卡片渲染', pd.querySelectorAll('.pcard').length === spCount, pd.querySelectorAll('.pcard').length + '/' + spCount);
  check('有「返回应用」入口', !!pd.querySelector('.pv-bar a[href="/"]'));
  check('有「退出登录」按钮', !!pd.getElementById('pv_logout'));
  pv.window.localStorage.setItem('hpp_store', JSON.stringify({ token: 'fake-token' }));
  pd.getElementById('pv_logout').click();
  await sleep(250);
  check('退出后本地会话已清', pv.window.localStorage.getItem('hpp_store') === null);
  check('已通知后端 logout', !!called && called.url.includes('/auth/logout'));
  check('无脚本错误', vErrs.length === 0, vErrs.join(';'));

  console.log('\n== 结果: PASS ' + pass + ' / FAIL ' + fail + ' ==');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
