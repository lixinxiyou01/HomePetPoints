// 题目语音：音频由 tools/gen-quiz-tts.py 在构建期用 edge-tts 预生成，
// 放在 public/audio/quiz/ 下，文件名 = sha1(lang|文本) 前 16 位 + '-' + lang + '.mp3'。
// 服务端只下发真实存在的文件；缺音频时题目不带 audio 字段，前端静默不播，不影响答题。
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const DIR = path.join(__dirname, '../../public/audio/quiz');
let cache = null;

function fileNameOf(text, lang) {
  const h = crypto.createHash('sha1').update(String(lang) + '|' + String(text)).digest('hex').slice(0, 16);
  return `${h}-${lang}.mp3`;
}

function fileSet() {
  if (!cache) {
    try { cache = new Set(fs.readdirSync(DIR)); } catch (e) { cache = new Set(); }
  }
  return cache;
}

// 题干里的空缺要读成「什么」，否则 TTS 会把下划线/括号念出来或直接跳过
function speechText(prompt) {
  return String(prompt || '')
    .replace(/_{2,}/g, '什么')
    .replace(/（\s*）/g, '什么')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

// 返回音频文件名（存在才返回），否则 null
function audioOf(prompt, lang) {
  const text = speechText(prompt);
  if (!text) return null;
  const name = fileNameOf(text, lang);
  return fileSet().has(name) ? name : null;
}

module.exports = { DIR, fileNameOf, speechText, audioOf, resetCache: () => { cache = null; } };
