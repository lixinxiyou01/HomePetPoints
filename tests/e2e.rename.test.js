/* 宠物改名 E2E 回归（jsdom）
 * 场景：孩子点击宠物名字旁的铅笔按钮 → 弹窗输入新名字 → 保存
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.rename.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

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

(async () => {
  console.log('=== 宠物改名测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 1. 造数据：家长 + 孩子 + 领养
  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小明', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 500, reason: '测试', idempotencyKey: 'rn_' + ts }, parentToken);
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;
  const tpls = (await api('GET', '/pets/templates', null, login.token)).data;
  await api('POST', '/pets/adopt', { petTemplateId: tpls[0].id }, login.token);
  const pets = (await api('GET', '/pets/mine', null, login.token)).data;
  const pet = pets[0];

  // 2. 后端接口直测
  const bad1 = await api('PATCH', '/pets/' + pet.id + '/name', { name: '' }, login.token);
  check('空名字被拒绝', bad1.code !== 0, JSON.stringify(bad1).slice(0, 80));
  const bad2 = await api('PATCH', '/pets/' + pet.id + '/name', { name: '一二三四五六七八九' }, login.token);
  check('超过 8 字被拒绝', bad2.code !== 0, JSON.stringify(bad2).slice(0, 80));
  const ok1 = await api('PATCH', '/pets/' + pet.id + '/name', { name: '闪闪' }, login.token);
  check('家长/孩子 token 改名成功', ok1.code === 0, JSON.stringify(ok1).slice(0, 80));
  const pets2 = (await api('GET', '/pets/mine', null, login.token)).data;
  check('改名后接口返回新名字', pets2[0].pet_name === '闪闪', pets2[0].pet_name);

  // 3. jsdom 加载宠物页，走 UI 流程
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
  check('页面无 JS 错误', errs.length === 0, errs[0]);
  const nameEl = doc.querySelector('.pet-name');
  check('宠物卡显示当前名字「闪闪」', nameEl && nameEl.textContent.includes('闪闪'), nameEl && nameEl.textContent);
  const btn = doc.getElementById('btn_rename');
  check('名字旁有铅笔改名按钮', !!btn);

  // 4. 点铅笔 → 弹窗 → 输入新名字保存
  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(200);
  check('改名弹窗打开且标题正确', !doc.getElementById('modal').classList.contains('hidden')
    && doc.getElementById('modal-title').textContent.includes('改名'),
    doc.getElementById('modal-title').textContent);
  const input = doc.getElementById('rn_input');
  check('弹窗里有输入框且预填当前名字', !!input && input.value === '闪闪', input && input.value);
  input.value = '闪电猪';
  const saveBtn = Array.from(doc.querySelectorAll('#modal-actions button')).find((b) => b.textContent === '保存');
  check('弹窗有「保存」按钮', !!saveBtn);
  saveBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(800);
  check('保存后弹窗关闭', doc.getElementById('modal').classList.contains('hidden'));
  const nameEl2 = doc.querySelector('.pet-name');
  check('卡片名字局部更新为「闪电猪」', nameEl2 && nameEl2.textContent.includes('闪电猪'), nameEl2 && nameEl2.textContent);
  const pets3 = (await api('GET', '/pets/mine', null, login.token)).data;
  check('后端落库新名字', pets3[0].pet_name === '闪电猪', pets3[0].pet_name);

  // 5. 空名字拦截（前端不发起请求）
  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(200);
  const input2 = doc.getElementById('rn_input');
  input2.value = '   ';
  const saveBtn2 = Array.from(doc.querySelectorAll('#modal-actions button')).find((b) => b.textContent === '保存');
  saveBtn2.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(400);
  check('空名字未保存且弹窗未关', !doc.getElementById('modal').classList.contains('hidden')
    && (await api('GET', '/pets/mine', null, login.token)).data[0].pet_name === '闪电猪');

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
