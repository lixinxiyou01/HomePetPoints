/* 每日答题 E2E 回归
 * 覆盖：孩子端四任务状态、口算出题不下发答案、满分发分与账本、同题重复提交回放、
 *       当天重做不重复发分、票据篡改/跨账号拒绝、家长端今日答题卡片与明细弹窗。
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.quiz.test.js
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

async function renderPage(token, user, family, hash, seed, opts = {}) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  vc.on('error', (...a) => errs.push('console.error ' + a.join(' ')));
  const dom = new JSDOM(HTML, { url: BASE + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token, user, family }));
  // 额外种一些 localStorage（如答题提醒的冷却时间戳）
  Object.keys(seed || {}).forEach((k) => w.localStorage.setItem(k, String(seed[k])));
  // 记录题目语音的播放调用（jsdom 不会真出声）
  const audioPlays = [];
  w.HTMLMediaElement.prototype.play = function () {
    audioPlays.push(this.src);
    // 模拟浏览器「页面未被点过」时拒绝自动播放
    return opts.playReject ? Promise.reject(new Error('NotAllowedError')) : Promise.resolve();
  };
  w.HTMLMediaElement.prototype.pause = function () {};
  w.eval(ZODIAC);
  w.eval(APP);
  // 解析弹窗默认要读够 10s 才能关；本用例测的是别的行为，倒计时另有专门用例，这里置 0
  w.HPP_UI = { qzExplainLockMs: 0 };
  await sleep(1400);
  return { w, doc: w.document, errs, audioPlays };
}

// 口算题在客户端可算：用于构造满分
function solve(p) {
  let m;
  if ((m = p.match(/^(\d+(?:\.\d+)?) × (\d+(?:\.\d+)?) \+ (\d+(?:\.\d+)?) =$/))) return String(Math.round((m[1] * m[2] + +m[3]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) × (\d+(?:\.\d+)?) - (\d+(?:\.\d+)?) =$/))) return String(Math.round((m[1] * m[2] - m[3]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) \+ (\d+(?:\.\d+)?) =$/))) return String(Math.round((+m[1] + +m[2]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) - (\d+(?:\.\d+)?) =$/))) return String(Math.round((m[1] - m[2]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) × (\d+(?:\.\d+)?) =$/))) return String(Math.round(m[1] * m[2] * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) ÷ (\d+(?:\.\d+)?) =$/))) return String(Math.round((m[1] / m[2]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) 的 (\d+)% 是$/))) return String(Math.round(m[1] * m[2]) / 100);
  return '';
}

(async () => {
  console.log('=== 每日答题测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 1. 造数据
  const reg = await api('POST', '/auth/register', { nickname: 'QP' + ts, password: 'Admin@123', familyName: 'QF' + ts });
  const parentToken = reg.data.token, parentUser = reg.data.user, parentFamily = reg.data.family;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', { nickname: '小考', grade: 3, avatarKey: 'rat', guardianConsent: true }, parentToken)).data;
  const login = (await api('POST', '/auth/child-login', { inviteCode, childId: child.id })).data;
  const ct = login.token;
  const opts = (await api('GET', '/pets/first-pick', null, ct)).data.options || [];
  if (opts.length) await api('POST', '/pets/first-pick', { petTemplateId: opts[0].id }, ct);

  // 2. 状态接口
  const st = await api('GET', '/quiz/status', null, ct);
  check('status 正常', st.code === 0, st);
  check('年级取建档的 3', st.data.grade === 3, st.data && st.data.grade);
  check('六类任务齐全', (st.data.types || []).map((t) => t.type).join(',') === 'math,poem,idiom,word,wordcraft,read', st.data && st.data.types);
  check('每项 5 分', (st.data.types || []).every((t) => t.score === 5), st.data && st.data.types);
  check('口算 10 题达标 9', st.data.types[0].total === 10 && st.data.types[0].pass === 9, st.data.types[0]);
  check('古诗接句 10 题达标 9', st.data.types[1].total === 10 && st.data.types[1].pass === 9 && st.data.types[1].name === '古诗接句', st.data.types[1]);
  check('英语单词 10 题达标 9', st.data.types[3].total === 10 && st.data.types[3].pass === 9 && st.data.types[3].name === '英语单词', st.data.types[3]);
  check('识字组词 10 题达标 9', st.data.types[4].total === 10 && st.data.types[4].pass === 9 && st.data.types[4].name === '识字组词', st.data.types[4]);

  // 3. 出题
  const s1 = await api('POST', '/quiz/start', { type: 'math' }, ct);
  check('口算 10 题', s1.code === 0 && s1.data.questions.length === 10, s1.code);
  check('题目不含答案字段', s1.data.questions.every((q) => q.answer === undefined), s1.data.questions[0]);
  check('口算题面格式统一', s1.data.questions.every((q) => q.kind === 'input' && /(\d [×÷+\-] |的 \d+% 是)/.test(q.prompt)), s1.data.questions.map((q) => q.prompt));
  const s1b = await api('POST', '/quiz/start', { type: 'poem' }, ct);
  check('诗词 10 题且 4 选项', s1b.data.questions.length === 10 && s1b.data.questions.every((q) => q.options.length === 4), s1b.code);
  check('诗词题干带填空位', s1b.data.questions.every((q) => q.prompt.includes('____')), s1b.data.questions[0]);
  check('诗词 10 首不重复', new Set(s1b.data.questions.map((q) => q.hint)).size === 10, s1b.data.questions.map((q) => q.hint));
  check('选项互不重复', s1b.data.questions.every((q) => new Set(q.options).size === 4), s1b.data.questions[0]);
  // 诗库动态出题：同题选项字数一致（长度不同会被一眼排除）、题面不泄露答案、两次出题基本不重样
  check('诗词选项字数一致', s1b.data.questions.every((q) => new Set(q.options.map((o) => [...o].length)).size === 1), s1b.data.questions.map((q) => q.options.map((o) => [...o].length)));
  check('诗词题面不露答案', s1b.data.questions.every((q) => {
    const rest = q.prompt.replace('____', '');
    return q.options.every((o) => !rest.includes(o));
  }), s1b.data.questions[0]);
  const s1b2 = await api('POST', '/quiz/start', { type: 'poem' }, ct);
  const firstSet = new Set(s1b.data.questions.map((q) => q.prompt));
  const dupQ = s1b2.data.questions.filter((q) => firstSet.has(q.prompt)).length;
  check('古诗出题随机（两次重复 <3 题）', dupQ < 3, dupQ);
  check('古诗仍出 10 首不同诗', new Set(s1b2.data.questions.map((q) => q.hint)).size === 10, s1b2.data.questions.map((q) => q.hint));
  const s1c = await api('POST', '/quiz/start', { type: 'idiom' }, ct);
  check('成语 10 题', s1c.data.questions.length === 10, s1c.code);

  // 3.1 题目下方的释义
  const poemNotes = s1b.data.questions.map((q) => q.note || '');
  check('古诗每题都带释义', poemNotes.every((n) => n.length >= 8), poemNotes.map((n) => n.length));
  const poemHelp = await api('POST', '/quiz/help', { token: s1b.data.token, idx: 0 }, ct);
  check('古诗释义不含该题答案', !String(poemNotes[0]).includes(String(poemHelp.data.answer || '')), [poemNotes[0], poemHelp.data.answer]);
  check('古诗释义不是诗名重复', poemNotes.every((n) => n && n !== s1b.data.questions[0].hint), poemNotes[0]);
  const idiomNotes = s1c.data.questions.map((q) => q.note || '');
  const idiomKinds = s1c.data.questions.map((q) => q.iq || '-');
  const fillQs = s1c.data.questions.filter((q) => q.iq === 'fill');
  const meanQs = s1c.data.questions.filter((q) => q.iq === 'meaning');
  // 一天仍是 10 题，只是两种形态混着出：填字 + 看释义选成语各 5 题
  check('成语仍是 10 题（混合出题不改题量）', s1c.data.questions.length === 10, s1c.data.questions.length);
  check('成语两种形态各 5 题', fillQs.length === 5 && meanQs.length === 5, idiomKinds);
  check('两种形态交替出', idiomKinds.every((k, i) => k === (i % 2 === 0 ? 'fill' : 'meaning')), idiomKinds);
  check('填字题每题都带释义', fillQs.every((q) => (q.note || '').length >= 4), fillQs.map((q) => (q.note || '').length));
  // 「看释义选成语」：题干是释义，4 个成语选项，题干里绝不能出现正确成语（否则等于送分）
  check('释义题题干是一整句释义', meanQs.every((q) => [...q.prompt].length >= 6 && !/_{2,}/.test(q.prompt)), meanQs.map((q) => q.prompt));
  check('释义题选项都是四字成语', meanQs.every((q) => q.options.length === 4 && q.options.every((o) => [...o].length === 4)), meanQs.map((q) => q.options));
  check('释义题选项互不重复', meanQs.every((q) => new Set(q.options).size === 4), meanQs.map((q) => q.options));
  check('释义题题干不泄露答案', meanQs.every((q) => q.options.every((o) => !q.prompt.includes(o))), meanQs.map((q) => [q.prompt, q.options]));
  check('释义题题干不重复', new Set(meanQs.map((q) => q.prompt)).size === meanQs.length, meanQs.map((q) => q.prompt));
  check('释义题不带释义区（题干本身就是释义）', meanQs.every((q) => !q.note), meanQs.map((q) => q.note));
  check('释义题标出题型', meanQs.every((q) => q.hint === '看释义选成语'), meanQs.map((q) => q.hint));
  const idiomHelp = await api('POST', '/quiz/help', { token: s1c.data.token, idx: 0 }, ct);
  const idiomAns = String(idiomHelp.data.answer || '');
  check('成语释义已遮掉答案字', idiomAns.length > 0 && !idiomNotes[0].includes(idiomAns), [idiomNotes[0], idiomAns]);
  // 「不会」对两种形态都要给得出讲解（释义题的题干不在题库里，得按题 id 回查）
  const mIdx = s1c.data.questions.findIndex((q) => q.iq === 'meaning');
  if (mIdx >= 0) {
    const mHelp = await api('POST', '/quiz/help', { token: s1c.data.token, idx: mIdx }, ct);
    check('释义题点「不会」给讲解', mHelp.code === 0 && !!(mHelp.data.explain || '').length && mHelp.data.answer === mHelp.data.title, mHelp.data);
  }
  check('口算题没有释义', s1.data.questions.every((q) => !q.note), s1.data.questions[0]);

  // 3.2 英语单词四选一：10 题、两个方向交替、4 个不重复选项、答案不下发、可讲解
  const s1w = await api('POST', '/quiz/start', { type: 'word' }, ct);
  check('英语单词 10 题', s1w.code === 0 && s1w.data.questions.length === 10, s1w.code);
  check('英语单词为四选一', s1w.data.questions.every((q) => q.kind === 'choice' && (q.options || []).length === 4), s1w.data.questions[0]);
  const isEn = (t) => /^[A-Za-z]/.test(String(t || ''));
  const isZh = (t) => /[\u4e00-\u9fa5]/.test(String(t || ''));
  const qsW = s1w.data.questions;
  const en2zh = qsW.filter((q) => isEn(q.prompt));
  check('看词选意思 / 看意思选词各 5 题', en2zh.length === 5, qsW.map((q) => q.prompt));
  check('看词选意思：选项都是中文', en2zh.every((q) => q.options.every(isZh)), en2zh.map((q) => q.options));
  check('看意思选词：选项都是英文', qsW.filter((q) => !isEn(q.prompt)).every((q) => q.options.every(isEn)), qsW.map((q) => q.options));
  check('每题 4 个互不相同的选项',
    qsW.every((q) => new Set(q.options.map((o) => String(o).trim().toLowerCase())).size === 4),
    qsW.map((q) => q.options));
  check('英语单词题干不重复', new Set(qsW.map((q) => q.prompt)).size === 10, qsW.map((q) => q.prompt));
  check('英语单词答案不下发', qsW.every((q) => q.answer === undefined), qsW[0]);
  const helpW = await api('POST', '/quiz/help', { token: s1w.data.token, idx: 0 }, ct);
  check('英语单词点「不会」给讲解',
    helpW.code === 0 && /(的意思是|对应的英语单词)/.test(helpW.data.explain || ''), helpW);

  // 3.3 识字组词：10 题、四选一、题干挖空、释义遮答案、可讲解
  const s1x = await api('POST', '/quiz/start', { type: 'wordcraft' }, ct);
  check('识字组词 10 题', s1x.code === 0 && s1x.data.questions.length === 10, s1x.code);
  check('识字组词为四选一', s1x.data.questions.every((q) => q.kind === 'choice' && q.options.length === 4), s1x.data.questions[0]);
  check('识字组词题干挖空', s1x.data.questions.every((q) => q.prompt.includes('（ ）')), s1x.data.questions.map((q) => q.prompt));
  check('识字组词选项都是单字', s1x.data.questions.every((q) => q.options.every((o) => [...o].length === 1)), s1x.data.questions[0]);
  check('识字组词选项不重复', s1x.data.questions.every((q) => new Set(q.options).size === 4), s1x.data.questions[0]);
  check('识字组词不重复', new Set(s1x.data.questions.map((q) => q.prompt)).size === 10, s1x.data.questions.map((q) => q.prompt));
  check('识字组词答案不下发', s1x.data.questions.every((q) => q.answer === undefined), s1x.data.questions[0]);
  const s1xHelp = await api('POST', '/quiz/help', { token: s1x.data.token, idx: 0 }, ct);
  check('识字组词有讲解', s1xHelp.code === 0 && String(s1xHelp.data.explain || '').length > 3, s1xHelp);
  check('识字组词讲解还原词语', s1xHelp.code === 0 && String(s1xHelp.data.explain || '').includes(String(s1xHelp.data.answer || 'x')), s1xHelp.data);
  check('识字组词释义已遮答案字', !String(s1x.data.questions[0].note || '').includes(String(s1xHelp.data.answer || 'x')), [s1x.data.questions[0].note, s1xHelp.data.answer]);

  // 4. 家长不能答题
  const pStart = await api('POST', '/quiz/start', { type: 'math' }, parentToken);
  check('家长不能出题', pStart.code !== 0, pStart.code);

  // 5. 坏票据 / 跨账号
  const bad = await api('POST', '/quiz/submit', { token: 'oops', answers: [] }, ct);
  check('坏票据被拒', bad.code !== 0, bad);
  const reg2 = await api('POST', '/auth/register', { nickname: 'Q2' + ts, password: 'Admin@123', familyName: 'Q2' + ts });
  const c2 = (await api('POST', '/members/child', { nickname: '别人', grade: 2, avatarKey: 'ox', guardianConsent: true }, reg2.data.token)).data;
  const ct2 = (await api('POST', '/auth/child-login', { inviteCode: reg2.data.family.inviteCode, childId: c2.id })).data.token;
  const cross = await api('POST', '/quiz/submit', { token: s1c.data.token, answers: [] }, ct2);
  check('票据不能跨账号使用', cross.code !== 0, cross.code);

  // 5.2 「不会」讲解：诗词给全诗、成语给释义、口算没有
  const hp = await api('POST', '/quiz/help', { token: s1b.data.token, idx: 0 }, ct);
  check('诗词讲解有答案', hp.code === 0 && !!hp.data.answer, hp.code);
  check('诗词讲解含整首诗', /\n/.test(hp.data.explain || '') && (hp.data.explain || '').length > 15, hp.data.explain);
  check('讲解带诗名作者', !!hp.data.title && !!hp.data.author, [hp.data.title, hp.data.author]);
  check('讲解里能找到这句诗', (hp.data.explain || '').includes(hp.data.answer), hp.data.answer);
  const hi = await api('POST', '/quiz/help', { token: s1c.data.token, idx: 1 }, ct);
  check('成语讲解有释义', hi.code === 0 && (hi.data.explain || '').length > 5, hi.data.explain);
  const hm = await api('POST', '/quiz/help', { token: s1.data.token, idx: 0 }, ct);
  check('口算不提供讲解', hm.code !== 0, hm.code);
  const hx = await api('POST', '/quiz/help', { token: s1b.data.token, idx: 99 }, ct);
  check('讲解题号越界被拒', hx.code !== 0, hx.code);
  const hother = await api('POST', '/quiz/help', { token: s1b.data.token, idx: 0 }, ct2);
  check('讲解票据不能跨账号', hother.code !== 0, hother.code);

  const g2 = [];
  for (let i = 0; i < 3; i++) {
    const r = await api('POST', '/quiz/start', { type: 'math' }, ct2);
    g2.push(...r.data.questions.map((q) => q.prompt));
  }
  check('二年级有表内除法', g2.some((p) => /^\d+ ÷ \d+ =$/.test(p)), g2.slice(0, 6));
  check('二年级有两步混合运算', g2.some((p) => /^\d+ [+-×] \d+ [+-] \d+ =$/.test(p)), g2.slice(0, 6));
  check('二年级不出现三位数', g2.every((p) => !/\d{3}/.test(p)), g2.filter((p) => /\d{3}/.test(p)).slice(0, 3));

  // 6. 口算满分 → 发 5 分
  const bal0 = (await api('GET', '/quiz/status', null, ct)).data.balance;
  const answers = s1.data.questions.map((q) => solve(q.prompt));
  check('口算题面可解析', answers.every((x) => x !== ''), s1.data.questions.map((q) => q.prompt));
  const r1 = await api('POST', '/quiz/submit', { token: s1.data.token, answers }, ct);
  check('满分 10/10', r1.data.correct === 10, r1.data);
  check('达标发 5 分', r1.data.awarded === 5, r1.data.awarded);
  check('余额 +5', r1.data.balance === bal0 + 5, [bal0, r1.data.balance]);
  check('返回逐题明细', Array.isArray(r1.data.details) && r1.data.details.length === 10, r1.data.details && r1.data.details.length);
  check('明细含题干', !!(r1.data.details[0] || {}).prompt, r1.data.details[0]);

  // 7. 同一张卷子重复提交
  const r2 = await api('POST', '/quiz/submit', { token: s1.data.token, answers }, ct);
  check('重复提交回放首次结果', r2.data.alreadySubmitted === true && r2.data.correct === 10, r2.data);
  check('重复提交不再发分', r2.data.awarded === 0, r2.data.awarded);

  // 8. 换新卷子再满分（当天已发过）
  const s1d = await api('POST', '/quiz/start', { type: 'math' }, ct);
  const r3 = await api('POST', '/quiz/submit', { token: s1d.data.token, answers: s1d.data.questions.map((q) => solve(q.prompt)) }, ct);
  check('当天重做满分不重复发分', r3.data.correct === 10 && r3.data.awarded === 0 && r3.data.alreadyAwarded === true, r3.data);
  check('余额不变', r3.data.balance === bal0 + 5, r3.data.balance);

  // 9. 未达标不发分
  const r4 = await api('POST', '/quiz/submit', { token: s1c.data.token, answers: Array(10).fill('X') }, ct);
  check('未达标不发分', r4.code === 0 && r4.data.awarded === 0 && r4.data.passed === false, r4.data);

  // 10. 账本里有答题流水
  const tx = await api('GET', '/points/transactions?page=1', null, ct);
  const row = (tx.data.list || []).find((x) => /口算/.test(x.remark || ''));
  check('账本有口算入账', !!row, (tx.data.list || []).slice(0, 2));
  check('流水备注含对题数', row && /10\/10/.test(row.remark), row && row.remark);

  // 11. 家长端概况
  const fam = await api('GET', '/quiz/family', null, parentToken);
  check('家长能看今日答题', fam.code === 0 && fam.data.children.length === 1, fam.code);
  const item = fam.data.children[0].items.find((i) => i.type === 'math');
  check('家长看到已得 5 分', item.awarded === 5, item);
  check('家长看到尝试次数', item.tries === 2, item);
  check('完成项计数', fam.data.children[0].doneCount === 1, fam.data.children[0].doneCount);

  // 12. 明细接口
  const det = await api('GET', '/quiz/detail?childId=' + child.id, null, parentToken);
  check('明细有记录（口算 2 次 + 成语 1 次）', det.code === 0 && det.data.list.length === 3, det.data && det.data.list.length);
  check('明细含题干', !!(det.data.list[0].details[0] || {}).prompt, det.data.list[0].details[0]);
  check('明细按题型给汇总', (det.data.types || []).map((t) => t.type).join(',') === 'math,poem,idiom,word,wordcraft,read', det.data.types);
  const dMath = (det.data.types || []).find((t) => t.type === 'math') || {};
  check('口算汇总练习 2 次、最佳 10/10', dMath.tries === 2 && dMath.best === 10 && dMath.total === 10, dMath);
  check('总次数与明细一致', det.data.attemptsTotal === 3 && det.data.truncated === false, [det.data.attemptsTotal, det.data.truncated]);
  const noAuth = await api('GET', '/quiz/detail?childId=' + child.id, null, ct2);
  check('别的家庭看不到明细', noAuth.code !== 0, noAuth.code);

  // 13. 孩子端页面渲染
  let { w, doc, errs } = await renderPage(ct, login.user, login.family, '#/c/quiz');
  const tabs = [...doc.querySelectorAll('.tabbar .tb-l')].map((x) => x.textContent);
  check('底部导航 5 项且含答题', tabs.length === 5 && tabs.includes('答题'), tabs);
  const qcards = doc.querySelectorAll('.qz-card');
  check('六张任务卡', qcards.length === 6, qcards.length);
  check('口算卡显示已得分', [...qcards].some((c) => /已得 5 分/.test(c.textContent)), [...qcards].map((c) => c.textContent));
  const go = doc.querySelector('.qz-go[data-qz="poem"]');
  check('有开始按钮', !!go);
  if (go) {
    go.click();
    await sleep(1100);
    check('进入答题界面', !!doc.querySelector('.qz-play'), 'no .qz-play');
    check('显示进度题号', (doc.querySelector('.qz-count') || {}).textContent === '1/10', (doc.querySelector('.qz-count') || {}).textContent);
    check('诗词显示 4 个选项', doc.querySelectorAll('.qz-opt').length === 4, doc.querySelectorAll('.qz-opt').length);
    check('空位渲染为下划线', doc.querySelectorAll('.qz-blank').length >= 1, doc.querySelectorAll('.qz-blank').length);
    const noteEl = doc.querySelector('.qz-note');
    check('题目下方显示释义', !!noteEl && (noteEl.textContent || '').includes('释义'), noteEl ? noteEl.textContent.slice(0, 30) : 'no .qz-note');
    check('释义文字够长', !!noteEl && (noteEl.textContent || '').length > 10, noteEl ? noteEl.textContent.length : 0);
    check('选择题有「不会」按钮', !!doc.getElementById('qz_help'));
    // 点「不会」→ 弹讲解 → 关闭后自动进下一题
    doc.getElementById('qz_help').click();
    await sleep(1000);
    const mbHelp = doc.getElementById('modal-body');
    check('讲解弹窗打开', !doc.getElementById('modal').classList.contains('hidden'));
    check('讲解弹窗有整首诗', (mbHelp.textContent || '').length > 20 && /正确答案/.test(mbHelp.textContent || ''), (mbHelp.textContent || '').slice(0, 60));
    const closeBtn = doc.querySelectorAll('#modal-actions .btn')[0];
    if (closeBtn) closeBtn.click();
    await sleep(500);
    check('讲解后自动进入下一题', (doc.querySelector('.qz-count') || {}).textContent === '2/10', (doc.querySelector('.qz-count') || {}).textContent);

    // 13.1 逐题反馈：答对动画自动过题 / 答错弹窗「记住了」
    doc.querySelector('#qz_exit').click();
    await sleep(300);
    const exitBtn = [...doc.querySelectorAll('#modal-actions .btn')].find((b) => /保存退出/.test(b.textContent));
    check('退出弹窗说明进度已保存', /进度已经保存/.test(doc.getElementById('modal-body').textContent || ''), doc.getElementById('modal-body').textContent);
    if (exitBtn) exitBtn.click();
    await sleep(700);
    const goMath = doc.querySelector('.qz-go[data-qz="math"]');
    check('退出后回到任务列表', !!goMath);
    if (goMath) {
      goMath.click();
      await sleep(1200);
      check('进入口算卷', !!doc.getElementById('qz_in'));
      const q1 = (doc.querySelector('.qz-q') || {}).textContent || '';
      const in1 = doc.getElementById('qz_in');
      if (in1) {
        in1.value = solve(q1);
        in1.dispatchEvent(new w.Event('input', { bubbles: true }));
        doc.getElementById('qz_next').click();
        await sleep(360);
        check('答对弹出对勾动画', !!doc.querySelector('.qzfx-ok'), 'no .qzfx-ok');
        check('答对时不在弹窗', doc.getElementById('modal').classList.contains('hidden'));
        await sleep(1150);
        check('动画播完自动进下一题', (doc.querySelector('.qz-count') || {}).textContent === '2/10', (doc.querySelector('.qz-count') || {}).textContent);
        // 第二题故意答错
        const in2 = doc.getElementById('qz_in');
        in2.value = '999999';
        in2.dispatchEvent(new w.Event('input', { bubbles: true }));
        doc.getElementById('qz_next').click();
        await sleep(700);
        const mw = doc.getElementById('modal');
        check('答错弹出正确答案弹窗', !mw.classList.contains('hidden') && /答错了/.test(doc.getElementById('modal-body').textContent || ''));
        check('弹窗写正确答案', /正确答案/.test(doc.getElementById('modal-body').textContent || ''), (doc.getElementById('modal-body').textContent || '').slice(0, 50));
        const holdBtn = doc.querySelector('#modal-actions .btn');
        check('按钮是「记住了」', !!holdBtn && /记住了/.test(holdBtn.textContent));
        if (holdBtn) {
          holdBtn.click();
          await sleep(500);
          check('点「记住了」跳到下一题', (doc.querySelector('.qz-count') || {}).textContent === '3/10', (doc.querySelector('.qz-count') || {}).textContent);
          check('答错后弹窗关闭', doc.getElementById('modal').classList.contains('hidden'));
        }
      }
    }
  }
  check('孩子端无脚本错误', errs.length === 0, errs);
  w.close();

  // 14. 家长端概览卡片
  ({ w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/overview'));
  const qcard = [...doc.querySelectorAll('.card')].find((c) => /今日答题/.test(c.textContent));
  check('家长概览有今日答题卡片', !!qcard, 'no card');
  check('卡片显示孩子昵称', qcard && /小考/.test(qcard.textContent), qcard && qcard.textContent.slice(0, 80));
  check('卡片显示 +5 分', qcard && /\+5 分/.test(qcard.textContent), qcard && qcard.textContent.slice(0, 120));
  // Android WebView 冷启动后首次点击会先给窗口一个 focus；此时若触发自动刷新重渲染，
  // 这一下点击就落在被换掉的旧节点上 —— 正是「第一次点明细只闪一下、第二次才进去」的成因
  const dbtnRef = doc.querySelector('[data-qz-detail]');
  w.dispatchEvent(new w.Event('focus'));
  await sleep(400);
  check('冷启动获焦不重渲染', doc.querySelector('[data-qz-detail]') === dbtnRef);
  const dbtn = doc.querySelector('[data-qz-detail]');
  check('有明细按钮', !!dbtn);
  if (dbtn) {
    dbtn.click();
    await sleep(900);
    const mb = doc.getElementById('modal-body');
    check('明细弹窗打开', !doc.getElementById('modal').classList.contains('hidden'));
    check('弹窗显示口算记录', /口算/.test(mb.textContent || ''), (mb.textContent || '').slice(0, 80));
    const qdTabs = [...mb.querySelectorAll('[data-qd-tab]')];
    check('明细按五种题型分类', qdTabs.length === 5 && qdTabs.map((b) => b.dataset.qdTab).join(',') === 'math,poem,idiom,word,wordcraft', qdTabs.map((b) => b.dataset.qdTab));
    check('默认选中已练习的题型', (mb.querySelector('[data-qd-tab].on') || {}).dataset && mb.querySelector('[data-qd-tab].on').dataset.qdTab === 'math');
    check('显示该题型练习次数汇总', /练习\s*2\s*次/.test(mb.querySelector('.qd-sum') ? mb.querySelector('.qd-sum').textContent : ''), mb.querySelector('.qd-sum') && mb.querySelector('.qd-sum').textContent);
    check('最近一次默认展开并逐题展示', mb.querySelectorAll('.qd-q').length === 10, mb.querySelectorAll('.qd-q').length);
    check('逐题带题号', /第 1 题/.test(mb.textContent || ''));
    const attBtns = mb.querySelectorAll('[data-qd-att]');
    check('两次练习都列出', attBtns.length === 2, attBtns.length);
    // 切到成语：1 次全错，能看到孩子填了什么
    mb.querySelector('[data-qd-tab="idiom"]').click();
    await sleep(120);
    check('切到成语显示记录', /成语/.test(mb.textContent || '') && mb.querySelectorAll('.qd-q.no').length === 10, mb.querySelectorAll('.qd-q.no').length);
    check('错题显示孩子填写内容', /孩子填/.test(mb.textContent || ''));
    // 切到古诗：没练过 → 空提示
    mb.querySelector('[data-qd-tab="poem"]').click();
    await sleep(120);
    check('未练习的题型给空提示', /还没有练习/.test(mb.textContent || ''), (mb.textContent || '').slice(0, 60));
  }
  check('家长端无脚本错误', errs.length === 0, errs);
  w.close();

  // 15. 打开应用时的「今日任务」提醒弹窗
  //     此时口算已发分、背诗与成语未完成 → 打开孩子端应自动弹提醒
  ({ w, doc, errs } = await renderPage(ct, login.user, login.family, '#/c/pet'));
  await sleep(1500);
  const qn = doc.querySelector('.qn-overlay');
  check('未做完时自动弹出今日任务提醒', !!qn, 'no .qn-overlay');
  const qnRows = qn ? qn.querySelectorAll('.qn-row') : [];
  check('提醒列出六项任务', qnRows.length === 6, qnRows.length);
  check('已完成的项标记 ok', qn ? qn.querySelectorAll('.qn-row.ok').length === 1 : false, qn && qn.querySelectorAll('.qn-row.ok').length);
  check('提醒文案含剩余数量', qn ? /还差\s*5\s*个任务/.test(qn.textContent) : false, qn && qn.querySelector('.qn-title').textContent);
  const goBtn = doc.querySelector('.qn-go');
  check('提醒有「去答题」按钮', !!goBtn);
  check('提醒带宠物立绘或降级爪印', !!(qn && qn.querySelector('.qn-pet')));
  // 动画元素：卡片、光晕、飘星都在
  check('弹窗带动画元素', !!(qn && qn.querySelector('.qn-rays') && qn.querySelectorAll('.qn-spark').length > 0));
  if (goBtn) {
    goBtn.click();
    await sleep(700);
    check('点「去答题」跳到答题页', w.location.hash === '#/c/quiz', w.location.hash);
    check('跳转后弹窗关闭', !doc.querySelector('.qn-overlay'));
  }
  // 同一次打开不再重复弹（切回宠物页也只提示一次）
  w.location.hash = '#/c/pet';
  await sleep(1400);
  check('同一次打开不重复弹提醒', !doc.querySelector('.qn-overlay'));
  check('提醒弹窗无脚本错误', errs.length === 0, errs);
  w.close();

  // 16. 答题进度保存：答到一半退出，回列表显示「继续 x/10」，重开 App 也接得上
  ({ w, doc, errs } = await renderPage(ct, login.user, login.family, '#/c/quiz'));
  const wordGo = doc.querySelector('.qz-go[data-qz="word"]');
  check('英语单词卡在列表上', !!wordGo);
  let wasWrong = false;          // 首题点第一个选项，对错取决于题面，这里如实记下供后面核对
  if (wordGo) {
    wordGo.click();
    await sleep(1300);
    const wOpts = doc.querySelectorAll('.qz-opt');
    check('进入英语单词卷（四选一）', wOpts.length === 4, wOpts.length);
    check('没有输入框', !doc.getElementById('qz_in'));
    if (wOpts.length === 4) {
      wOpts[0].click();
      // 答对：走完 1.1s 答对动画后，英语题还会把正确答案复读一遍再自动跳题（约 1~4s）；
      // 答错：直接弹「记住了」弹窗。等到出现其中一种为止
      await sleep(1500);
      for (let i = 0; i < 20; i++) {
        const cnt = (doc.querySelector('.qz-count') || {}).textContent;
        const mm = doc.getElementById('modal');
        if (cnt === '2/10' || (mm && !mm.classList.contains('hidden'))) break;
        await sleep(200);
      }
      // 答错会弹「记住了」，关掉再手动过题；答对则动画自动过题
      const wrongModal = doc.getElementById('modal');
      if (wrongModal && !wrongModal.classList.contains('hidden')) {
        wasWrong = true;
        const hold2 = doc.querySelector('#modal-actions .btn');
        if (hold2) hold2.click();
        await sleep(700);
        const nx = doc.getElementById('qz_next');
        if (nx) nx.click();
        await sleep(700);
      }
      check('单词进到第 2 题', (doc.querySelector('.qz-count') || {}).textContent === '2/10', (doc.querySelector('.qz-count') || {}).textContent);
      // 中途退出（进度已在每答一题时保存）
      doc.querySelector('#qz_exit').click();
      await sleep(300);
      const saveExit = [...doc.querySelectorAll('#modal-actions .btn')].find((b) => /保存退出/.test(b.textContent));
      check('退出弹窗有「保存退出」', !!saveExit);
      if (saveExit) saveExit.click();
      await sleep(800);
      const wcard = [...doc.querySelectorAll('.qz-card')].find((c) => /英语单词/.test(c.textContent));
      check('列表提示上次答到 1/10', !!wcard && /上次答到 1\/10/.test(wcard.textContent), wcard && wcard.textContent.slice(0, 120));
      check('按钮变成「继续 1/10」', !!wcard && /继续 1\/10/.test(wcard.textContent), wcard && wcard.textContent.slice(-40));
    }
  }
  check('孩子端答题页无脚本错误', errs.length === 0, errs);
  w.close();

  // 16.1 换一个新的 JS 环境（等同重开 App）：进度还在服务端，点进去接着答
  ({ w, doc, errs } = await renderPage(ct, login.user, login.family, '#/c/quiz'));
  const wGo2 = doc.querySelector('.qz-go[data-qz="word"]');
  check('重开后仍显示继续 1/10', !!wGo2 && /继续 1\/10/.test(wGo2.textContent), wGo2 && wGo2.textContent);
  if (wGo2) {
    wGo2.click();
    await sleep(1300);
    check('重开点进去直接到第 2 题', (doc.querySelector('.qz-count') || {}).textContent === '2/10', (doc.querySelector('.qz-count') || {}).textContent);
    doc.getElementById('qz_prev').click();
    await sleep(400);
    const verr = (doc.querySelector('.qz-verdict') || {}).textContent || '';
    check(`第 1 题恢复为当时的判定（${wasWrong ? '答错' : '答对'}）`,
      wasWrong ? /答错/.test(verr) : /答对/.test(verr), verr);
    const lockedOpts = [...doc.querySelectorAll('.qz-opt')];
    check('已答的题锁定不能再改', lockedOpts.length === 4 && lockedOpts.every((b) => b.disabled),
      lockedOpts.map((b) => b.disabled));
    // 换一批题：丢掉旧进度，从第 1 题重新出
    doc.querySelector('#qz_exit').click();
    await sleep(300);
    const swap = [...doc.querySelectorAll('#modal-actions .btn')].find((b) => /换一批题/.test(b.textContent));
    check('退出弹窗有「换一批题」', !!swap);
    if (swap) swap.click();
    await sleep(1300);
    check('换一批后从第 1 题重开', (doc.querySelector('.qz-count') || {}).textContent === '1/10', (doc.querySelector('.qz-count') || {}).textContent);
    check('换一批后没有已答标记', !doc.querySelector('.qz-verdict'));
  }
  check('续答流程无脚本错误', errs.length === 0, errs);
  w.close();

  // 16.2 交卷后草稿清掉（否则「再练」会退回刚交过的同一张卷子）
  const subStart = await api('POST', '/quiz/start', { type: 'idiom', fresh: true }, ct);
  const subAns = new Array(subStart.data.questions.length).fill('');
  subAns[0] = 'X';
  await api('POST', '/quiz/progress', { token: subStart.data.token, answers: subAns, cur: 0 }, ct);
  const stPre = await api('GET', '/quiz/status', null, ct);
  check('存了进度就出现在 drafts 里', !!stPre.data.drafts && !!stPre.data.drafts.idiom, stPre.data.drafts);
  await api('POST', '/quiz/submit', { token: subStart.data.token, answers: subAns }, ct);
  const stPost = await api('GET', '/quiz/status', null, ct);
  check('交卷后草稿被清掉', !stPost.data.drafts || !stPost.data.drafts.idiom, stPost.data.drafts);

  // 16.3 票据过了有效期也能续答：/progress 收下并重新签一张
  const quizSvc = require('../server/services/quiz');
  const sTmp = await api('POST', '/quiz/start', { type: 'word', fresh: true }, ct);
  const packRaw = quizSvc.unseal(sTmp.data.token);
  const staleTok = packRaw ? quizSvc.seal(Object.assign({}, packRaw, { exp: Date.now() - 60000 })) : '';
  check('能造出过期票据用于测试', !!staleTok && !quizSvc.unseal(staleTok), staleTok.length);
  const prg = await api('POST', '/quiz/progress', { token: staleTok, answers: ['A'], cur: 0 }, ct);
  check('过期票据也能存进度', prg.code === 0 && prg.data.saved === true, prg);
  check('过期票据被重签成新票据', !!prg.data.token && prg.data.token !== staleTok, prg.data && prg.data.token && prg.data.token.length);
  const packNew = quizSvc.unseal(prg.data.token);
  check('新票据有效期已刷新', !!packNew && packNew.exp > Date.now(), packNew && packNew.exp);
  check('新票据与原卷题量一致', !!packNew && packNew.a.length === packRaw.a.length, packNew && packNew.a.length);


  // 17. 答题提醒冷却：5 分钟内不重复弹
  ({ w, doc, errs } = await renderPage(ct, login.user, login.family, '#/c/pet', {
    ['hpp_quiz_nudge_' + login.user.id]: Date.now(),
  }));
  await sleep(700);
  check('冷却期内不再弹今日任务提醒', !doc.querySelector('.qn-overlay'), 'still popping');
  check('冷却不影响页面渲染', !!doc.querySelector('.pet-3d, .pet-card, #screen') || doc.body.textContent.length > 20);
  check('冷却逻辑无脚本错误', errs.length === 0, errs);
  w.close();
  // 刚过 5 分钟（6 分钟前提醒过）就该重新提醒了
  ({ w, doc, errs } = await renderPage(ct, login.user, login.family, '#/c/pet', {
    ['hpp_quiz_nudge_' + login.user.id]: Date.now() - 6 * 60 * 1000,
  }));
  await sleep(900);
  check('超过冷却期会重新提醒', !!doc.querySelector('.qn-overlay'), 'no .qn-overlay');
  w.close();

  // 18. 题目语音：四类题都带音频、进入自动播放、静音开关生效
  for (const t of ['poem', 'idiom', 'word', 'wordcraft']) {
    const st = await api('POST', '/quiz/start', { type: t, fresh: true }, ct);
    const qs = (st.data && st.data.questions) || [];
    check(`${t} 题目都带语音`, qs.length === 10 && qs.every((q) => !!q.audio), qs.map((q) => q.audio).slice(0, 3));
    const f = qs[0] && qs[0].audio;
    if (f) {
      const resp = await fetch(BASE + '/audio/quiz/' + f);
      check(`${t} 音频文件可访问`, resp.status === 200 && /audio/.test(resp.headers.get('content-type') || ''), resp.status);
    }
  }
  const mathSt = await api('POST', '/quiz/start', { type: 'math', fresh: true }, ct);
  check('口算题不播语音', (mathSt.data.questions || []).every((q) => !q.audio));

  ({ w, doc, errs, audioPlays } = await renderPage(ct, login.user, login.family, '#/c/quiz'));
  const idiomGo = doc.querySelector('.qz-go[data-qz="idiom"]');
  check('成语卡在列表上', !!idiomGo);
  if (idiomGo) {
    idiomGo.click();
    await sleep(1800);
    check('进入题目自动播放语音', audioPlays.length > 0 && /\/audio\/quiz\//.test(audioPlays[0]), audioPlays);
    check('题头有「再听一遍」', !!doc.getElementById('qz_audio'));
    check('顶部有语音开关', !!doc.getElementById('qz_voice'));
    // 第 2 题是「看释义选成语」形态：整句释义不能套 4 字成语的大字号，
    // 反过来填字题也不该带整句排版。两种顺序都校验，只看「排版跟题型是否一致」
    const opt1 = doc.querySelector('.qz-opt');
    if (opt1) {
      opt1.click();
      await sleep(900);
      const q2 = doc.querySelector('.qz-q');
      const isFill2 = !!(q2 && q2.querySelector('.qz-blank'));
      check('题干排版跟着题型走（释义整句 / 填字挖空）',
        !!q2 && q2.classList.contains('qz-q-sent') === !isFill2,
        [q2 && q2.className, q2 && q2.textContent.slice(0, 18)]);
      check('释义题四个选项都是四字成语', isFill2 || (doc.querySelectorAll('.qz-opt').length === 4
        && Array.from(doc.querySelectorAll('.qz-opt')).every((b) => [...b.textContent].length === 4)),
      Array.from(doc.querySelectorAll('.qz-opt')).map((b) => b.textContent));
    }
    const vbtn = doc.getElementById('qz_voice');
    if (vbtn) {
      vbtn.click();
      await sleep(150);
      check('点开关后图标变静音', vbtn.textContent === '🔇', vbtn.textContent);
      check('开关状态写进 localStorage', w.localStorage.getItem('hpp_quiz_voice') === '0');
    }
  }
  check('语音流程无脚本错误', errs.length === 0, errs);
  w.close();

  // 静音状态下重进：不自动播
  ({ w, doc, errs, audioPlays } = await renderPage(ct, login.user, login.family, '#/c/quiz', { hpp_quiz_voice: '0' }));
  const idiomGo2 = doc.querySelector('.qz-go[data-qz="idiom"]');
  if (idiomGo2) {
    idiomGo2.click();
    await sleep(1800);
    check('静音后进入题目不自动播放', audioPlays.length === 0, audioPlays);
    check('静音时仍可手动点「再听一遍」', !!doc.getElementById('qz_audio'));
  }
  w.close();

  // 浏览器自动播放被拒（页面还没被点过）时的兜底：不报错，下一次真实点击自动补播
  ({ w, doc, errs, audioPlays } = await renderPage(ct, login.user, login.family, '#/c/quiz', {}, { playReject: true }));
  const idiomGo3 = doc.querySelector('.qz-go[data-qz="idiom"]');
  if (idiomGo3) {
    idiomGo3.click();
    await sleep(1800);
    const tried = audioPlays.length;
    check('自动播放被拒时不弹错', errs.length === 0, errs);
    check('被拒时确实尝试过播放', tried > 0, tried);
    doc.dispatchEvent(new w.Event('pointerdown', { bubbles: true }));
    await sleep(400);
    check('首次点击后自动补播题干', audioPlays.length > tried, audioPlays);
  }
  w.close();

  // 19. 题面结构变了（英语填空→四选一），升级前留下的草稿必须作废重出题，
  //     否则孩子每次点进去都续到老题目上，看着就像「更新没生效」。
  {
    const mysql = require('mysql2/promise');
    const quizSvc = require('../server/services/quiz');
    const conf = require('../server/config');
    const dbc = await mysql.createConnection({ ...conf.db, connectionLimit: 1 });
    const day = quizSvc.beijingDay();
    const freshPaper = await api('POST', '/quiz/start', { type: 'word', fresh: true }, ct);
    const pack = quizSvc.unseal(freshPaper.data.token);
    const legacy = quizSvc.seal({
      j: 'legacy0001', u: login.user.id, f: login.family.id, t: 'word', d: day, g: pack.g,
      a: new Array(10).fill('x'),
      p: new Array(10).fill('c_t'),
      q: new Array(10).fill({ kind: 'input', prompt: 'c_t' }),   // 没有 v，也没 options
      pd: [], exp: Date.now() + 3600 * 1000,
    });
    await dbc.execute(
      `INSERT INTO quiz_draft (family_id, user_id, type, biz_date, token, answers_json, cur, answered, total)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE token = VALUES(token), answers_json = VALUES(answers_json),
         cur = VALUES(cur), answered = VALUES(answered), total = VALUES(total)`,
      [login.family.id, login.user.id, 'word', day, legacy, JSON.stringify(['c_t']), 1, 1, 10]
    );
    const again = await api('POST', '/quiz/start', { type: 'word' }, ct);
    check('旧版题面草稿被作废（不再续答）', again.data && again.data.resumed !== true, again.data && again.data.resumed);
    check('作废后重出的是四选一', (again.data.questions || []).every((q) => q.kind === 'choice' && q.options.length === 4),
      (again.data.questions || []).map((q) => q.kind).slice(0, 3));
    await dbc.execute('DELETE FROM quiz_draft WHERE user_id = ? AND type = ? AND biz_date = ?', [login.user.id, 'word', day]);
    await dbc.end();
  }

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
