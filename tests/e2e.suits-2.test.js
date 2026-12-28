/* 第二弹套装（圣诞节日装 + 学院学生装）E2E 验收
 *
 * 覆盖两套新装扮的完整链路：
 *   1) 商城能买到，avatar_key 图标 512/@128 都在且 HTTP 200
 *   2) 购买 → 穿上：立绘 src 指向新套装图，data-suit 正确
 *   3) 换装弹窗里两套新装都以大图列出（suitArt 路径正确）
 *   4) 少年态无后缀、成年态带 -3 后缀，两种路径资产都存在且 HTTP 200
 *   5) 脱下还原裸宠，新套装退回背包
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.suits-2.test.js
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
const D3 = path.join(__dirname, '..', 'public/assets/pets/3d');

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
async function httpOk(url) {
  try { const r = await fetch(BASE + url, { method: 'GET' }); return r.status === 200; }
  catch (e) { return false; }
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
  console.log('=== 第二弹套装验收（圣诞 / 学生装）===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小明', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 800, reason: '测试充值', idempotencyKey: 's2' + ts }, parentToken);
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;

  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_login = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (__fp_login && __fp_login.available && __fp_login.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_login.options[0].id }, login.token);
  }
  // ---------- 1. 商城上架 + 图标资产 ----------
  console.log('\n[1] 商城上架与图标资产');
  const items = (await api('GET', '/items?category=wear', null, login.token)).data;
  const xmas = items.find((i) => i.code === 'suit_christmas');
  const stu = items.find((i) => i.code === 'suit_student');
  check('圣诞节日装已上架', !!xmas, items.map((i) => i.code).join(','));
  check('学院学生装已上架', !!stu, items.map((i) => i.code).join(','));
  check('圣诞装价格/稀有度正确', xmas && xmas.price === 75 && xmas.rarity === 'rare', xmas && `${xmas.price}/${xmas.rarity}`);
  check('学生装价格/稀有度正确', stu && stu.price === 50 && stu.rarity === 'common', stu && `${stu.price}/${stu.rarity}`);
  // 装扮统一按品级定价：普通 50 / 稀有 75 / 传说(epic) 100
  const TIER_PRICE = { common: 50, rare: 75, epic: 100 };
  const badTier = items.filter((i) => TIER_PRICE[i.rarity] !== i.price);
  check('装扮按品级定价（普通50/稀有75/传说100）', badTier.length === 0,
    badTier.length ? badTier.map((i) => i.code + ':' + i.rarity + '=' + i.price).join(',') : items.map((i) => i.code + '=' + i.price).join(','));
  for (const it of [xmas, stu]) {
    if (!it) continue;
    check(`${it.name} 图标 512 存在`, fs.existsSync(path.join(__dirname, '..', 'public/assets/items', it.avatar_key + '.png')));
    check(`${it.name} 图标 @128 存在`, fs.existsSync(path.join(__dirname, '..', 'public/assets/items', it.avatar_key + '@128.png')));
    check(`${it.name} 图标 HTTP 200`, await httpOk('/assets/items/' + it.avatar_key + '.png'));
  }

  let pet = (await api('GET', '/pets/mine', null, login.token)).data[0];
  const sp = (pet.template && pet.template.species) || 'rat';
  const art = (suf, key) => `/assets/pets/3d/${sp}${suf}-${key}.png`;

  // ---------- 2. 两套都买下，先不穿，看换装弹窗大图 ----------
  console.log('\n[2] 换装弹窗列出两套新装');
  await api('POST', '/items/' + xmas.id + '/buy', { idempotencyKey: 'bx' + ts }, login.token);
  await api('POST', '/items/' + stu.id + '/buy', { idempotencyKey: 'bs' + ts }, login.token);
  const winter = items.find((i) => i.code === 'suit_winter');
  if (winter) await api('POST', '/items/' + winter.id + '/buy', { idempotencyKey: 'bw' + ts }, login.token);
  await setLevel(pet.id, 6);
  let { w, doc, errs } = await renderPetPage(login);
  doc.querySelector('#btn_suit').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(500);
  const picks = Array.from(doc.querySelectorAll('.suit-pick'));
  check('弹窗列出 3 套可选套装', picks.length === 3, picks.length);
  const findCard = (id) => picks.find((c) => { const b = c.querySelector('[data-wearit]'); return b && b.dataset.wearit === String(id); });
  const xPick = findCard(xmas.id);
  const sPick = findCard(stu.id);
  const wPick = winter ? findCard(winter.id) : null;
  check('弹窗有圣诞装卡片', !!xPick, picks.map((p) => { const b = p.querySelector('[data-wearit]'); return b && b.dataset.wearit; }).join(','));
  check('弹窗有学生装卡片', !!sPick, picks.map((p) => { const b = p.querySelector('[data-wearit]'); return b && b.dataset.wearit; }).join(','));
  const xImg = xPick && xPick.querySelector('img.sp-art');
  const sImg = sPick && sPick.querySelector('img.sp-art');
  const wImg = wPick && wPick.querySelector('img.sp-art');
  check('圣诞装卡片显示道具图标', xImg && xImg.getAttribute('src') === '/assets/items/suit_christmas.png', xImg && xImg.getAttribute('src'));
  check('学生装卡片显示道具图标', sImg && sImg.getAttribute('src') === '/assets/items/suit_student.png', sImg && sImg.getAttribute('src'));
  check('冬装卡片显示道具图标', !winter || (wImg && wImg.getAttribute('src') === '/assets/items/suit_winter.png'), wImg && wImg.getAttribute('src'));
  check('圣诞装大图资产存在', fs.existsSync(path.join(D3, `${sp}-christmas.png`)));
  check('学生装大图资产存在', fs.existsSync(path.join(D3, `${sp}-student.png`)));
  check('圣诞装大图 HTTP 200', await httpOk(art('', 'christmas')));
  check('学生装大图 HTTP 200', await httpOk(art('', 'student')));
  check('无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  // ---------- 3. 穿圣诞装 ----------
  console.log('\n[3] 穿上圣诞节日装');
  let r = await api('POST', '/pets/' + pet.id + '/equip', { itemId: xmas.id }, login.token);
  check('穿圣诞装成功', r.code === 0 && r.data.slot === 'body', JSON.stringify(r.data || r.msg));
  ({ w, doc, errs } = await renderPetPage(login));
  const slotBtn = doc.querySelector('#btn_suit');
  check('换装入口显示套装名', slotBtn && slotBtn.textContent.includes('圣诞节日装'), slotBtn && slotBtn.textContent);
  let img = doc.querySelector('img.pet-3d');
  check('立绘换成圣诞装图（少年态无后缀）', img && img.getAttribute('src') === art('', 'christmas'), img && img.getAttribute('src'));
  check('img 带 data-suit=christmas', img && img.dataset.suit === 'christmas', img && img.dataset.suit);
  check('圣诞装态无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  // ---------- 4. 换学生装（旧套装退背包） ----------
  console.log('\n[4] 换成学院学生装');
  r = await api('POST', '/pets/' + pet.id + '/equip', { itemId: stu.id }, login.token);
  check('换学生装成功', r.code === 0, JSON.stringify(r.data || r.msg));
  let inv = (await api('GET', '/items/inventory', null, login.token)).data.filter((i) => i.category === 'wear');
  check('圣诞装退回背包', inv.some((i) => i.code === 'suit_christmas' && i.qty === 1), JSON.stringify(inv.map((i) => i.code)));
  ({ w, doc } = await renderPetPage(login));
  img = doc.querySelector('img.pet-3d');
  check('立绘换成学生装图', img && img.getAttribute('src') === art('', 'student'), img && img.getAttribute('src'));
  check('data-suit=student', img && img.dataset.suit === 'student', img && img.dataset.suit);
  w.close();

  // ---------- 5. 成年态 -3 后缀 ----------
  console.log('\n[5] 成年态套装图带 -3 后缀');
  await setLevel(pet.id, 10);
  ({ w, doc } = await renderPetPage(login));
  img = doc.querySelector('img.pet-3d');
  check('成年态立绘带 -3 后缀', img && img.getAttribute('src') === art('-3', 'student'), img && img.getAttribute('src'));
  check('成年态学生装资产存在', fs.existsSync(path.join(D3, `${sp}-3-student.png`)));
  check('成年态圣诞装资产存在', fs.existsSync(path.join(D3, `${sp}-3-christmas.png`)));
  check('成年态学生装图 HTTP 200', await httpOk(art('-3', 'student')));
  check('成年态圣诞装图 HTTP 200', await httpOk(art('-3', 'christmas')));
  w.close();

  // ---------- 6. 脱下还原 ----------
  console.log('\n[6] 脱下还原裸宠');
  ({ w, doc } = await renderPetPage(login));
  doc.querySelector('#btn_suit').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(400);
  const okBtn = doc.querySelector('#modal-actions .btn-primary');
  check('弹出脱下确认', !!okBtn);
  if (okBtn) { okBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await sleep(1300); }
  const img2 = doc.querySelector('img.pet-3d');
  check('脱下后立绘还原裸宠', img2 && img2.getAttribute('src') === `/assets/pets/3d/${sp}-3.png`, img2 && img2.getAttribute('src'));
  check('脱下后 data-suit 清空', img2 && img2.dataset.suit === '', img2 && img2.dataset.suit);
  inv = (await api('GET', '/items/inventory', null, login.token)).data.filter((i) => i.category === 'wear');
  check('学生装回到背包', inv.some((i) => i.code === 'suit_student' && i.qty === 1), JSON.stringify(inv.map((i) => i.code)));
  w.close();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
