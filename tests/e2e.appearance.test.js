/* 外观类道具 E2E 回归（真实后端 + jsdom）
 * 套装化改造（2026-10-24）后，外观只剩染色剂一条线；
 * 配饰槽扩展 / 单件配饰已随 gear.js 一起废弃，相关用例移除。
 * 新增「染色 × 套装互斥」守卫：穿套装时染色失效（套装颜色烤在图里，
 * CSS 滤镜会把衣服一起染花），前端拦截并提示。
 *
 * 覆盖：
 *   1) 没有染色剂不能染色（后端拒绝）
 *   2) 买 1 个 → 解锁并染色成功，背包 -1，color_key 写入
 *   3) 换没解锁的配色 → 仍要染色剂
 *   4) 已解锁配色免费切换
 *   5) 恢复原色永远免费，解锁记录不丢
 *   6) 穿上套装后配色板禁用，点色块被拦截且不改 color_key
 *   7) 宠物页 8 个色块、锁定态带锁、点锁定色弹确认、确认后写入并给立绘挂 --ph
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.appearance.test.js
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
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
async function setLevel(petId, level) {
  const conn = await mysql.createConnection({ ...conf.db });
  await conn.execute('UPDATE user_pet SET level = ?, exp = 0 WHERE id = ?', [level, petId]);
  await conn.end();
}

// 建一个家庭 + 一个孩子（自动领养一只宠物）+ 充值
async function setup(tag, points) {
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = (await api('POST', '/auth/register', { nickname: tag + ts, password: 'Admin@123', familyName: tag + ts })).data;
  const child = (await api('POST', '/members/child', { nickname: '小' + tag, grade: 3, avatarKey: 'rat', guardianConsent: true }, reg.token)).data;
  if (points) {
    await api('POST', '/points/adjust', { childId: child.id, delta: points, reason: '测试充值', idempotencyKey: 'ap_' + ts }, reg.token);
  }
  const login = (await api('POST', '/auth/child-login', { inviteCode: reg.family.inviteCode, childId: child.id })).data;
  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_login = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (__fp_login && __fp_login.available && __fp_login.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_login.options[0].id }, login.token);
  }
  const pets = (await api('GET', '/pets/mine', null, login.token)).data;
  const items = (await api('GET', '/items', null, login.token)).data;
  const byCode = {};
  items.forEach((i) => { byCode[i.code] = i; });
  return { reg, child, login, pet: pets[0], byCode, ts };
}
const buy = (s, code, k) => api('POST', '/items/' + s.byCode[code].id + '/buy', { idempotencyKey: k }, s.login.token);
const invQty = async (s, code) => {
  const inv = (await api('GET', '/items/inventory', null, s.login.token)).data;
  const hit = inv.find((i) => i.code === code);
  return hit ? hit.qty : 0;
};

(async () => {
  console.log('=== 外观道具 E2E（染色剂 / 染色×套装互斥） ===');

  const s = await setup('AP', 3000);
  check('准备：孩子有宠物', !!s.pet && !!s.pet.id, JSON.stringify(s.pet && s.pet.id));
  check('准备：新宠物无解锁配色', (s.pet.unlocked_colors || []).length === 0,
    JSON.stringify(s.pet.unlocked_colors));

  // ---------- 1. 染色剂 ----------
  console.log('== 1. 染色剂 ==');
  let r = await api('POST', '/pets/' + s.pet.id + '/color', { colorKey: 'mint' }, s.login.token);
  check('没染色剂不能染色', r.code !== 0 && /染色剂/.test(r.msg), r.msg);
  r = await api('POST', '/pets/' + s.pet.id + '/color', { colorKey: 'rainbow' }, s.login.token);
  check('未知配色被拒', r.code !== 0, r.msg);

  await buy(s, 'dye', 'dye1_' + s.ts);
  check('买到 1 个染色剂', (await invQty(s, 'dye')) === 1);

  r = await api('POST', '/pets/' + s.pet.id + '/color', { colorKey: 'mint' }, s.login.token);
  check('首次使用配色成功', r.code === 0 && r.data.consumed === true, r.msg);
  check('染色剂被消耗', (await invQty(s, 'dye')) === 0);
  let pets = (await api('GET', '/pets/mine', null, s.login.token)).data;
  check('color_key 已写入', pets[0].color_key === 'mint', pets[0].color_key);
  check('该配色已记录为解锁', (pets[0].unlocked_colors || []).includes('mint'), JSON.stringify(pets[0].unlocked_colors));

  r = await api('POST', '/pets/' + s.pet.id + '/color', { colorKey: 'sky' }, s.login.token);
  check('换未解锁配色仍需染色剂', r.code !== 0 && /染色剂/.test(r.msg), r.msg);

  r = await api('POST', '/pets/' + s.pet.id + '/color', { colorKey: 'mint' }, s.login.token);
  check('切回已解锁配色免费', r.code === 0 && r.data.consumed === false, r.msg);

  r = await api('POST', '/pets/' + s.pet.id + '/color', { colorKey: 'original' }, s.login.token);
  check('恢复原色成功', r.code === 0, r.msg);
  pets = (await api('GET', '/pets/mine', null, s.login.token)).data;
  check('恢复原色后 color_key 为空', pets[0].color_key === null, pets[0].color_key);
  check('解锁记录不会因恢复原色丢失', (pets[0].unlocked_colors || []).includes('mint'), JSON.stringify(pets[0].unlocked_colors));

  // ---------- 2. 染色 × 套装互斥 ----------
  console.log('== 2. 穿套装时染色失效 ==');
  await setLevel(s.pet.id, 6);   // 幼年期不能穿套装，升到少年态
  await buy(s, 'suit_winter', 'sw_' + s.ts);
  r = await api('POST', '/pets/' + s.pet.id + '/equip', { itemId: s.byCode.suit_winter.id }, s.login.token);
  check('少年态可穿套装', r.code === 0 && r.data.slot === 'body', JSON.stringify(r.data || r.msg));

  await buy(s, 'dye', 'dye2_' + s.ts);
  r = await api('POST', '/pets/' + s.pet.id + '/color', { colorKey: 'sky' }, s.login.token);
  // 后端允许写（脱了套装还能看到颜色），但前端必须拦住并告知
  check('后端不因套装拒绝染色（脱下后仍生效）', r.code === 0, r.msg);
  const before = (await api('GET', '/pets/mine', null, s.login.token)).data[0].color_key;
  check('准备：套装态 color_key=sky', before === 'sky', before);

  // ---------- 3. UI ----------
  console.log('== 3. 宠物页 UI ==');
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const openPet = async (session) => {
    const dom = new JSDOM(HTML, { url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
    const w = dom.window;
    w.fetch = (u, o) => fetch(String(u).startsWith('http') ? u : BASE + u, o);
    w.localStorage.setItem('hpp_store', JSON.stringify({ token: session.token, user: session.user, family: session.family }));
    w.eval(ZODIAC); w.eval(APP);
    await sleep(1300);
    return w;
  };
  const w = await openPet(s.login);
  const d = w.document;

  // 穿套装时，点「配色」按钮应被守卫拦截，不弹窗
  click(w, d.querySelector('#btn_color'));
  await sleep(300);
  check('穿套装时点配色按钮弹出「穿套装时染色失效」', /染色失效/.test(d.getElementById('toast').textContent),
    d.getElementById('toast').textContent);
  check('穿套装时配色弹窗未打开', d.getElementById('modal').classList.contains('hidden'));
  const after0 = (await api('GET', '/pets/mine', null, s.login.token)).data[0].color_key;
  check('被拦截后 color_key 不变', after0 === before, before + ' -> ' + after0);
  check('换装入口高亮且显示套装名', (() => {
    const sl = d.querySelector('#btn_suit');
    return !!sl && sl.classList.contains('on') && sl.textContent.includes('冬日毛线装');
  })(), (() => { const sl = d.querySelector('#btn_suit'); return sl && sl.textContent; })());
  check('立绘换成套装图', (() => {
    const img = d.querySelector('img.pet-3d');
    const sp = (s.pet.template && s.pet.template.species) || 'rat';
    return img && img.getAttribute('src') === `/assets/pets/3d/${sp}-winter.png` && img.dataset.suit === 'winter';
  })(), d.querySelector('img.pet-3d') && d.querySelector('img.pet-3d').getAttribute('src'));
  check('穿套装时立绘不挂染色滤镜', !/--ph/.test(d.querySelector('img.pet-3d').getAttribute('style') || ''),
    d.querySelector('img.pet-3d').getAttribute('style'));

  // 脱下套装 → 配色按钮恢复可用
  click(w, d.querySelector('#btn_suit'));
  await sleep(300);
  const okBtn = Array.from(d.querySelectorAll('#modal-actions .btn')).find((b) => b.textContent === '确定');
  click(w, okBtn);
  await sleep(1300);
  check('脱下后立绘回到裸宠', (() => {
    const img = d.querySelector('img.pet-3d');
    const sp = (s.pet.template && s.pet.template.species) || 'rat';
    return img && img.getAttribute('src') === `/assets/pets/3d/${sp}.png`;
  })(), d.querySelector('img.pet-3d') && d.querySelector('img.pet-3d').getAttribute('src'));

  // 打开配色弹窗 → 8 个色块
  click(w, d.querySelector('#btn_color'));
  await sleep(300);
  check('配色弹窗已打开', !d.getElementById('modal').classList.contains('hidden')
    && d.getElementById('modal-title').textContent.includes('配色'), d.getElementById('modal-title').textContent);
  const dots = d.querySelectorAll('#modal-body .color-dot');
  check('配色板 8 个色块', dots.length === 8, dots.length);

  // 未解锁色（lemon）+ 染色剂在身 → 正常解锁流程（注意别点当前色 sky，那是 no-op）
  await buy(s, 'dye', 'dye3_' + s.ts);
  const lemonDot = Array.from(dots).find((x) => x.dataset.color === 'lemon');
  check('lemon 是未解锁态', lemonDot && lemonDot.dataset.unlocked === '0', lemonDot && lemonDot.dataset.unlocked);
  click(w, lemonDot);
  await sleep(200);
  check('点锁定配色弹出「用染色剂解锁」', /染色剂/.test(d.querySelector('#modal-title').textContent),
    d.querySelector('#modal-title').textContent);
  const okBtn2 = Array.from(d.querySelectorAll('#modal-actions .btn')).find((b) => b.textContent === '确定');
  click(w, okBtn2);
  await sleep(1200);
  pets = (await api('GET', '/pets/mine', null, s.login.token)).data;
  check('确认后配色真的改了', pets[0].color_key === 'lemon', pets[0].color_key);
  check('立绘挂上柠檬黄滤镜', /--ph:\s*30deg/.test(d.querySelector('img.pet-3d').getAttribute('style') || ''),
    d.querySelector('img.pet-3d').getAttribute('style'));

  // ---------- 4. 染色剂用完后：提示升级为「缺少道具 + 去购买」 ----------
  console.log('== 4. 缺染色剂的购买入口 ==');
  check('前置：染色剂已用完', (await invQty(s, 'dye')) === 0);
  click(w, d.querySelector('#btn_color'));
  await sleep(300);
  const sakuraDot = Array.from(d.querySelectorAll('#modal-body [data-color]')).find((x) => x.dataset.color === 'sakura');
  check('sakura 仍未解锁', !!sakuraDot && sakuraDot.dataset.unlocked === '0', sakuraDot && sakuraDot.dataset.unlocked);
  if (sakuraDot) {
    click(w, sakuraDot);
    await sleep(200);
    const okBtn3 = Array.from(d.querySelectorAll('#modal-actions .btn')).find((b) => b.textContent === '确定');
    if (okBtn3) click(w, okBtn3);
    await sleep(900);
    const title3 = d.getElementById('modal-title').textContent;
    check('缺染色剂时弹「缺少道具」', /缺少道具/.test(title3), title3);
    const buyBtn3 = Array.from(d.querySelectorAll('#modal-actions .btn')).find((b) => b.textContent === '去购买');
    check('缺少道具弹窗带「去购买」按钮', !!buyBtn3, Array.from(d.querySelectorAll('#modal-actions .btn')).map((b) => b.textContent).join(','));
    check('弹窗里说明了缺什么', /染色剂/.test(d.getElementById('modal-body').textContent), d.getElementById('modal-body').textContent.slice(0, 60));
  }

  check('无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
