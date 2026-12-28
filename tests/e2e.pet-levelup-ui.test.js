/* 宠物升级动画弹窗 E2E
 *
 * 需求：升级提示要「好看 + 有动画」，改成全屏演出弹窗（原来是一个朴素的小 modal）。
 * 覆盖：
 *   1) 普通升级：出现 .lvup-ov，标题 LEVEL UP，等级 Lv.N → Lv.N+1，带宠物立绘/彩带/星屑/光环
 *   2) 点「太棒了」关闭；旧版 .pet-lvup 小弹窗不再出现
 *   3) 升华到少年期（4→5 级）时打上 .is-evo 并标「进化」，且不再叠一层 .evo-overlay
 *   4) 升到满级（9→10 级）时打上 .is-max 并标「满级」
 *   5) 同屏只有一个演出层（连点/连续触发不叠加）
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.pet-levelup-ui.test.js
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
const txt = (el) => (el ? (el.textContent || '').trim() : '');

(async () => {
  console.log('=== 升级动画弹窗测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', {
    nickname: 'LV' + ts, password: 'Admin@123', familyName: 'LV家' + ts,
  });
  check('注册家长', reg.code === 0, reg);
  const pt = reg.data.token;
  const ic = reg.data.family.inviteCode;

  const ch = await api('POST', '/members/child', {
    nickname: '升级娃', grade: 2, avatarKey: 'rat', guardianConsent: true,
  }, pt);
  check('建孩子', ch.code === 0, ch);

  const login = await api('POST', '/auth/child-login', { inviteCode: ic, childId: ch.data.id });
  const ct = login.data.token;
  check('孩子登录', !!ct, login);

  const picked = await api('POST', '/pets/first-pick', { petTemplateId: 1 }, ct);
  check('领养首只宠物', picked.code === 0, picked);

  const pets = await api('GET', '/pets/mine', null, ct);
  const pet = pets.data[0];
  check('名下有宠物', !!pet, pets);
  const petName = pet.pet_name;

  const pool = require('../server/db');
  const need = async (lv) => {
    const [[r]] = await pool.execute('SELECT exp_need FROM level_config WHERE level = ?', [lv]);
    return Number(r.exp_need);
  };
  // 把宠物摆到「再摸一次（+2 经验）就升级」的临界点
  const arm = async (level) => {
    const n = await need(level);
    await pool.execute(
      'UPDATE user_pet SET level = ?, exp = ?, is_active = 1, last_calc_at = NOW() WHERE id = ?',
      [level, n - 2, pet.id]
    );
  };

  // ---------- 1. 普通升级（幼年 2 → 3，不变形态） ----------
  console.log('-- 1. 普通升级 --');
  await arm(2);
  let { w, doc, errs } = await renderPage(ct, login.data.user, login.data.family, '#/c/pet');
  const patBtn = doc.querySelector('button.act-pat');
  check('宠物页有抚摸按钮', !!patBtn);
  patBtn.click();
  await sleep(1600);

  let ov = doc.querySelector('.lvup-ov');
  check('升级弹出演出弹窗', !!ov);
  check('弹窗有 dialog 语义', !!ov && ov.getAttribute('role') === 'dialog');
  check('顶部标 LEVEL UP', txt(ov && ov.querySelector('.lvup-top')) === 'LEVEL UP', txt(ov && ov.querySelector('.lvup-top')));
  check('旧等级 Lv.2', txt(ov && ov.querySelector('.lvup-lv.from')) === 'Lv.2', txt(ov && ov.querySelector('.lvup-lv.from')));
  check('新等级 Lv.3', txt(ov && ov.querySelector('.lvup-lv.to')) === 'Lv.3', txt(ov && ov.querySelector('.lvup-lv.to')));
  check('显示宠物名', txt(ov && ov.querySelector('.lvup-name')) === petName, txt(ov && ov.querySelector('.lvup-name')));
  const art = ov && ov.querySelector('.lvup-art img.pet-3d');
  check('弹窗里有立绘', !!art && /\/assets\/pets\/3d\//.test(art.getAttribute('src') || ''), art && art.getAttribute('src'));
  check('有彩带（22 片）', (ov ? ov.querySelectorAll('.lvup-conf').length : 0) === 22, ov ? ov.querySelectorAll('.lvup-conf').length : 0);
  check('有星屑（10 颗）', (ov ? ov.querySelectorAll('.lvup-dot').length : 0) === 10, ov ? ov.querySelectorAll('.lvup-dot').length : 0);
  check('有扩散光环（3 圈）', (ov ? ov.querySelectorAll('.lvup-ring').length : 0) === 3, ov ? ov.querySelectorAll('.lvup-ring').length : 0);
  check('幼年不误标进化', !!ov && !ov.classList.contains('is-evo'));
  check('幼年不误标满级', !!ov && !ov.classList.contains('is-max'));
  check('旧的小弹窗不再出现', !doc.querySelector('.pet-lvup') && doc.getElementById('modal').classList.contains('hidden'));
  check('只叠了一层演出', doc.querySelectorAll('.lvup-ov').length === 1, doc.querySelectorAll('.lvup-ov').length);
  check('普通升级无脚本错误', errs.length === 0, errs);

  // 点「太棒了」关闭
  const okBtn = ov && ov.querySelector('.lvup-ok');
  check('有「太棒了」按钮', !!okBtn);
  if (okBtn) okBtn.click();
  await sleep(500);
  check('点按钮后弹窗移除', !doc.querySelector('.lvup-ov'));
  w.close();

  // ---------- 2. 进化（4 → 5，幼年→少年） ----------
  console.log('-- 2. 进化时升级 --');
  await arm(4);
  ({ w, doc, errs } = await renderPage(ct, login.data.user, login.data.family, '#/c/pet'));
  doc.querySelector('button.act-pat').click();
  await sleep(1600);
  ov = doc.querySelector('.lvup-ov');
  check('进化时也弹演出', !!ov);
  check('打上进化主题', !!ov && ov.classList.contains('is-evo'));
  const tags = ov ? Array.from(ov.querySelectorAll('.lvup-tag')).map(txt) : [];
  check('标出「进化」', tags.some(t => /进化/.test(t)), tags);
  const art2 = ov && ov.querySelector('.lvup-art img.pet-3d');
  check('立绘换成少年期（空后缀）', !!art2 && /\/pets\/3d\/[a-z]+\.png$/.test(art2.getAttribute('src') || ''), art2 && art2.getAttribute('src'));
  check('不再叠一层旧进化演出', !doc.querySelector('.evo-overlay'));
  check('进化升级无脚本错误', errs.length === 0, errs);
  w.close();

  // ---------- 3. 升到满级（9 → 10） ----------
  console.log('-- 3. 升到满级 --');
  await arm(9);
  ({ w, doc, errs } = await renderPage(ct, login.data.user, login.data.family, '#/c/pet'));
  const patBtn3 = doc.querySelector('button.act-pat');
  check('满级前还能摸（仍在培养中）', !!patBtn3);
  if (patBtn3) patBtn3.click();
  await sleep(1600);
  ov = doc.querySelector('.lvup-ov');
  check('满级时弹演出', !!ov);
  check('打上满级主题', !!ov && ov.classList.contains('is-max'));
  check('新等级 Lv.10', txt(ov && ov.querySelector('.lvup-lv.to')) === 'Lv.10', txt(ov && ov.querySelector('.lvup-lv.to')));
  const tags3 = ov ? Array.from(ov.querySelectorAll('.lvup-tag')).map(txt) : [];
  check('标出「满级」', tags3.some(t => /满级/.test(t)), tags3);
  check('满级升级无脚本错误', errs.length === 0, errs);
  w.close();

  // 满级后自动结束培养：服务端真的把 is_active 置 0
  const [[row]] = await pool.execute('SELECT level, is_active FROM user_pet WHERE id = ?', [pet.id]);
  check('服务端已满级 10', Number(row.level) === 10, row.level);
  check('满级后自动退出培养位', Number(row.is_active) === 0, row.is_active);

  await pool.end();
  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
