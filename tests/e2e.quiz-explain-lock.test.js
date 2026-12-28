/* 解析弹窗「读够才能走」E2E
 *
 * 需求：孩子答错、或点「不会」以后弹出的解析，需要停留 10 秒才能关闭并进入下一题，
 *       避免一眼扫过直接跳过讲解。
 *
 * 覆盖：
 *   1) 默认 10s：按钮禁用、显示倒计时「记住了（10s）」、aria-disabled
 *   2) 倒计时过程中按 Enter / 点选项都不会跳到下一题（锁在 r.lockNext 上）
 *   3) 倒计时走完按钮解禁、文案回到「记住了」、点击后进入下一题
 *   4) 「不会」的解析同样锁 10s（下一题 / 交卷按钮）
 *   5) 锁秒数可配置（HPP_UI.qzExplainLockMs），用例用它把 10s 压到 1.2s
 *
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.quiz-explain-lock.test.js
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
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + JSON.stringify(extra).slice(0, 240)); }
}
async function api(method, p, body, token) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api' + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
async function renderPage(token, user, family, hash, lockMs) {
  const errs = [];
  const vc = new VirtualConsole();
  // 音频在 jsdom 里没有实现，属环境噪音，不算脚本错误；同时把题目语音关掉（见下）
  vc.on('jsdomError', (e) => {
    if (!/Not implemented: navigation|Not implemented: HTMLMediaElement/.test(e.message)) errs.push(e.message);
  });
  const dom = new JSDOM(HTML, { url: BASE + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token, user, family }));
  w.localStorage.setItem('hpp_quiz_voice', '0');       // 不自动播题目语音，避免 jsdom 音频噪音
  w.eval(ZODIAC);
  w.eval(APP);
  if (lockMs !== undefined) w.HPP_UI = { qzExplainLockMs: lockMs };
  await sleep(1200);
  // 任务卡是异步拉 /quiz/status 后才渲染的，等它出现再返回，避免时序抖动
  for (let i = 0; i < 30 && !dom.window.document.querySelector('.qz-go'); i++) await sleep(150);
  return { w, doc: dom.window.document, errs };
}
const countText = (doc) => (doc.querySelector('.qz-count') || {}).textContent || '';
const modalBtn = (doc) => doc.querySelector('#modal-actions .btn');
const modalOpen = (doc) => !doc.getElementById('modal').classList.contains('hidden');

(async () => {
  console.log('=== 解析弹窗停留 10s 测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', {
    nickname: 'LK' + ts, password: 'Admin@123', familyName: 'LK家' + ts,
  });
  check('注册家长', reg.code === 0, reg);
  const pt = reg.data.token;
  const ic = reg.data.family.inviteCode;
  const ch = await api('POST', '/members/child', { nickname: '停顿娃', grade: 1, avatarKey: 'rat', guardianConsent: true }, pt);
  check('建孩子', ch.code === 0, ch);
  const login = await api('POST', '/auth/child-login', { inviteCode: ic, childId: ch.data.id });
  const ct = login.data.token;
  check('孩子登录', !!ct, login);

  // ---------- 1. 默认 10s：答错弹窗 ----------
  console.log('-- 1. 答错 → 默认锁 10 秒 --');
  let { w, doc, errs } = await renderPage(ct, login.data.user, login.data.family, '#/c/quiz');
  const goMath = doc.querySelector('.qz-go[data-qz="math"]');
  check('口算卡可点', !!goMath);
  goMath.click();
  await sleep(1200);
  check('进入口算卷', !!doc.getElementById('qz_in'), countText(doc));
  const in1 = doc.getElementById('qz_in');
  in1.value = '999999';                                  // 必错
  in1.dispatchEvent(new w.Event('input', { bubbles: true }));
  doc.getElementById('qz_next').click();
  await sleep(900);
  check('答错弹出解析', modalOpen(doc) && /答错了/.test(doc.getElementById('modal-body').textContent || ''));
  let btn = modalBtn(doc);
  check('按钮文案带 10s 倒计时', !!btn && /记住了（10s）/.test(btn.textContent), btn && btn.textContent);
  check('倒计时期间按钮禁用', !!btn && btn.disabled === true && btn.getAttribute('aria-disabled') === 'true');
  check('倒计时按钮有等待态样式', !!btn && btn.classList.contains('is-wait'));

  // 锁住期间：按 Enter 不跳题、点按钮无效
  // 判分后 drawQuizPlay 会重绘整块答题区，得重新取输入框（旧节点已脱离文档）
  const inNow = doc.getElementById('qz_in') || in1;
  inNow.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  await sleep(300);
  check('锁住时按 Enter 不跳下一题', countText(doc) === '1/10', countText(doc));
  if (btn) btn.click();
  await sleep(300);
  check('锁住时点按钮不关闭弹窗', modalOpen(doc), 'modal closed');
  check('锁住时仍停在第 1 题', countText(doc) === '1/10', countText(doc));
  check('脚本无报错', errs.length === 0, errs);
  w.close();

  // ---------- 2. 锁秒数可配置：1.2s 后解禁并进下一题 ----------
  // 用诗词题的「不会」（口算在第 1 步已答过，续答会直接跳过那道题）
  console.log('-- 2. 倒计时逐秒变化 → 解禁进下一题 --');
  ({ w, doc, errs } = await renderPage(ct, login.data.user, login.data.family, '#/c/quiz', 1200));
  doc.querySelector('.qz-go[data-qz="poem"]').click();
  await sleep(1200);
  const poemHelp = doc.getElementById('qz_help');
  check('诗词题有「不会」按钮', !!poemHelp);
  poemHelp.click();
  await sleep(800);
  check('「不会」弹出解析', modalOpen(doc) && /正确答案/.test(doc.getElementById('modal-body').textContent || ''));
  btn = modalBtn(doc);
  check('按配置显示 2s', !!btn && /下一题（2s）/.test(btn.textContent), btn && btn.textContent);
  check('此时仍是禁用态', !!btn && btn.disabled === true);
  await sleep(1050);
  btn = modalBtn(doc);
  check('1 秒后倒计时变成 1s', !!btn && /下一题（1s）/.test(btn.textContent), btn && btn.textContent);
  await sleep(1150);
  btn = modalBtn(doc);
  check('倒计时结束按钮解禁', !!btn && btn.disabled === false && !btn.classList.contains('is-wait'));
  check('文案回到「下一题」', !!btn && btn.textContent === '下一题', btn && btn.textContent);
  if (btn) btn.click();
  await sleep(500);
  check('解禁后进入第 2 题', countText(doc) === '2/10', countText(doc));
  check('脚本无报错', errs.length === 0, errs);

  // ---------- 3. 「不会」的解析同样锁 ----------
  console.log('-- 3. 点「不会」→ 解析也锁 --');
  doc.getElementById('qz_exit').click();
  await sleep(400);
  const saveExit = [...doc.querySelectorAll('#modal-actions .btn')].find((b) => /保存退出/.test(b.textContent));
  check('退出弹窗三选一', !!saveExit);
  if (saveExit) saveExit.click();
  await sleep(800);
  const goRead = doc.querySelector('.qz-go[data-qz="read"]');
  check('阅读卡可点', !!goRead);
  if (goRead) {
    goRead.click();
    await sleep(1300);
    const hb = doc.getElementById('qz_help');
    check('阅读题有「不会」按钮', !!hb);
    if (hb) {
      hb.click();
      await sleep(900);
      check('「不会」弹出讲解', modalOpen(doc) && /正确答案/.test(doc.getElementById('modal-body').textContent || ''));
      let hbtn = modalBtn(doc);
      check('「不会」按钮也带倒计时', !!hbtn && /（\d+s）/.test(hbtn.textContent), hbtn && hbtn.textContent);
      check('「不会」按钮开头是「下一题」', !!hbtn && /^下一题/.test(hbtn.textContent), hbtn && hbtn.textContent);
      check('「不会」按钮禁用', !!hbtn && hbtn.disabled === true);
      hbtn.click();                                    // 禁用态点了不该动
      await sleep(300);
      check('禁用时点「下一题」不前进', countText(doc) === '1/10' && modalOpen(doc), countText(doc));
      await sleep(1600);
      hbtn = modalBtn(doc);
      check('「不会」倒计时结束后解禁', !!hbtn && hbtn.disabled === false, hbtn && hbtn.textContent);
      if (hbtn) hbtn.click();
      await sleep(500);
      check('点「下一题」进第 2 题', countText(doc) === '2/10', countText(doc));
    }
  }
  check('脚本无报错', errs.length === 0, errs);
  w.close();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('测试异常:', e); process.exit(1); });
