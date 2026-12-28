/* 添加共同家长 E2E（API + jsdom UI）
 *
 * 背景：家长登录接口本就支持 role IN ('owner','guardian')，
 * 但此前没有创建 guardian 的入口，家庭只能有一个家长。
 * 本测试锁定：主家长可添加共同家长、新家长能登录、权限边界（不能加孩子）、昵称去重、设置页入口可用。
 *
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.add-parent.test.js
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
  console.log('=== 添加共同家长 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const ownerToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;

  // ---------- 1. 参数校验 ----------
  console.log('\n[1] 参数校验');
  const e1 = await api('POST', '/members/parent', { nickname: '', password: '123456' }, ownerToken);
  check('昵称为空被拒', e1.code !== 0, e1.msg);
  const e2 = await api('POST', '/members/parent', { nickname: '妈妈', password: '123' }, ownerToken);
  check('密码少于 6 位被拒', e2.code !== 0, e2.msg);

  // ---------- 2. 添加 + 去重 ----------
  console.log('\n[2] 添加与去重');
  const r1 = await api('POST', '/members/parent', { nickname: '妈妈', password: 'Mother@123' }, ownerToken);
  check('添加共同家长成功', r1.code === 0 && r1.data.id > 0, JSON.stringify(r1).slice(0, 120));
  const dup = await api('POST', '/members/parent', { nickname: '妈妈', password: 'Mother@123' }, ownerToken);
  check('同昵称家长不能重复添加', dup.code !== 0, dup.msg);

  // ---------- 3. 新家长登录 ----------
  console.log('\n[3] 共同家长登录');
  const login = await api('POST', '/auth/login', { inviteCode, nickname: '妈妈', password: 'Mother@123' });
  check('可用家庭码+昵称+密码登录', login.code === 0 && !!login.data.token, JSON.stringify(login).slice(0, 120));
  check('登录角色为 guardian', login.code === 0 && login.data.user.role === 'guardian', login.code === 0 ? login.data.user.role : '-');
  const gt = login.code === 0 ? login.data.token : '';
  const badPwd = await api('POST', '/auth/login', { inviteCode, nickname: '妈妈', password: 'wrong-pass' });
  check('错误密码不能登录', badPwd.code !== 0, badPwd.msg);

  // ---------- 4. 权限边界 ----------
  console.log('\n[4] 权限边界');
  const addChild = await api('POST', '/members/child', { nickname: '小明', grade: 3, avatarKey: 'rat', guardianConsent: true }, gt);
  check('共同家长不能添加孩子', addChild.code !== 0, addChild.msg);
  const list = await api('GET', '/members', null, gt);
  const gs = (list.data || []).filter((m) => m.role === 'guardian');
  check('成员列表含共同家长', gs.length === 1 && gs[0].nickname === '妈妈', JSON.stringify((list.data || []).map((x) => x.role + ':' + x.nickname)));
  check('主家长仍在且排第一', (list.data || []).length > 0 && list.data[0].role === 'owner', (list.data || []).map((x) => x.role).join(','));

  // ---------- 5. 前端设置页入口 ----------
  console.log('\n[5] 设置页入口');
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + '/#/p/settings', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({
    token: ownerToken,
    user: { id: 0, nickname: 'P' + ts, role: 'owner' },
    family: { id: reg.data.family.id, name: 'F' + ts, inviteCode },
  }));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(1300);
  const doc = w.document;
  const apBtn = doc.getElementById('add_parent');
  check('设置页有「+ 添加家长」按钮', !!apBtn, apBtn && apBtn.textContent);
  if (apBtn) {
    apBtn.click();
    await sleep(300);
    check('点击弹出「添加家长」弹窗', doc.getElementById('modal-title').textContent === '添加家长', doc.getElementById('modal-title').textContent);
    const hasPwd = !!doc.getElementById('p_pwd');
    check('弹窗有昵称与密码输入', !!doc.getElementById('p_nick') && hasPwd);
    if (hasPwd) {
      doc.getElementById('p_nick').value = '爸爸二';
      doc.getElementById('p_pwd').value = 'Father@123';
      const createBtn = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => /创建家长/.test(b.textContent));
      check('弹窗有「创建家长」按钮', !!createBtn);
      if (createBtn) {
        createBtn.click();
        await sleep(1500);
        check('创建后成员列表出现新家长', /爸爸二/.test(doc.getElementById('screen').textContent), '');
      }
    }
  }
  check('无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();

  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
