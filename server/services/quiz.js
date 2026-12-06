// 每日答题服务：口算出题（按年级）、诗词接句 / 成语填字 / 识字组词抽题、票据密封、判分
// 设计要点：
//  - 答案绝不下发客户端：题目 + 正确答案一起 AES-256-GCM 封进票据，客户端只拿到密文
//  - 判分、记录、发分全在服务端；发分走 point_transaction 幂等键，一天一类只入账一次
//  - 同一天允许重做（练习），但只有第一次达标会得分
const crypto = require('crypto');
const pool = require('../db');
const config = require('../config');
const { audioOf } = require('./quizAudio');

const TYPES = config.quiz;
const TYPE_KEYS = ['math', 'poem', 'idiom', 'word', 'wordcraft'];
const FILL = '____';
const tokenMinutes = () => Number(TYPES.tokenMinutes) || 120;

// 题目结构版本：题型形态变了就 +1（如英语从填空改四选一 = 2）。
// 续答时票据里的 v 和当前不一致，说明是旧版题面，草稿直接作废重出，
// 否则孩子会一直续到升级前那套老题目上。
const FORMAT = 2;

// ---------------- 票据（AES-256-GCM 密封） ----------------
const KEY = crypto.createHash('sha256').update(String(TYPES.secret)).digest();

function seal(obj) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const data = Buffer.concat([cipher.update(JSON.stringify(obj), 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64url');
}

// opts.ignoreExp：忽略过期校验。只给「服务端自己存下来的草稿票据」用
// （续答时原题重签，题目和答案不变，只是换一张新的有效期）。
function unseal(token, opts) {
  const ignoreExp = !!(opts && opts.ignoreExp);
  try {
    const buf = Buffer.from(String(token || ''), 'base64url');
    if (buf.length < 29) return null;
    const iv = buf.subarray(0, 12);
    const tag = buf.subarray(12, 28);
    const data = buf.subarray(28);
    const decipher = crypto.createDecipheriv('aes-256-gcm', KEY, iv);
    decipher.setAuthTag(tag);
    const out = Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    const obj = JSON.parse(out);
    if (!obj || !obj.exp || (!ignoreExp && obj.exp < Date.now())) return null;
    return obj;
  } catch (e) {
    return null;
  }
}

// ---------------- 通用工具 ----------------
// 北京时间自然日（服务端时区统一 +08:00，这里显式偏移避免依赖系统 TZ）
function beijingDay(d) {
  const t = d ? new Date(d) : new Date();
  const bj = new Date(t.getTime() + 8 * 3600 * 1000);
  return bj.toISOString().slice(0, 10);
}

function normalizeGrade(g) {
  const n = Number(g);
  if (!Number.isFinite(n) || n <= 0) return 2;   // 未填年级按 2 年级出题
  return Math.min(6, Math.max(1, Math.round(n)));
}

// 比对用归一化：去空白、去标点、全角转半角、统一小写
function normKey(s) {
  return String(s == null ? '' : s)
    .replace(/[\uFF01-\uFF5E]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
    .replace(/[\s\u3000]/g, '')
    .replace(/[，。、！？；：""''（）《》〈〉·,.!?;:()\[\]「」『』—…～~\-_]/g, '')
    .toLowerCase();
}

function toNumber(s) {
  const t = String(s == null ? '' : s).replace(/[\s\u3000]/g, '').replace(/[，,]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

const rnd = (min, max) => min + Math.floor(Math.random() * (max - min + 1));
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];
const round2 = (x) => Math.round(x * 100) / 100;
function fmtNum(x) {
  return String(round2(x));
}

// ---------------- 口算出题（按年级） ----------------
// 1 年级：20 以内加减；2 年级：100 以内加减 + 表内乘法；
// 3 年级：三位数加减 + 两/三位数乘一位 + 整除除；4 年级：多位数乘除 + 混合；
// 5 年级：一位小数加减乘；6 年级：小数乘除 + 百分数
function mathItem(grade) {
  const g = normalizeGrade(grade);
  if (g <= 1) {
    if (Math.random() < 0.5) {
      const a = rnd(1, 15), b = rnd(1, 20 - a);
      return { q: `${a} + ${b} =`, a: a + b };
    }
    const a = rnd(2, 20), b = rnd(1, a);
    return { q: `${a} - ${b} =`, a: a - b };
  }
  if (g === 2) {
    // 二年级：100 以内加减 + 表内乘除 + 两步混合（连加连减 / 加减混合 / 乘加乘减）
    // 权重：加减乘除各 20%，两类混合合计 20%（一卷 10 题里大约 2 道两步题，不至于压垮孩子）
    const kind = pickOne(['add', 'sub', 'mul', 'div', 'add', 'sub', 'mul', 'div', 'mixAdd', 'mixMul']);
    if (kind === 'add') {
      const a = rnd(10, 80), b = rnd(5, 100 - a);
      return { q: `${a} + ${b} =`, a: a + b };
    }
    if (kind === 'sub') {
      const a = rnd(20, 99), b = rnd(2, a - 1);
      return { q: `${a} - ${b} =`, a: a - b };
    }
    if (kind === 'mul') {
      const a = rnd(2, 9), b = rnd(2, 9);
      return { q: `${a} × ${b} =`, a: a * b };
    }
    if (kind === 'div') {
      // 表内除法（整除，商和除数都 ≤9）
      const b = rnd(2, 9), q = rnd(2, 9);
      return { q: `${b * q} ÷ ${b} =`, a: q };
    }
    if (kind === 'mixAdd') {
      // 加减混合（两步，结果 1~100）
      if (Math.random() < 0.5) {
        const a = rnd(15, 60), b = rnd(5, 35);
        const c = rnd(2, a + b - 1);          // 保证结果 ≥1
        return { q: `${a} + ${b} - ${c} =`, a: a + b - c };
      }
      const a = rnd(30, 90), b = rnd(2, a - 1);
      const c = rnd(2, 100 - (a - b));        // 保证结果 ≤100
      return { q: `${a} - ${b} + ${c} =`, a: a - b + c };
    }
    // 乘加乘减（表内乘法 + 一位数）
    const a = rnd(2, 9), b = rnd(2, 9);
    if (Math.random() < 0.5) {
      const c = rnd(1, 20);
      return { q: `${a} × ${b} + ${c} =`, a: a * b + c };
    }
    const c = rnd(1, a * b - 1);              // 保证结果 ≥1
    return { q: `${a} × ${b} - ${c} =`, a: a * b - c };
  }
  if (g === 3) {
    const k = rnd(1, 4);
    if (k === 1) {
      const a = rnd(120, 800), b = rnd(30, 199);
      return { q: `${a} + ${b} =`, a: a + b };
    }
    if (k === 2) {
      const a = rnd(200, 999), b = rnd(30, 199);
      return { q: `${a} - ${b} =`, a: a - b };
    }
    if (k === 3) {
      const a = rnd(12, 99), b = rnd(2, 9);
      return { q: `${a} × ${b} =`, a: a * b };
    }
    const b = rnd(2, 9), q = rnd(3, 30);
    return { q: `${b * q} ÷ ${b} =`, a: q };
  }
  if (g === 4) {
    const k = rnd(1, 4);
    if (k === 1) {
      const a = rnd(101, 999), b = rnd(11, 99);
      return { q: `${a} × ${b} =`, a: a * b };
    }
    if (k === 2) {
      const b = rnd(3, 9), q = rnd(11, 99);
      return { q: `${b * q} ÷ ${b} =`, a: q };
    }
    if (k === 3) {
      const a = rnd(3, 9), b = rnd(11, 40), c = rnd(2, 50);
      return { q: `${a} × ${b} + ${c} =`, a: a * b + c };
    }
    const a = rnd(12, 60), b = rnd(11, 30), c = rnd(2, 9);
    return { q: `${a} × ${b} - ${c} =`, a: a * b - c };
  }
  if (g === 5) {
    const k = rnd(1, 3);
    if (k === 1) {
      const a = rnd(1, 90) / 10, b = rnd(1, 60) / 10;
      return { q: `${fmtNum(a)} + ${fmtNum(b)} =`, a: round2(a + b) };
    }
    if (k === 2) {
      const a = rnd(20, 99) / 10, b = rnd(1, 15) / 10;
      return { q: `${fmtNum(a)} - ${fmtNum(b)} =`, a: round2(a - b) };
    }
    const a = rnd(11, 95) / 10, b = rnd(2, 9);
    return { q: `${fmtNum(a)} × ${b} =`, a: round2(a * b) };
  }
  // 6 年级
  const k = rnd(1, 3);
  if (k === 1) {
    const base = rnd(2, 20) * 5, p = pickOne([10, 20, 25, 50, 75, 80]);
    return { q: `${base} 的 ${p}% 是`, a: round2((base * p) / 100) };
  }
  if (k === 2) {
    const a = rnd(11, 99) / 10, b = rnd(11, 99) / 10;
    return { q: `${fmtNum(a)} × ${fmtNum(b)} =`, a: round2(a * b) };
  }
  const b = rnd(2, 9) * 10, a = b * rnd(11, 40) / 10;
  return { q: `${fmtNum(a)} ÷ ${b} =`, a: round2(a / b) };
}

function genMath(grade, n) {
  const out = [];
  const seen = new Set();
  let guard = 0;
  while (out.length < n && guard++ < n * 30) {
    const it = mathItem(grade);
    if (seen.has(it.q)) continue;
    seen.add(it.q);
    out.push(it);
  }
  return out;
}

// ---------------- 题库抽题 ----------------
// 古诗接句：题库里存的是「诗」（quiz_poem），题目每次现场生成 ——
// 随机取一首 → 随机取一个分句 → 随机决定挖掉哪一句，所以同一首诗每次遇到空的位置都可能不同。
const splitClauses = (para) => String(para || '')
  .replace(/[。！？；]+$/, '')
  .split('，')
  .map((s) => s.trim())
  .filter(Boolean);

async function poemRows(grade, want) {
  const g = normalizeGrade(grade);
  // 先按「不超纲太多」抽（年级 + 1 以内），不够 10 首再放宽到全库
  for (const cond of ['grade <= ?', '1=1']) {
    const params = cond === '1=1' ? [] : [Math.min(6, g + 1)];
    const [rows] = await pool.execute(
      `SELECT id, title, author, content, note FROM quiz_poem
        WHERE enabled = 1 AND ${cond}
        ORDER BY RAND() LIMIT 300`,
      params
    );
    // 题库里存在「同题名同作者、内容不同」的行（如《悯农》其一/其二），
    // 抽到同一卷里会显示成两首一样的诗，这里按题名+作者去重
    const seen = new Set();
    const uniq = rows.filter((r) => {
      const k = normKey(String(r.title || '') + '|' + String(r.author || ''));
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (uniq.length >= want) return uniq;
  }
  return [];
}

// 全库分句按字数分组，用来做「同字数」干扰项（长度不一致会被孩子一眼排除）
let clauseCache = { at: 0, data: null };
async function clauseIndex() {
  if (clauseCache.data && Date.now() - clauseCache.at < 10 * 60 * 1000) return clauseCache.data;
  const [rows] = await pool.execute('SELECT content FROM quiz_poem WHERE enabled = 1');
  const map = new Map();
  for (const r of rows) {
    for (const para of String(r.content || '').split('\n')) {
      for (const c of splitClauses(para)) {
        const k = [...c].length;
        if (!map.has(k)) map.set(k, []);
        map.get(k).push(c);
      }
    }
  }
  clauseCache = { at: Date.now(), data: map };
  return map;
}

// 由一首诗生成一道接句题
function poemQuestion(row, byLen) {
  const paras = String(row.content || '').split('\n').map((s) => s.trim()).filter(Boolean);
  const allClauses = [];
  paras.forEach((p) => splitClauses(p).forEach((c) => allClauses.push(c)));
  const freq = new Map();
  allClauses.forEach((c) => freq.set(normKey(c), (freq.get(normKey(c)) || 0) + 1));

  // 候选空位：所在段落至少两个分句、本身 ≥3 字（避免「鹅，鹅，鹅」这种一个字的空），
  // 且全诗只出现一次（否则题干里就露出答案了）
  const cands = [];
  paras.forEach((p) => {
    const cs = splitClauses(p);
    if (cs.length < 2) return;
    cs.forEach((c, i) => {
      const n = [...c].length;
      if (n < 3) return;
      cands.push({ para: p, cs, i, dup: (freq.get(normKey(c)) || 0) > 1 });
    });
  });
  const uniq = cands.filter((x) => !x.dup);
  const pickC = pickOne(uniq.length ? uniq : (cands.length ? cands : [{ para: paras[0], cs: splitClauses(paras[0]), i: 0 }]));
  const { para, cs, i } = pickC;
  if (i >= cs.length) cs.push(FILL);
  const answer = cs[i] || allClauses[0] || '';
  const tail = /[？！]$/.test(para) ? para.slice(-1) : '。';
  const shown = cs.slice();
  shown[i] = FILL;
  const prompt = shown.join('，') + tail;

  // 干扰项：同字数、不同诗、不与答案重复；不够 3 个再放宽到相邻字数
  const len = [...answer].length;
  const seen = new Set([normKey(answer)]);
  const out = [];
  const loose = [];
  byLen.forEach((arr, k) => { if (Math.abs(k - len) <= 2) loose.push(...arr); });
  for (const arr of [byLen.get(len) || [], loose]) {
    for (const c of shuffle(arr)) {
      if (out.length >= 3) break;
      const k = normKey(c);
      if (seen.has(k) || para.includes(c)) continue;
      seen.add(k);
      out.push(c);
    }
    if (out.length >= 3) break;
  }
  return { prompt, answer, distractors: out };
}

// ---------------- 题解 / 释义 ----------------
// 古诗：直接用 quiz_poem.note（现代汉语大意）。若大意里出现了答案整句，宁可不显示，避免泄题。
function poemNote(note, answer) {
  const n = String(note || '').trim();
  if (!n) return '';
  if (answer && n.includes(answer)) return '';
  return n.length > 90 ? n.slice(0, 90) + '…' : n;
}

// 成语：quiz_bank.explain 形如「词：逐字注释。释义。\n出处：…」，
// 这里去掉开头的「词：」、丢掉「防防备；胜尽」这类逐字注释，只留真正的释义；
// 再把答案那个字遮成 ○，否则释义里直接写着答案。
function idiomNote(explain, answer) {
  if (!explain) return '';
  let s = String(explain).split('\n')[0].trim();
  s = s.replace(/^[^：:]{2,8}[：:]\s*/, '').replace(/◇/g, '，');
  const segs = s.split(/[。；]/).map((x) => x.trim()).filter(Boolean);
  // 从末尾往前收集「真正的释义」：带 形容/比喻/指/表示/象 的，或本身够长的；
  // 一碰到「旷开阔」「怡愉快」这类逐字注释就停
  const okSeg = (t) => /[形容比喻指表示象像]/.test(t) || [...t].length >= 8;
  const picked = [];
  for (let i = segs.length - 1; i >= 0; i--) {
    if (!okSeg(segs[i])) break;
    picked.unshift(segs[i]);
  }
  if (!picked.length && segs.length) {
    picked.push(segs.reduce((a, b) => ([...b].length > [...a].length ? b : a)));
  }
  let out = picked.join('。');
  // 释义里直接写着答案字就等于送分，遮成 ○（正好对应题面的空格）
  if (answer && out.includes(answer)) out = out.split(answer).join('○');
  return out.length > 90 ? out.slice(0, 90) + '…' : out;
}

async function pickIdiom(n) {
  const [rows] = await pool.execute(
    `SELECT id, title, author, prompt, answer, hint, \`explain\` FROM quiz_bank
      WHERE type = 'idiom' AND enabled = 1 ORDER BY RAND() LIMIT ?`,
    [n]
  );
  return rows;
}

// ---------------- 英语单词（四选一） ----------------
// 单词库 quiz_word 按年级（1~6）分好。取词顺序：本年级 → 不高于本年级 → 全库，
// 保证低年级词量不足时也能凑满一张卷子，同时不会给一年级出六年级的词。
// 题型两种方向交替：看英语单词选中文意思（en2zh）、看中文意思选英语单词（zh2en）。
async function wordRows(grade, want) {
  const g = normalizeGrade(grade);
  let best = [];
  for (const cond of ['grade = ?', 'grade <= ?', '1=1']) {
    const params = cond === '1=1' ? [] : [g];
    const [rows] = await pool.execute(
      `SELECT id, word, meaning FROM quiz_word
        WHERE enabled = 1 AND ${cond}
        ORDER BY RAND() LIMIT 300`,
      params
    );
    if (rows.length > best.length) best = rows;
    if (rows.length >= want) return rows;
  }
  return best;
}

// ---------------- 识字组词 ----------------
// 题库 quiz_wordcraft：一个常用词 + 挖掉的字 + 3 个同音/形近干扰字。
// 取词顺序同单词题：本年级 → 不高于本年级 → 全库，保证低年级也能凑满一张卷子。
async function wordcraftRows(grade, want) {
  const g = normalizeGrade(grade);
  let best = [];
  for (const cond of ['grade = ?', 'grade <= ?', '1=1']) {
    const params = cond === '1=1' ? [] : [g];
    const [rows] = await pool.execute(
      `SELECT id, word, answer, distractors, meaning FROM quiz_wordcraft
        WHERE enabled = 1 AND ${cond}
        ORDER BY RAND() LIMIT 300`,
      params
    );
    if (rows.length > best.length) best = rows;
    if (rows.length >= want) return rows;
  }
  return best;
}

// 释义里如果直接写着答案字，遮成 ○（和题面的空格对应），避免送分
function craftNote(meaning, answer) {
  const m = String(meaning || '').trim();
  if (!m) return '';
  return answer && m.includes(answer) ? m.split(answer).join('○') : m;
}


// 干扰项：诗词按答案字数接近挑，成语挑单字，保证「长度不一致会被秒猜」不会发生
async function distractors(type, answer, count) {
  const len = [...String(answer)].length;
  const [rows] = await pool.execute(
    `SELECT DISTINCT answer FROM quiz_bank
      WHERE type = ? AND enabled = 1 AND answer <> ?
        AND CHAR_LENGTH(answer) BETWEEN ? AND ?
      ORDER BY RAND() LIMIT 40`,
    [type, answer, Math.max(1, len - 1), len + 1]
  );
  const pool2 = rows.map((r) => r.answer).filter((x) => normKey(x) !== normKey(answer));
  // 去重后取前 count 个
  return [...new Set(pool2)].slice(0, count);
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// ---------------- 错题本 ----------------
// 同一道题（同类型 + 归一化题干）在错题本里只留一条，qkey 作为唯一键
function qkeyOf(type, prompt) {
  return crypto.createHash('sha1').update(String(type) + '|' + normKey(prompt)).digest('hex');
}

function parseOptions(v) {
  let o = v;
  if (typeof o === 'string') { try { o = JSON.parse(o); } catch (e) { o = null; } }
  return Array.isArray(o) ? o.filter((x) => x != null && String(x) !== '') : [];
}

// 组装一次答题：错题本里的题先从前面排（retest=true），不够再补新题
// 返回给客户端的题目（不含答案）+ 封进票据的答案
async function buildQuiz(type, grade, reuse) {
  const conf = TYPES[type];
  const g = normalizeGrade(grade);
  const want = conf.total;
  const used = new Set();
  const usedHints = new Set();
  const items = [];   // 内部结构：{ prompt, answer, kind, options?, hint?, note?, refId?, retest? }

  for (const w of (Array.isArray(reuse) ? reuse : [])) {
    if (items.length >= want) break;
    const prompt = String(w.prompt || '').trim();
    if (!prompt || used.has(normKey(prompt))) continue;
    if (type === 'math') {
      items.push({ prompt, answer: String(w.answer), kind: 'input', retest: true });
    } else if (type === 'word') {
      // 英语错题有两种形态：新版四选一（存了 options）按选择题复测；
      // 旧版填空题没有 options，保持输入题复测，不让孩子已有的错题作废。
      const wOpts = parseOptions(w.options_json);
      if (wOpts.length >= 2) {
        items.push({
          prompt,
          answer: String(w.answer),
          kind: 'choice',
          options: shuffle(wOpts),
          hint: '',
          note: '',
          refId: w.ref_id || 0,
          retest: true,
        });
      } else {
        items.push({ prompt, answer: String(w.answer), kind: 'input', retest: true });
      }
      // 单词复测占用了这个词，新题里就不再重复考同一个单词
      used.add('word:' + normKey(w.answer));
    } else {
      const opts = parseOptions(w.options_json);
      if (opts.length < 2) continue;                 // 老数据缺选项就不复测，避免出废题
      items.push({
        prompt,
        answer: String(w.answer),
        kind: 'choice',
        options: shuffle(opts),
        hint: w.hint || '',
        note: w.note || '',
        refId: w.ref_id || 0,
        retest: true,
      });
      if (w.hint) usedHints.add(normKey(w.hint));
    }
    // 复测题同样带语音：题干是英文就用英文音，中文题干用中文音（口算不播）
    if (type !== 'math') {
      const last = items[items.length - 1];
      if (last) last.speak = { text: prompt, lang: /^[A-Za-z]/.test(prompt) ? 'en' : 'zh' };
    }
    used.add(normKey(prompt));
  }

  if (type === 'math') {
    for (const it of genMath(g, want * 3)) {
      if (items.length >= want) break;
      const k = normKey(it.q);
      if (used.has(k)) continue;
      used.add(k);
      items.push({ prompt: it.q, answer: String(it.a), kind: 'input' });
    }
  } else if (type === 'poem') {
    const byLen = await clauseIndex();
    const rows = await poemRows(g, want * 4);
    for (const row of shuffle(rows)) {
      if (items.length >= want) break;
      const hint = `《${row.title}》${row.author}`;
      const hk = normKey(hint);
      if (usedHints.has(hk)) continue;        // 同题名同作者只出一次
      const q = poemQuestion(row, byLen);
      const k = normKey(q.prompt);
      if (used.has(k)) continue;
      used.add(k);
      usedHints.add(hk);
      items.push({
        prompt: q.prompt,
        answer: q.answer,
        kind: 'choice',
        options: shuffle([q.answer, ...q.distractors]),
        hint,
        note: poemNote(row.note, q.answer),
        refId: row.id,
        speak: { text: q.prompt, lang: 'zh' },
      });
    }
  } else if (type === 'word') {
    // 英语单词四选一：奇偶题交替两个方向，保证一张卷两个方向都有
    //   en2zh：题干是英语单词，选项是中文意思
    //   zh2en：题干是中文意思，选项是英语单词
    const rows = await wordRows(g, want * 4);
    for (const r of shuffle(rows)) {
      if (items.length >= want) break;
      const word = String(r.word || '').trim();
      const meaning = String(r.meaning || '').trim();
      if (!word || !meaning) continue;
      const wk = 'word:' + normKey(word);
      // 同一张卷不考同一个词，也不让两个词共用同一条中文意思（避免同义选项）
      if (used.has(wk) || used.has('m:' + normKey(meaning))) continue;

      const dir = items.length % 2 === 0 ? 'en2zh' : 'zh2en';
      const answer = dir === 'en2zh' ? meaning : word;
      const seen = new Set([normKey(answer)]);
      const opts = [];
      for (const x of shuffle(rows)) {
        if (opts.length >= 3) break;
        if (Number(x.id) === Number(r.id)) continue;
        const val = String((dir === 'en2zh' ? x.meaning : x.word) || '').trim();
        const k = normKey(val);
        if (!k || seen.has(k)) continue;
        // 干扰项去重：英文挡同根变形（play/player），中文挡互相包含（苹果/苹果树）
        if (dir === 'zh2en'
          ? [...seen].some((s) => s && (k.startsWith(s) || s.startsWith(k)))
          : [...seen].some((s) => s && (k.includes(s) || s.includes(k)))) continue;
        seen.add(k);
        opts.push(val);
      }
      if (opts.length < 3) continue;               // 凑不满四选一就不出这题

      used.add(wk);
      used.add('m:' + normKey(meaning));
      items.push({
        prompt: dir === 'en2zh' ? word : meaning,
        answer,
        kind: 'choice',
        options: shuffle([answer, ...opts]),
        hint: '',
        note: '',
        refId: r.id,
        speak: dir === 'en2zh' ? { text: word, lang: 'en' } : { text: meaning, lang: 'zh' },
      });
    }
  } else if (type === 'idiom') {
    const rows = await pickIdiom(want * 3);
    for (const r of shuffle(rows)) {
      if (items.length >= want) break;
      const k = normKey(r.prompt);
      if (used.has(k)) continue;
      used.add(k);
      const ds = await distractors('idiom', r.answer, 3);
      items.push({
        prompt: r.prompt,
        answer: r.answer,
        kind: 'choice',
        options: shuffle([r.answer, ...ds]),
        hint: '',
        note: idiomNote(r.explain, r.answer),
        refId: r.id,
        speak: { text: r.prompt, lang: 'zh' },
      });
    }
  } else if (type === 'wordcraft') {
    const rows = await wordcraftRows(g, want * 3);
    for (const r of shuffle(rows)) {
      if (items.length >= want) break;
      const word = String(r.word || '').trim();
      const ans = String(r.answer || '').trim();
      const pos = word.indexOf(ans);
      if (!word || !ans || pos < 0) continue;
      const uniq = [];
      for (const d of parseOptions(r.distractors)) {
        const ch = String(d).trim();
        if (ch && ch !== ans && [...ch].length === 1 && !uniq.includes(ch)) uniq.push(ch);
      }
      if (uniq.length < 3) continue;             // 干扰项不足，宁可跳过也不出残题
      const prompt = word.slice(0, pos) + '（ ）' + word.slice(pos + ans.length);
      const k = normKey(prompt);
      if (used.has(k)) continue;
      used.add(k);
      items.push({
        prompt,
        answer: ans,
        kind: 'choice',
        options: shuffle([ans, ...uniq.slice(0, 3)]),
        hint: '',
        note: craftNote(r.meaning, ans),
        refId: r.id,
        speak: { text: prompt, lang: 'zh' },
      });
    }
  }

  const questions = items.map((it, i) => {
    const q = { idx: i, kind: it.kind, prompt: it.prompt };
    // 题目语音：只下发预生成过的音频文件，没有就静默不播
    if (it.speak) {
      const audio = audioOf(it.speak.text, it.speak.lang);
      if (audio) q.audio = audio;
    }
    if (it.kind === 'choice') {
      q.options = it.options || [];
      q.hint = it.hint || '';
      q.note = it.note || '';
      if (it.retest) q.retest = true;
    } else if (it.retest) {
      q.retest = true;
    }
    return q;
  });
  return {
    questions,
    answers: items.map((it) => String(it.answer)),
    poemIds: items.map((it) => (it.kind === 'choice' ? (it.refId || 0) : 0)),
    total: items.length,
    retestCount: items.filter((it) => it.retest).length,
  };
}

// ---------------- 判分 ----------------
function isCorrect(type, answer, got) {
  if (got == null || String(got).trim() === '') return false;
  if (type === 'math') {
    const a = toNumber(answer);
    const b = toNumber(got);
    if (a == null || b == null) return normKey(answer) === normKey(got);
    return Math.abs(a - b) < 1e-9;
  }
  return normKey(answer) === normKey(got);
}

module.exports = {
  TYPES,
  TYPE_KEYS,
  FILL,
  FORMAT,
  beijingDay,
  normalizeGrade,
  genMath,
  buildQuiz,
  isCorrect,
  normKey,
  qkeyOf,
  seal,
  unseal,
  tokenMinutes,
};
