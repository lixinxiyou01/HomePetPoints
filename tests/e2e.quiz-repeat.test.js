/* 古诗 / 成语 / 英语：答对后复读正确答案 E2E（接口 + jsdom）
 * 覆盖：
 *  - /quiz/check 仅对 poem / idiom / word 答对时返回 answerAudio + answerAudioMs
 *  - 古诗读正确诗句；成语填字读完整成语；英语按答案语言选中/英音
 *  - 答错、识字组词不返回复读音频；音频文件可访问
 *  - 前端：答对后播放答案语音，播完才自动进下一题；静音时不播也不延迟；非目标题型不复读
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.quiz-repeat.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const { fileNameOf } = require('../server/services/quizAudio');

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
const langOf = (s) => (/[\u4e00-\u9fa5]/.test(String(s || '')) ? 'zh' : 'en');
async function audioStatus(file) {
  const r = await fetch(BASE + '/audio/quiz/' + file);
  return r.status;
}

async function openQuiz(session, hash, opts) {
  const o = opts || {};
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + '/' + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  const realFetch = (u, opt) => fetch(u.startsWith('http') ? u : BASE + u, opt);
  w.fetch = (u, opt) => {
    const url = String(u);
    if (o.check && url.includes('/quiz/check')) {
      return Promise.resolve({ status: 200, ok: true, json: async () => ({ code: 0, msg: 'ok', data: o.check }) });
    }
    return realFetch(u, opt);
  };
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: session.token, user: session.user, family: session.family }));
  w.localStorage.setItem('hpp_quiz_nudge_' + ((session.user && session.user.id) || 0), String(Date.now()));
  if (o.mute) w.localStorage.setItem('hpp_quiz_voice', '0');
  const audioPlays = [];
  w.HTMLMediaElement.prototype.play = function () { audioPlays.push(this.src); return Promise.resolve(); };
  w.HTMLMediaElement.prototype.pause = function () {};
  w.eval(ZODIAC);
  w.eval(APP);
  w.HPP_UI = { qzExplainLockMs: 0 };
  await sleep(1200);
  return { w, doc: w.document, errs, audioPlays };
}

(async () => {
  console.log('=== 答对复读正确答案（古诗 / 成语 / 英语） ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'R' + ts, password: 'Admin@123', familyName: 'RR' + ts });
  const pt = reg.data.token;
  const invite = reg.data.family.inviteCode;
  const mkChild = async (nick, avatar) => {
    const ch = (await api('POST', '/members/child', { nickname: nick, grade: 3, avatarKey: avatar, guardianConsent: true }, pt)).data;
    const login = (await api('POST', '/auth/child-login', { inviteCode: invite, childId: ch.id })).data;
    return { ch, login, token: login.token };
  };
  const { ch: c1, login: l1, token: ct } = await mkChild('小复读', 'rat');

  // ---------- 1. 接口：哪些题型返回答案复读音频 ----------
  console.log('\n[1] /quiz/check 返回复读音频');
  const helpOf = async (token, idx) => {
    const r = await api('POST', '/quiz/help', { token, idx }, ct);
    return r.data && r.data.answer;
  };
  const checkAns = async (token, idx, answer) => api('POST', '/quiz/check', { token, idx, answer }, ct);

  // 古诗
  let st = (await api('POST', '/quiz/start', { type: 'poem', fresh: true }, ct)).data;
  let ans = await helpOf(st.token, 0);
  let ck = await checkAns(st.token, 0, ans);
  check('古诗答对返回 answerAudio 与时长', ck.code === 0 && ck.data.ok === true && !!ck.data.answerAudio && ck.data.answerAudioMs >= 600,
    ck.data && { ok: ck.data.ok, f: ck.data.answerAudio, ms: ck.data.answerAudioMs });
  check('古诗复读的是正确诗句（zh）', ck.data.answerAudio === fileNameOf(ans, 'zh'), { got: ck.data.answerAudio, want: fileNameOf(ans, 'zh') });
  check('古诗复读音频可访问', (await audioStatus(ck.data.answerAudio)) === 200);
  const wrongOpt = (st.questions[0].options || []).find((o) => o !== ans);
  if (wrongOpt) {
    let ckBad = await checkAns(st.token, 0, wrongOpt);
    check('古诗答错不返回复读音频', ckBad.data.ok === false && !ckBad.data.answerAudio, ckBad.data && { ok: ckBad.data.ok, f: ckBad.data.answerAudio });
  }

  // 成语：填字读完整成语、释义题读成语名
  st = (await api('POST', '/quiz/start', { type: 'idiom', fresh: true }, ct)).data;
  const idxFill = st.questions.findIndex((q) => q.iq === 'fill');
  const idxMean = st.questions.findIndex((q) => q.iq === 'meaning');
  check('成语卷含填字题与释义题', idxFill >= 0 && idxMean >= 0, { idxFill, idxMean });
  if (idxFill >= 0) {
    ans = await helpOf(st.token, idxFill);
    ck = await checkAns(st.token, idxFill, ans);
    const full = st.questions[idxFill].prompt.replace(/_{2,}/g, ans);
    check('成语填字答对返回完整成语的音频', ck.data.ok === true && ck.data.answerAudio === fileNameOf(full, 'zh'),
      { ans, full, got: ck.data && ck.data.answerAudio, want: fileNameOf(full, 'zh') });
    check('成语复读音频可访问', (await audioStatus(ck.data.answerAudio)) === 200);
  }
  if (idxMean >= 0) {
    ans = await helpOf(st.token, idxMean);
    ck = await checkAns(st.token, idxMean, ans);
    check('成语释义题答对读成语名', ck.data.ok === true && ck.data.answerAudio === fileNameOf(ans, 'zh'),
      { ans, got: ck.data && ck.data.answerAudio, want: fileNameOf(ans, 'zh') });
  }

  // 英语：两个方向分别用中/英音
  st = (await api('POST', '/quiz/start', { type: 'word', fresh: true }, ct)).data;
  const dirs = [];
  for (const idx of [0, 1]) {
    ans = await helpOf(st.token, idx);
    ck = await checkAns(st.token, idx, ans);
    const lang = langOf(ans);
    dirs.push(lang);
    check(`英语第 ${idx + 1} 题答对按答案语言复读（${lang}）`,
      ck.data.ok === true && ck.data.answerAudio === fileNameOf(ans, lang) && ck.data.answerAudio.endsWith('-' + lang + '.mp3'),
      { ans, lang, got: ck.data && ck.data.answerAudio, want: fileNameOf(ans, lang) });
    check(`英语第 ${idx + 1} 题复读音频可访问`, (await audioStatus(ck.data.answerAudio)) === 200);
  }
  check('英语两个方向（中/英）都覆盖', dirs.includes('zh') && dirs.includes('en'), dirs);

  // 识字组词：答对也不复读
  st = (await api('POST', '/quiz/start', { type: 'wordcraft', fresh: true }, ct)).data;
  ans = await helpOf(st.token, 0);
  ck = await checkAns(st.token, 0, ans);
  check('识字组词答对不返回复读音频', ck.data.ok === true && !ck.data.answerAudio, ck.data && { ok: ck.data.ok, f: ck.data.answerAudio });

  // 取一个现成可用的音频文件给前端桩用
  const sample = (await api('POST', '/quiz/start', { type: 'poem', fresh: true }, ct)).data.questions.find((q) => q.audio);
  const AUDIO_FILE = sample.audio;
  check('取到可用的音频文件用于前端用例', !!AUDIO_FILE && (await audioStatus(AUDIO_FILE)) === 200, AUDIO_FILE);

  // ---------- 2. 前端：答对先复读再进下一题 ----------
  console.log('\n[2] 前端：答对复读后再进下一题');
  const stub = (idx) => ({
    idx: idx || 0, ok: true, answer: '正确答案', answerAudio: AUDIO_FILE, answerAudioMs: 1400,
    hint: '', note: '', last: false,
  });
  for (const [type, nick, avatar] of [['poem', '小诗', 'cat'], ['idiom', '小成', 'dog'], ['word', '小英', 'rabbit']]) {
    const { login } = await mkChild(nick, avatar);
    const s = await openQuiz({ token: login.token, user: login.user, family: login.family }, '#/c/quiz', { check: stub(0) });
    const d = s.doc;
    const go = d.querySelector(`.qz-go[data-qz="${type}"]`);
    if (go) go.click();
    await sleep(1200);
    const opts = d.querySelectorAll('.qz-opt');
    s.audioPlays.length = 0;
    let opt = opts[0];
    if (opt) opt.click();
    await sleep(800);         // 答对动画 ~1s，复读在 420ms 开始；此时总等待约 2s，还没到自动跳题
    check(`${type} 答对后播放正确答案语音`, s.audioPlays.some((u) => u.includes('/audio/quiz/' + AUDIO_FILE)), s.audioPlays);
    check(`${type} 复读未结束前仍停在第 1 题`, (d.querySelector('.qz-count') || {}).textContent === '1/10', (d.querySelector('.qz-count') || {}).textContent);
    await sleep(1600);        // 复读结束（总 ~2.06s）后自动进入第 2 题
    check(`${type} 复读播完后自动进入下一题`, (d.querySelector('.qz-count') || {}).textContent === '2/10', (d.querySelector('.qz-count') || {}).textContent);
    check(`${type} 页面无脚本错误`, s.errs.length === 0, s.errs.join(' | '));
    s.w.close();
  }

  // 静音开关：不播答案语音，按原来 1.1s 的答对动画直接过题
  {
    const { login } = await mkChild('小静音', 'panda');
    const s = await openQuiz({ token: login.token, user: login.user, family: login.family }, '#/c/quiz', { check: stub(0), mute: true });
    const d = s.doc;
    const go = d.querySelector('.qz-go[data-qz="word"]');
    if (go) go.click();
    await sleep(1200);
    s.audioPlays.length = 0;
    const opt = d.querySelector('.qz-opt');
    if (opt) opt.click();
    await sleep(1350);
    check('静音时答对不播答案语音', s.audioPlays.length === 0, s.audioPlays);
    check('静音时答对仍自动进入下一题（不额外等待）', (d.querySelector('.qz-count') || {}).textContent === '2/10', (d.querySelector('.qz-count') || {}).textContent);
    check('静音场景无脚本错误', s.errs.length === 0, s.errs.join(' | '));
    s.w.close();
  }

  // 非目标题型（识字组词）即使判题返回了音频字段也不复读、不延迟
  {
    const { login } = await mkChild('小生字', 'fox');
    const s = await openQuiz({ token: login.token, user: login.user, family: login.family }, '#/c/quiz', { check: stub(0) });
    const d = s.doc;
    const go = d.querySelector('.qz-go[data-qz="wordcraft"]');
    if (go) go.click();
    await sleep(1200);
    s.audioPlays.length = 0;
    const opt = d.querySelector('.qz-opt');
    if (opt) opt.click();
    await sleep(1350);
    check('识字组词答对不复读', s.audioPlays.length === 0, s.audioPlays);
    check('识字组词答对按原节奏进入下一题', (d.querySelector('.qz-count') || {}).textContent === '2/10', (d.querySelector('.qz-count') || {}).textContent);
    check('识字组词场景无脚本错误', s.errs.length === 0, s.errs.join(' | '));
    s.w.close();
  }

  console.log(`\n=== 结果：${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('测试异常', e); process.exit(1); });
