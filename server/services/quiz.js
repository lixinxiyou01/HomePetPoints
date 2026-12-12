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
const TYPE_KEYS = ['math', 'poem', 'idiom', 'word', 'wordcraft', 'read'];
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
// 只取「真正的释义」这一段（不含成语名、不含出处），两种成语题共用
function idiomCore(explain) {
  if (!explain) return '';
  let s = String(explain);
  // 库里少数行没有真换行、只有字面 \n，两种都切
  s = s.replace(/\\n/g, '\n').split('\n')[0].trim();
  s = s.split(/出处[：:]/)[0];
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
  return out.length > 90 ? out.slice(0, 90) + '…' : out;
}

// 填字题的释义：答案那个字遮成 ○（正好对应题面的空格），否则等于送分
function idiomNote(explain, answer) {
  let out = idiomCore(explain);
  if (answer && out.includes(answer)) out = out.split(answer).join('○');
  return out;
}

// 释义选成语题的题干：纯释义。题干里直接写着成语名就等于送分，宁可换一题
function idiomMeaning(explain, title) {
  const out = idiomCore(explain);
  if (!out || [...out].length < 6) return '';
  if (title && out.includes(title)) return '';
  // 题干是给人读的整句，要通顺：带「↑」这类替换符的是脏数据，宁可换一题
  if (/[↑↓□?？]/.test(out)) return '';
  // 有些释义开头混进了逐字注释（「侃侃理直气壮，从容不迫。」「叶公春秋时楚国贵族…」
  // 「六神道家认为…」「株露出地面的树根」），特征是段首字落在成语里，去掉更干净。
  // 真正的释义段一律以「形容 / 比喻 / 指」这类引导词开头，不会误伤。
  const segs = out.split('。').map((x) => x.trim()).filter(Boolean);
  const t = String(title || '');
  const LEAD = /^(形容|比喻|指|表示|用来|引申|泛指|借指|常指|原|现|后|也|多)/;
  const isGloss = (seg) => {
    if (!t || LEAD.test(seg)) return false;
    const head2 = [...seg].slice(0, 2).join('');
    if (head2 && t.startsWith(head2)) return true;                 // 「叶公…」「六神…」「侃侃…」
    const c1 = [...seg][0];
    return !!c1 && t.includes(c1) && [...seg].length <= 14;        // 「株露出地面的树根」
  };
  while (segs.length > 1 && isGloss(segs[0])) segs.shift();
  const clean = segs.join('。');
  return [...clean].length >= 6 ? clean : out;
}

// 释义的字符二元组（去掉标点），用来判「两条释义是不是一个意思」
function bigrams(s) {
  const t = String(s || '').replace(/[，。；：、！？…—（）()「」《》\s]/g, '');
  const arr = [...t];
  const out = new Set();
  for (let i = 0; i < arr.length - 1; i++) out.add(arr[i] + arr[i + 1]);
  return out;
}

function bigramInter(A, B) {
  let n = 0;
  A.forEach((g) => { if (B.has(g)) n++; });
  return n;
}

// 两条释义有多像。意思接近的两个成语不能互为干扰项，否则「两个都对」
// ——比如 瞬息万变 / 千变万化 都算「形容变化极多」，恍然大悟 / 豁然开朗 都算「一下子明白」。
function tooSimilar(A, B) {
  if (A.size < 2 || B.size < 2) return false;
  const inter = bigramInter(A, B);
  if (inter < 2) return false;
  // 2-gram 是「按词共现」的粗代理：重合越多越可能同义。0.25 是抽了十几张卷子试出来的线。
  return inter / Math.min(A.size, B.size) >= 0.25;
}

// 释义选成语的干扰项：别的成语，字数相同、释义不撞车。
// 先挑连一个 2 字片段都不重合的（最不可能「两个都对」），不够再放宽到「不近义即可」。
function idiomOptions(rows, self, title, mean) {
  const len = [...String(title)].length;
  const M = bigrams(mean);
  const seen = new Set([normKey(title)]);
  const clean = [];
  const loose = [];
  for (const x of rows) {
    if (clean.length >= 3) break;
    if (Number(x.id) === Number(self.id)) continue;
    const t = String(x.title || '').trim();
    if (!t || [...t].length !== len) continue;
    const k = normKey(t);
    if (seen.has(k)) continue;
    if (title.includes(t) || t.includes(title)) continue;
    const m2 = idiomCore(x.explain);
    if (!m2) continue;
    const G = bigrams(m2);
    if (tooSimilar(M, G)) continue;                 // 近义，直接不要
    seen.add(k);
    (bigramInter(M, G) === 0 ? clean : loose).push(t);
  }
  return clean.concat(loose).slice(0, 3);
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
async function buildQuiz(type, grade, reuse, ctx) {
  const conf = TYPES[type];
  const g = normalizeGrade(grade);
  const want = conf.total;
  const used = new Set();
  const usedHints = new Set();
  const items = [];   // 内部结构：{ prompt, answer, kind, options?, hint?, note?, refId?, retest? }
  const passages = [];  // 阅读理解：本次卷子用到的短文（正文只出现一次，题目用 pid 引用）
  const readSets = [];  // 本次用到的题组（passage_id + set_no），出题后要记进 quiz_read_set_log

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
        // 错题本没有单独的形态字段，靠题型标签反推（成语的两种形态题干排版不一样）
        iq: w.hint === '看释义选成语' ? 'meaning' : '',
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
    // 两种题混着出（一天仍共 10 题）：
    //   单数位 → 看释义选成语（题干是释义，4 个成语选一个）
    //   双数位 → 成语填字（原题型，挖掉一个字）
    // 多取一批行：释义题凑不出 4 个干净选项就跳过，位置留给填字，保证卷子一定满 10 题。
    // 题库里有整条重复的行（同 title 两份），同一张卷子必须按成语名去重，否则会考两遍。
    const rows = await pickIdiom(want * 6);
    const bag = shuffle(rows);
    const seenTitle = new Set();
    const usedIds = new Set();
    const took = (r) => {
      usedIds.add(Number(r.id));
      const t = normKey(r.title);
      if (t) seenTitle.add(t);
    };
    const taken = (r) => usedIds.has(Number(r.id)) || (r.title && seenTitle.has(normKey(r.title)));
    let made = 0;                                  // 本卷新出的成语题数（决定下题形态）
    const pushFill = async (r) => {
      const k = normKey(r.prompt);
      if (!k || used.has(k)) return false;
      const ds = await distractors('idiom', r.answer, 3);
      if (ds.length < 3) return false;             // 凑不满四选一就不出这题
      used.add(k);
      took(r);
      items.push({
        prompt: r.prompt,
        answer: r.answer,
        kind: 'choice',
        options: shuffle([r.answer, ...ds]),
        hint: '',
        note: idiomNote(r.explain, r.answer),
        refId: r.id,
        iq: 'fill',
        speak: { text: r.prompt, lang: 'zh' },
      });
      return true;
    };
    for (const r of bag) {
      if (items.length >= want) break;
      if (taken(r)) continue;
      const title = String(r.title || '').trim();

      if (made % 2 === 1) {                        // 该出「看释义选成语」了
        const mean = title ? idiomMeaning(r.explain, title) : '';
        if (!mean) continue;
        const mk = normKey(mean);
        if (used.has(mk)) continue;
        const opts = idiomOptions(bag, r, title, mean);
        if (opts.length < 3) continue;
        used.add(mk);
        took(r);
        items.push({
          prompt: mean,
          answer: title,
          kind: 'choice',
          options: shuffle([title, ...opts]),
          hint: '看释义选成语',
          note: '',
          refId: r.id,
          iq: 'meaning',
          speak: { text: mean, lang: 'zh' },
        });
        made++;
        continue;
      }

      if (await pushFill(r)) made++;
    }
    // 兜底：释义题取不到时可能还剩空位，用填字题补满
    if (items.length < want) {
      for (const r of bag) {
        if (items.length >= want) break;
        if (taken(r)) continue;
        if (await pushFill(r)) made++;
      }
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
  } else if (type === 'read') {
    // 阅读理解：一天 2 组、每组 5 题（一天共 10 题）。
    // 排重按「题组」而不是「篇」：同一篇的不同段落出不同题组，30 天内不重复出同一组。
    // 同一天的两组必须来自不同篇，免得孩子一天读两遍同一篇。
    const uid = Number((ctx && ctx.userId) || 0);
    const day = String((ctx && ctx.day) || beijingDay(new Date()));
    let seenSet = new Set();
    if (uid) {
      const [seen] = await pool.execute(
        `SELECT passage_id, set_no FROM quiz_read_set_log
          WHERE user_id = ? AND biz_date >= DATE_SUB(?, INTERVAL 30 DAY)`,
        [uid, day]
      );
      seenSet = new Set((seen || []).map((r) => `${r.passage_id}:${r.set_no}`));
    }

    // 该年级的全部可用题组（一篇可有多组）
    const [grp] = await pool.execute(
      `SELECT p.id AS pid, p.title, p.body, q.set_no AS setNo
         FROM quiz_passage p
         JOIN quiz_read_question q ON q.passage_id = p.id AND q.enabled = 1
        WHERE p.grade = ? AND p.enabled = 1
        GROUP BY p.id, p.title, p.body, q.set_no
        ORDER BY p.id, q.set_no`,
      [g]
    );
    const pool_ = grp || [];
    // 没做过的优先；整个年级的组都做过一轮了，就退化成全部候选里随机（复用最久远的）
    const fresh = pool_.filter((x) => !seenSet.has(`${x.pid}:${x.setNo}`));
    const order = shuffle(fresh.length ? fresh : pool_);

    const pickedPassage = new Set();
    const sets = [];
    for (const x of order) {
      if (sets.length >= 2) break;
      const pid = Number(x.pid);
      if (pickedPassage.has(pid)) continue;   // 同一天不重复同一篇
      pickedPassage.add(pid);
      sets.push(x);
    }

    for (const s of sets) {
      if (items.length >= want) break;
      const [rows] = await pool.execute(
        `SELECT seq, dim, qtype, prompt, options, answer, \`explain\` AS ex
           FROM quiz_read_question
          WHERE passage_id = ? AND set_no = ? AND enabled = 1
          ORDER BY seq`,
        [s.pid, s.setNo]
      );
      if (!rows.length) continue;
      passages.push({ id: Number(s.pid), title: s.title, body: s.body });
      readSets.push({ pid: Number(s.pid), setNo: Number(s.setNo) });
      for (const r of rows) {
        if (items.length >= want) break;
        const opts = parseOptions(r.options);
        if (opts.length < 2) continue;
        items.push({
          prompt: r.prompt,
          answer: String(r.answer),
          kind: 'choice',
          options: shuffle(opts),
          hint: '',
          // note 在答题时就渲染，不能放讲解（会直接露答案依据）；讲解走 ex，答错/按「不会」时才下发
          note: '',
          ex: String(r.ex || ''),
          refId: Number(s.pid),
          pid: Number(s.pid),
          dim: r.dim,
          speak: { text: r.prompt, lang: 'zh' },
        });
      }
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
      if (it.iq) q.iq = it.iq;          // 成语题形态：fill=填字 / meaning=看释义选成语
      if (it.pid) q.pid = it.pid;       // 阅读理解：指向 passages 里的短文
      if (it.dim) q.dim = it.dim;       // 考察维度（字词/提取/推断/主旨），家长端统计用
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
    passages,                        // 阅读理解：本次用到的短文（正文）
    readSets,                        // 阅读理解：本次用到的题组，出题后记进排重表
    // 每题的讲解（只进票据，绝不能随 questions 下发，否则等于把答案依据给客户端）
    explains: items.map((it) => String(it.ex || '')),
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
  idiomMeaning,     // 给 tools/gen-quiz-tts.js 枚举「看释义选成语」的朗读文本
  normKey,
  qkeyOf,
  seal,
  unseal,
  tokenMinutes,
};
