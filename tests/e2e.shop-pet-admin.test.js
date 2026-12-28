/* 家长·宠物价格管理 E2E（真实后端 + jsdom）
 *
 * 覆盖：
 *   1) 管理列表含全部宠物、带全局默认价；孩子无权访问
 *   2) 改价 / 单独改上下架不丢价 / 非法参数拦截
 *   3) 孩子商城与领养扣分按本家庭有效价
 *   4) 下架后孩子商城不可见、领养被拒；已领养的宠物不受影响
 *   5) 跨家庭隔离、恢复默认（幂等）
 *   6) 家长端 #/p/shop「宠物」分类页与价格编辑弹窗
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.shop-pet-admin.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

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
  console.log('=== 家长·宠物价格管理测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'PA' + ts, password: 'Admin@123', familyName: 'PA' + ts });
  const pt = reg.data.token;
  const invite = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小宠', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, pt)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 5000, reason: '测试充值', idempotencyKey: 'pa' + ts }, pt);
  const login = (await api('POST', '/auth/child-login', { inviteCode: invite, avatarKey: 'rat' })).data;

  // --- 1. 管理列表与权限 ---
  console.log('\n[1] 管理列表与权限');
  const admin = (await api('GET', '/pets/admin', null, pt)).data;
  check('管理列表返回 20 只宠物', admin.length === 20, admin.length);
  const dog = admin.find(p => p.code === 'dog');
  const rat = admin.find(p => p.code === 'rat');
  check('带全局默认价且未自定义', dog.price === 20 && dog.base_price === 20 && !dog.customized,
    JSON.stringify(dog));
  check('默认上架', dog.enabled === 1);
  check('子鼠已恢复为普通价 20', rat && rat.base_price === 20, rat && rat.base_price);
  check('孩子访问宠物管理被拒', (await api('GET', '/pets/admin', null, login.token)).code === 403);
  check('孩子改宠物配置被拒', (await api('PATCH', '/pets/admin/' + dog.id, { price: 1 }, login.token)).code === 403);

  // --- 2. 改价与校验 ---
  console.log('\n[2] 改价与参数校验');
  const patched = await api('PATCH', '/pets/admin/' + dog.id, { price: 88 }, pt);
  check('保存成功', patched.code === 0, patched.msg);
  check('价格=88 且标记自定义', patched.data.price === 88 && patched.data.customized === true, JSON.stringify(patched.data));
  check('系统默认价仍是 20', patched.data.base_price === 20);
  check('单独改上下架不丢价格', (await api('PATCH', '/pets/admin/' + dog.id, { enabled: 1 }, pt)).data.price === 88);
  check('0 分被拒', (await api('PATCH', '/pets/admin/' + dog.id, { price: 0 }, pt)).code === 400);
  check('负数被拒', (await api('PATCH', '/pets/admin/' + dog.id, { price: -5 }, pt)).code === 400);
  check('超上限被拒', (await api('PATCH', '/pets/admin/' + dog.id, { price: 10000 }, pt)).code === 400);
  check('小数被拒', (await api('PATCH', '/pets/admin/' + dog.id, { price: 1.5 }, pt)).code === 400);
  check('空更新被拒', (await api('PATCH', '/pets/admin/' + dog.id, {}, pt)).code === 400);
  check('不存在的宠物返回 404', (await api('PATCH', '/pets/admin/999999', { price: 5 }, pt)).code === 404);

  // --- 3. 孩子端有效价与领养扣分 ---
  console.log('\n[3] 孩子端有效价与领养');
  const tpls = (await api('GET', '/pets/templates', null, login.token)).data;
  const childDog = tpls.find(p => p.code === 'dog');
  check('孩子商城价=88', childDog && childDog.price === 88, childDog && childDog.price);
  const bal0 = (await api('GET', '/points/summary', null, login.token)).data.balance;
  const adopt = await api('POST', '/pets/adopt', { petTemplateId: dog.id }, login.token);
  const bal1 = (await api('GET', '/points/summary', null, login.token)).data.balance;
  check('领养成功', adopt.code === 0, adopt.msg);
  check('按 88 分扣分', bal0 - bal1 === 88, bal0 + '->' + bal1);
  check('已领养宠物在我的宠物里', (await api('GET', '/pets/mine', null, login.token)).data.some(p => p.pet_template_id === dog.id));

  // --- 4. 下架 ---
  console.log('\n[4] 下架行为');
  const pig = admin.find(p => p.code === 'pig');
  await api('PATCH', '/pets/admin/' + pig.id, { enabled: false }, pt);
  const afterOff = (await api('GET', '/pets/templates', null, login.token)).data;
  check('孩子商城不再显示已下架宠物', !afterOff.find(p => p.code === 'pig'), afterOff.length);
  check('商城少掉下架的那只（20 → 19）', afterOff.length === 19, afterOff.length);
  check('下架后领养被拒', (await api('POST', '/pets/adopt', { petTemplateId: pig.id }, login.token)).code !== 0);
  const adminOff = (await api('GET', '/pets/admin', null, pt)).data.find(p => p.code === 'pig');
  check('管理页仍可见（已下架）', !!adminOff && adminOff.enabled === 0);
  check('已领养的狗不受其它宠物下架影响', (await api('GET', '/pets/mine', null, login.token)).data.some(p => p.pet_template_id === dog.id));

  // --- 5. 跨家庭隔离与恢复默认 ---
  console.log('\n[5] 隔离与恢复默认');
  const reg2 = await api('POST', '/auth/register', { nickname: 'PB' + ts, password: 'Admin@123', familyName: 'PB' + ts });
  const other = (await api('GET', '/pets/admin', null, reg2.data.token)).data.find(p => p.code === 'dog');
  check('另一家庭仍是默认 20 分', other && other.price === 20, other && other.price);
  check('另一家庭仍默认上架', other && other.enabled === 1);
  check('另一家庭未标记自定义', other && other.customized === false);
  const reset = await api('DELETE', '/pets/admin/' + dog.id, null, pt);
  check('恢复后价格=20、上架', reset.data.price === 20 && reset.data.enabled === 1, JSON.stringify(reset.data));
  check('恢复后无自定义标记', reset.data.customized === false);
  check('孩子商城重新可见（默认价）', !!(await api('GET', '/pets/templates', null, login.token)).data.find(p => p.code === 'dog' && p.price === 20));
  check('重复恢复不报错', (await api('DELETE', '/pets/admin/' + dog.id, null, pt)).code === 0);
  await api('DELETE', '/pets/admin/' + pig.id, null, pt);

  // --- 6. 前端页面 ---
  console.log('\n[6] 家长端页面');
  const { w, doc, errs } = renderPage('#/p/shop', reg.data);
  await sleep(1200);
  check('分类筛选 7 项（含宠物）', doc.querySelectorAll('[data-sa-cat]').length === 7,
    doc.querySelectorAll('[data-sa-cat]').length);
  const petTab = doc.querySelector('[data-sa-cat="pet"]');
  check('有宠物分类按钮', !!petTab);
  petTab.click(); await sleep(120);
  check('宠物页渲染 20 行（含子鼠）', doc.querySelectorAll('[data-sa-pet-edit]').length === 20,
    doc.querySelectorAll('[data-sa-pet-edit]').length);
  check('每行都有上下架按钮', doc.querySelectorAll('[data-sa-pet-toggle]').length === 20);
  check('宠物行显示领养价', /\d+ 分/.test(doc.getElementById('sa_list').textContent));
  doc.querySelector('[data-sa-pet-edit]').click(); await sleep(60);
  check('编辑弹窗有领养价输入', !!doc.getElementById('sa_pet_price'));
  check('弹窗显示系统默认价', /系统默认/.test(doc.getElementById('modal-body').textContent));
  check('无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  console.log('\n=== 结果：' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error('测试异常：', e); process.exit(1); });
