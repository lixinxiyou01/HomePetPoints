/* 阅读理解（read）E2E
 *
 * 需求：孩子阅读理解薄弱，加第 6 类题型。
 *   一天 2 篇短文、每篇 5 题共 10 题；排重按「题组」而不是「篇」——
 *   同一篇的不同段落出不同题组不算重复，30 天内不重复同一组。
 *
 * 覆盖：
 *   1) /quiz/status 里出现 read 题型
 *   2) /quiz/start 出 10 题、来自 2 篇不同短文，每题带正文 passage
 *   3) **正确答案不下发**（questions 里没有任何答案/讲解字段）
 *   4) 组内 5 题顺序固定：字词 → 提取 → 提取 → 推断 → 主旨
 *   5) /quiz/check 判分正确；答错时返回讲解（依据）
 *   6) /quiz/help 返回原文 + 正确答案 + 依据
 *   7) 续答（progress → start）仍带正文
 *   8) 交卷 9/10 得 5 分；quiz_read_set_log 记下用过的 2 个题组
 *   9) 换一批后新卷不再用刚做过的题组（30 天排重）
 *  10) 没有题库的年级给出明确提示
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.quiz-read.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const ZODIAC = fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  await sleep(1400);
  return { w, doc: w.document, errs };
}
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

(async () => {
  console.log('=== 阅读理解题测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const pool = require('../server/db');

  const reg = await api('POST', '/auth/register', {
    nickname: 'RD' + ts, password: 'Admin@123', familyName: 'RD家' + ts,
  });
  check('注册家长', reg.code === 0, reg);
  const pt = reg.data.token;
  const ic = reg.data.family.inviteCode;

  const ch = await api('POST', '/members/child', {
    nickname: '读书娃', grade: 1, avatarKey: 'rat', guardianConsent: true,
  }, pt);
  check('建一年级孩子', ch.code === 0, ch);
  const login = await api('POST', '/auth/child-login', { inviteCode: ic, childId: ch.data.id });
  const ct = login.data.token;
  const uid = login.data.user.id;
  check('孩子登录', !!ct, login);

  // ---------- 1. 题型出现在今日任务里 ----------
  console.log('-- 1. 题型入口 --');
  const st = await api('GET', '/quiz/status', null, ct);
  const rType = (st.data && st.data.types || []).find((t) => t.type === 'read');
  check('status 里出现阅读理解', !!rType, st.data && st.data.types && st.data.types.map((t) => t.type));
  check('阅读理解满分 10 题', rType && Number(rType.total) === 10, rType && rType.total);
  check('阅读理解 5 分、达标 9', rType && Number(rType.score) === 5 && Number(rType.pass) === 9, rType);

  // ---------- 2. 出题 ----------
  console.log('-- 2. 出题 --');
  const s1 = await api('POST', '/quiz/start', { type: 'read' }, ct);
  check('出题成功', s1.code === 0, s1);
  const qs = (s1.data && s1.data.questions) || [];
  check('一共 10 题', qs.length === 10, qs.length);
  check('每题都有正文', qs.every((q) => q.passage && String(q.passage.body || '').length > 20),
    qs.map((q) => !!(q.passage && q.passage.body)));
  const pids = [...new Set(qs.map((q) => q.pid))];
  check('10 题来自 2 篇不同短文', pids.length === 2, pids);
  check('每篇各 5 题', pids.every((p) => qs.filter((q) => q.pid === p).length === 5),
    pids.map((p) => qs.filter((q) => q.pid === p).length));
  // 低年级有「判断对错」题，选项只有「对/错」，所以只要求至少 2 个选项 + 四选一占多数
  check('每题至少 2 个选项', qs.every((q) => Array.isArray(q.options) && q.options.length >= 2),
    qs.map((q) => (q.options || []).length));
  check('以四选一为主（≥7 题）', qs.filter((q) => (q.options || []).length === 4).length >= 7,
    qs.map((q) => (q.options || []).length));

  // 答案绝不下发：不能有 answer / explains / note 里带依据
  const leaked = qs.filter((q) => q.answer !== undefined || q.ex !== undefined || q.explain !== undefined);
  check('答案与讲解不下发', leaked.length === 0, leaked.map((q) => Object.keys(q)));
  check('答题时 note 为空（不露依据）', qs.every((q) => !q.note), qs.map((q) => q.note));

  // 组的顺序：字词 → 提取 → 提取 → 推断 → 主旨
  const order = qs.filter((q) => q.pid === pids[0]).map((q) => q.dim);
  check('组内顺序固定（词-提取-提取-推断-主旨）', order.join(',') === 'word,extract,extract,infer,theme', order);

  // ---------- 3. 判分与讲解 ----------
  console.log('-- 3. 判分与讲解 --');
  // 从库里取正确答案（票据里的选项顺序是打乱的，但答案文本不变）
  // 注意不能按题干查：不同篇目的主旨题题干是同一句「第 1 段主要讲了什么？」，
  // 按题干建映射会串题 —— 必须按 (passage_id, seq) 定位。
  const [rows] = await pool.execute(
    'SELECT passage_id, seq, prompt, answer FROM quiz_read_question WHERE passage_id IN (?, ?)',
    [pids[0], pids[1]]
  );
  // 同一篇内题干唯一（跨篇才有重复的主旨题），所以用「篇 id|题干」定位最稳，不依赖出题顺序
  const ansByKey = new Map(rows.map((r) => [`${r.passage_id}|${r.prompt}`, String(r.answer)]));
  const realAns = qs.map((q) => ansByKey.get(`${q.pid}|${q.prompt}`) || '');
  check('库里的答案能对上所有题', realAns.every((a) => a), realAns);

  const c1 = await api('POST', '/quiz/check', { token: s1.data.token, idx: 0, answer: realAns[0] }, ct);
  check('答对判定为正确', c1.code === 0 && c1.data.ok === true, c1.data);
  const wrongPick = qs[1].options.find((o) => o !== realAns[1]);
  const c2 = await api('POST', '/quiz/check', { token: s1.data.token, idx: 1, answer: wrongPick }, ct);
  check('答错判定为错误', c2.code === 0 && c2.data.ok === false, c2.data);
  check('答错时返回正确答案', c2.data && c2.data.answer === realAns[1], c2.data && c2.data.answer);
  check('答错时给出讲解依据', !!(c2.data && String(c2.data.note || '').trim().length > 4), c2.data && c2.data.note);

  const hp = await api('POST', '/quiz/help', { token: s1.data.token, idx: 2 }, ct);
  check('「不会」返回正确答案', hp.code === 0 && hp.data.answer === realAns[2], hp.data && hp.data.answer);
  check('「不会」带原文', !!(hp.data && hp.data.passage && String(hp.data.passage.body || '').length > 20), hp.data && hp.data.passage);
  check('「不会」带依据', !!(hp.data && String(hp.data.explain || '').trim().length > 4), hp.data && hp.data.explain);

  // ---------- 4. 续答仍带正文 ----------
  console.log('-- 4. 续答 --');
  await api('POST', '/quiz/progress', { token: s1.data.token, answers: realAns.slice(0, 3), cur: 3, answered: 3, total: 10 }, ct);
  const s2 = await api('POST', '/quiz/start', { type: 'read' }, ct);
  check('续答成功', s2.code === 0 && s2.data.resumed === true, s2.data && s2.data.resumed);
  check('续答仍是 10 题', (s2.data.questions || []).length === 10, (s2.data.questions || []).length);
  check('续答每题仍带正文', (s2.data.questions || []).every((q) => q.passage && q.passage.body), (s2.data.questions || []).map((q) => !!(q.passage && q.passage.body)));
  check('续答已带的答案回填', (s2.data.answers || []).slice(0, 3).every((a, i) => a === realAns[i]), s2.data.answers);

  // ---------- 5. 交卷 9/10 得分 ----------
  console.log('-- 5. 交卷 --');
  const finalAns = realAns.slice();
  const badPick = qs[9].options.find((o) => o !== realAns[9]);
  finalAns[9] = badPick;                  // 最后一题故意错 → 9/10
  const sub = await api('POST', '/quiz/submit', { token: s1.data.token, answers: finalAns }, ct);
  check('交卷成功', sub.code === 0, sub);
  check('答对 9 题', sub.data && Number(sub.data.correct) === 9, sub.data && sub.data.correct);
  check('达标 9 题 → 得 5 分', sub.data && Number(sub.data.awarded) === 5, sub.data && sub.data.awarded);
  check('已入账标记', sub.data && sub.data.passed === true, sub.data && sub.data.passed);

  const [[att]] = await pool.execute(
    'SELECT type, total, correct, awarded FROM quiz_attempt WHERE user_id = ? ORDER BY id DESC LIMIT 1', [uid]
  );
  check('quiz_attempt 记的是 read', att && att.type === 'read', att);

  const [logRows] = await pool.execute(
    'SELECT passage_id, set_no FROM quiz_read_set_log WHERE user_id = ?', [uid]
  );
  check('排重表记下 2 个题组', logRows.length === 2, logRows);
  check('记的正是本次两篇', logRows.every((r) => pids.includes(Number(r.passage_id))), logRows);

  // ---------- 6. 换一批：不再用刚做过的题组 ----------
  console.log('-- 6. 30 天排重 --');
  const s3 = await api('POST', '/quiz/start', { type: 'read', fresh: true }, ct);
  check('换一批成功', s3.code === 0, s3);
  // 排重的粒度是「题组」：同一篇的另一组可以再出（这正是设计要的），
  // 所以不能按篇 id 判重，要按「篇 + 该组首题」的整体签名判断。
  const sigsOf = (arr) => [...new Set(arr.map((q) => q.pid))].map((pid) => {
    const g = arr.filter((x) => x.pid === pid);
    return `${pid}|${g[0].prompt}`;
  });
  const oldSigs = sigsOf(qs);
  const newSigs = sigsOf(s3.data.questions || []);
  check('新卷没有重复刚做过的题组', newSigs.every((x) => !oldSigs.includes(x)), { oldSigs, newSigs });

  // 单批只能证明"没撞上"，随机性下照样可能通过。
  // 连出 4 批（共 8 组，一年级题库 16 组），再从排重表查同一题组有没有被记两次：
  // 排重一旦失效，这里几乎必然出现重复记录。
  for (let i = 0; i < 3; i++) {
    await api('POST', '/quiz/start', { type: 'read', fresh: true }, ct);
  }
  const [dupRows] = await pool.execute(
    `SELECT passage_id, set_no, COUNT(*) AS c FROM quiz_read_set_log
      WHERE user_id = ? AND biz_date >= DATE_SUB(CURDATE(), INTERVAL 30 DAY)
      GROUP BY passage_id, set_no HAVING c > 1`,
    [uid]
  );
  check('30 天内同一题组不重复出', dupRows.length === 0, dupRows);
  check('排重表累计 8 个不同题组', (await pool.execute(
    'SELECT COUNT(DISTINCT CONCAT(passage_id, ":", set_no)) AS n FROM quiz_read_set_log WHERE user_id = ?', [uid]
  ))[0][0].n >= 8, 'less than 8');
  check('新卷仍是 10 题', (s3.data.questions || []).length === 10, (s3.data.questions || []).length);

  // ---------- 7. 错题本记入 read ----------
  console.log('-- 7. 错题本 --');
  const [wRows] = await pool.execute(
    "SELECT type, prompt, answer FROM quiz_wrong WHERE user_id = ? AND type = 'read'", [uid]
  );
  check('错题本记下阅读错题', wRows.length === 1, wRows);
  check('错题记了正确选项', wRows[0] && wRows[0].answer === realAns[9], wRows[0] && wRows[0].answer);

  // ---------- 8. 没有题库的年级 ----------
  console.log('-- 8. 空题库年级 --');
  const ch5 = await api('POST', '/members/child', {
    nickname: '五年级娃', grade: 5, avatarKey: 'rat', guardianConsent: true,
  }, pt);
  const lg5 = await api('POST', '/auth/child-login', { inviteCode: ic, childId: ch5.data.id });
  const s5 = await api('POST', '/quiz/start', { type: 'read' }, lg5.data.token);
  check('无题库时明确提示年级', s5.code !== 0 && /5 年级/.test(s5.msg || ''), { code: s5.code, msg: s5.msg });

  // ---------- 9. 前端渲染 ----------
  console.log('-- 9. 前端渲染 --');
  const s4 = await api('POST', '/quiz/start', { type: 'read', fresh: true }, ct);
  const { w, doc, errs } = await renderPage(ct, login.data.user, login.data.family, '#/c/quiz');
  await sleep(600);
  const startBtn = [...doc.querySelectorAll('.qz-card')].find((c) => /阅读理解/.test(c.textContent));
  check('答题页有阅读理解入口', !!startBtn, [...doc.querySelectorAll('.qz-card .qz-name')].map((n) => n.textContent));
  if (startBtn) {
    const go = startBtn.querySelector('.qz-go');
    if (go) go.click();
    await sleep(1800);
    const psg = doc.querySelector('.qz-psg');
    check('题面显示短文块', !!psg, doc.querySelector('.qz-play') ? 'no .qz-psg' : 'no .qz-play');
    check('短文块有正文', !!(psg && psg.querySelector('.qz-psg-b') && psg.querySelector('.qz-psg-b').textContent.length > 20));
    check('选项单列排版', !!doc.querySelector('.qz-opts.one'), doc.querySelector('.qz-opts') && doc.querySelector('.qz-opts').className);
    const fold = doc.querySelector('#qz_psg_t');
    if (fold) {
      fold.click();
      await sleep(200);
      check('点标题能收起原文', !!doc.querySelector('.qz-psg.closed'));
      fold.click();
      await sleep(200);
      check('再点能展开', !doc.querySelector('.qz-psg.closed'));
    } else {
      check('有收起按钮', false);
    }
  }
  check('前端无脚本错误', errs.length === 0, errs);
  w.close();

  await pool.end();
  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
