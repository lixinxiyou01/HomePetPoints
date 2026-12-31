/* 枚举题型所有可能出现的朗读文本，输出 _stagegen/quiz-tts.json 给合成脚本用
 * 运行：NODE_PATH=<ws>/node_modules node tools/gen-quiz-tts.js
 * 题目语音读题干（空缺统一读「什么」）；古诗 / 成语 / 英语还要把「正确答案」也生成一份，
 * 供答对后复读一遍（见 routes/quiz.js /check 的 answerAudio）。
 */
const fs = require('fs');
const path = require('path');
const pool = require('../server/db');
const { normKey, idiomMeaning } = require('../server/services/quiz');
const { speechText, fileNameOf } = require('../server/services/quizAudio');

const splitClauses = (para) => String(para || '')
  .replace(/[。！？；]+$/, '')
  .split('，')
  .map((s) => s.trim())
  .filter(Boolean);

(async () => {
  const items = [];
  const seen = new Set();
  const push = (type, text, lang) => {
    const t = speechText(text);
    if (!t) return;
    const key = lang + '|' + t;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ type, text: t, lang, file: fileNameOf(t, lang) });
  };

  // 英语：单词（英文音）+ 中文释义（中文音）
  const [words] = await pool.execute('SELECT word, meaning FROM quiz_word WHERE enabled = 1');
  words.forEach((r) => {
    push('word', r.word, 'en');
    push('word', r.meaning, 'zh');
  });

  // 成语：两种形态——填字题题干里的 ____ 读成「什么」；看释义选成语把整句释义读出来
  const [idioms] = await pool.execute("SELECT title, prompt, `explain` FROM quiz_bank WHERE type = 'idiom' AND enabled = 1");
  idioms.forEach((r) => {
    push('idiom', r.prompt, 'zh');
    // 答对后复读：释义题答案是成语名，填字题还原成完整成语后也读这个
    push('idiom', r.title, 'zh');
    const mean = idiomMeaning(r.explain, r.title);
    if (mean) push('idiom', mean, 'zh');
  });

  // 识字组词：题干「花（ ）」
  const [crafts] = await pool.execute('SELECT word, answer FROM quiz_wordcraft WHERE enabled = 1');
  crafts.forEach((r) => {
    const w = String(r.word || '');
    const a = String(r.answer || '');
    const pos = w.indexOf(a);
    if (!w || !a || pos < 0) return;
    push('wordcraft', w.slice(0, pos) + '（ ）' + w.slice(pos + a.length), 'zh');
  });

  // 古诗：按 poemQuestion 的规则枚举（每段、每个 ≥3 字且全诗唯一的候选句）
  const [poems] = await pool.execute('SELECT content FROM quiz_poem');
  poems.forEach((r) => {
    const paras = String(r.content || '').split('\n').map((s) => s.trim()).filter(Boolean);
    const all = [];
    paras.forEach((p) => splitClauses(p).forEach((c) => all.push(c)));
    // 答对后复读：每个分句都可能成为正确答案（与 poemQuestion 的候选范围一致）
    all.forEach((c) => push('poem', c, 'zh'));
    const freq = new Map();
    all.forEach((c) => freq.set(normKey(c), (freq.get(normKey(c)) || 0) + 1));
    paras.forEach((p) => {
      const cs = splitClauses(p);
      if (cs.length < 2) return;
      cs.forEach((c, i) => {
        if ([...c].length < 3) return;
        if ((freq.get(normKey(c)) || 0) > 1) return;   // 重复句不作候选，和出题逻辑一致
        const shown = cs.slice();
        shown[i] = '____';
        const tail = /[！？]$/.test(p) ? p.slice(-1) : '。';
        push('poem', shown.join('，') + tail, 'zh');
      });
    });
  });

  const out = path.join(__dirname, '../_stagegen/quiz-tts.json');
  fs.writeFileSync(out, JSON.stringify(items, null, 1), 'utf8');
  const byType = {};
  const byLang = {};
  items.forEach((i) => {
    byType[i.type] = (byType[i.type] || 0) + 1;
    byLang[i.lang] = (byLang[i.lang] || 0) + 1;
  });
  console.log('输出', out);
  console.log('总数', items.length, '按题型', byType, '按语言', byLang);
  await pool.end();
})().catch(async (e) => {
  console.error(e);
  try { await require('../server/db').end(); } catch (_) { /* ignore */ }
  process.exit(1);
});
