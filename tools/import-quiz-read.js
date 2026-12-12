#!/usr/bin/env node
/**
 * 阅读理解题库导入：db/quiz-read/grade{1..6}.json → quiz_passage / quiz_read_question
 *
 * 用法：
 *   node tools/import-quiz-read.js            # 全部年级，校验通过才写库
 *   node tools/import-quiz-read.js 1 6        # 只导一年级和六年级
 *   node tools/import-quiz-read.js --dry-run  # 只校验，不写库
 *
 * 幂等：
 *   篇目按 (title, grade) upsert；每个题组(t.set_no)整组先删后插，
 *   改了某道题重新导一次就同步，不会留下旧题。
 *
 * 校验（任一不过就整体中止，不写库）：
 *   1. 必填：title / body / tag / sets
 *   2. 每组 5 题、seq 1..5 连续
 *   3. 最后一题必须是 theme；word 至少 1 题；infer 至少 1 题
 *   4. answer 必须与 options 里某一项**逐字一致**
 *   5. options 至少 2 项、无重复；judge 题 options 必须是 ["对","错"]
 *   6. 同一年级里 title 不重复
 *   7. 字数建议区间（超了只警告，不拦）
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DATA = path.join(ROOT, 'db', 'quiz-read');
const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const PROD = args.includes('--prod');   // 直接导生产库（192.168.1.188:3366）
const grades = args.filter((a) => /^[1-6]$/.test(a)).map(Number);
const TARGET = grades.length ? grades : [1, 2, 3, 4, 5, 6];

// 各年级正文字数建议区间（不含标点）
// 与设计口径一致：1-2 年级 80~130（短句、一句一意思），3 年级 160~270，
// 4 年级 240~330，5 年级 300~400，6 年级 340~460（不含标点）
const CHAR_RANGE = { 1: [80, 130], 2: [90, 160], 3: [160, 270], 4: [240, 330], 5: [300, 400], 6: [340, 460] };
const CN = /[\u4e00-\u9fa5]/g;
const countChars = (s) => (String(s).match(CN) || []).length;

let errors = 0;
const err = (msg) => { errors++; console.log('  ✗ ' + msg); };

function validate(grade, data) {
  const seen = new Set();
  for (const p of data.passages || []) {
    const tag = `G${grade}《${p.title || '(无题)'}》`;
    if (!p.title || String(p.title).trim() === '') err(`${tag} 缺 title`);
    if (!p.body || String(p.body).trim() === '') err(`${tag} 缺 body`);
    if (seen.has(p.title)) err(`${tag} 标题在本年级重复`);
    seen.add(p.title);
    if (!p.tag) err(`${tag} 缺 tag`);
    if (!Array.isArray(p.sets) || !p.sets.length) err(`${tag} 没有题组`);

    const n = countChars(p.body);
    const [lo, hi] = CHAR_RANGE[grade] || [0, 9999];
    if (n < lo || n > hi) console.log(`  ! ${tag} 正文 ${n} 字，建议 ${lo}~${hi}`);

    for (const s of p.sets || []) {
      const st = `${tag} 第${s.set_no ?? s.setNo}组`;
      if (!s.focus) console.log(`  ! ${st} 缺 focus（本组聚焦点）`);
      const qs = s.questions || [];
      if (qs.length !== 5) err(`${st} 题数 ${qs.length}，应为 5`);
      const seqs = qs.map((q) => q.seq).join(',');
      if (seqs !== '1,2,3,4,5') err(`${st} seq 不连续：${seqs}`);
      if (qs.length && qs[qs.length - 1].dim !== 'theme') err(`${st} 最后一题不是 theme`);
      if (!qs.some((q) => q.dim === 'word')) err(`${st} 缺 word 题`);
      if (!qs.some((q) => q.dim === 'infer')) err(`${st} 缺 infer 题`);

      qs.forEach((q) => {
        const qt = `${st}-${q.seq}`;
        if (!['word', 'extract', 'infer', 'theme'].includes(q.dim)) err(`${qt} dim 非法：${q.dim}`);
        if (!['choice', 'judge', 'blank'].includes(q.qtype)) err(`${qt} qtype 非法：${q.qtype}`);
        if (!q.prompt) err(`${qt} 缺 prompt`);
        const opts = q.options || [];
        if (opts.length < 2) err(`${qt} 选项不足`);
        if (new Set(opts).size !== opts.length) err(`${qt} 选项有重复`);
        if (q.qtype === 'judge' && opts.join('/') !== '对/错') err(`${qt} judge 题选项必须是对/错`);
        if (!opts.includes(q.answer)) err(`${qt} answer「${q.answer}」不在选项里（必须逐字一致）`);
        if (!q.explain) err(`${qt} 缺 explain（讲解）`);
      });
      const prompts = new Set(qs.map((q) => q.prompt));
      if (prompts.size !== qs.length) err(`${st} 组内题干重复`);
    }
  }
}

(async () => {
  console.log('=== 阅读理解题库导入 ' + (DRY ? '(dry-run)' : '') + ' ===');
  // 同一年级可以拆成多个分片：grade1.json + grade1-02.json + grade1-03.json ……
  // 按文件名排序合并，跨分片也校验标题不重复
  const byGrade = new Map();
  for (const g of TARGET) {
    const list = [];
    const base = path.join(DATA, `grade${g}.json`);
    if (fs.existsSync(base)) list.push(base);
    if (fs.existsSync(DATA)) {
      for (const f of fs.readdirSync(DATA).sort()) {
        if (f.startsWith(`grade${g}-`) && f.endsWith('.json')) list.push(path.join(DATA, f));
      }
    }
    if (!list.length) continue;
    const merged = { grade: g, passages: [] };
    for (const f of list) {
      let data;
      try { data = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { err(`${path.basename(f)} 解析失败：${e.message}`); continue; }
      if (data.grade !== undefined && Number(data.grade) !== g) err(`${path.basename(f)} 里的 grade 字段是 ${data.grade}`);
      merged.passages.push(...(data.passages || []));
    }
    byGrade.set(g, merged);
  }
  if (!byGrade.size) { console.log('没有找到 db/quiz-read/grade*.json'); process.exit(1); }

  const loads = [];
  for (const [g, data] of byGrade) { validate(g, data); loads.push({ g, data }); }
  if (errors) { console.log(`\n校验未通过：${errors} 处问题，已中止（未写库）`); process.exit(1); }

  const totalP = loads.reduce((a, x) => a + x.data.passages.length, 0);
  const totalSet = loads.reduce((a, x) => a + x.data.passages.reduce((b, p) => b + p.sets.length, 0), 0);
  const totalQ = loads.reduce((a, x) => a + x.data.passages.reduce((b, p) => b + p.sets.reduce((c, s) => c + s.questions.length, 0), 0), 0);
  console.log(`校验通过：${loads.length} 个年级 / ${totalP} 篇 / ${totalSet} 组 / ${totalQ} 题`);
  if (DRY) { console.log('dry-run：不写库'); process.exit(0); }

  let pool;
  if (PROD) {
    // 生产库：独立连接，不走 server/db（那套永远指向本地）
    const mysql = require('mysql2/promise');
    pool = mysql.createPool({
      host: '192.168.1.188', port: 3366, user: 'root', password: 'root',
      database: 'homepet_points', charset: 'utf8mb4', timezone: '+08:00',
    });
    console.log('--- 目标：生产库 192.168.1.188:3366 ---');
  } else {
    pool = require('../server/db');
  }
  const conn = await pool.getConnection();
  let insP = 0, insQ = 0;
  try {
    await conn.beginTransaction();
    for (const { g, data } of loads) {
      for (const p of data.passages) {
        await conn.execute(
          `INSERT INTO quiz_passage (grade, title, body, char_count, tag, enabled)
             VALUES (?, ?, ?, ?, ?, 1)
           ON DUPLICATE KEY UPDATE body = VALUES(body), char_count = VALUES(char_count),
                                   tag = VALUES(tag), enabled = 1`,
          [g, p.title, p.body, countChars(p.body), p.tag]
        );
        const [[row]] = await conn.execute('SELECT id FROM quiz_passage WHERE title = ? AND grade = ?', [p.title, g]);
        const pid = row.id;
        insP++;
        for (const s of p.sets) {
          const setNo = s.set_no || s.setNo || 1;
          await conn.execute('DELETE FROM quiz_read_question WHERE passage_id = ? AND set_no = ?', [pid, setNo]);
          for (const q of s.questions) {
            await conn.execute(
              `INSERT INTO quiz_read_question
                 (passage_id, set_no, focus, seq, dim, qtype, prompt, options, answer, \`explain\`, enabled)
               VALUES (?, ?, ?, ?, ?, ?, ?, CAST(? AS JSON), ?, ?, 1)`,
              [pid, setNo, s.focus || '', q.seq, q.dim, q.qtype, q.prompt,
               JSON.stringify(q.options), q.answer, q.explain || '']
            );
            insQ++;
          }
        }
      }
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    conn.release();
    await pool.end();
    console.error('导入失败，已回滚：', e.message);
    process.exit(1);
  }
  conn.release();
  await pool.end();
  console.log(`导入完成：篇目 ${insP} 次写入，题目 ${insQ} 道`);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
