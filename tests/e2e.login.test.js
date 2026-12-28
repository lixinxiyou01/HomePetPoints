/* 登录页 E2E 回归（jsdom，真实执行页面脚本）
 * 校验：
 *   1) 「创建家庭」不再占 tab，移到底部链接；点击进入注册子页且能返回
 *   2) 孩子登录按家庭码查出真实孩子，单孩子自动选中（不用每次选头像）
 *   3) 多孩子家庭不自动选中、必须选人；上次选过的孩子会被记住并自动选中
 *   4) 孩子没设 PIN 不显示 PIN 框；设了才显示且必须填
 *   5) 后端 child-login：只传家庭码时单孩子放行、多孩子要求选人；childId 精确登录
 *   6) 家长登录预填上次的家庭码 / 昵称
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.login.test.js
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

// 打开登录页：preload 用于预置 localStorage（模拟「上次来过」）
function openLogin(preload) {
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, {
    url: BASE + '/#/login', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = dom.window;
  w.fetch = (u, o) => fetch(String(u).startsWith('http') ? u : BASE + u, o);
  Object.keys(preload || {}).forEach((k) => w.localStorage.setItem(k, preload[k]));
  w.eval(ZODIAC); w.eval(APP);
  return { w, dom, errs };
}
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const type = (w, el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
const lastOf = (w) => JSON.parse(w.localStorage.getItem('hpp_last') || '{}');

(async () => {
  console.log('=== 登录页 E2E ===');

  // ---------- 准备数据：一个单孩子家庭、一个双孩子家庭（其一设 PIN） ----------
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const famA = (await api('POST', '/auth/register', { nickname: 'PA' + ts, password: 'Admin@123', familyName: 'A' + ts })).data;
  const kidA = (await api('POST', '/members/child', { nickname: '小甲', grade: 3, avatarKey: 'rat', guardianConsent: true }, famA.token)).data;

  const famB = (await api('POST', '/auth/register', { nickname: 'PB' + ts, password: 'Admin@123', familyName: 'B' + ts })).data;
  const kidB1 = (await api('POST', '/members/child', { nickname: '小乙', grade: 2, avatarKey: 'bear', guardianConsent: true }, famB.token)).data;
  const kidB2 = (await api('POST', '/members/child', { nickname: '小丙', grade: 5, avatarKey: 'dog', pin: '1234', guardianConsent: true }, famB.token)).data;
  check('准备：两家庭三个孩子', !!famA.family.inviteCode && !!famB.family.inviteCode && !!kidB2.id, JSON.stringify({ a: famA.family.inviteCode, b: famB.family.inviteCode }));

  // 第三家：注册时就自定义 8 位家庭码，用来验证「非 6 位码也能登录」
  const customCode = ('KC' + String(ts).slice(-6)).toUpperCase();
  const famC = (await api('POST', '/auth/register', {
    nickname: 'PC' + ts, password: 'Admin@123', familyName: 'C' + ts, inviteCode: customCode,
  })).data;
  const kidC = (await api('POST', '/members/child', { nickname: '小丁', grade: 1, avatarKey: 'rabbit', guardianConsent: true }, famC.token)).data;
  check('准备：自定义码家庭', famC.family.inviteCode === customCode && !!kidC.id, famC.family.inviteCode);

  // ---------- 1. 登录页结构 ----------
  console.log('== 1. 页面结构 ==');
  const s1 = openLogin();
  const w1 = s1.w, d1 = s1.w.document;
  await sleep(300);
  const tabs = Array.from(d1.querySelectorAll('.auth-tabs .tab')).map((t) => t.textContent.trim());
  check('只剩 2 个 tab（家长 / 孩子）', tabs.length === 2 && tabs.includes('家长登录') && tabs.includes('孩子登录'), tabs.join('|'));
  check('「创建家庭」不再出现在 tab 里', !tabs.some((t) => t.includes('创建家庭')), tabs.join('|'));
  const foot = d1.querySelector('.auth-foot #to_register');
  check('「创建家庭」移到底部链接', !!foot && foot.textContent.includes('创建家庭'), foot ? foot.textContent : 'none');
  check('默认是家长登录表单', !!d1.querySelector('#f_code') && !!d1.querySelector('#b_login'));
  const logoEl = d1.querySelector('.auth-logo');
  check('应用名为「神兽成长积分」', !!logoEl && logoEl.textContent.trim() === '神兽成长积分', logoEl && logoEl.textContent);
  check('品牌 logo 是 SVG 徽章（不再用 emoji）', !!d1.querySelector('.auth-mark svg'), d1.querySelector('.auth-mark') && d1.querySelector('.auth-mark').innerHTML.slice(0, 40));
  check('浏览器标题同步为「神兽成长积分」', /神兽成长积分/.test(d1.title), d1.title);

  // 进入 / 返回注册子页
  click(w1, foot);
  await sleep(120);
  check('点击后进入注册子页', !!d1.querySelector('#b_reg') && !!d1.querySelector('.auth-card-t'), d1.querySelector('.auth-card-t') ? d1.querySelector('.auth-card-t').textContent : '');
  check('注册页无登录 tab', d1.querySelectorAll('.auth-tabs').length === 0);
  check('注册页无底部创建入口', d1.querySelectorAll('#to_register').length === 0);
  const back = d1.querySelector('#back_login');
  check('注册页有返回登录', !!back);
  click(w1, back);
  await sleep(120);
  check('返回后回到登录 tab', d1.querySelectorAll('.auth-tabs .tab').length === 2 && !!d1.querySelector('#f_code'));
  // 底部入口必须是真按钮：用 <a> 无 href 时部分环境会被当成链接点掉 URL 上的 hash
  check('进出注册页不影响路由 hash', w1.location.hash === '#/login', JSON.stringify(w1.location.hash));

  // ---------- 2. 孩子登录：双孩子家庭 ----------
  console.log('== 2. 孩子登录（双孩子） ==');
  click(w1, d1.querySelector('.auth-tabs .tab[data-m="child"]'));
  await sleep(120);
  const codeEl = d1.querySelector('#c_code');
  check('孩子登录只有家庭码一个必填', !!codeEl && d1.querySelectorAll('#c_avs').length === 0, '不应再出现通用头像选择器');
  type(w1, codeEl, famB.family.inviteCode.toLowerCase()); // 顺便验证小写自动转大写
  check('家庭码自动转大写', codeEl.value === famB.family.inviteCode, codeEl.value);
  await sleep(700);
  const kids = d1.querySelectorAll('#c_kids .kid');
  check('查出该家庭的 2 个真实孩子', kids.length === 2, kids.length);
  check('多孩子不自动选中', d1.querySelectorAll('#c_kids .kid.sel').length === 0);
  check('未选人时按钮禁用', d1.querySelector('#b_clogin').disabled === true);

  // 选到设了 PIN 的孩子 → 出现 PIN 框
  const kidPinEl = Array.from(kids).find((k) => k.textContent.includes('小丙'));
  click(w1, kidPinEl);
  await sleep(120);
  check('选中孩子后有选中态', !!d1.querySelector('#c_kids .kid.sel'));
  check('按钮文案变成「以××××进入」', d1.querySelector('#b_clogin').textContent.includes('小丙'), d1.querySelector('#b_clogin').textContent);
  const pinWrap = d1.querySelector('#c_pin_wrap');
  check('设了 PIN 的孩子会显示 PIN 框', !pinWrap.classList.contains('hidden'));

  click(w1, d1.querySelector('#b_clogin'));   // 不填 PIN 直接提交
  await sleep(300);
  const fePin = d1.querySelector('#auth-form .form-err');
  check('缺密码时就地提示且不跳转', !!fePin && /密码/.test(fePin.textContent) && w1.location.hash === '#/login',
    JSON.stringify({ err: fePin && fePin.textContent, toast: d1.getElementById('toast').textContent, hash: w1.location.hash }));
  check('缺 PIN 时 PIN 框被高亮', d1.querySelector('#c_pin').classList.contains('invalid'), d1.querySelector('#c_pin').className);
  check('缺 PIN 不弹新窗口', !d1.getElementById('toast').classList.contains('popup'), d1.getElementById('toast').className);

  d1.querySelector('#c_pin').value = '1234';
  click(w1, d1.querySelector('#b_clogin'));
  await sleep(700);
  check('PIN 正确后进入孩子端', w1.location.hash === '#/c/pet', w1.location.hash);
  const saved1 = JSON.parse(w1.localStorage.getItem('hpp_store') || '{}');
  check('登录态写入 localStorage', !!saved1.token && saved1.user.nickname === '小丙', JSON.stringify(saved1.user || {}));
  check('记住家庭码与孩子 id', lastOf(w1).code === famB.family.inviteCode && String(lastOf(w1).childId) === String(kidB2.id), JSON.stringify(lastOf(w1)));

  // ---------- 3. 再次登录：自动选中上次的孩子 ----------
  console.log('== 3. 再次登录（记住上次选择） ==');
  const s2 = openLogin({ hpp_last: JSON.stringify({ code: famB.family.inviteCode, childId: kidB2.id }) });
  const w2 = s2.w, d2 = s2.w.document;
  await sleep(300);
  click(w2, d2.querySelector('.auth-tabs .tab[data-m="child"]'));
  await sleep(800);
  check('家庭码自动预填', d2.querySelector('#c_code').value === famB.family.inviteCode, d2.querySelector('#c_code').value);
  const sel2 = d2.querySelector('#c_kids .kid.sel');
  check('自动选中上次登录的孩子', !!sel2 && sel2.textContent.includes('小丙'), sel2 ? sel2.textContent : 'none');
  check('无需再点选即可直接进入', d2.querySelector('#b_clogin').disabled === false);

  // ---------- 4. 单孩子家庭：完全不选 ----------
  console.log('== 4. 单孩子家庭 ==');
  const s3 = openLogin();
  const w3 = s3.w, d3 = s3.w.document;
  await sleep(300);
  click(w3, d3.querySelector('.auth-tabs .tab[data-m="child"]'));
  await sleep(120);
  type(w3, d3.querySelector('#c_code'), famA.family.inviteCode);
  await sleep(800);
  check('单孩子自动选中', d3.querySelectorAll('#c_kids .kid.sel').length === 1, d3.querySelectorAll('#c_kids .kid.sel').length);
  check('提示已自动选中', !!d3.querySelector('#c_kids .hint'), d3.querySelector('#c_kids').textContent.trim().slice(0, 40));
  check('没设 PIN 不显示 PIN 框', d3.querySelector('#c_pin_wrap').classList.contains('hidden'));
  check('按钮可直接点', d3.querySelector('#b_clogin').disabled === false);
  click(w3, d3.querySelector('#b_clogin'));
  await sleep(700);
  check('一键进入孩子端', w3.location.hash === '#/c/pet', w3.location.hash);
  const saved3 = JSON.parse(w3.localStorage.getItem('hpp_store') || '{}');
  check('进入的是正确的孩子', saved3.user && saved3.user.nickname === '小甲', JSON.stringify(saved3.user || {}));

  // 只有家庭码、什么都不选也能登（后端兜底）
  s3.w.close();
  const solo = await api('POST', '/auth/child-login', { inviteCode: famA.family.inviteCode });
  check('后端：单孩子家庭只给家庭码即可登录', solo.code === 0 && solo.data.user.nickname === '小甲', JSON.stringify(solo).slice(0, 90));
  const multi = await api('POST', '/auth/child-login', { inviteCode: famB.family.inviteCode });
  check('后端：多孩子家庭要求选人', multi.code !== 0 && /多个孩子/.test(multi.msg), multi.msg);
  const byId = await api('POST', '/auth/child-login', { inviteCode: famB.family.inviteCode, childId: kidB1.id });
  check('后端：childId 精确登录', byId.code === 0 && byId.data.user.nickname === '小乙', byId.msg);
  const noPin = await api('POST', '/auth/child-login', { inviteCode: famB.family.inviteCode, childId: kidB2.id });
  check('后端：设了密码仍必须校验', noPin.code !== 0 && /密码/.test(noPin.msg), noPin.msg);
  const wrongFam = await api('POST', '/auth/child-login', { inviteCode: famA.family.inviteCode, childId: kidB1.id });
  check('后端：跨家庭 childId 被拒', wrongFam.code !== 0, wrongFam.msg);

  // ---------- 4.5 登录页校验就地提示（不弹新窗口） ----------
  console.log('== 4.5 表单校验就地提示 ==');
  const s0 = openLogin({});
  const w0 = s0.w, d0 = s0.w.document;
  await sleep(300);
  d0.querySelector('#f_code').value = '';
  d0.querySelector('#f_nick').value = '';
  d0.querySelector('#f_pwd').value = '';
  click(w0, d0.querySelector('#b_login'));
  await sleep(200);
  const fe0 = d0.querySelector('#auth-form .form-err');
  check('登录页校验就地显示', !!fe0 && /家庭码、昵称、密码都要填/.test(fe0.textContent), fe0 ? fe0.textContent : 'no .form-err');
  check('登录页校验不弹新窗口', !d0.getElementById('toast').classList.contains('popup'), d0.getElementById('toast').className);
  check('空的家庭码被高亮', d0.querySelector('#f_code').classList.contains('invalid'), d0.querySelector('#f_code').className);
  type(w0, d0.querySelector('#f_nick'), 'x');
  await sleep(120);
  check('输入后登录页提示消失', !d0.querySelector('#auth-form .form-err'), 'still there');
  s0.w.close();

  // ---------- 5. 家长登录预填 ----------
  console.log('== 5. 家长登录预填 ==');
  const s4 = openLogin({ hpp_last: JSON.stringify({ code: famA.family.inviteCode, parentNick: famA.user.nickname }) });
  const w4 = s4.w, d4 = s4.w.document;
  await sleep(300);
  check('家庭码预填', d4.querySelector('#f_code').value === famA.family.inviteCode, d4.querySelector('#f_code').value);
  check('家长昵称预填', d4.querySelector('#f_nick').value === famA.user.nickname, d4.querySelector('#f_nick').value);
  check('密码不预填', d4.querySelector('#f_pwd').value === '');
  d4.querySelector('#f_pwd').value = 'Admin@123';
  click(w4, d4.querySelector('#b_login'));
  await sleep(700);
  check('家长一键登录进概览', w4.location.hash === '#/p/overview', w4.location.hash);

  // ---------- 6. 注册页：自定义家庭码 ----------
  console.log('== 6. 注册页自定义家庭码 ==');
  const s6 = openLogin();
  const w6 = s6.w, d6 = s6.w.document;
  await sleep(300);
  click(w6, d6.querySelector('.auth-foot #to_register'));
  await sleep(150);
  const rc = d6.querySelector('#r_code');
  check('注册页有「家庭码（可选）」输入框', !!rc);
  check('家庭码输入框上限 12 位', rc && rc.getAttribute('maxlength') === '12', rc && rc.getAttribute('maxlength'));
  type(w6, rc, 'my-own family!');
  check('自定义码自动转大写并滤掉非法字符', rc.value === 'MYOWNFAMILY', rc.value);
  type(w6, rc, 'abcdefghijklmnop'); // 超长 → 截到 12 位
  check('超长自定义码被截到 12 位', rc.value.length === 12, rc.value);

  // 用别的家庭已有的码注册 → 就地报错，不跳转
  type(w6, rc, famA.family.inviteCode);
  type(w6, d6.querySelector('#r_nick'), '冒名' + ts);
  type(w6, d6.querySelector('#r_pwd'), 'Admin@123');
  type(w6, d6.querySelector('#r_fam'), '冒名家庭' + ts);
  click(w6, d6.querySelector('#b_reg'));
  await sleep(800);
  const dupErr = d6.getElementById('toast');
  check('重复家庭码给出提示', !!dupErr && /已被占用/.test(dupErr.textContent), dupErr ? dupErr.textContent : 'no toast');
  check('重复时留在注册页', w6.location.hash === '#/login', w6.location.hash);

  // 换成一个没人用的自定义码 → 注册成功并记住这个码
  const myCode = ('MY' + String(ts).slice(-6)).toUpperCase();
  type(w6, rc, myCode);
  click(w6, d6.querySelector('#b_reg'));
  await sleep(900);
  check('自定义家庭码注册成功', w6.location.hash === '#/p/overview', w6.location.hash);
  check('记住的是自定义家庭码', lastOf(w6).code === myCode, JSON.stringify(lastOf(w6)) + ' / ' + myCode);
  const myFam = await api('POST', '/auth/login', { inviteCode: myCode, nickname: '冒名' + ts, password: 'Admin@123' });
  check('新家庭可用自定义码登录', myFam.code === 0 && myFam.data.family.invite_code === myCode, myFam.code);

  // 自定义码（8 位）也能查孩子：孩子登录页不能只认 6 位
  const s7 = openLogin();
  const w7 = s7.w, d7 = s7.w.document;
  await sleep(300);
  click(w7, d7.querySelector('.auth-tabs .tab[data-m="child"]'));
  await sleep(120);
  type(w7, d7.querySelector('#c_code'), customCode);
  await sleep(800);
  check('8 位自定义码能查出孩子', d7.querySelectorAll('#c_kids .kid').length === 1, d7.querySelector('#c_kids').textContent.trim().slice(0, 40));
  check('单孩子自动选中（自定义码）', !!d7.querySelector('#c_kids .kid.sel'), 'no .sel');
  check('自定义码输入框上限 12 位（孩子端）', d7.querySelector('#c_code').getAttribute('maxlength') === '12');

  check('无脚本错误', s1.errs.length + s2.errs.length + s3.errs.length + s4.errs.length + s6.errs.length + s7.errs.length === 0,
    [].concat(s1.errs, s2.errs, s3.errs, s4.errs, s6.errs, s7.errs).join(' | '));

  s1.w.close(); s2.w.close(); s4.w.close(); s6.w.close(); s7.w.close();
  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
