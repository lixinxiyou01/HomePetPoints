/* 宠物切换 E2E 回归（jsdom）
 * 场景：孩子拥有多只宠物时，在宠物页切换培养宠物
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.pet-switch.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

const BASE = 'http://localhost:3000';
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

(async () => {
  console.log('=== 宠物切换测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 1. 造数据：家长 + 孩子 + 充值 + 领养第二只
  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小明', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;

  const adj = await api('POST', '/points/adjust', {
    childId: child.id, delta: 600, reason: '测试充值', idempotencyKey: 'sw_' + ts,
  }, parentToken);
  check('家长充值成功', adj.code === 0, JSON.stringify(adj).slice(0, 100));

  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;


  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）

  const __fp_login = (await api('GET', '/pets/first-pick', null, login.token)).data;

  if (__fp_login && __fp_login.available && __fp_login.options.length) {

    await api('POST', '/pets/first-pick', { petTemplateId: __fp_login.options[0].id }, login.token);

  }
  const tpls = (await api('GET', '/pets/templates', null, login.token)).data;
  const target = tpls.find((t) => t.species !== 'rat' && t.price <= 600);
  check('找到可领养的第二只宠物', !!target, target ? target.species : '无');

  const adopted = await api('POST', '/pets/adopt', { petTemplateId: target.id }, login.token);
  check('领养第二只成功', adopted.code === 0, JSON.stringify(adopted).slice(0, 100));

  let pets = (await api('GET', '/pets/mine', null, login.token)).data;
  check('现在拥有 2 只宠物', pets.length === 2, pets.length);
  const activeBefore = pets.find((p) => p.is_active === 1);
  check('有且只有 1 只出战', pets.filter((p) => p.is_active === 1).length === 1, activeBefore && activeBefore.pet_name);

  // 2. jsdom 加载宠物页
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, {
    url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: login.token, user: login.user, family: login.family }));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(1000);

  const doc = w.document;
  check('页面上没有旧的横向切换栏', !doc.querySelector('.pet-switch'));
  const swBtn = doc.getElementById('btn_switch_pet');
  check('渲染出「切换宠物」入口按钮', !!swBtn);
  check('入口按钮带数量徽标', swBtn && swBtn.querySelector('.ss-n') && swBtn.querySelector('.ss-n').textContent === '2',
    swBtn && swBtn.querySelector('.ss-n') && swBtn.querySelector('.ss-n').textContent);
  check('互动按钮搬进宠物场景内', doc.querySelectorAll('.pet-scene .scene-acts [data-act]').length === 4);

  // 3. 点入口按钮 → 弹窗九宫格 → 点另一只切换
  swBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(200);
  check('弹窗打开且标题正确', !doc.getElementById('modal').classList.contains('hidden')
    && doc.getElementById('modal-title').textContent.includes('切换培养宠物'),
    doc.getElementById('modal-title').textContent);
  const items = doc.querySelectorAll('#modal-body .ps-item');
  check('弹窗内切换项数量 = 宠物数', items.length === 2, items.length);
  check('当前宠物高亮 1 项', doc.querySelectorAll('#modal-body .ps-item.on').length === 1);
  check('高亮的是出战宠物', doc.querySelector('#modal-body .ps-item.on .ps-name').textContent.trim() === activeBefore.pet_name,
    doc.querySelector('#modal-body .ps-item.on .ps-name').textContent.trim());
  // 只有出战宠物衰减：弹窗里给出战/休息角标区分
  const onBadge = doc.querySelector('#modal-body .ps-item.on .ps-rest');
  check('出战项有「培养中」角标', onBadge && onBadge.textContent.trim() === '培养中', onBadge && onBadge.textContent);
  const restItems = Array.from(doc.querySelectorAll('#modal-body .ps-item:not(.on)'));
  check('休息项都有「休息中」角标', restItems.length === 1 && restItems[0].querySelector('.ps-rest').textContent.trim() === '休息中',
    restItems.map((el) => (el.querySelector('.ps-rest') || {}).textContent));
  check('弹窗说明休息不衰减', /不会下降/.test(doc.querySelector('#modal-body .hint').textContent));
  check('弹窗用「培养」而非「出战」', /开始培养/.test(doc.querySelector('#modal-body .hint').textContent) && !/出战/.test(doc.getElementById('modal-title').textContent));

  const other = Array.from(items).find((el) => !el.classList.contains('on'));
  const otherName = other.querySelector('.ps-name').textContent.trim();
  other.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(1200);

  check('切换后弹窗关闭', doc.getElementById('modal').classList.contains('hidden'));
  check('主舞台显示新宠物', (doc.querySelector('.pet-name') || {}).textContent.includes(otherName),
    (doc.querySelector('.pet-name') || {}).textContent);
  const swBtn2 = doc.getElementById('btn_switch_pet');
  check('重渲染后入口按钮仍在', !!swBtn2);
  swBtn2.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(200);
  const onNow = doc.querySelector('#modal-body .ps-item.on .ps-name');
  check('重开后高亮变为新宠物', onNow && onNow.textContent.trim() === otherName, onNow && onNow.textContent.trim());

  const after = (await api('GET', '/pets/mine', null, login.token)).data;
  const activeNow = after.find((p) => p.is_active === 1);
  check('后端 is_active 已切换', activeNow && activeNow.pet_name === otherName, activeNow && activeNow.pet_name);
  check('仍然只有 1 只出战', after.filter((p) => p.is_active === 1).length === 1);

  // 4. 只有 1 只宠物时不显示切换栏
  const soloReg = await api('POST', '/auth/register', { nickname: 'S' + ts, password: 'Admin@123', familyName: 'S' + ts });
  await api('POST', '/members/child', { nickname: '小红', grade: 2, avatarKey: 'ox', guardianConsent: true }, soloReg.data.token);
  const soloLogin = (await api('POST', '/auth/child-login', { inviteCode: soloReg.data.family.inviteCode, avatarKey: 'ox' })).data;
  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_soloLogin = (await api('GET', '/pets/first-pick', null, soloLogin.token)).data;
  if (__fp_soloLogin && __fp_soloLogin.available && __fp_soloLogin.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_soloLogin.options[0].id }, soloLogin.token);
  }
  const dom2 = new JSDOM(HTML, { url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w2 = dom2.window;
  w2.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w2.localStorage.setItem('hpp_store', JSON.stringify({ token: soloLogin.token, user: soloLogin.user, family: soloLogin.family }));
  w2.eval(ZODIAC);
  w2.eval(APP);
  await sleep(1000);
  check('单只宠物时不显示切换入口', !w2.document.getElementById('btn_switch_pet') && !w2.document.querySelector('.pet-switch'));

  check('无脚本错误', errs.length === 0, errs.join(' | '));

  w.close(); w2.close();
  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
