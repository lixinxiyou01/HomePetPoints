// 每日答题：状态 / 出题 / 交卷（口算、背诗接句、成语填字、英语单词、识字组词）
// 孩子专属；答案经 AEAD 密封在票据里，只在服务端判分。
const express = require('express');
const crypto = require('crypto');
const router = express.Router();
const pool = require('../db');
const config = require('../config');
const { authenticate, requireParent } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { withTransaction, postTransaction } = require('../services/account');
const { evaluateBadges } = require('../services/badge');
const asyncHandler = require('../utils/handler');
const quiz = require('../services/quiz');
const { audioOf, audioInfo } = require('../services/quizAudio');
const fun = require('../services/fun');

const T = quiz.TYPES;
const keys = quiz.TYPE_KEYS;
// 错题小怪兽：按题型给待复测错题起个怪兽名（纯展示用）
const MONSTER_NAME = { math: '算数怪', poem: '古诗怪', idiom: '成语怪', word: '单词怪', wordcraft: '生字怪', read: '阅读怪' };
const MONSTER_ICON = { math: '👹', poem: '👻', idiom: '🐉', word: '👾', wordcraft: '🦖', read: '🦑' };
const MONSTER_CLEAR_REWARD = 2;

// 取孩子年级和当天成绩概况
async function loadProfile(uid) {
  const [u] = await pool.execute('SELECT grade FROM user WHERE id = ?', [uid]);
  const rawGrade = u.length ? u[0].grade : null;
  const grade = quiz.normalizeGrade(rawGrade);
  const day = quiz.beijingDay();
  const [rows] = await pool.execute(
    `SELECT type, COUNT(*) AS tries, MAX(correct) AS best, MAX(total) AS total,
            MAX(awarded) AS awarded
       FROM quiz_attempt WHERE user_id = ? AND biz_date = ?
      GROUP BY type`,
    [uid, day]
  );
  const today = {};
  for (const r of rows) {
    today[r.type] = {
      tries: Number(r.tries) || 0,
      best: Number(r.best) || 0,
      total: Number(r.total) || 0,
      awarded: Number(r.awarded) || 0,
    };
  }
  return { grade, gradeSet: !!rawGrade, day, today };
}

// 错题本统计：pending = 待复测（会优先出题），fixed = 已复测
async function wrongCounts(uid) {
  const [rows] = await pool.execute(
    'SELECT status, COUNT(*) AS n FROM quiz_wrong WHERE user_id = ? GROUP BY status',
    [uid]
  );
  const out = { pending: 0, fixed: 0 };
  for (const r of rows) {
    if (r.status === 'new') out.pending = Number(r.n) || 0;
    else out.fixed = Number(r.n) || 0;
  }
  out.total = out.pending + out.fixed;
  return out;
}

// 取孩子待复测的错题（出题时优先塞进卷子前面）
async function pendingWrong(uid, type, limit) {
  if (!limit) return [];
  const [rows] = await pool.execute(
    `SELECT qkey, prompt, answer, options_json, hint, note, ref_id, wrong_count
       FROM quiz_wrong
      WHERE user_id = ? AND type = ? AND status = 'new'
      ORDER BY wrong_count DESC, last_wrong_at ASC
      LIMIT ?`,
    [uid, type, limit]
  );
  return rows;
}

// ---------------- 答题进度草稿（中途退出后接着答） ----------------
// 每次作答都往 quiz_draft 写一条（孩子+题型+自然日 唯一）。草稿里存的是本次题面的
// 密封票据：即使票据过了有效期也能解出原题，续答时原样重签一张新有效期即可，
// 题目、答案、选项都不变，孩子看到的还是同一张卷子。
async function loadDraft(uid, type, day) {
  const [rows] = await pool.execute(
    `SELECT token, answers_json, cur, answered, total
       FROM quiz_draft WHERE user_id = ? AND type = ? AND biz_date = ? LIMIT 1`,
    [uid, type, day]
  );
  return rows.length ? rows[0] : null;
}

async function dropDraft(uid, type, day) {
  await pool.execute(
    'DELETE FROM quiz_draft WHERE user_id = ? AND type = ? AND biz_date = ?',
    [uid, type, day]
  );
}

// 票据里的题面 → 下发给客户端的题目结构（与 /start 正常出题保持一致）
function questionsFromPack(pack) {
  const qs = Array.isArray(pack.q) ? pack.q : [];
  // 阅读理解：短文正文只在票据里存一份（ps），题目用 pid 引用，避免同一篇被复制 5 遍
  const ps = Array.isArray(pack.ps) ? pack.ps : [];
  const byId = new Map(ps.map((p) => [Number(p.id), p]));
  return qs.map((q, i) => {
    const kind = q.kind === 'input' ? 'input' : 'choice';
    const o = { idx: i, kind, prompt: String(q.prompt || '') };
    if (kind === 'choice') {
      o.options = Array.isArray(q.options) ? q.options : [];
      o.hint = q.hint || '';
      o.note = q.note || '';
      if (q.iq) o.iq = q.iq;
      if (q.dim) o.dim = q.dim;
      if (q.pid) {
        const p = byId.get(Number(q.pid));
        o.pid = Number(q.pid);
        if (p) o.passage = { title: p.title || '', body: p.body || '' };
      }
    }
    // 续答的卷子也要能播题干：音频按文本现查文件表（票据里不存，免得票据变大）
    const audio = audioOf(o.prompt, /^[A-Za-z]/.test(o.prompt) ? 'en' : 'zh');
    if (audio) o.audio = audio;
    if (q.retest) o.retest = true;
    return o;
  });
}

// 续答：把草稿里的票据重新签一份（题目/答案不变，只换有效期）
function resealPack(pack) {
  return quiz.seal(Object.assign({}, pack, { exp: Date.now() + quiz.tokenMinutes() * 60 * 1000 }));
}

// 今日任务总览
router.get('/status', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'child') return fail(res, Err.FORBIDDEN, '答题只有孩子能玩');
  const prof = await loadProfile(req.user.userId);
  const [acc] = await pool.execute('SELECT balance FROM account WHERE user_id = ?', [req.user.userId]);
  const wrong = await wrongCounts(req.user.userId);
  // 今天还没交卷的草稿：列表上显示「继续 3/10」，也是续答的入口
  const [drows] = await pool.execute(
    `SELECT type, cur, answered, total, updated_at
       FROM quiz_draft WHERE user_id = ? AND biz_date = ?`,
    [req.user.userId, prof.day]
  );
  const drafts = {};
  for (const r of drows) {
    const answered = Number(r.answered) || 0;
    if (answered <= 0) continue;                 // 还没答任何一题就不提示续答
    drafts[r.type] = {
      cur: Number(r.cur) || 0,
      answered,
      total: Number(r.total) || 0,
      updatedAt: r.updated_at,
    };
  }
  const types = keys.map((k) => ({
    type: k,
    name: T[k].name,
    total: T[k].total,
    pass: T[k].pass,
    score: T[k].score,
    mode: T[k].mode,
    today: prof.today[k] || { tries: 0, best: 0, total: 0, awarded: 0 },
  }));
  // 错题小怪兽：待复测的错题最多显示 6 只（复测答对 = 打败一只）
  const [monRows] = await pool.execute(
    `SELECT id, type, wrong_count FROM quiz_wrong
      WHERE user_id = ? AND status = 'new'
      ORDER BY wrong_count DESC, last_wrong_at ASC, id ASC LIMIT 6`,
    [req.user.userId]
  );
  const monsters = monRows.map((r) => ({
    id: r.id, type: r.type,
    name: MONSTER_NAME[r.type] || '小怪兽',
    icon: MONSTER_ICON[r.type] || '👾',
    wrongCount: Number(r.wrong_count) || 1,
  }));
  return ok(res, {
    grade: prof.grade,
    gradeSet: prof.gradeSet,
    day: prof.day,
    balance: acc.length ? acc[0].balance : 0,
    earnedToday: types.reduce((s, t) => s + (t.today.awarded || 0), 0),
    wrong,
    monsters,
    drafts,
    types,
  });
}));

// 开始一次答题：下发题目 + 密封票据
// 如果今天这一类还有没交卷的草稿 → 默认接着上次的卷子继续（resumed=true）；
// 传 fresh=true 则表示「换一批题」，丢掉草稿重新出。
router.post('/start', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'child') return fail(res, Err.FORBIDDEN, '答题只有孩子能玩');
  const type = String((req.body && req.body.type) || '');
  if (!keys.includes(type)) return fail(res, Err.BAD, '题型不合法');
  const prof = await loadProfile(req.user.userId);
  const conf = T[type];
  const fresh = !!(req.body && req.body.fresh);

  if (!fresh) {
    const draft = await loadDraft(req.user.userId, type, prof.day);
    if (draft) {
      const pack = quiz.unseal(draft.token, { ignoreExp: true });
      if (pack && Number(pack.u) === req.user.userId && pack.t === type && pack.d === prof.day
        && Number(pack.v) === quiz.FORMAT) {
        const questions = questionsFromPack(pack);
        const right = Array.isArray(pack.a) ? pack.a : [];
        let saved = draft.answers_json;
        if (typeof saved === 'string') { try { saved = JSON.parse(saved); } catch (e) { saved = null; } }
        const filled = new Array(questions.length).fill('');
        if (Array.isArray(saved)) {
          saved.slice(0, filled.length).forEach((a, i) => { filled[i] = a == null ? '' : String(a); });
        }
        // 已经答过的题把判定结果一并带回去，孩子看到的是「已答、已锁定」而不是空题
        const checked = {};
        for (let i = 0; i < filled.length; i++) {
          if (!String(filled[i]).trim()) continue;
          const helped = filled[i] === '__HELP__';
          checked[i] = { ok: !helped && quiz.isCorrect(type, right[i], filled[i]), answer: right[i], helped };
        }
        const token = resealPack(pack);
        await pool.execute(
          'UPDATE quiz_draft SET token = ? WHERE user_id = ? AND type = ? AND biz_date = ?',
          [token, req.user.userId, type, prof.day]
        );
        return ok(res, {
          token,
          type,
          grade: pack.g,
          total: questions.length,
          passLine: Math.min(conf.pass, questions.length),
          score: conf.score,
          mode: conf.mode,
          questions,
          retestCount: questions.filter((q) => q.retest).length,
          alreadyAwarded: (prof.today[type] || {}).awarded > 0,
          resumed: true,
          answers: filled,
          cur: Number(draft.cur) || 0,
          checked,
        });
      }
      // 票据坏了 / 不是今天的：这条草稿没用了
      await dropDraft(req.user.userId, type, prof.day);
    }
  } else {
    await dropDraft(req.user.userId, type, prof.day);
  }
  // 顺手清掉昨天及更早的草稿，表里不堆垃圾
  await pool.execute('DELETE FROM quiz_draft WHERE user_id = ? AND biz_date < ?', [req.user.userId, prof.day]);

  // 错题优先：先把待复测的错题排进卷子前面（上限 retestMax，留出位置给新题）
  // 阅读理解的错题暂不自动复测：复测得把整篇短文重新下发，票据会成倍变大；
  // 先只记进错题本（家长能看到），后续再做「按 passage 重出正文」的复测。
  const retestMax = Math.max(0, Math.min(conf.total, Number(T.retestMax) || 0));
  const reuse = type === 'read' ? [] : await pendingWrong(req.user.userId, type, retestMax);
  const built = await quiz.buildQuiz(type, prof.grade, reuse, { userId: req.user.userId, day: prof.day });
  if (!built.total) {
    return fail(res, Err.FAIL, type === 'read'
      ? `这个年级（${prof.grade} 年级）还没有阅读理解题，等题库补上再来吧`
      : '题库暂时没有题目，请联系家长');
  }
  const token = quiz.seal({
    j: crypto.randomBytes(9).toString('base64url'),   // 本次题目唯一 id（防同题重复提交）
    v: quiz.FORMAT,                                  // 题面结构版本（续答时校验，旧版草稿自动作废）
    u: req.user.userId,
    f: req.user.familyId,
    t: type,
    d: prof.day,
    g: prof.grade,
    a: built.answers,
    p: built.questions.map((q) => q.prompt),   // 题干随票据走，便于记录作答明细
    // 完整题面（含选项/释义/题型）：交卷时用它写错题本，复测/续答时原样重出
    q: built.questions.map((q, i) => ({
      kind: q.kind,
      prompt: q.prompt,
      options: q.options || null,
      hint: q.hint || '',
      note: q.note || '',
      iq: q.iq || '',                            // 成语题形态（fill / meaning）
      pid: q.pid || 0,                           // 阅读理解：这篇短文的 id
      dim: q.dim || '',                          // 阅读理解：考察维度
      ex: (built.explains || [])[i] || '',        // 讲解（只进票据，答错/「不会」时才下发）
      retest: !!q.retest,
    })),
    pd: built.poemIds || [],                   // 诗词题对应的诗 id（「不会」时取全诗）
    ps: built.passages || [],                  // 阅读理解的短文正文（每题用 pid 引用）
    exp: Date.now() + quiz.tokenMinutes() * 60 * 1000,
  });
  // 阅读理解的题组排重记录：出过的组 30 天内不再出（同一天两组已保证来自不同篇）
  if (type === 'read' && Array.isArray(built.readSets)) {
    for (const s of built.readSets) {
      await pool.execute(
        'INSERT INTO quiz_read_set_log (user_id, passage_id, set_no, biz_date) VALUES (?, ?, ?, ?)',
        [req.user.userId, s.pid, s.setNo, prof.day]
      );
    }
  }
  const psById = new Map((built.passages || []).map((p) => [Number(p.id), p]));
  const outQuestions = built.questions.map((q) => {
    if (!q.pid) return q;
    const p = psById.get(Number(q.pid));
    return p ? Object.assign({}, q, { passage: { title: p.title || '', body: p.body || '' } }) : q;
  });
  return ok(res, {
    token,
    type,
    grade: prof.grade,
    total: built.total,
    passLine: Math.min(T[type].pass, built.total),
    score: T[type].score,
    mode: T[type].mode,
    questions: outQuestions,
    retestCount: built.retestCount || 0,
    alreadyAwarded: (prof.today[type] || {}).awarded > 0,
  });
}));

// 保存答题进度：前端每答一题（以及退出时）调一次，落一条草稿。
// 同一孩子+题型+自然日只有一条，后写覆盖；票据快过期时顺带重签一张新的返回给客户端。
router.post('/progress', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'child') return fail(res, Err.FORBIDDEN, '答题只有孩子能玩');
  const body = req.body || {};
  const pack = quiz.unseal(body.token, { ignoreExp: true });
  if (!pack) return fail(res, Err.BAD, '题目已过期，请重新出题');
  if (Number(pack.u) !== req.user.userId) return fail(res, Err.FORBIDDEN, '票据不属于当前账号');
  const type = String(pack.t || '');
  if (!keys.includes(type)) return fail(res, Err.BAD, '题型不合法');
  const day = quiz.beijingDay();
  // 跨天的卷子不存（第二天重开一份新的）
  if (String(pack.d || '') !== day) return ok(res, { saved: false });
  // 这张卷子已经交过了（进度请求比交卷晚到）→ 别把刚删掉的草稿又写回来
  if (pack.j) {
    const [done] = await pool.execute('SELECT id FROM quiz_attempt WHERE token_id = ? LIMIT 1', [pack.j]);
    if (done.length) {
      await dropDraft(req.user.userId, type, day);
      return ok(res, { saved: false, submitted: true });
    }
  }

  const total = Array.isArray(pack.a) ? pack.a.length : 0;
  const raw = Array.isArray(body.answers) ? body.answers : [];
  const answers = [];
  for (let i = 0; i < total; i++) answers.push(raw[i] == null ? '' : String(raw[i]).slice(0, 64));
  const answered = answers.filter((a) => a.trim()).length;
  let cur = Number(body.cur);
  if (!Number.isInteger(cur) || cur < 0) cur = 0;
  cur = Math.min(cur, Math.max(0, total - 1));

  // 票据剩余不足 10 分钟（或已过期）→ 重签，客户端拿新的继续答，孩子完全无感
  let token = body.token;
  if (!pack.exp || pack.exp - Date.now() < 10 * 60 * 1000) token = resealPack(pack);

  await pool.execute(
    `INSERT INTO quiz_draft (family_id, user_id, type, biz_date, token, answers_json, cur, answered, total)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       token = VALUES(token), answers_json = VALUES(answers_json),
       cur = VALUES(cur), answered = VALUES(answered), total = VALUES(total)`,
    [req.user.familyId, req.user.userId, type, day, token, JSON.stringify(answers), cur, answered, total]
  );
  return ok(res, { saved: true, token, cur, answered, total });
}));

// 交卷：判分 -> 记录 -> 达标发分（一天一类只入账一次）
router.post('/submit', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'child') return fail(res, Err.FORBIDDEN, '答题只有孩子能玩');
  const body = req.body || {};
  const pack = quiz.unseal(body.token);
  if (!pack) {
    if (process.env.QUIZ_DEBUG) console.log('[quiz] unseal failed', typeof body.token, String(body.token || '').length);
    return fail(res, Err.BAD, '题目已过期，请重新出题');
  }
  if (Number(pack.u) !== req.user.userId) return fail(res, Err.FORBIDDEN, '票据不属于当前账号');
  const type = String(pack.t || '');
  if (!keys.includes(type)) return fail(res, Err.BAD, '题型不合法');
  const conf = T[type];

  // 同一张卷子重复提交（网络重试/刷新）→ 直接回放首次结果，不重复判分、不重复计次
  if (pack.j) {
    const [dupRow] = await pool.execute(
      `SELECT id, total, correct, pass_line, awarded, detail_json
         FROM quiz_attempt WHERE token_id = ? LIMIT 1`,
      [pack.j]
    );
    if (dupRow.length) {
      const d = dupRow[0];
      const [acc0] = await pool.execute('SELECT balance FROM account WHERE user_id = ?', [req.user.userId]);
      // 已经交过卷了，草稿没有存在的意义
      await dropDraft(req.user.userId, type, quiz.beijingDay());
      let details0 = d.detail_json;
      if (typeof details0 === 'string') { try { details0 = JSON.parse(details0); } catch (e) { details0 = []; } }
      return ok(res, {
        type,
        name: conf.name,
        total: d.total,
        correct: d.correct,
        passLine: d.pass_line,
        passed: d.correct >= d.pass_line,
        awarded: 0,
        alreadyAwarded: d.awarded > 0,
        alreadySubmitted: true,
        score: conf.score,
        balance: acc0.length ? acc0[0].balance : 0,
        details: details0 || [],
        monsterCleared: false,
        monsterReward: 0,
      });
    }
  }
  const answers = Array.isArray(body.answers) ? body.answers : [];
  const correctAnswers = Array.isArray(pack.a) ? pack.a : [];
  const total = correctAnswers.length;
  const passLine = Math.min(conf.pass, total);
  const day = quiz.beijingDay();

  const details = [];
  let correct = 0;
  const qs = Array.isArray(pack.q) ? pack.q : (Array.isArray(pack.p) ? pack.p.map((p) => ({ prompt: p })) : []);
  for (let i = 0; i < total; i++) {
    const got = answers[i] == null ? '' : String(answers[i]);
    const okFlag = quiz.isCorrect(type, correctAnswers[i], got);
    if (okFlag) correct++;
    const qi = qs[i] || {};
    details.push({
      idx: i,
      prompt: qi.prompt || '',
      got,
      answer: correctAnswers[i],
      ok: okFlag,
      retest: !!qi.retest,
    });
  }
  const passed = correct >= passLine;

  const r = await withTransaction(async (conn) => {
    const [ins] = await conn.execute(
      `INSERT INTO quiz_attempt
         (family_id, user_id, type, biz_date, token_id, grade, total, correct, pass_line, awarded, detail_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`,
      [req.user.familyId, req.user.userId, type, day, pack.j || null, pack.g || null, total, correct, passLine,
        JSON.stringify(details)]
    );
    // 错题本：错的入库（同题累计次数，已复测的重新打开）；对的且本在库里 → 标记已复测
    let fixedNow = 0;
    for (let i = 0; i < details.length; i++) {
      const d = details[i];
      const qi = qs[i] || {};
      // 去重键（qkey）的取法：
      //   单词题 → 用答案（题干带随机挖空，同一个词不该在错题本里出现两次）
      //   阅读题 → 用「篇名|题干」：不同篇目的主旨题题干是同一句「第 1 段主要讲了什么？」，
      //            只按题干会跨篇串题（两条错题被算成同一条）
      //   其余   → 题干
      const qTitle = type === 'read'
        ? (((pack.ps || []).find((p) => Number(p.id) === Number(qi.pid)) || {}).title || '')
        : '';
      const key = quiz.qkeyOf(type,
        type === 'word' ? String(d.answer)
          : type === 'read' ? `${qTitle}|${d.prompt}`
            : d.prompt);
      if (!d.ok) {
        const opts = Array.isArray(qi.options) ? JSON.stringify(qi.options) : null;
        await conn.execute(
          `INSERT INTO quiz_wrong
             (family_id, user_id, type, qkey, prompt, answer, options_json, hint, note, ref_id,
              wrong_count, status, first_wrong_at, last_wrong_at, last_attempt_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'new', NOW(), NOW(), ?)
           ON DUPLICATE KEY UPDATE
             wrong_count = wrong_count + 1,
             status = 'new',
             fixed_at = NULL,
             prompt = VALUES(prompt),
             answer = VALUES(answer),
             options_json = VALUES(options_json),
             hint = VALUES(hint),
             note = VALUES(note),
             ref_id = VALUES(ref_id),
             last_wrong_at = NOW(),
             last_attempt_id = VALUES(last_attempt_id)`,
          [req.user.familyId, req.user.userId, type, key, d.prompt, String(d.answer),
            opts, String(qi.hint || '').slice(0, 120), String(qi.note || qi.ex || '').slice(0, 255),
            Array.isArray(pack.pd) && pack.pd[i] ? Number(pack.pd[i]) : null, ins.insertId]
        );
      } else {
        const [up] = await conn.execute(
          `UPDATE quiz_wrong SET status = 'fixed', fixed_at = NOW()
            WHERE user_id = ? AND qkey = ? AND status = 'new'`,
          [req.user.userId, key]
        );
        if (up.affectedRows) fixedNow++;
      }
    }
    // 错题小怪兽：本次复测答对划掉了一些错题，若待复测清零 → 今日小勇士奖励（每天一次，幂等）
    let monsterCleared = false;
    let monsterReward = 0;
    if (fixedNow > 0) {
      const [pend] = await conn.execute(
        "SELECT COUNT(*) AS c FROM quiz_wrong WHERE user_id = ? AND status = 'new'", [req.user.userId]
      );
      if (Number(pend[0].c) === 0) {
        const mtx = await postTransaction(conn, {
          familyId: req.user.familyId, userId: req.user.userId, delta: MONSTER_CLEAR_REWARD, type: 'bonus',
          ruleName: '打败错题小怪兽', bizType: 'monster', remark: `清空错题小怪兽 +${MONSTER_CLEAR_REWARD}`,
          operatorId: req.user.userId, idempotencyKey: `monster:${req.user.userId}:${day}`,
        });
        monsterCleared = true;
        if (!mtx.duplicated) monsterReward = MONSTER_CLEAR_REWARD;
        await fun.addMilestone(conn, {
          familyId: req.user.familyId, userId: req.user.userId, kind: 'monster', refKey: 'first',
          title: '第一次打败所有错题小怪兽', detail: '错题本里的待复测全部清空', icon: '👾',
        });
      }
    }
    // 成长回忆册：第一次通过某题型 / 第一次满分
    if (passed) {
      await fun.addMilestone(conn, {
        familyId: req.user.familyId, userId: req.user.userId, kind: 'quiz', refKey: type,
        title: `第一次通过「${conf.name}」`, detail: `${correct}/${total} 题达标`, icon: '📚',
      });
      if (correct === total) {
        await fun.addMilestone(conn, {
          familyId: req.user.familyId, userId: req.user.userId, kind: 'perfect', refKey: type,
          title: `「${conf.name}」第一次满分！`, detail: '全部答对，太厉害了', icon: '💯',
        });
      }
    }
    let awarded = 0;
    let duplicated = false;
    if (passed) {
      // 幂等键按「孩子+题型+自然日」：重做练习可以，但当天只入账一次
      const tx = await postTransaction(conn, {
        familyId: req.user.familyId,
        userId: req.user.userId,
        ruleId: null,
        ruleName: `每日${conf.name}`,
        delta: conf.score,
        type: 'bonus',
        bizType: 'quiz',
        bizId: ins.insertId,
        remark: `${conf.name} ${correct}/${total}`,
        operatorId: req.user.userId,
        idempotencyKey: `quiz:${req.user.userId}:${type}:${day}`,
      });
      if (tx.duplicated) duplicated = true;
      else {
        awarded = conf.score;
        await conn.execute('UPDATE quiz_attempt SET awarded = ? WHERE id = ?', [awarded, ins.insertId]);
      }
    }
    return { attemptId: ins.insertId, awarded, duplicated, fixedNow, monsterCleared, monsterReward };
  });

  if (r.awarded > 0) {
    // 徽章评估失败不影响发分结果
    try { await evaluateBadges(req.user.userId, req.user.familyId); } catch (e) { /* ignore */ }
  }
  // 交卷成功 → 清掉这次答题的进度草稿（下次「再练」是全新一份）
  await dropDraft(req.user.userId, type, day);
  const [acc] = await pool.execute('SELECT balance FROM account WHERE user_id = ?', [req.user.userId]);
  return ok(res, {
    type,
    name: conf.name,
    total,
    correct,
    passLine,
    passed,
    awarded: r.awarded,
    alreadyAwarded: r.duplicated,
    score: conf.score,
    balance: acc.length ? acc[0].balance : 0,
    fixedNow: r.fixedNow,      // 本次复测答对、从错题本里销掉几题
    monsterCleared: r.monsterCleared,   // 本次把待复测错题清空了（可领小勇士奖励）
    monsterReward: r.monsterReward,     // 本次实际发放的小勇士奖励（当天已领过则为 0）
    wrong: await wrongCounts(req.user.userId),
    details,
  });
}));

// 单题判分（点选项/回车时立刻给反馈，不写库；交卷仍以 /submit 为准）
// 答错时把正确答案回给客户端，用于「答错了 + 记住了」弹窗
router.post('/check', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'child') return fail(res, Err.FORBIDDEN, '答题只有孩子能玩');
  const body = req.body || {};
  const pack = quiz.unseal(body.token);
  if (!pack) return fail(res, Err.BAD, '题目已过期，请重新出题');
  if (Number(pack.u) !== req.user.userId) return fail(res, Err.FORBIDDEN, '票据不属于当前账号');
  const type = String(pack.t || '');
  if (!keys.includes(type)) return fail(res, Err.BAD, '题型不合法');
  const answers = Array.isArray(pack.a) ? pack.a : [];
  const idx = Number(body.idx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= answers.length) return fail(res, Err.BAD, '题号不合法');
  const qs = Array.isArray(pack.q) ? pack.q : [];
  const qi = qs[idx] || {};
  const got = body.answer == null ? '' : String(body.answer);
  const okFlag = quiz.isCorrect(type, answers[idx], got);
  // 古诗 / 成语 / 英语：答对后把正确答案复读一遍再进下一题（其它题型不复读）
  let answerAudio = null;
  let answerAudioMs = 0;
  if (okFlag && ['poem', 'idiom', 'word'].includes(type)) {
    let speakText = String(answers[idx] || '').trim();
    // 成语填字题答案是单个字：还原成完整成语再读（如 七 + ____上八下 → 七上八下）
    if (type === 'idiom' && /_{2,}/.test(String(qi.prompt || ''))) {
      speakText = String(qi.prompt).replace(/_{2,}/g, speakText);
    }
    if (speakText) {
      const lang = /[\u4e00-\u9fa5]/.test(speakText) ? 'zh' : 'en';
      const info = audioInfo(speakText, lang);
      if (info) { answerAudio = info.file; answerAudioMs = info.ms; }
    }
  }
  return ok(res, {
    idx,
    ok: okFlag,
    answer: answers[idx],
    answerAudio,
    answerAudioMs,
    hint: qi.hint || '',
    // 阅读理解的依据在 ex 里（答题时不给，答错后才连同正确答案一起说明）
    note: qi.note || qi.ex || '',
    last: idx === answers.length - 1,
  });
}));

// 「不会」：本题讲解（诗词给全诗，成语给释义+出处），一并返回该题正确答案
// 讲解必然包含答案，所以按「点过不会 = 这题算错」处理（前端会把该题锁定为错误）
router.post('/help', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'child') return fail(res, Err.FORBIDDEN, '答题只有孩子能玩');
  const body = req.body || {};
  const pack = quiz.unseal(body.token);
  if (!pack) return fail(res, Err.BAD, '题目已过期，请重新出题');
  if (Number(pack.u) !== req.user.userId) return fail(res, Err.FORBIDDEN, '票据不属于当前账号');
  const type = String(pack.t || '');
  if (!keys.includes(type)) return fail(res, Err.BAD, '题型不合法');
  if (type === 'math') return fail(res, Err.BAD, '这道题没有讲解');
  const answers = Array.isArray(pack.a) ? pack.a : [];
  const qs = Array.isArray(pack.q) ? pack.q : (Array.isArray(pack.p) ? pack.p.map((p) => ({ prompt: p })) : []);
  const idx = Number(body.idx);
  if (!Number.isInteger(idx) || idx < 0 || idx >= answers.length) return fail(res, Err.BAD, '题号不合法');
  const prompt = (qs[idx] || {}).prompt || '';
  // 英语单词四选一：按答案里有没有中文判断方向，直接把词义讲清楚
  if (type === 'word') {
    const ans = String(answers[idx] || '');
    const isZh = /[\u4e00-\u9fa5]/.test(ans);
    return ok(res, {
      idx,
      type,
      answer: ans,
      title: '',
      author: '',
      explain: isZh
        ? `${prompt} 的意思是「${ans}」`
        : `「${prompt}」对应的英语单词是 ${ans}`,
    });
  }
  // 识字组词：题干就是挖空词语，直接还原成完整词语 + 释义
  if (type === 'wordcraft') {
    const word = String(prompt || '').replace('（ ）', String(answers[idx] || ''));
    const note = String((qs[idx] || {}).note || '').trim();
    return ok(res, {
      idx,
      type,
      answer: answers[idx],
      title: '',
      author: '',
      explain: note ? `「${word}」：${note}` : `「${word}」：记住这个词的写法，下次就认得啦`,
    });
  }
  // 阅读理解：「不会」时把原文、正确答案和依据一起给出来（依据存在票据的 ex 里）
  if (type === 'read') {
    const qi = qs[idx] || {};
    const pid = Number(qi.pid) || 0;
    const ps = Array.isArray(pack.ps) ? pack.ps : [];
    const p = ps.find((x) => Number(x.id) === pid) || null;
    return ok(res, {
      idx,
      type,
      answer: answers[idx],
      title: p ? (p.title || '') : '',
      author: '',
      explain: qi.ex || '',
      passage: p ? { title: p.title || '', body: p.body || '' } : null,
    });
  }
  let row = null;
  if (type === 'poem') {
    // 诗词题：按票据里的诗 id 取全诗（题目是现场生成的，题库里没有对应题干）
    const pid = Array.isArray(pack.pd) ? Number(pack.pd[idx]) : 0;
    if (pid) {
      const [rows] = await pool.execute(
        'SELECT title, author, content FROM quiz_poem WHERE id = ? LIMIT 1',
        [pid]
      );
      if (rows.length) {
        const r = rows[0];
        row = {
          title: r.title,
          author: r.author,
          explain: String(r.content || '').split('\n').map((s) => s.trim()).filter(Boolean).join('\n'),
        };
      }
    }
  } else if (prompt) {
    const [rows] = await pool.execute(
      'SELECT title, author, hint, `explain` FROM quiz_bank WHERE type = ? AND prompt = ? LIMIT 1',
      [type, prompt]
    );
    row = rows.length ? rows[0] : null;
    // 「看释义选成语」的题干是释义、题库里没有这行，按票据里的题 id 回查
    if (!row && type === 'idiom') {
      const bid = Array.isArray(pack.pd) ? Number(pack.pd[idx]) : 0;
      if (bid) {
        const [r2] = await pool.execute(
          'SELECT title, author, hint, `explain` FROM quiz_bank WHERE id = ? LIMIT 1',
          [bid]
        );
        row = r2.length ? r2[0] : null;
      }
    }
  }
  return ok(res, {
    idx,
    type,
    answer: answers[idx],
    title: row ? row.title : '',
    author: row ? row.author : '',
    explain: row ? (row.explain || '') : '',
  });
}));

// 错题本：孩子看自己的，家长看孩子的
// status: new（待复测，会优先出题）/ fixed（已复测）/ all
router.get('/wrong', authenticate, asyncHandler(async (req, res) => {
  const cid = Number(req.query.childId) || (req.user.role === 'child' ? req.user.userId : 0);
  if (!cid) return fail(res, Err.BAD, '请指定孩子');
  if (req.user.role === 'child' && cid !== req.user.userId) return fail(res, Err.FORBIDDEN, '只能看自己的错题本');
  const [u] = await pool.execute(
    "SELECT id, nickname FROM user WHERE id = ? AND family_id = ? AND role = 'child'",
    [cid, req.user.familyId]
  );
  if (!u.length) return fail(res, Err.NOTFOUND, '孩子不存在');
  const status = ['new', 'fixed', 'all'].includes(String(req.query.status)) ? String(req.query.status) : 'new';
  const counts = await wrongCounts(cid);
  const cond = status === 'all' ? '1=1' : 'status = ?';
  const params = status === 'all' ? [cid] : [cid, status];
  const order = status === 'fixed'
    ? 'fixed_at DESC, id DESC'
    : 'wrong_count DESC, last_wrong_at ASC, id ASC';
  const [rows] = await pool.execute(
    `SELECT id, type, prompt, answer, options_json, hint, note, wrong_count, status,
            first_wrong_at, last_wrong_at, fixed_at
       FROM quiz_wrong WHERE user_id = ? AND ${cond}
      ORDER BY ${order} LIMIT 200`,
    params
  );
  const list = rows.map((r) => {
    let opts = r.options_json;
    if (typeof opts === 'string') { try { opts = JSON.parse(opts); } catch (e) { opts = []; } }
    return {
      id: r.id,
      type: r.type,
      name: T[r.type] ? T[r.type].name : r.type,
      prompt: r.prompt,
      answer: r.answer,
      options: Array.isArray(opts) ? opts : [],
      hint: r.hint || '',
      note: r.note || '',
      wrongCount: Number(r.wrong_count) || 1,
      status: r.status,
      firstWrongAt: r.first_wrong_at,
      lastWrongAt: r.last_wrong_at,
      fixedAt: r.fixed_at,
    };
  });
  const [trows] = await pool.execute(
    'SELECT type, status, COUNT(*) AS n FROM quiz_wrong WHERE user_id = ? GROUP BY type, status',
    [cid]
  );
  const byType = keys.map((k) => {
    const pick = (st) => (trows.find((r) => r.type === k && r.status === st) || {}).n || 0;
    return { type: k, name: T[k].name, new: Number(pick('new')) || 0, fixed: Number(pick('fixed')) || 0 };
  });
  return ok(res, {
    nickname: u[0].nickname,
    status,
    counts,
    byType,
    list,
  });
}));

// 家长端：全家庭孩子某天的答题概况（默认今天）
router.get('/family', authenticate, requireParent, asyncHandler(async (req, res) => {
  const dateParam = String(req.query.date || '');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : quiz.beijingDay();
  const [kids] = await pool.execute(
    "SELECT id, nickname, avatar_key, grade FROM user WHERE family_id = ? AND role = 'child' AND status = 1 ORDER BY id",
    [req.user.familyId]
  );
  const [rows] = await pool.execute(
    `SELECT a.user_id, a.type, COUNT(*) AS tries, MAX(a.correct) AS best,
            MAX(a.total) AS total, MAX(a.awarded) AS awarded, MAX(a.created_at) AS last_at
       FROM quiz_attempt a
       JOIN user u ON u.id = a.user_id
      WHERE u.family_id = ? AND a.biz_date = ?
      GROUP BY a.user_id, a.type`,
    [req.user.familyId, day]
  );
  const byUser = new Map();
  for (const r of rows) {
    if (!byUser.has(r.user_id)) byUser.set(r.user_id, {});
    byUser.get(r.user_id)[r.type] = {
      tries: Number(r.tries) || 0,
      best: Number(r.best) || 0,
      total: Number(r.total) || 0,
      awarded: Number(r.awarded) || 0,
      lastAt: r.last_at,
    };
  }
  const [wrows] = await pool.execute(
    `SELECT user_id, SUM(status = 'new') AS pending, SUM(status = 'fixed') AS fixed
       FROM quiz_wrong WHERE family_id = ? GROUP BY user_id`,
    [req.user.familyId]
  );
  const wrongByUser = new Map(wrows.map((r) => [r.user_id, {
    pending: Number(r.pending) || 0,
    fixed: Number(r.fixed) || 0,
  }]));
  const children = kids.map((k) => {
    const got = byUser.get(k.id) || {};
    const items = keys.map((t) => Object.assign(
      { type: t, name: T[t].name, score: T[t].score, pass: T[t].pass, target: T[t].total },
      got[t] || { tries: 0, best: 0, total: 0, awarded: 0, lastAt: null }
    ));
    return {
      userId: k.id,
      nickname: k.nickname,
      avatarKey: k.avatar_key,
      grade: k.grade,
      items,
      wrong: wrongByUser.get(k.id) || { pending: 0, fixed: 0 },
      doneCount: items.filter((i) => i.awarded > 0).length,
      earned: items.reduce((s, i) => s + i.awarded, 0),
    };
  });
  return ok(res, { date: day, children });
}));

// 家长端：某孩子当天每次作答的明细（含逐题对错）
router.get('/detail', authenticate, asyncHandler(async (req, res) => {
  const cid = Number(req.query.childId) || (req.user.role === 'child' ? req.user.userId : 0);
  if (!cid) return fail(res, Err.BAD, '请指定孩子');
  if (req.user.role === 'child' && cid !== req.user.userId) return fail(res, Err.FORBIDDEN, '只能看自己的记录');
  const [u] = await pool.execute(
    "SELECT id, nickname FROM user WHERE id = ? AND family_id = ? AND role = 'child'",
    [cid, req.user.familyId]
  );
  if (!u.length) return fail(res, Err.NOTFOUND, '孩子不存在');
  const dateParam = String(req.query.date || '');
  const day = /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : quiz.beijingDay();
  // 分题型汇总：练习次数 / 最佳 / 是否已得分（按全量统计，不受下面的取条上限影响）
  const [sumRows] = await pool.execute(
    `SELECT type, COUNT(*) AS tries, MAX(correct) AS best, MAX(total) AS total,
            MAX(awarded) AS awarded, MAX(created_at) AS last_at
       FROM quiz_attempt WHERE user_id = ? AND biz_date = ?
      GROUP BY type`,
    [cid, day]
  );
  const sumMap = new Map(sumRows.map((r) => [r.type, {
    type: r.type,
    name: T[r.type] ? T[r.type].name : r.type,
    score: T[r.type] ? T[r.type].score : 0,
    pass: T[r.type] ? T[r.type].pass : 0,
    target: T[r.type] ? T[r.type].total : 0,
    tries: Number(r.tries) || 0,
    best: Number(r.best) || 0,
    total: Number(r.total) || 0,
    awarded: Number(r.awarded) || 0,
    lastAt: r.last_at,
  }]));
  const types = keys.map((k) => sumMap.get(k) || {
    type: k, name: T[k].name, score: T[k].score, pass: T[k].pass, target: T[k].total,
    tries: 0, best: 0, total: 0, awarded: 0, lastAt: null,
  });
  const attemptsTotal = types.reduce((s, t) => s + t.tries, 0);

  // 明细按天取全量（一天练习很多次时才截断，200 次足够覆盖真实场景）
  const LIMIT = 200;
  const [rows] = await pool.execute(
    `SELECT id, type, total, correct, pass_line, awarded, detail_json, created_at
       FROM quiz_attempt WHERE user_id = ? AND biz_date = ?
      ORDER BY id DESC LIMIT ${LIMIT}`,
    [cid, day]
  );
  const list = rows.map((r) => {
    let details = r.detail_json;
    if (typeof details === 'string') { try { details = JSON.parse(details); } catch (e) { details = []; } }
    return {
      id: r.id,
      type: r.type,
      name: T[r.type] ? T[r.type].name : r.type,
      total: r.total,
      correct: r.correct,
      passLine: r.pass_line,
      passed: r.correct >= r.pass_line,
      awarded: r.awarded,
      createdAt: r.created_at,
      details: Array.isArray(details) ? details : [],
    };
  });
  return ok(res, {
    date: day,
    nickname: u[0].nickname,
    types,
    attemptsTotal,
    truncated: attemptsTotal > list.length,
    list,
  });
}));

module.exports = router;