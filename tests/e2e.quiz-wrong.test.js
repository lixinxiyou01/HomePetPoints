/* 错题本 E2E 回归
 * 覆盖：答错自动入库（同题累计）、下次出题优先复测（上限 retestMax=6）、
 *       复测答对标记「已复测」且不再优先出题、再错一次重新打开、孩子/家长两端接口与页面。
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.quiz-wrong.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const CFG = require('../server/config');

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
// 口算题在客户端可解，用来制造「满分复测」
function solve(p) {
  let m;
  if ((m = p.match(/^(\d+(?:\.\d+)?) × (\d+(?:\.\d+)?) \+ (\d+(?:\.\d+)?) =$/))) return String(Math.round((m[1] * m[2] + +m[3]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) × (\d+(?:\.\d+)?) - (\d+(?:\.\d+)?) =$/))) return String(Math.round((m[1] * m[2] - m[3]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) \+ (\d+(?:\.\d+)?) =$/))) return String(Math.round((+m[1] + +m[2]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) - (\d+(?:\.\d+)?) =$/))) return String(Math.round((+m[1] - +m[2]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) × (\d+(?:\.\d+)?) =$/))) return String(Math.round(m[1] * m[2] * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) ÷ (\d+(?:\.\d+)?) =$/))) return String(Math.round((m[1] / m[2]) * 100) / 100);
  if ((m = p.match(/^(\d+(?:\.\d+)?) 的 (\d+)% 是$/))) return String(Math.round(m[1] * m[2]) / 100);
  return '';
}
async function renderPage(token, user, family, hash) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  vc.on('error', (...a) => errs.push('console.error ' + a.join(' ')));
  const dom = new JSDOM(HTML, { url: BASE + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token, user, family }));
  // jsdom 不实现音频播放，答题语音会调用 play/pause，这里给个空实现
  w.HTMLMediaElement.prototype.play = () => Promise.resolve();
  w.HTMLMediaElement.prototype.pause = () => {};
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(1400);
  return { w, doc: w.document, errs };
}

(async () => {
  console.log('=== 错题本测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'WP' + ts, password: 'Admin@123', familyName: 'WF' + ts });
  const parentToken = reg.data.token, parentUser = reg.data.user, parentFamily = reg.data.family;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', { nickname: '小错', grade: 3, avatarKey: 'horse', guardianConsent: true }, parentToken)).data;
  const login = (await api('POST', '/auth/child-login', { inviteCode, childId: child.id })).data;
  const ct = login.token;
  const opts = (await api('GET', '/pets/first-pick', null, ct)).data.options || [];
  if (opts.length) await api('POST', '/pets/first-pick', { petTemplateId: opts[0].id }, ct);

  // 1. 一张错 2 题的口算卷 → 错题本 2 条
  const s1 = (await api('POST', '/quiz/start', { type: 'math' }, ct)).data;
  const a1 = s1.questions.map((q) => solve(q.prompt));
  a1[0] = '9999'; a1[5] = '8888';                    // 故意错两题
  const r1 = await api('POST', '/quiz/submit', { token: s1.token, answers: a1 }, ct);
  check('首卷 8/10', r1.data.correct === 8, r1.data.correct);
  const w1 = await api('GET', '/quiz/wrong', null, ct);
  check('错题本接口可用', w1.code === 0, w1.code);
  check('错题自动入库 2 条', w1.data.counts.pending === 2 && w1.data.list.length === 2, w1.data && w1.data.counts);
  check('错题记录题干与答案', w1.data.list.every((x) => x.prompt && x.answer), w1.data.list[0]);
  check('错题按题型统计', (w1.data.byType.find((t) => t.type === 'math') || {}).new === 2, w1.data.byType);

  // 2. 下一张卷子优先复测：错题排在最前且带 retest 标记
  const s2 = (await api('POST', '/quiz/start', { type: 'math' }, ct)).data;
  check('卷子仍是 10 题', s2.total === 10, s2.total);
  check('优先安排 2 道错题复测', s2.retestCount === 2, s2.retestCount);
  const wrongPrompts = w1.data.list.map((x) => x.prompt);
  check('复测题排在卷首', s2.questions.slice(0, 2).every((q) => q.retest === true && wrongPrompts.includes(q.prompt)),
    s2.questions.slice(0, 2));
  check('新题不带复测标记', s2.questions.slice(2).every((q) => !q.retest), s2.questions.slice(2, 4));

  // 3. 复测全对 → 错题本标记已复测，不再占用优先名额
  const r2 = await api('POST', '/quiz/submit', { token: s2.token, answers: s2.questions.map((q) => solve(q.prompt)) }, ct);
  check('复测卷 10/10', r2.data.correct === 10, r2.data.correct);
  check('返回本次销掉 2 题', r2.data.fixedNow === 2, r2.data.fixedNow);
  check('错题本清零待复测', r2.data.wrong.pending === 0 && r2.data.wrong.fixed === 2, r2.data.wrong);
  const w2 = await api('GET', '/quiz/wrong?status=fixed', null, ct);
  check('已复测列表 2 条', w2.data.list.length === 2 && w2.data.list.every((x) => x.status === 'fixed' && x.fixedAt), w2.data.list.map((x) => x.status));
  const s3 = (await api('POST', '/quiz/start', { type: 'math' }, ct)).data;
  check('已复测的题不再优先出', s3.retestCount === 0, s3.retestCount);

  // 4. 复测答错 → 重新回到待复测且累计次数 +1
  //    先用成语题攒一条错题，再在复测里错一次
  const s4 = (await api('POST', '/quiz/start', { type: 'idiom' }, ct)).data;
  const r4 = await api('POST', '/quiz/submit', { token: s4.token, answers: Array(s4.total).fill('错') }, ct);
  check('成语全错入库 10 条', r4.data.wrong.pending === 10, r4.data.wrong);
  const s5 = (await api('POST', '/quiz/start', { type: 'idiom' }, ct)).data;
  check('成语复测最多 6 题（retestMax）', s5.retestCount === 6, s5.retestCount);
  check('复测题带原选项', s5.questions.slice(0, 6).every((q) => (q.options || []).length === 4), s5.questions[0]);
  const r5 = await api('POST', '/quiz/submit', { token: s5.token, answers: Array(s5.total).fill('错') }, ct);
  const pendingN = r5.data.wrong.pending;
  check('又错一次仍是待复测（只增不减）', pendingN >= 10 && r5.data.wrong.fixed === 2, r5.data.wrong);
  const w5 = await api('GET', '/quiz/wrong?status=new', null, ct);
  const repeated = w5.data.list.filter((x) => x.wrongCount >= 2).length;
  check('同题累计答错次数', repeated >= 6, repeated);

  // 5. 家长端：错题本按家庭隔离
  const pw = await api('GET', '/quiz/wrong?childId=' + child.id, null, parentToken);
  check('家长能看孩子错题本', pw.code === 0 && pw.data.counts.pending === pendingN, pw.data && pw.data.counts);
  const reg2 = await api('POST', '/auth/register', { nickname: 'W2' + ts, password: 'Admin@123', familyName: 'W2' + ts });
  const other = await api('GET', '/quiz/wrong?childId=' + child.id, null, reg2.data.token);
  check('别家看不到错题本', other.code !== 0, other.code);
  const fam = await api('GET', '/quiz/family', null, parentToken);
  const k = (fam.data.children || [])[0] || {};
  check('家长概览带错题本计数', k.wrong && k.wrong.pending === pendingN, k.wrong);

  // 6. 孩子端页面：错题本入口 + 弹窗
  let { w, doc, errs } = await renderPage(ct, login.user, login.family, '#/c/quiz');
  const wcard = doc.querySelector('.qwc');
  check('答题页有错题本入口', !!wcard, 'no .qwc');
  check('入口显示待复测数量', wcard ? new RegExp(pendingN + ' 题待复测').test(wcard.textContent) : false, wcard && wcard.textContent);
  const wbtn = doc.getElementById('qz_wrong_open');
  if (wbtn) {
    wbtn.click();
    await sleep(900);
    const mb = doc.getElementById('modal-body');
    check('错题本弹窗打开', !doc.getElementById('modal').classList.contains('hidden'));
    check('弹窗列出全部待复测错题', mb.querySelectorAll('.qw-item').length === pendingN, mb.querySelectorAll('.qw-item').length);
    check('弹窗显示正确答案', /正确答案/.test(mb.textContent || ''));
    check('待复测/已复测分两页', mb.querySelectorAll('[data-qw-st]').length === 2, mb.querySelectorAll('[data-qw-st]').length);
    mb.querySelector('[data-qw-st="fixed"]').click();
    await sleep(700);
    check('已复测页只列已复测的题', mb.querySelectorAll('.qw-item.fixed').length === 2, mb.querySelectorAll('.qw-item.fixed').length);
    // 开一张成语卷：错题本里还有 13 道待复测的成语题，题面要带「错题复测」标记
    const goMath = doc.querySelector('.qz-go[data-qz="idiom"]');
    if (goMath) {
      goMath.click();
      await sleep(1200);
      check('复测题标出「错题复测」', !!doc.querySelector('.qz-retest') && /错题复测/.test(doc.querySelector('.qz-retest').textContent), doc.querySelector('.qz-play') ? 'no .qz-retest' : 'not in play');
    }
    // 6.1 退出答题，把该孩子的错题全部标成已复测（pending=0, fixed>0），
    //     再打开错题本：默认页签应落在「已复测」且直接有列表。
    //     旧 bug：此时拿的是 «待复测» 的空响应，页签高亮已复测但列表为空，要切一下才出数据。
    const ex = doc.getElementById('qz_exit');
    if (ex) {
      ex.click();
      await sleep(400);
      // 退出弹窗改成三选一（换一批题 / 继续答 / 保存退出），这里要的是「保存退出」
      const okBtn = [...doc.querySelectorAll('#modal-actions .btn')].find((b) => /保存退出/.test(b.textContent));
      if (okBtn) okBtn.click();
      await sleep(800);
    }
    const dbc = await mysql.createConnection({ ...CFG.db, connectionLimit: 1 });
    const [flipped] = await dbc.execute("SELECT id FROM quiz_wrong WHERE user_id = ? AND status = 'new'", [child.id]);
    await dbc.execute("UPDATE quiz_wrong SET status = 'fixed', fixed_at = NOW() WHERE user_id = ?", [child.id]);
    const wbtn2 = doc.getElementById('qz_wrong_open');
    check('回到任务列表有错题本入口', !!wbtn2);
    if (wbtn2) {
      wbtn2.click();
      await sleep(1000);
      const mb2 = doc.getElementById('modal-body');
      const onTab = mb2.querySelector('.qw-tab.on');
      check('只剩已复测时默认落在已复测页', !!onTab && onTab.dataset.qwSt === 'fixed', onTab && onTab.textContent);
      check('默认已复测页打开即有数据', mb2.querySelectorAll('.qw-item.fixed').length === pendingN + 2, mb2.querySelectorAll('.qw-item.fixed').length);
      check('默认已复测页不显示空提示', !/还没有/.test((mb2.querySelector('.qw-list') || {}).textContent || ''), (mb2.querySelector('.qw-list') || {}).textContent);
      const closeBtn2 = mb2.parentNode.querySelector('#modal-actions .btn');
      if (closeBtn2) closeBtn2.click();
      await sleep(300);
    }
    // 还原：这批题退回待复测，后面家长端断言仍按 pendingN 计数
    if (flipped.length) {
      await dbc.execute(
        `UPDATE quiz_wrong SET status = 'new', fixed_at = NULL WHERE id IN (${flipped.map(() => '?').join(',')})`,
        flipped.map((r) => r.id)
      );
    }
    await dbc.end();
  }
  check('孩子端无脚本错误', errs.length === 0, errs);
  w.close();

  // 7. 家长端概览：错题本按钮
  ({ w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/overview'));
  const qwBtn = doc.querySelector('[data-qw-open]');
  check('家长概览有错题本按钮', !!qwBtn, 'no [data-qw-open]');
  if (qwBtn) {
    qwBtn.click();
    await sleep(900);
    const mb = doc.getElementById('modal-body');
    check('家长能打开孩子错题本', mb.querySelectorAll('.qw-item').length === pendingN, mb.querySelectorAll('.qw-item').length);
    check('家长错题本含题干', /错/.test(mb.textContent || ''));
  }
  check('家长端无脚本错误', errs.length === 0, errs);
  w.close();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
