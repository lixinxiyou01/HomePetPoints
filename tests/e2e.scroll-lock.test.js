/* 弹窗滚动锁 E2E（jsdom + 运行中后端）
 * 覆盖：弹窗/全屏浮层打开时锁住底层页面（html.hpp-scroll-lock）、
 *       遮罩上滑动被拦截、弹窗内可滚区域滑动放行、多指不拦、
 *       关闭后解锁、动态浮层插入/移除自动同步
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.scroll-lock.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const CSS = fs.readFileSync(path.join(__dirname, '..', 'public/css/style.css'), 'utf8');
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
  await sleep(waitMs || 1800);
  return { w, doc: w.document, errs };
}
function fireMove(w, el, touches) {
  const ev = new w.Event('touchmove', { bubbles: true, cancelable: true });
  if (touches) Object.defineProperty(ev, 'touches', { value: touches });
  el.dispatchEvent(ev);
  return ev.defaultPrevented;
}

(async () => {
  console.log('=== 弹窗滚动锁 ===');
  // ---------- 静态规则 ----------
  console.log('\n[1] 样式与选择器');
  check('CSS 有 html.hpp-scroll-lock 锁定文档滚动（overflow hidden）', /html\.hpp-scroll-lock[\s\S]{0,90}overflow:\s*hidden/.test(CSS));
  check('CSS 弹窗内滚动区域设 overscroll-behavior: contain', /\.modal-body\s*\{\s*overscroll-behavior:\s*contain/.test(CSS));
  check('app.js 浮动层选择器覆盖全部弹窗类型', /\.qn-overlay,\s*\.prz-ov,\s*\.box-ov,\s*\.ach-overlay,\s*\.lvup-ov,\s*\.evo-overlay/.test(APP));

  // ---------- 准备家庭/孩子/宠物 ----------
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'SL' + ts, password: 'Admin@123', familyName: 'SLF' + ts });
  const pt = reg.data.token;
  const invite = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', { nickname: '小锁定', grade: 1, avatarKey: 'rat', guardianConsent: true }, pt)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 600, reason: '测试充值', idempotencyKey: 'slpay' + ts }, pt);
  const login = (await api('POST', '/auth/child-login', { inviteCode: invite, avatarKey: 'rat' })).data;
  const ct = login.token;
  const fp = (await api('GET', '/pets/first-pick', null, ct)).data;
  const picked = await api('POST', '/pets/first-pick', { petTemplateId: fp.options[0].id }, ct);
  check('准备：领养首只宠物', picked.code === 0, picked.msg);

  // ---------- 页面：盲盒全屏层 ----------
  console.log('\n[2] 盲盒弹层：自动锁定 + 拦截滑动');
  const ui = await renderPage(login, '#/c/pet', 1800);
  const w = ui.w, d = ui.doc;
  const html = d.documentElement;
  const lock = () => html.classList.contains('hpp-scroll-lock');
  check('首次进入弹出每日盲盒', !!d.querySelector('.box-ov'));
  check('盲盒弹出时 html 加上滚动锁 hpp-scroll-lock', lock());
  const boxOv = d.querySelector('.box-ov');
  check('在盲盒遮罩上滑：touchmove 被拦截', fireMove(w, boxOv, [{ clientX: 100, clientY: 300 }]) === true);
  check('在盲盒卡片（不可滚）上滑：touchmove 被拦截', fireMove(w, d.querySelector('.box-card'), [{ clientX: 100, clientY: 300 }]) === true);
  check('多指手势不拦截', fireMove(w, boxOv, [{ clientX: 10, clientY: 10 }, { clientX: 90, clientY: 90 }]) === false);
  // 拆开并关闭盲盒
  d.querySelector('#box_gift').click();
  await sleep(1800);
  d.querySelector('#box_ok').click();
  await sleep(900);
  check('关闭盲盒后弹层消失并解锁 html', !d.querySelector('.box-ov') && !lock());
  check('无弹窗时滑动不拦截（页面正常滚动）', fireMove(w, d.body, [{ clientX: 100, clientY: 300 }]) === false);
  check('盲盒流程无脚本错误', ui.errs.length === 0, ui.errs.join(' | '));

  // ---------- 页面：统一弹窗 #modal（翻牌揭晓 / 贴纸册） ----------
  console.log('\n[3] 统一弹窗：锁定 + 内部滚动放行');
  const flipBtn = d.querySelector('#btn_flip');
  check('宠物页有今日翻牌入口', !!flipBtn);
  if (flipBtn) {
    flipBtn.click();
    await sleep(300);
    const modal = d.querySelector('#modal');
    check('点击翻牌打开翻牌弹窗（#modal 显示）', !modal.classList.contains('hidden'));
    check('弹窗打开瞬间即加上滚动锁（不依赖异步观察器）', lock());
    check('在弹窗遮罩上滑：touchmove 被拦截', fireMove(w, modal, [{ clientX: 100, clientY: 500 }]) === true);
    const mbody = d.querySelector('#modal-body');
    const inner = mbody.querySelector('.flip-stage, .flip-reveal, *') || mbody;
    check('弹窗内当前不可滚区域上滑：touchmove 被拦截', fireMove(w, inner, [{ clientX: 100, clientY: 500 }]) === true);
    // 把弹窗内容模拟成可滚动容器
    Object.defineProperty(mbody, 'scrollHeight', { configurable: true, value: 900 });
    Object.defineProperty(mbody, 'clientHeight', { configurable: true, value: 300 });
    mbody.style.overflowY = 'auto';
    check('弹窗内可滚动区域上滑：放行（不拦截，弹窗内容正常滚）', fireMove(w, inner, [{ clientX: 100, clientY: 500 }]) === false);
    // 关闭弹窗
    const okBtn = [...d.querySelectorAll('#modal-actions .btn')].find((b) => /知道啦/.test(b.textContent));
    check('弹窗有「知道啦」关闭按钮', !!okBtn);
    if (okBtn) okBtn.click();
    await sleep(80);
    check('关闭弹窗后 #modal 隐藏并解锁 html', modal.classList.contains('hidden') && !lock());
  }

  // ---------- 动态浮层：插入/移除自动同步 ----------
  console.log('\n[4] 动态浮层自动同步（qn/prz/box/ach/lvup/evo）');
  const layers = [
    ['qn-overlay', 'qn-overlay'], ['prz-ov', 'prz-ov'], ['box-ov', 'box-ov'],
    ['ach-overlay', 'ach-overlay'], ['lvup-ov', 'lvup-ov'], ['evo-overlay', 'evo-overlay'],
  ];
  for (const [cls, name] of layers) {
    const el = d.createElement('div');
    el.className = cls;
    d.body.appendChild(el);
    await sleep(20);
    const lockedOnAdd = lock();
    el.remove();
    await sleep(20);
    const unlockedAfter = !lock();
    check(`插入 .${name} 自动锁定、移除后解锁`, lockedOnAdd && unlockedAfter, JSON.stringify({ lockedOnAdd, unlockedAfter }));
  }
  // 双层叠加：移除一层仍锁，全部移除才解锁
  const a = d.createElement('div'); a.className = 'qn-overlay';
  const b = d.createElement('div'); b.className = 'prz-ov';
  d.body.appendChild(a); d.body.appendChild(b);
  await sleep(20);
  const lockBoth = lock();
  b.remove();
  await sleep(20);
  const stillLocked = lock();
  a.remove();
  await sleep(20);
  const unlockedAll = !lock();
  check('多个浮层叠加：只剩一个时仍锁，全部关闭才解锁', lockBoth && stillLocked && unlockedAll, JSON.stringify({ lockBoth, stillLocked, unlockedAll }));

  check('全程无脚本错误', ui.errs.length === 0, ui.errs.join(' | '));
  ui.w.close();

  console.log(`\n=== 结果：${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('测试异常', e); process.exit(1); });
