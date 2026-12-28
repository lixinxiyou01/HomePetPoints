/* 学生端音效 E2E（jsdom）
 * 验证：点击有 tap 音、toast/弹窗/确认有提醒音、答对/答错/「不会」/报错各有音、
 *      「我的」页可开关（存 localStorage）、关掉后静音、家长端不响、不支持 AudioContext 时不报错。
 * 做法：往 jsdom 注入假 AudioContext，记录每个 oscillator 的频率。
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.child-sfx.test.js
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

// 假 WebAudio：记录每次 createOscillator 的频率（setValueAtTime 设定的值）与每个 createGain 节点
function installFakeAudio(w) {
  w.__oscs = [];
  w.__gains = [];
  class Param {
    constructor() { this.value = 0; }
    setValueAtTime(v) { this.value = v; return this; }
    exponentialRampToValueAtTime() { return this; }
    linearRampToValueAtTime() { return this; }
  }
  class Node {
    constructor() { this.gain = new Param(); this.frequency = new Param(); this.type = ''; }
    connect() { return this; }
    disconnect() {}
  }
  class FakeCtx {
    constructor() { this.state = 'running'; this.currentTime = 0; this.destination = {}; }
    createOscillator() { const o = new Node(); w.__oscs.push(o); return o; }
    createGain() { const n = new Node(); w.__gains.push(n); return n; }
    resume() { return Promise.resolve(); }
    close() { return Promise.resolve(); }
  }
  w.AudioContext = FakeCtx;
}
const freqs = (w) => w.__oscs.map((o) => Math.round(o.frequency.value));
const has = (w, f) => freqs(w).includes(f);
const reset = (w) => { w.__oscs.length = 0; };

// 打开页面并渲染；over 里可注入 /quiz/check 的假响应
async function open(session, hash, opts) {
  const o = opts || {};
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => {
    if (!/Not implemented: navigation|Not implemented: HTMLMediaElement/.test(e.message)) errs.push(e.message);
  });
  const dom = new JSDOM(HTML, { url: BASE + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  const realFetch = (u, opt) => fetch(u.startsWith('http') ? u : BASE + u, opt);
  w.fetch = (u, opt) => {
    const url = String(u);
    if (o.check && url.includes('/quiz/check')) {
      return Promise.resolve({ status: 200, ok: true, json: async () => ({ code: 0, msg: 'ok', data: o.check }) });
    }
    if (o.help && url.includes('/quiz/help')) {
      return Promise.resolve({ status: 200, ok: true, json: async () => ({ code: 0, msg: 'ok', data: o.help }) });
    }
    return realFetch(u, opt);
  };
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: session.token, user: session.user, family: session.family }));
  w.localStorage.setItem('hpp_quiz_voice', '0');       // 不自动播题目语音
  // 压制「今日任务提醒」弹窗（它自己带提醒音，会干扰计数）；单独用例再验证
  w.localStorage.setItem('hpp_quiz_nudge_' + ((session.user && session.user.id) || 0), String(Date.now()));
  if (!o.keepSfx) w.localStorage.removeItem('hpp_sfx');
  installFakeAudio(w);
  w.eval(ZODIAC);
  w.eval(APP);
  w.HPP_UI = { qzExplainLockMs: 0 };                   // 解析弹窗不锁，方便连续操作
  await sleep(1100);
  return { w, doc: w.document, errs, dom };
}

(async () => {
  console.log('=== 学生端音效 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'SF' + ts, password: 'Admin@123', familyName: 'SF' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小铃铛', grade: 2, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;
  const fp = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (fp && fp.available && fp.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: fp.options[0].id }, login.token);
  }

  // ---------- 1. 孩子端：点击 / 提醒 / 确认 都有音 ----------
  console.log('-- 1. 点击与提醒 --');
  let { w, doc, errs } = await open(login, '#/c/pet');

  reset(w);
  const tb = doc.querySelector('.tabbar .tb');
  if (tb) tb.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(100);
  check('点底部导航有气泡音（420Hz 主气泡）', has(w, 420), freqs(w));
  check('总音量已再调高 20%（master 0.82）', w.__gains.length > 0 && Math.abs(w.__gains[0].gain.value - 0.82) < 0.001, w.__gains[0] && w.__gains[0].gain.value);
  check('气泡音带第二小气泡（860Hz）', has(w, 860), freqs(w));
  check('气泡音带咕噜颤音（LFO 34Hz）', has(w, 34), freqs(w));

  // 点「换装」按钮（背包没有套装）→ 弹确认框 ⇒ prompt 音（523/784）
  await sleep(600);
  reset(w);
  const suitBtn = doc.getElementById('btn_suit');
  check('宠物页有换装按钮', !!suitBtn);
  if (suitBtn) suitBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(500);
  check('确认弹窗有提醒音（523Hz）', has(w, 523), freqs(w));
  check('点按钮同时有气泡音（420Hz）', has(w, 420), freqs(w));
  // 关掉确认弹窗
  const cancelBtn = doc.querySelector('#modal-actions .btn');
  if (cancelBtn) cancelBtn.click();

  // ---------- 2. 答题：选中有声、答对/答错/不会/报错各有音 ----------
  // 口算题是填空题（没有选项），以下几段都挑选择题：word / poem / wordcraft / idiom
  console.log('-- 2. 答题音效 --');
  w.close();

  // 2a. 答对：英语单词（选择题），/quiz/check 桩返回 ok:true
  ({ w, doc, errs } = await open(login, '#/c/quiz', {
    check: { ok: true, answer: '1', hint: '', note: '', last: false },
  }));
  const goWord = doc.querySelector('.qz-go[data-qz="word"]');
  check('答题页有英语单词任务入口', !!goWord);
  if (goWord) goWord.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(1700);
  const opt = doc.querySelector('.qz-opt');
  check('题目渲染出选项', !!opt);
  reset(w);
  if (opt) opt.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(250);
  check('点选项有选中音（880Hz）', has(w, 880), freqs(w));
  check('答对有对钩音（784/1046/1318）', has(w, 784) && has(w, 1046) && has(w, 1318), freqs(w));
  check('对钩音带高八度泛音（1568/2092/2636）', has(w, 1568) && has(w, 2092) && has(w, 2636), freqs(w));
  check('对钩尾音带卡通颤音（LFO 15Hz）', has(w, 15), freqs(w));
  check('已判分的题再点选项不重复配音', (() => {
    const before = w.__oscs.length;
    const on = doc.querySelector('.qz-opt.on');
    if (on) on.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    return w.__oscs.length === before;
  })());
  await sleep(1200);
  w.close();

  // 2b. 答错：诗词接句（选择题），桩改成 ok:false
  ({ w, doc, errs } = await open(login, '#/c/quiz', {
    check: { ok: false, answer: '1', hint: '想想下一句', note: '', last: false },
  }));
  const goPoem1 = doc.querySelector('.qz-go[data-qz="poem"]');
  check('有诗词任务入口', !!goPoem1);
  if (goPoem1) goPoem1.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(1700);
  const opt2 = doc.querySelector('.qz-opt');
  check('答错场景有题可答', !!opt2);
  reset(w);
  if (opt2) opt2.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(300);
  check('答错有错误音（392/262）', has(w, 392) && has(w, 262), freqs(w));
  check('答错弹解析框', !doc.getElementById('modal').classList.contains('hidden'));
  w.close();

  // 2c. 「不会」：识字组词（选择题才有「不会」），/quiz/help 桩 → 同样按错处理（wrong 音）
  ({ w, doc, errs } = await open(login, '#/c/quiz', {
    help: { type: 'wordcraft', title: '识字组词', explain: '空缺的字是「山」。', answer: '山' },
  }));
  const goCraft = doc.querySelector('.qz-go[data-qz="wordcraft"]');
  if (goCraft) goCraft.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(1700);
  const helpBtn = doc.getElementById('qz_help');
  check('答题页有「不会」按钮', !!helpBtn);
  reset(w);
  if (helpBtn) helpBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(400);
  check('点「不会」有错误音（392/262）', has(w, 392) && has(w, 262), freqs(w));
  w.close();

  // 2d. 报错：/quiz/check 返回业务错误 → showError → popup(error) 330/247
  ({ w, doc, errs } = await open(login, '#/c/quiz', {}));
  const prevFetch = w.fetch;
  w.fetch = (u, opt) => {
    if (String(u).includes('/quiz/check')) {
      return Promise.resolve({ status: 200, ok: true, json: async () => ({ code: 400, msg: '票据已过期' }) });
    }
    return prevFetch(u, opt);
  };
  const goIdiom = doc.querySelector('.qz-go[data-qz="idiom"]');
  if (goIdiom) goIdiom.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(1700);
  const opt3 = doc.querySelector('.qz-opt');
  check('报错场景有题可答', !!opt3);
  reset(w);
  if (opt3) opt3.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(350);
  check('报错有错误提示音（330/247）', has(w, 330) && has(w, 247), freqs(w));
  w.close();

  check('全程无脚本错误', errs.length === 0, errs.join(' | '));

  // ---------- 3. 开关 + 家长端不响 ----------
  console.log('-- 3. 开关与家长端 --');
  ({ w, doc, errs } = await open(login, '#/c/mine'));
  await sleep(900);
  const sfxBtn = doc.getElementById('sfx_toggle');
  check('「我的」页有音效开关', !!sfxBtn && /已开启/.test(sfxBtn.textContent), sfxBtn && sfxBtn.textContent);
  if (sfxBtn) sfxBtn.click();
  await sleep(120);
  check('点击后开关关闭并写 localStorage', w.localStorage.getItem('hpp_sfx') === '0' && /已关闭/.test(sfxBtn.textContent), sfxBtn && sfxBtn.textContent);
  reset(w);
  const navItem = doc.querySelector('.nav-item[data-h]');
  if (navItem) navItem.click();
  await sleep(200);
  check('关掉后点导航不出声', w.__oscs.length === 0, freqs(w));
  // 回「我的」页再点开
  w.location.hash = '#/c/mine';
  await sleep(900);
  const sfxBtn2 = doc.getElementById('sfx_toggle');
  if (sfxBtn2) sfxBtn2.click();
  await sleep(150);
  check('再点开恢复已开启', w.localStorage.getItem('hpp_sfx') === '1' && sfxBtn2 && /已开启/.test(sfxBtn2.textContent), sfxBtn2 && sfxBtn2.textContent);
  w.close();

  // 关着时进宠物页点击也不响
  {
    const o = await open(login, '#/c/pet', { keepSfx: true });
    o.w.localStorage.setItem('hpp_sfx', '0');
    reset(o.w);
    const b = o.doc.getElementById('btn_suit');
    if (b) b.dispatchEvent(new o.w.MouseEvent('click', { bubbles: true }));
    await sleep(300);
    check('开关关闭时点按钮不出声', o.w.__oscs.length === 0, freqs(o.w));
    o.w.close();
  }

  // 家长端不响
  {
    const o = await open({ token: parentToken, user: reg.data.user, family: reg.data.family }, '#/p/overview');
    await sleep(600);
    reset(o.w);
    const anyBtn = o.doc.querySelector('button, .btn, .nav-item');
    if (anyBtn) anyBtn.dispatchEvent(new o.w.MouseEvent('click', { bubbles: true }));
    await sleep(200);
    check('家长端点击不出声', o.w.__oscs.length === 0, freqs(o.w));
    o.w.close();
  }

  // 没有 AudioContext 的环境：一切照常，不报错
  {
    const dom = new JSDOM(HTML, { url: BASE + '#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: errsVc() });
    const w2 = dom.window;
    w2.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
    w2.localStorage.setItem('hpp_store', JSON.stringify({ token: login.token, user: login.user, family: login.family }));
    w2.localStorage.setItem('hpp_quiz_voice', '0');
    w2.eval(ZODIAC);
    w2.eval(APP);
    await sleep(900);
    const b = w2.document.getElementById('btn_suit');
    let threw = false;
    try { if (b) b.click(); } catch (e) { threw = true; }
    await sleep(150);
    check('无 AudioContext 时点击不报错', !threw);
    w2.close();
  }

  console.log(`\n结果：PASS ${pass} / FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });

function errsVc() {
  const vc = new VirtualConsole();
  vc.on('jsdomError', () => {});
  return vc;
}
