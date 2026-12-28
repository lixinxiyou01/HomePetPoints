/* 导航图标美化 E2E 回归（jsdom）
 *
 * 背景：底部 Tab / 侧边栏原本用 emoji 当图标，各平台字形不一致、不能跟着主题变色、
 *      视觉重量也偏重。统一换成 24×24 线性 SVG（stroke=currentColor），激活态加渐变胶囊底。
 *
 * 覆盖：
 *   1) 家长端底部栏 5 个图标全是 SVG，且没有残留 emoji 图标
 *   2) 家长端侧边栏 7 个导航 + 品牌 + 资料行 + 退出行都是 SVG
 *   3) 孩子端底部栏 4 个、侧边栏 4 个都是 SVG
 *   4) SVG 用 currentColor（激活/置灰自动跟随），尺寸受 CSS 控制
 *   5) 激活项仍带 .active（胶囊底由 CSS 渲染，jsdom 不画布局，只验类名）
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.nav-icons.test.js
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
// 常见 emoji 区间（导航图标区不应该再出现）
const EMOJI_RE = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}]/u;

(async () => {
  console.log('=== 导航图标美化测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const parentUser = reg.data.user || null;
  const parentFamily = reg.data.family;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小红', grade: 2, avatarKey: 'rabbit', guardianConsent: true,
  }, parentToken)).data;
  const clogin = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rabbit' })).data;

  // ---------- 1. 家长端 ----------
  console.log('\n[1] 家长端导航图标');
  let { w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/overview');
  const ptb = Array.from(doc.querySelectorAll('.tabbar .tb'));
  check('底部栏 5 个入口', ptb.length === 5, ptb.length);
  check('底部栏每个入口都有 SVG 图标', ptb.every((t) => !!t.querySelector('.ic svg.ni')), ptb.map((t) => !!t.querySelector('.ic svg.ni')).join(','));
  check('底部栏无残留 emoji 图标', !ptb.some((t) => EMOJI_RE.test(t.querySelector('.ic').textContent)), 'still has emoji');
  const pnav = Array.from(doc.querySelectorAll('.sidebar .nav-item[data-h]'));
  // 10 = 9 个主导航（含「商城管理」#/p/shop）+ 1 个资料行（资料行也带 data-h="#/p/settings"）
  check('侧边栏导航项齐备（9 主导航 + 资料行）', pnav.length === 10, pnav.length);
  check('侧边栏每个导航都有 SVG 图标', pnav.every((n) => !!n.querySelector('.ni-w svg.ni')), 'missing svg');
  check('侧边栏无残留 emoji 图标', !pnav.some((n) => EMOJI_RE.test(n.querySelector('.ni-w').textContent)), 'still has emoji');
  check('9 个主导航 hash 齐备', ['#/p/overview', '#/p/score', '#/p/pets', '#/p/rules', '#/p/rewards', '#/p/shop', '#/p/exchange', '#/p/ledger', '#/p/settings'].every((h) => pnav.some((n) => n.dataset.h === h)), 'missing nav');
  check('品牌行用 SVG 图标', !!doc.querySelector('.sidebar .brand svg.ni'), 'no brand svg');
  check('资料行用 SVG 图标', !!doc.querySelector('.sidebar #logout') && !!doc.querySelector('.sidebar .nav-item[data-h="#/p/settings"] svg.ni'), 'no svg');
  check('退出行用 SVG 图标', !!doc.querySelector('#logout svg.ni'), 'no logout svg');
  check('SVG 用 currentColor 描边（可继承主题色）', Array.from(doc.querySelectorAll('svg.ni')).every((s) => s.getAttribute('stroke') === 'currentColor'), 'not currentColor');
  check('SVG viewBox 统一 24×24', Array.from(doc.querySelectorAll('svg.ni')).every((s) => s.getAttribute('viewBox') === '0 0 24 24'), 'bad viewBox');
  check('激活项仍带 .active（胶囊底由 CSS 渲染）', !!doc.querySelector('.tabbar .tb.active') && !!doc.querySelector('.nav-item.active'), 'no active');
  check('激活的是「概览」', doc.querySelector('.tabbar .tb.active').dataset.h === '#/p/overview', doc.querySelector('.tabbar .tb.active').dataset.h);
  check('页面无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  // ---------- 2. 孩子端 ----------
  console.log('\n[2] 孩子端导航图标');
  ({ w, doc, errs } = await renderPage(clogin.token, clogin.user, clogin.family, '#/c/pet'));
  const ctb = Array.from(doc.querySelectorAll('.tabbar .tb'));
  check('孩子底部栏 5 个入口', ctb.length === 5, ctb.length);
  check('孩子底部栏全是 SVG 图标', ctb.every((t) => !!t.querySelector('.ic svg.ni')), 'missing svg');
  check('孩子底部栏无残留 emoji 图标', !ctb.some((t) => EMOJI_RE.test(t.querySelector('.ic').textContent)), 'still has emoji');
  const cnav = Array.from(doc.querySelectorAll('.sidebar .nav-item[data-h]'));
  // 6 = 5 个主导航 + 1 个资料行（资料行也带 data-h="#/c/mine"）
  check('孩子侧边栏导航项齐备（5 主导航 + 资料行）', cnav.length === 6, cnav.length);
  const cMain = cnav.slice(0, 5);
  check('孩子 4 个主导航全是 SVG 图标', cMain.every((n) => !!n.querySelector('.ni-w svg.ni')), 'missing svg');
  check('孩子侧边栏无残留 emoji 导航图标', !cMain.some((n) => EMOJI_RE.test(n.querySelector('.ni-w').textContent)), 'still has emoji');
  check('孩子品牌行用 SVG（爪印）', !!doc.querySelector('.sidebar .brand svg.ni'), 'no brand svg');
  // 孩子的「我的」资料行保留他自己选的头像 emoji（身份标识，不是导航图标）；注意取最后一项
  const kidProfile = cnav[cnav.length - 1];
  check('孩子资料行保留自选头像 emoji', !!kidProfile && kidProfile.dataset.h === '#/c/mine' && EMOJI_RE.test(kidProfile.querySelector('.ni-w').textContent),
    kidProfile && JSON.stringify(kidProfile.textContent.trim().slice(0, 10)));
  check('孩子端无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  // ---------- 3. 图标规格 ----------
  console.log('\n[3] 图标规格');
  const css = fs.readFileSync(path.join(__dirname, '..', 'public/css/style.css'), 'utf8');
  check('CSS 有 .ni 尺寸规则', /\.tabbar \.tb \.ni\s*\{[^}]*width/.test(css), 'no .ni size rule');
  check('CSS 有激活态胶囊底', /\.tabbar \.tb\.active \.ic\s*\{[^}]*background:/.test(css), 'no active pill');
  check('CSS 有侧边栏图标尺寸', /\.nav-item \.ni\s*\{[^}]*width/.test(css), 'no sidebar .ni rule');
  const allIcons = APP.match(/const ICONS = \{[\s\S]*?\n  \};/);
  check('ICONS 图标集已定义', !!allIcons, 'no ICONS');
  const iconKeys = allIcons ? (allIcons[0].match(/^\s{4}(\w+):/gm) || []).length : 0;
  check('ICONS 至少 8 个图标', iconKeys >= 8, iconKeys);
  // 只校验导航数组：QZ_META 等其它地方用 emoji 做任务图标是允许的
  const navSrc = (APP.match(/const PARENT_NAV = \[[\s\S]*?\];/) || [''])[0] +
                 (APP.match(/const CHILD_NAV = \[[\s\S]*?\];/) || [''])[0];
  check('导航项不用 emoji 字面量', !/icon: '[^']*[\u{1F300}-\u{1FAFF}]/u.test(navSrc), 'still emoji literal');

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
