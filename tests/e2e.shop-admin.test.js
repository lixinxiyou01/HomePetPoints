/* 家长·商城管理 E2E（真实后端 + jsdom）
 *
 * 覆盖：
 *   1) 管理列表含下架道具、带全局默认值与 customized 标记；孩子无权访问
 *   2) 改价 + 改消耗属性 → 孩子商城 / 背包 / 实际使用全部按新值
 *   3) 购买按本家庭有效价扣分
 *   4) 下架 → 孩子商城不可见、购买被拒；管理页仍可见；已购买的道具仍可使用
 *   5) 跨家庭隔离：别的家庭看到的仍是全局默认
 *   6) 恢复默认清除覆盖；非法参数拦截
 *   7) 家长端 #/p/shop 页面渲染、编辑弹窗、分类筛选、设置页入口
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.shop-admin.test.js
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

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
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
function renderPage(hash, session) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + '/' + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: session.token, user: session.user, family: session.family }));
  w.eval(ZODIAC);
  w.eval(APP);
  return { w, doc: w.document, errs, dom };
}

(async () => {
  console.log('=== 家长·商城管理测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const pt = reg.data.token;
  const invite = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小商', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, pt)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 5000, reason: '测试充值', idempotencyKey: 'sa' + ts }, pt);
  const login = (await api('POST', '/auth/child-login', { inviteCode: invite, avatarKey: 'rat' })).data;

  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_login = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (__fp_login && __fp_login.available && __fp_login.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_login.options[0].id }, login.token);
  }
  // --- 1. 管理列表与权限 ---
  console.log('\n[1] 管理列表与权限');
  const admin = (await api('GET', '/items/admin', null, pt)).data;
  check('管理列表返回 28 件道具', admin.length === 28, admin.length);
  const carrot = admin.find(i => i.code === 'carrot');
  check('带全局默认价且未自定义', carrot.price === carrot.base_price && carrot.price === 3 && !carrot.customized,
    JSON.stringify({ price: carrot.price, base: carrot.base_price, customized: carrot.customized }));
  check('默认效果为对象', carrot.effect_json && carrot.effect_json.satiety === 10, JSON.stringify(carrot.effect_json));
  check('默认上架', carrot.enabled === 1);
  check('孩子访问管理列表被拒', (await api('GET', '/items/admin', null, login.token)).code === 403);
  check('孩子改配置被拒', (await api('PATCH', '/items/admin/' + carrot.id, { price: 1 }, login.token)).code === 403);

  // --- 2. 改价 + 改消耗属性 ---
  console.log('\n[2] 改价与消耗属性');
  const patched = await api('PATCH', '/items/admin/' + carrot.id,
    { price: 7, effect: { satiety: 99, mood: 5, clean: 0, exp: 7 } }, pt);
  check('保存成功', patched.code === 0, patched.msg);
  check('价格=7 且标记自定义', patched.data.price === 7 && patched.data.customized === true, JSON.stringify(patched.data));
  check('属性按提交值生效（0 项被剔除）', patched.data.effect_json.satiety === 99 &&
    patched.data.effect_json.exp === 7 && !('clean' in patched.data.effect_json), JSON.stringify(patched.data.effect_json));
  check('说明随属性自动同步', /饱食\+99/.test(patched.data.description) && /经验\+7/.test(patched.data.description), patched.data.description);
  check('单独改上下架不丢价格', (await api('PATCH', '/items/admin/' + carrot.id, { enabled: 1 }, pt)).data.price === 7);
  check('非法价格被拒', (await api('PATCH', '/items/admin/' + carrot.id, { price: -1 }, pt)).code === 400);
  check('越界属性被拒', (await api('PATCH', '/items/admin/' + carrot.id, { effect: { satiety: 1000 } }, pt)).code === 400);
  check('未知属性被拒', (await api('PATCH', '/items/admin/' + carrot.id, { effect: { hp: 5 } }, pt)).code === 400);
  const suit = admin.find(i => i.code === 'suit_winter');
  check('装扮不允许改消耗属性', (await api('PATCH', '/items/admin/' + suit.id, { effect: { satiety: 5 } }, pt)).code === 400);

  // 只改价格不能顺手把个性说明或家长自定义文案覆盖掉
  const nest = admin.find(i => i.code === 'nest');
  const n1 = await api('PATCH', '/items/admin/' + nest.id, { price: 11 }, pt);
  check('只改价格不动原有个性说明', n1.data.description === '舒适小窝，心情+29', n1.data.description);
  const n2 = await api('PATCH', '/items/admin/' + nest.id, { description: '我的自定义说明' }, pt);
  check('自定义说明生效', n2.data.description === '我的自定义说明', n2.data.description);
  const n3 = await api('PATCH', '/items/admin/' + nest.id, { price: 12 }, pt);
  check('后续改价保留自定义说明', n3.data.description === '我的自定义说明', n3.data.description);
  const n4 = await api('PATCH', '/items/admin/' + nest.id, { description: '' }, pt);
  check('清空说明恢复自动文案', /心情\+29/.test(n4.data.description), n4.data.description);
  await api('DELETE', '/items/admin/' + nest.id, null, pt);

  // --- 3. 孩子端按有效值 ---
  console.log('\n[3] 孩子端有效值');
  const childItems = (await api('GET', '/items', null, login.token)).data;
  const cc = childItems.find(i => i.code === 'carrot');
  check('孩子商城价=7', cc && cc.price === 7, cc && cc.price);
  check('孩子商城属性=99', cc && cc.effect_json.satiety === 99, cc && JSON.stringify(cc.effect_json));
  check('孩子商城说明同步', cc && /饱食\+99/.test(cc.description), cc && cc.description);
  const bal0 = (await api('GET', '/points/summary', null, login.token)).data.balance;
  const buy = await api('POST', '/items/' + carrot.id + '/buy', { idempotencyKey: 'sabuy' + ts, qty: 2 }, login.token);
  const bal1 = (await api('GET', '/points/summary', null, login.token)).data.balance;
  check('购买成功', buy.code === 0, buy.msg);
  check('按 7 分 ×2 扣分', bal0 - bal1 === 14, bal0 + '->' + bal1);
  const inv = (await api('GET', '/items/inventory', null, login.token)).data.find(i => i.code === 'carrot');
  check('背包效果也是新属性', inv && inv.effect_json.satiety === 99, inv && JSON.stringify(inv.effect_json));
  check('背包数量为 2', inv && inv.qty === 2, inv && inv.qty);

  // --- 4. 使用道具按新属性 ---
  console.log('\n[4] 实际使用按新属性');
  const pet = (await api('GET', '/pets/mine', null, login.token)).data[0];
  const conn = await mysql.createConnection({ ...conf.db });
  await conn.execute('UPDATE user_pet SET satiety = 10, last_calc_at = NOW() WHERE id = ?', [pet.id]);
  await conn.end();
  const fed = await api('POST', '/pets/' + pet.id + '/interact', { action: 'feed', itemId: carrot.id }, login.token);
  check('喂食成功', fed.code === 0, fed.msg);
  check('饱食按 +99 生效（10→100 封顶）', fed.data && fed.data.satiety === 100, fed.data && fed.data.satiety);
  check('经验按 +7 生效', fed.data && fed.data.expDelta === 7, fed.data && fed.data.expDelta);

  // --- 5. 下架 ---
  console.log('\n[5] 下架行为');
  await api('PATCH', '/items/admin/' + carrot.id, { enabled: false }, pt);
  const afterOff = (await api('GET', '/items', null, login.token)).data;
  check('孩子商城不再显示', !afterOff.find(i => i.code === 'carrot'), afterOff.length);
  check('商城剩 27 件', afterOff.length === 27, afterOff.length);
  const buyOff = await api('POST', '/items/' + carrot.id + '/buy', { idempotencyKey: 'saoff' + ts }, login.token);
  check('下架后购买被拒', buyOff.code !== 0, buyOff.msg);
  const adminOff = (await api('GET', '/items/admin', null, pt)).data.find(i => i.code === 'carrot');
  check('管理页仍可见（已下架）', !!adminOff && adminOff.enabled === 0);
  check('下架后自定义价格仍保留', adminOff && adminOff.price === 7, adminOff && adminOff.price);
  // 饱食已满（上一步喂到 100）时新规则会拒绝喂食，这里先把饱食压下去再验证「下架道具仍可使用」
  const conn2 = await mysql.createConnection({ ...conf.db });
  await conn2.execute('UPDATE user_pet SET satiety = 50, last_calc_at = NOW() WHERE id = ?', [pet.id]);
  await conn2.end();
  const stillFed = await api('POST', '/pets/' + pet.id + '/interact', { action: 'feed', itemId: carrot.id }, login.token);
  check('已购买的道具下架后仍可使用', stillFed.code === 0, stillFed.msg);

  // --- 6. 跨家庭隔离 ---
  console.log('\n[6] 跨家庭隔离');
  const reg2 = await api('POST', '/auth/register', { nickname: 'Q' + ts, password: 'Admin@123', familyName: 'G' + ts });
  const other = (await api('GET', '/items/admin', null, reg2.data.token)).data.find(i => i.code === 'carrot');
  check('另一家庭仍是默认价 3 分', other && other.price === 3, other && other.price);
  check('另一家庭仍默认上架', other && other.enabled === 1);
  check('另一家庭未标记自定义', other && other.customized === false);
  check('另一家庭属性仍是默认', other && other.effect_json.satiety === 10);
  await api('POST', '/members/child', { nickname: '小隔', grade: 2, avatarKey: 'rat', guardianConsent: true }, reg2.data.token);
  const otherLogin = (await api('POST', '/auth/child-login', { inviteCode: reg2.data.family.inviteCode, avatarKey: 'rat' })).data;
  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_otherLogin = (await api('GET', '/pets/first-pick', null, otherLogin.token)).data;
  if (__fp_otherLogin && __fp_otherLogin.available && __fp_otherLogin.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_otherLogin.options[0].id }, otherLogin.token);
  }
  check('另一家庭孩子商城仍有该道具（默认价）', !!(await api('GET', '/items', null, otherLogin.token)).data.find(i => i.code === 'carrot' && i.price === 3));

  // --- 7. 恢复默认 ---
  console.log('\n[7] 恢复默认');
  const reset = await api('DELETE', '/items/admin/' + carrot.id, null, pt);
  check('恢复后价格=3、上架', reset.data.price === 3 && reset.data.enabled === 1, JSON.stringify(reset.data));
  check('恢复后属性=默认', reset.data.effect_json.satiety === 10 && reset.data.effect_json.exp === 4);
  check('恢复后说明=默认文案', reset.data.description === '饱食+10，心情+3，经验+4', reset.data.description);
  check('恢复后无自定义标记', reset.data.customized === false);
  check('孩子商城重新可见', !!(await api('GET', '/items', null, login.token)).data.find(i => i.code === 'carrot'));
  check('重复恢复不报错', (await api('DELETE', '/items/admin/' + carrot.id, null, pt)).code === 0);

  // --- 8. 前端页面 ---
  console.log('\n[8] 家长端页面');
  const { w, doc, errs, dom } = renderPage('#/p/shop', reg.data);
  await sleep(1200);
  const screen = doc.getElementById('screen');
  check('页面标题为商城管理', /商城管理/.test(doc.querySelector('.topbar-title') ? doc.querySelector('.topbar-title').textContent : ''),
    doc.querySelector('.topbar-title') && doc.querySelector('.topbar-title').textContent);
  check('渲染 28 行道具', doc.querySelectorAll('[data-sa-edit]').length === 28, doc.querySelectorAll('[data-sa-edit]').length);
  check('每行都有上下架按钮', doc.querySelectorAll('[data-sa-toggle]').length === 28);
  check('有分类筛选 7 项（含宠物）', doc.querySelectorAll('[data-sa-cat]').length === 7,
    doc.querySelectorAll('[data-sa-cat]').length);
  check('有宠物分类按钮', !!doc.querySelector('[data-sa-cat="pet"]'));
  check('侧栏有商城管理入口', !!doc.querySelector('.nav-item[data-h="#/p/shop"]'));
  check('说明文字写明家庭隔离', /本家庭/.test(screen.textContent));
  const editBtn = doc.querySelector('[data-sa-edit]');
  editBtn.click(); await sleep(60);
  check('编辑弹窗有价格输入', !!doc.getElementById('sa_price'));
  check('编辑弹窗有饱食属性输入', !!doc.getElementById('sa_satiety'));
  check('弹窗显示系统默认价', /系统默认/.test(doc.getElementById('modal-body').textContent));
  doc.getElementById('modal').classList.add('hidden');
  const wearTab = doc.querySelector('[data-sa-cat="wear"]');
  wearTab.click(); await sleep(60);
  check('筛选装扮后只剩 8 行', doc.querySelectorAll('[data-sa-edit]').length === 8, doc.querySelectorAll('[data-sa-edit]').length);
  check('无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  const s2 = renderPage('#/p/settings', reg.data);
  await sleep(1100);
  check('设置页有商城管理入口', !!s2.doc.querySelector('[data-go="#/p/shop"]'));
  check('设置页无脚本错误', s2.errs.length === 0, s2.errs.join(' | '));
  s2.w.close();

  console.log('\n=== 结果：' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('测试异常：', e); process.exit(1); });
