/* 满级宠物换装 E2E（jsdom）
 * 冲突背景：满级宠物不再占培养位（is_active 被清 0），而切换弹窗此前把满级项禁用，
 *          有另一只在培养时满级宠物排不到 pets[0] → 永远点不开 → 没法换装/染色/改名。
 * 现在的口径：点满级宠物只切换「查看」态，不调 /active、不占培养位；
 *            进入它的场景后，换装入口可用，穿戴能落库。
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.pet-maxed-dressup.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const conf = require('../server/config');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const ZODIAC = fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + extra); }
}
async function api(method, p, body, token) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api' + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}
async function setLevel(petId, level) {
  const conn = await mysql.createConnection({ ...conf.db });
  await conn.execute('UPDATE user_pet SET level = ?, exp = 0 WHERE id = ?', [level, petId]);
  await conn.end();
}
async function renderPetPage(session) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: session.token, user: session.user, family: session.family }));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(1100);
  return { w, doc: w.document, errs };
}

(async () => {
  console.log('=== 满级宠物查看 & 换装 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'M' + ts, password: 'Admin@123', familyName: 'MF' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小石头', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 1000, reason: '测试充值', idempotencyKey: 'mx' + ts }, parentToken);
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;

  // 首只免费领养 A（后面把它设满级），再买第二只 B 当培养中的那只
  const fp = (await api('GET', '/pets/first-pick', null, login.token)).data;
  await api('POST', '/pets/first-pick', { petTemplateId: fp.options[0].id }, login.token);
  const tpls = (await api('GET', '/pets/templates', null, login.token)).data;
  const second = tpls.find((t) => t.id !== fp.options[0].id);
  const adopt = await api('POST', '/pets/adopt', { petTemplateId: second.id }, login.token);
  check('领养第二只宠物', adopt.code === 0, adopt);
  const petBId = adopt.data.petId;

  let mine = (await api('GET', '/pets/mine', null, login.token)).data;
  const petA = mine.find((p) => p.pet_template_id !== second.id);
  const petB = mine.find((p) => p.id === petBId);
  check('两只宠物都在', !!petA && !!petB, mine.map((p) => p.id).join(','));

  // A 升到满级（直接改库），B 设为培养中
  await setLevel(petA.id, 10);
  const actB = await api('PATCH', '/pets/' + petB.id + '/active', {}, login.token);
  check('B 开始培养', actB.code === 0, actB);
  mine = (await api('GET', '/pets/mine', null, login.token)).data;
  check('A 已满级且不占培养位', Number(mine.find((p) => p.id === petA.id).is_active) === 0);
  check('培养中的是 B', Number(mine.find((p) => p.id === petB.id).is_active) === 1);

  // 买一套汉服放背包
  const wear = (await api('GET', '/items?category=wear', null, login.token)).data;
  const hanfu = wear.find((w) => w.code === 'suit_hanfu');
  const buy = await api('POST', '/items/' + hanfu.id + '/buy', { idempotencyKey: 'bh_' + ts }, login.token);
  check('购买古风汉服', buy.code === 0, buy);

  // 1. 宠物页默认显示培养中的 B（满级 A 排在后面，点不到就复现 bug）
  let { w, doc, errs } = await renderPetPage(login);
  check('默认主舞台显示培养中的 B', (doc.querySelector('.pet-name') || {}).textContent.includes(petB.pet_name),
    (doc.querySelector('.pet-name') || {}).textContent);
  check('满级 A 不在主舞台（会被排到后面）', !(doc.querySelector('.pet-name') || {}).textContent.includes(petA.pet_name));

  // 2. 打开切换弹窗 → 满级项可点 → 点它只是「查看」
  doc.getElementById('btn_switch_pet').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(250);
  const maxItem = doc.querySelector('#modal-body .ps-item.maxed');
  check('切换弹窗里有满级项 A', !!maxItem && maxItem.querySelector('.ps-name').textContent.trim() === petA.pet_name,
    maxItem && maxItem.querySelector('.ps-name').textContent);
  check('满级项可点（非 disabled）', !!maxItem && !maxItem.disabled);
  maxItem.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(900);
  check('点满级项后主舞台切到 A', (doc.querySelector('.pet-name') || {}).textContent.includes(petA.pet_name),
    (doc.querySelector('.pet-name') || {}).textContent);
  check('点满级项后弹窗关闭', doc.getElementById('modal').classList.contains('hidden'));
  mine = (await api('GET', '/pets/mine', null, login.token)).data;
  check('查看满级宠物不改变培养位（仍是 B）',
    Number(mine.find((p) => p.id === petB.id).is_active) === 1 && Number(mine.find((p) => p.id === petA.id).is_active) === 0,
    mine.map((p) => `${p.id}:${p.is_active}`).join(','));
  check('查看满级宠物不显示互动按钮', doc.querySelectorAll('.pet-scene .scene-acts [data-act]').length === 0);
  check('查看满级宠物有「换装」入口', !!doc.getElementById('btn_suit'));

  // 3. 给满级 A 换装
  doc.getElementById('btn_suit').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(700);
  const pickBtn = doc.querySelector('[data-wearit]');
  check('弹出「选择套装」且列出背包里的汉服', !!pickBtn && /选择套装/.test(doc.getElementById('modal-title').textContent),
    doc.getElementById('modal-title').textContent);
  if (pickBtn) pickBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(1100);
  mine = (await api('GET', '/pets/mine', null, login.token)).data;
  const aAfter = mine.find((p) => p.id === petA.id);
  check('满级 A 身上穿上了汉服',
    (aAfter.equipment || []).some((e) => e.code === 'suit_hanfu'),
    JSON.stringify((aAfter.equipment || []).map((e) => e.code)));
  check('换装后仍不占培养位（B 还在培养）',
    Number(mine.find((p) => p.id === petB.id).is_active) === 1 && Number(aAfter.is_active) === 0);
  const img = doc.querySelector('.pet-scene .pet-canvas img');
  check('主舞台立绘换成套装图', !!img && /-hanfu\.png/.test(img.getAttribute('src') || ''),
    img && img.getAttribute('src'));
  check('换装后主舞台仍是 A', (doc.querySelector('.pet-name') || {}).textContent.includes(petA.pet_name));
  const invAfter = (await api('GET', '/items/inventory', null, login.token)).data.filter((i) => i.category === 'wear' && i.code === 'suit_hanfu');
  check('背包里的汉服已扣掉', !invAfter.some((i) => i.qty > 0), JSON.stringify(invAfter));

  // 4. 从 A 切回 B 培养（点培养中的项只需查看，不发 PATCH）
  doc.getElementById('btn_switch_pet').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(250);
  const bItem = Array.from(doc.querySelectorAll('#modal-body .ps-item')).find((el) => el.querySelector('.ps-name').textContent.trim() === petB.pet_name);
  check('弹窗里能点到 B', !!bItem);
  if (bItem) bItem.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(800);
  check('点 B 后主舞台换成 B', (doc.querySelector('.pet-name') || {}).textContent.includes(petB.pet_name),
    (doc.querySelector('.pet-name') || {}).textContent);
  mine = (await api('GET', '/pets/mine', null, login.token)).data;
  check('切回查看 B 后培养位仍是 B', Number(mine.find((p) => p.id === petB.id).is_active) === 1);
  check('脚本无报错', errs.length === 0, errs.join(' | '));

  w.close();
  console.log(`\n结果：PASS ${pass} / FAIL ${fail}`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
