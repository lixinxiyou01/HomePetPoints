/* 三阶段立绘 E2E 回归（jsdom + 资产检查）
 * 目的：确保「幼年 / 少年 / 成年」各自加载不同的立绘，而不是同一张图缩放
 * 校验：
 *   1) 每个物种三阶段的 640 / 256 资产都存在且非空
 *   2) app.js 渲染宠物页时按 stage 选择 -1 / 原图 / -3
 *   3) 预览页 13×3 网格的 img 与阶段一一对应
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.stage-art.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const PREVIEW = fs.readFileSync(path.join(__dirname, '..', 'public/pets-preview.html'), 'utf8');
const ZODIAC = fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');
const ART = path.join(__dirname, '..', 'public/assets/pets/3d');

const SPECIES = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake',
  'horse', 'goat', 'monkey', 'rooster', 'dog', 'pig', 'unicorn', 'panda', 'moonfox', 'turtle'];
const SUF = { 1: '-1', 2: '', 3: '-3' };

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + extra); }
}

function fakePet(stage) {
  return {
    id: 1, pet_name: '小豆', level: stage === 1 ? 2 : stage === 2 ? 7 : 12, exp: 10, is_active: 1,
    satiety: 80, mood: 80, clean: 80, color: null,
    stage: { stage, stage_name: '' },
    template: { species: 'rat' },
    equipment: [],
  };
}

async function api(method, p, body, token) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api' + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}

(async () => {
  console.log('=== 三阶段立绘测试 ===');

  // 1. 资产存在性
  let missing = [];
  for (const sp of SPECIES) {
    for (const st of [1, 2, 3]) {
      for (const size of ['', '@256']) {
        const f = path.join(ART, sp + SUF[st] + size + '.png');
        const ok = fs.existsSync(f) && fs.statSync(f).size > 1024;
        if (!ok) missing.push(path.basename(f));
      }
    }
  }
  check('16 物种 × 3 阶段 × 2 尺寸资产齐全', missing.length === 0, missing.join(','));

  // 三阶段文件必须互不相同（大小不同即可说明是独立立绘）
  let sameSize = [];
  for (const sp of SPECIES) {
    const sizes = [1, 2, 3].map((st) => fs.statSync(path.join(ART, sp + SUF[st] + '.png')).size);
    if (new Set(sizes).size < 3) sameSize.push(sp + ':' + sizes.join('/'));
  }
  check('三阶段立绘互不相同', sameSize.length === 0, sameSize.join(' '));

  // 2. app.js 按阶段选图（用真实会话，伪造 pets/mine 以覆盖三个等级段）
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });

  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'SA' + ts, password: 'Admin@123', familyName: 'SA' + ts });
  await api('POST', '/members/child', { nickname: '小豆', grade: 3, avatarKey: 'rat', guardianConsent: true }, reg.data.token);
  const login = (await api('POST', '/auth/child-login', { inviteCode: reg.data.family.inviteCode, avatarKey: 'rat' })).data;
  check('准备真实孩子会话', !!login.token);

  const seen = {};
  for (const st of [1, 2, 3]) {
    const dom = new JSDOM(HTML, {
      url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
    });
    const w = dom.window;
    const payload = { code: 0, msg: 'ok', data: [fakePet(st)] };
    w.fetch = (u, o) => {
      const url = String(u);
      if (url.includes('/api/pets/mine')) {
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(payload) });
      }
      return fetch(url.startsWith('http') ? url : BASE + url, o);
    };
    w.localStorage.setItem('hpp_store', JSON.stringify({
      token: login.token, user: login.user, family: login.family,
    }));
    w.eval(ZODIAC); w.eval(APP);
    await sleep(900);

    const doc = w.document;
    const img = doc.querySelector('.pet-canvas img.pet-3d');
    const wrap = doc.querySelector('.pet-3d-wrap');
    const src = img ? img.getAttribute('src') : '';
    seen[st] = src;
    check(`stage${st} 主舞台使用专属立绘`, src === `/assets/pets/3d/rat${SUF[st]}.png`, src);
    check(`stage${st} 包装层带对应 class`, !!(wrap && wrap.classList.contains('stage-' + st)),
      wrap ? wrap.className : 'no wrap');
    dom.window.close();
  }
  check('三阶段 src 两两不同', new Set(Object.values(seen)).size === 3, JSON.stringify(seen));

  // 3. 预览页 13×3 网格映射（外部脚本不会自动加载，手动注入后执行内联脚本）
  const dom = new JSDOM(PREVIEW, { url: BASE + '/pets-preview', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w2 = dom.window;
  w2.eval(ZODIAC);
  Array.from(w2.document.querySelectorAll('script:not([src])')).forEach((s) => w2.eval(s.textContent));
  await sleep(300);
  const imgs = Array.from(dom.window.document.querySelectorAll('#grid img.pet-3d'));
  check('预览页渲染全部立绘（20 只 × 3 阶段）', imgs.length === 60, imgs.length);
  const bad = imgs.filter((im) => {
    const sp = im.dataset.species, st = Number(im.dataset.stage);
    return im.getAttribute('src') !== `/assets/pets/3d/${sp}${SUF[st]}.png`;
  });
  check('预览页每格按阶段取图', bad.length === 0, bad.slice(0, 3).map((b) => b.getAttribute('src')).join(','));
  dom.window.close();

  check('无脚本错误', errs.length === 0, errs.join(' | '));

  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
