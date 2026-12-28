/* 家长端「孩子宠物」页 E2E 回归（jsdom）
 *
 * 需求：家长可以查看孩子宠物的情况（只读）。
 * 路由 /pets/mine 已支持 ?childId=，后端零改动；本页纯前端新增。
 * 注意：建档即自动领养默认宠物（server/routes/members.js），所以每个孩子都有宠物。
 *
 * 覆盖：
 *   1) 家长打开页面能看到每个孩子的宠物：立绘、名字、等级、形态、EXP、三维状态
 *   2) 立绘 src 指向真实资产且 HTTP 200（含套装态）
 *   3) 「正在培养」徽章只属于 is_active 的那只
 *   4) 只读：页面上没有互动/换装/喂食等操作按钮
 *   5) 多孩子各自成组，互不串数据
 *   6) 侧边栏与底部栏都有「孩子宠物」入口
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.parent-pets.test.js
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
async function httpOk(url) {
  try { const r = await fetch(BASE + url, { method: 'GET' }); return r.status === 200; }
  catch (e) { return false; }
}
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
  await sleep(1000);
  return { w, doc: w.document, errs };
}
async function setLevel(petId, level) {
  const conn = await mysql.createConnection({ ...conf.db });
  await conn.execute('UPDATE user_pet SET level = ?, exp = 0 WHERE id = ?', [level, petId]);
  await conn.end();
}

(async () => {
  console.log('=== 家长端「孩子宠物」测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const parentUser = reg.data.user || null;
  const parentFamily = reg.data.family;
  const inviteCode = reg.data.family.inviteCode;

  // 两个孩子：建档不再送宠物，各自首次登录在十二生肖里免费自选
  const hong = (await api('POST', '/members/child', {
    nickname: '小红', grade: 2, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  const lan = (await api('POST', '/members/child', {
    nickname: '小蓝', grade: 4, avatarKey: 'ox', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', { childId: hong.id, delta: 500, reason: '测试', idempotencyKey: 'pp_' + ts }, parentToken);
  const login = (await api('POST', '/auth/child-login', { inviteCode, childId: hong.id })).data;
  const lanLogin = (await api('POST', '/auth/child-login', { inviteCode, childId: lan.id })).data;

  const emptyPets = (await api('GET', '/pets/mine', null, login.token)).data;
  check('建档不再赠送宠物', Array.isArray(emptyPets) && emptyPets.length === 0, JSON.stringify(emptyPets).slice(0, 80));
  // 各自免费自选一只（小红选子鼠，小蓝选丑牛）
  for (const [sess, species] of [[login, 'rat'], [lanLogin, 'ox']]) {
    const opts = (await api('GET', '/pets/first-pick', null, sess.token)).data;
    const pick = (opts.options || []).find((o) => o.species === species) || (opts.options || [])[0];
    const got = await api('POST', '/pets/first-pick', { petTemplateId: pick.id }, sess.token);
    check('首次免费自选（' + species + '）', got.code === 0, JSON.stringify(got).slice(0, 90));
  }

  // 小红：改名 + 升到少年期，制造可辨识数据
  const mine = (await api('GET', '/pets/mine', null, login.token)).data;
  const pet = mine[0];
  check('自选后拥有宠物', !!pet, JSON.stringify(mine).slice(0, 90));
  const petName = '小闪';
  await api('PATCH', '/pets/' + pet.id + '/name', { name: petName }, login.token);
  await setLevel(pet.id, 6);
  const sp = (pet.template && pet.template.species) || 'rat';
  // 小蓝的宠物（家长侧按 childId 查，确认数据归属）
  const lanPets = (await api('GET', '/pets/mine?childId=' + lan.id, null, parentToken)).data;
  check('小蓝也有自己的宠物', Array.isArray(lanPets) && lanPets.length === 1, JSON.stringify(lanPets).slice(0, 90));

  // ---------- 1. 家长打开页面 ----------
  console.log('\n[1] 家长查看孩子宠物');
  let { w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/pets');
  check('页面标题存在', /孩子宠物/.test(doc.body.textContent), doc.body.textContent.slice(0, 60));
  check('有只读提示', /只读/.test(doc.body.textContent), 'no hint');

  const rows = Array.from(doc.querySelectorAll('.pp-row'));
  check('渲染出 2 个宠物卡（两个孩子各一只）', rows.length === 2, rows.length);
  const hongCard = rows.find((r) => r.textContent.includes(petName));
  check('小红的宠物卡存在（按名字定位）', !!hongCard, rows.map((r) => r.textContent.slice(0, 20)).join(' | '));
  check('显示孩子昵称「小红」与「小蓝」', /小红/.test(doc.body.textContent) && /小蓝/.test(doc.body.textContent), 'missing child name');
  check('显示宠物名字', hongCard && hongCard.textContent.includes(petName), hongCard && hongCard.textContent.slice(0, 60));
  check('显示等级 Lv.6', hongCard && /Lv\.6/.test(hongCard.textContent), hongCard && hongCard.textContent.slice(0, 60));
  check('显示形态徽章', hongCard && !!hongCard.querySelector('.stage-badge'), 'no stage-badge');
  check('显示 EXP', hongCard && /EXP \d+\/\d+/.test(hongCard.textContent), hongCard && hongCard.textContent.slice(0, 80));
  for (const k of ['饱食', '心情', '清洁']) {
    check(`显示三维状态「${k}」`, hongCard && hongCard.textContent.includes(k), 'missing ' + k);
  }
  check('三条状态条都渲染', hongCard && hongCard.querySelectorAll('.stat-line').length === 3, hongCard && hongCard.querySelectorAll('.stat-line').length);
  check('显示出战中徽章', hongCard && hongCard.classList.contains('on') && !!hongCard.querySelector('.tag-ok'), hongCard && hongCard.className);
  check('徽章文案为「正在培养」', hongCard && /正在培养/.test(hongCard.textContent) && !/出战中/.test(hongCard.textContent), hongCard && hongCard.textContent.slice(0, 60));
  check('显示着装信息', hongCard && /👕/.test(hongCard.textContent) && /🎨/.test(hongCard.textContent), hongCard && hongCard.textContent.slice(-60));
  check('页面无脚本错误', errs.length === 0, errs.join(' | '));

  // ---------- 2. 立绘资产 ----------
  console.log('\n[2] 立绘资产');
  const img = hongCard && hongCard.querySelector('img.pet-3d');
  check('立绘 img 存在', !!img, 'no img.pet-3d');
  check('立绘 src 指向裸宠图（未穿套装）',
    !!img && img.getAttribute('src') === `/assets/pets/3d/${sp}.png`,
    img && img.getAttribute('src'));
  check('立绘资产 HTTP 200', !!img && await httpOk(img.getAttribute('src')), img && img.getAttribute('src'));

  // ---------- 3. 只读校验 ----------
  console.log('\n[3] 只读校验');
  check('没有互动按钮', doc.querySelectorAll('[data-act]').length === 0, doc.querySelectorAll('[data-act]').length);
  check('没有换装入口', !doc.getElementById('btn_suit'), 'has btn_suit');
  check('没有配色入口', !doc.getElementById('btn_color'), 'has btn_color');
  check('没有背包', !doc.getElementById('inv_list'), 'has inv_list');

  // ---------- 4. 入口 ----------
  console.log('\n[4] 导航入口');
  const navItem = doc.querySelector('.nav-item[data-h="#/p/pets"]');
  check('侧边栏有「孩子宠物」入口', !!navItem && /孩子宠物/.test(navItem.textContent), !!navItem);
  const tbItem = doc.querySelector('.tabbar .tb[data-h="#/p/pets"]');
  check('底部栏有「孩子宠物」入口', !!tbItem && /孩子宠物/.test(tbItem.textContent), !!tbItem);
  check('底部栏共 5 个入口', doc.querySelectorAll('.tabbar .tb').length === 5, doc.querySelectorAll('.tabbar .tb').length);
  w.close();

  // ---------- 5. 穿套装后家长页同步 ----------
  console.log('\n[5] 穿套装后同步');
  const wear = (await api('GET', '/items?category=wear', null, login.token)).data;
  const winter = wear.find((i) => i.code === 'suit_winter');
  await api('POST', '/items/' + winter.id + '/buy', { idempotencyKey: 'pw_' + ts }, login.token);
  const eq = await api('POST', '/pets/' + pet.id + '/equip', { itemId: winter.id }, login.token);
  check('孩子穿上套装成功', eq.code === 0, JSON.stringify(eq).slice(0, 100));
  ({ w, doc } = await renderPage(parentToken, parentUser, parentFamily, '#/p/pets'));
  const hongCard2 = Array.from(doc.querySelectorAll('.pp-row')).find((r) => r.textContent.includes(petName));
  const img2 = hongCard2 && hongCard2.querySelector('img.pet-3d');
  check('家长页看到套装立绘',
    !!img2 && img2.getAttribute('src') === `/assets/pets/3d/${sp}-winter.png`,
    img2 && img2.getAttribute('src'));
  check('家长页显示套装名', hongCard2 && hongCard2.textContent.includes('冬日毛线装'), hongCard2 && hongCard2.textContent.slice(-70));
  check('套装立绘 HTTP 200', !!img2 && await httpOk(img2.getAttribute('src')), img2 && img2.getAttribute('src'));
  w.close();

  // ---------- 6. 同一孩子多只宠物 ----------
  console.log('\n[6] 同一孩子多只宠物');
  await api('POST', '/points/adjust', { childId: hong.id, delta: 500, reason: '测试2', idempotencyKey: 'pp2_' + ts }, parentToken);
  const tpls = (await api('GET', '/pets/templates', null, login.token)).data;
  const tpl2 = tpls.find((t) => !t.owned);
  check('有未拥有的模板可领养', !!tpl2, JSON.stringify(tpls.map((t) => t.code + ':' + t.owned)).slice(0, 120));
  const adopt2 = await api('POST', '/pets/adopt', { petTemplateId: tpl2.id }, login.token);
  check('领养第二只成功', adopt2.code === 0, JSON.stringify(adopt2).slice(0, 100));
  ({ w, doc } = await renderPage(parentToken, parentUser, parentFamily, '#/p/pets'));
  check('共 3 个宠物卡（小红 2 + 小蓝 1）', doc.querySelectorAll('.pp-row').length === 3, doc.querySelectorAll('.pp-row').length);
  check('出战中徽章只有 2 个（每个孩子 1 只）', doc.querySelectorAll('.pp-row.on').length === 2, doc.querySelectorAll('.pp-row.on').length);
  check('「小红」只出现 1 次（孩子分组标题）', (doc.body.textContent.match(/小红/g) || []).length === 1, (doc.body.textContent.match(/小红/g) || []).length);
  check('「小蓝」只出现 1 次（孩子分组标题）', (doc.body.textContent.match(/小蓝/g) || []).length === 1, (doc.body.textContent.match(/小蓝/g) || []).length);
  w.close();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
