/* 套装穿戴 E2E 回归（真实后端 + jsdom）
 *
 * 套装化改造（2026-10-24）：单件配饰 SVG 叠加层（gear.js）已整体废弃——
 * 它永远不知道宠物身体的真实轮廓，锚点只能人工猜，实测大面积错位。
 * 新方案：每只宠物 × 每套套装是一张独立立绘，穿戴 = 换 <img> 的 src，零叠加。
 *
 * 覆盖：
 *   1) 幼年期（Lv<5）不能穿套装（套装图只生成到少年/成年）
 *   2) 购买 → 穿上：slot=body、背包扣 1、equipment 只有这一套
 *   3) 立绘换成套装图（src / data-suit），且资产文件真实存在
 *   4) 换装：旧套装自动退回背包，身上仍只有一套
 *   5) 脱下：退回背包、立绘还原成裸宠
 *   6) 成年态（Lv10）套装图路径带 -3 后缀
 *   7) 穿套装时染色被前端拦截（配色板禁用 + toast 提示）
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.equip.test.js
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

// 测试需要少年/成长期的宠物，直接改等级（互动升级太慢，且会消耗道具）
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
  console.log('=== 套装穿戴测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小明', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 800, reason: '测试充值', idempotencyKey: 'eq' + ts }, parentToken);
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;

  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_login = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (__fp_login && __fp_login.available && __fp_login.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_login.options[0].id }, login.token);
  }
  const items = (await api('GET', '/items?category=wear', null, login.token)).data;
  const winter = items.find((i) => i.code === 'suit_winter');
  const hero = items.find((i) => i.code === 'suit_hero');
  check('商城 wear 分类正好 8 套套装', items.length === 8, items.map((i) => i.code).join(','));
  const princess = items.find((i) => i.code === 'suit_princess');
  check('商城有「梦幻公主裙」（传说/100 分）', !!princess && princess.rarity === 'epic' && princess.price === 100,
    princess && princess.rarity + '/' + princess.price);
  check('公主裙图标存在', princess && fs.existsSync(path.join(__dirname, '..', 'public/assets/items', princess.avatar_key + '@128.png')));
  // 16 物种 × 少年/成年 共 32 张立绘必须齐全（缺图会静默回退裸宠，肉眼很难发现）
  const SPECIES = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'goat', 'monkey', 'rooster', 'dog', 'pig', 'unicorn', 'panda', 'moonfox', 'turtle'];
  const missingArt = [];
  for (const s of SPECIES) {
    for (const suf of ['', '-3']) {
      const f = path.join(__dirname, '..', 'public/assets/pets/3d', `${s}${suf}-princess.png`);
      if (!fs.existsSync(f)) missingArt.push(`${s}${suf}-princess.png`);
    }
  }
  check('公主裙 32 张立绘齐全', missingArt.length === 0, missingArt.join(','));

  // 古风汉服：第 7 套，稀有 75 分；立绘按本体气质分男款长袍/女款襦裙，18 物种 × 2 阶段 = 36 张
  const hanfu = items.find((i) => i.code === 'suit_hanfu');
  check('商城有「古风汉服」（普通/50 分）', !!hanfu && hanfu.rarity === 'common' && hanfu.price === 50,
    hanfu && hanfu.rarity + '/' + hanfu.price);
  check('汉服图标存在', !!hanfu && fs.existsSync(path.join(__dirname, '..', 'public/assets/items', hanfu.avatar_key + '@128.png')));
  const HSPECIES = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'goat', 'monkey', 'rooster',
    'dog', 'pig', 'panda', 'unicorn', 'moonfox', 'ragdoll', 'squirrel', 'turtle', 'redpanda'];
  const missingHanfu = [];
  for (const s2 of HSPECIES) {
    for (const suf of ['', '-3']) {
      const f = path.join(__dirname, '..', 'public/assets/pets/3d', `${s2}${suf}-hanfu.png`);
      if (!fs.existsSync(f)) { missingHanfu.push(`${s2}${suf}-hanfu.png`); continue; }
      if (fs.statSync(f).size < 20000) missingHanfu.push(`${s2}${suf}-hanfu.png 过小`);
    }
  }
  check('汉服 38 张立绘齐全', missingHanfu.length === 0, missingHanfu.join(','));

  // 晚礼服：第 8 套，普通 50 分；男款黑色西装、女款深蓝星空及地长裙；19 物种 × 2 阶段 = 38 张
  const evening = items.find((i) => i.code === 'suit_evening');
  check('商城有「晚礼服」（普通/50 分）', !!evening && evening.rarity === 'common' && evening.price === 50,
    evening && evening.rarity + '/' + evening.price);
  check('晚礼服图标存在', !!evening && fs.existsSync(path.join(__dirname, '..', 'public/assets/items', evening.avatar_key + '@128.png')));
  const ESPECIES = ['rat', 'ox', 'tiger', 'rabbit', 'dragon', 'snake', 'horse', 'goat', 'monkey', 'rooster',
    'dog', 'pig', 'panda', 'unicorn', 'moonfox', 'ragdoll', 'squirrel', 'turtle', 'capybara', 'redpanda'];
  const missingEvening = [];
  for (const s3 of ESPECIES) {
    for (const suf of ['', '-3']) {
      const f = path.join(__dirname, '..', 'public/assets/pets/3d', `${s3}${suf}-evening.png`);
      if (!fs.existsSync(f)) { missingEvening.push(`${s3}${suf}-evening.png`); continue; }
      if (fs.statSync(f).size < 20000) missingEvening.push(`${s3}${suf}-evening.png 过小`);
    }
  }
  check('晚礼服 40 张立绘齐全', missingEvening.length === 0, missingEvening.join(','));

  let pet = (await api('GET', '/pets/mine', null, login.token)).data[0];
  const sp = (pet.template && pet.template.species) || 'rat';
  const art = (suf, key) => `/assets/pets/3d/${sp}${suf}${key ? '-' + key : ''}.png`;

  // --- 1. 幼年期不能穿 ---
  console.log('\n[1] 幼年期拦截');
  await api('POST', '/items/' + winter.id + '/buy', { idempotencyKey: 'bw' + ts }, login.token);
  let r = await api('POST', '/pets/' + pet.id + '/equip', { itemId: winter.id }, login.token);
  check('幼年期（Lv1）穿套装被拒', r.code !== 0 && /幼年/.test(r.msg), r.code + ' ' + r.msg);

  // --- 2. 升到少年态后穿上 ---
  console.log('\n[2] 少年态购买并穿上冬装');
  await setLevel(pet.id, 6);
  r = await api('POST', '/pets/' + pet.id + '/equip', { itemId: winter.id }, login.token);
  check('穿冬装成功', r.code === 0 && r.data.slot === 'body', JSON.stringify(r.data || r.msg));
  let inv = (await api('GET', '/items/inventory', null, login.token)).data.filter((i) => i.category === 'wear');
  check('穿戴后背包扣 1（qty=0 的行不再返回）', inv.length === 0, JSON.stringify(inv));
  pet = (await api('GET', '/pets/mine', null, login.token)).data[0];
  check('equipment 只有这一套', (pet.equipment || []).length === 1 && pet.equipment[0].code === 'suit_winter',
    JSON.stringify(pet.equipment));

  // --- 3. 立绘换成套装图 ---
  console.log('\n[3] 套装态渲染');
  let { w, doc, errs } = await renderPetPage(login);
  const slot = doc.querySelector('#btn_suit');
  check('换装入口存在且高亮', !!slot && slot.classList.contains('on'), slot && slot.className);
  check('按钮显示套装名', slot && slot.textContent.includes('冬日毛线装'),
    slot && slot.textContent);
  const img = doc.querySelector('img.pet-3d');
  check('立绘换成套装图（少年态无后缀）', img && img.getAttribute('src') === art('', 'winter'),
    img && img.getAttribute('src'));
  check('img 带 data-suit=winter', img && img.dataset.suit === 'winter', img && img.dataset.suit);
  check('套装资产文件真实存在', fs.existsSync(path.join(__dirname, '..', 'public/assets/pets/3d', `${sp}-winter.png`)));
  check('没有残留的叠加图层', doc.querySelectorAll('.gear-layer').length === 0, doc.querySelectorAll('.gear-layer').length);
  check('配色入口按钮已折叠到宠物页', !!doc.getElementById('btn_color'));
  check('配色按钮已移到场景左上角、与换装并列',
    !!doc.getElementById('btn_color') && !!doc.getElementById('btn_color').closest('.scene-tools') && !!doc.querySelector('.scene-tools #btn_suit'),
    doc.getElementById('btn_color') && doc.getElementById('btn_color').closest('.scene-tools') ? 'in .scene-tools' : 'NOT in .scene-tools');
  check('旧的整行配色按钮已移除', doc.querySelectorAll('.pet-tool').length === 0, doc.querySelectorAll('.pet-tool').length);
  check('无脚本错误', errs.length === 0, errs.join(' | '));

  // --- 4. 换装：旧套装退背包 ---
  console.log('\n[4] 换装成英雄装');
  await api('POST', '/items/' + hero.id + '/buy', { idempotencyKey: 'bh' + ts }, login.token);
  r = await api('POST', '/pets/' + pet.id + '/equip', { itemId: hero.id }, login.token);
  check('换装成功', r.code === 0 && r.data.slot === 'body', JSON.stringify(r.data || r.msg));
  inv = (await api('GET', '/items/inventory', null, login.token)).data.filter((i) => i.category === 'wear');
  check('旧冬装退回背包（qty=1）', inv.some((i) => i.code === 'suit_winter' && i.qty === 1), JSON.stringify(inv));
  pet = (await api('GET', '/pets/mine', null, login.token)).data[0];
  check('身上仍只有一套（英雄装）', (pet.equipment || []).length === 1 && pet.equipment[0].code === 'suit_hero',
    JSON.stringify(pet.equipment));
  ({ w, doc } = await renderPetPage(login));
  check('立绘换成英雄装图', doc.querySelector('img.pet-3d').getAttribute('src') === art('', 'hero'),
    doc.querySelector('img.pet-3d').getAttribute('src'));
  w.close();

  // --- 5. 脱下：退背包 + 立绘还原 ---
  console.log('\n[5] 点套装槽脱下');
  ({ w, doc } = await renderPetPage(login));
  doc.querySelector('#btn_suit').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(400);
  const okBtn = doc.querySelector('#modal-actions .btn-primary');
  check('弹出脱下确认', !!okBtn, doc.querySelector('#modal') && doc.querySelector('#modal').className);
  if (okBtn) {
    okBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await sleep(1300);
  }
  const img2 = doc.querySelector('img.pet-3d');
  check('脱下后立绘还原裸宠', img2 && img2.getAttribute('src') === art('', ''), img2 && img2.getAttribute('src'));
  check('脱下后 data-suit 清空', img2 && img2.dataset.suit === '', img2 && img2.dataset.suit);
  inv = (await api('GET', '/items/inventory', null, login.token)).data.filter((i) => i.category === 'wear');
  check('英雄装回到背包', inv.some((i) => i.code === 'suit_hero' && i.qty === 1), JSON.stringify(inv));
  w.close();

  // --- 6. 成年态套装图带 -3 后缀 ---
  console.log('\n[6] 成年态套装');
  await setLevel(pet.id, 10);
  r = await api('POST', '/pets/' + pet.id + '/equip', { itemId: winter.id }, login.token);
  check('成年态穿冬装成功', r.code === 0, JSON.stringify(r.data || r.msg));
  ({ w, doc } = await renderPetPage(login));
  const img3 = doc.querySelector('img.pet-3d');
  check('成年态套装图带 -3 后缀', img3 && img3.getAttribute('src') === art('-3', 'winter'),
    img3 && img3.getAttribute('src'));
  check('成年态套装资产存在', fs.existsSync(path.join(__dirname, '..', 'public/assets/pets/3d', `${sp}-3-winter.png`)));
  w.close();

  // --- 6b. 公主裙：买 → 穿 → 立绘路径（第六套套装的完整链路） ---
  console.log('\n[6b] 公主裙穿戴');
  await api('POST', '/points/adjust', { childId: child.id, delta: 500, reason: '公主裙测试', idempotencyKey: 'pp' + ts }, parentToken);
  const rb = await api('POST', '/items/' + princess.id + '/buy', { idempotencyKey: 'bp' + ts }, login.token);
  check('购买公主裙成功', rb.code === 0, JSON.stringify(rb.data || rb.msg));
  r = await api('POST', '/pets/' + pet.id + '/equip', { itemId: princess.id }, login.token);
  check('成年态穿公主裙成功', r.code === 0, JSON.stringify(r.data || r.msg));
  ({ w, doc } = await renderPetPage(login));
  const imgP = doc.querySelector('img.pet-3d');
  check('公主裙立绘路径正确（成年 -3 后缀）', imgP && imgP.getAttribute('src') === art('-3', 'princess'), imgP && imgP.getAttribute('src'));
  check('公主裙 data-suit = princess', imgP && imgP.dataset.suit === 'princess', imgP && imgP.dataset.suit);
  w.close();

  // --- 7. 穿套装时染色被拦截 ---
  console.log('\n[7] 穿套装时染色守卫');
  ({ w, doc } = await renderPetPage(login));
  const before = (await api('GET', '/pets/mine', null, login.token)).data[0].color_key;
  doc.getElementById('btn_color').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(300);
  const toastText = doc.getElementById('toast').textContent;
  check('点配色弹出「穿套装时染色失效」', /染色失效/.test(toastText), toastText);
  const after = (await api('GET', '/pets/mine', null, login.token)).data[0].color_key;
  check('color_key 未被修改', after === before, before + ' -> ' + after);
  w.close();

  // --- 8. 没有可用道具时：弹窗提示，不直接跳商城 ---
  console.log('\n[8] 无道具互动提示');
  // 前面把宠物设成了满级（为了验 -3 立绘），满级不再允许占培养位，
  // 这里降回 9 级并切回培养，互动按钮才会出现
  await setLevel(pet.id, 9);
  await api('PATCH', '/pets/' + pet.id + '/active', {}, login.token);
  ({ w, doc } = await renderPetPage(login));
  const inv0 = (await api('GET', '/items/inventory', null, login.token)).data;
  const foodLeft = inv0.filter((i) => i.category === 'food' && i.qty > 0).length;
  check('前置：背包无可用食品', foodLeft === 0, foodLeft);
  const feedBtn = doc.querySelector('.act-btn[data-act="feed"]');
  check('宠物页有喂食按钮', !!feedBtn);
  if (feedBtn) {
    feedBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await sleep(700);
    const mask = doc.getElementById('modal');
    const title = doc.getElementById('modal-title').textContent;
    const acts = Array.from(doc.querySelectorAll('#modal-actions .btn')).map((b) => b.textContent);
    check('弹出「没有可用的食品」弹窗', !mask.classList.contains('hidden') && /没有可用的食品/.test(title), title);
    check('弹窗含「关闭」「去购买」两个按钮', acts.length === 2 && acts[0] === '关闭' && acts[1] === '去购买', JSON.stringify(acts));
    check('未自动跳转商城', !/#\/c\/shop/.test(w.location.hash), w.location.hash);
    const shopBtn = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => b.textContent === '去购买');
    if (shopBtn) {
      shopBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
      await sleep(600);
      check('点「去购买」才跳商城', /#\/c\/shop/.test(w.location.hash), w.location.hash);
    }
  }
  w.close();

  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
