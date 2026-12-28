/* 平台管理端 E2E（真实后端 + jsdom）
 *
 * 覆盖：
 *   1) 超管登录：正确/错误/不存在账号同一提示/连续失败锁定
 *   2) 权限隔离：无 token、家长 token、伪造 token 均不可访问平台接口；超管 token 不能调家庭端
 *   3) 概览统计与家庭列表（搜索、状态筛选、分页）
 *   4) 家庭详情（成员/宠物/流水）
 *   5) 禁用家庭：家长登录、孩子登录、已登录 token 全部被拦；启用后恢复
 *   6) 重置主家长密码：生成随机密码 / 自定义密码 / 弱密码拦截；新密码可登录、旧密码失效
 *   7) 平台操作日志留痕
 *   8) 超管改自己的密码（改完立刻改回，避免污染环境）
 *   9) 前端页面：登录页渲染 → 登录进入主界面 → 表格/卡片渲染
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.platform-admin.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const ADMIN_HTML = fs.readFileSync(path.join(__dirname, '..', 'public/admin.html'), 'utf8');
const ADMIN_JS = fs.readFileSync(path.join(__dirname, '..', 'public/js/admin.js'), 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + (typeof extra === 'string' ? extra : JSON.stringify(extra))); }
}

async function api(method, p, body, token) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + p, {
    method, headers: h, body: body ? JSON.stringify(body) : undefined,
  });
  return r.json();
}
const papi = (m, p, b, t) => api(m, '/api/platform' + p, b, t);
const fapi = (m, p, b, t) => api(m, '/api' + p, b, t);

function openAdmin(preload) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented/.test(e.message)) errs.push(e.message); });
  vc.on('error', (...a) => errs.push('console.error ' + a.join(' ')));
  const html = ADMIN_HTML.replace(/<script[^>]*src=[^>]*><\/script>/g, '');
  const dom = new JSDOM(html, {
    url: BASE + '/admin.html', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = dom.window;
  w.fetch = (u, o) => fetch(String(u).startsWith('http') ? u : BASE + u, o);
  Object.keys(preload || {}).forEach((k) => w.localStorage.setItem(k, preload[k]));
  w.eval(ADMIN_JS);
  return { w, doc: w.document, errs };
}
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
function type(w, el, v) {
  el.value = v;
  el.dispatchEvent(new w.Event('input', { bubbles: true }));
}

(async () => {
  console.log('=== 平台管理端 E2E ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // ---------- 1. 登录 ----------
  console.log('\n[1] 超管登录');
  const bad1 = await papi('POST', '/login', { username: 'administrator', password: 'wrong-pwd' });
  check('密码错误被拒', bad1.code === 400 && /用户名或密码错误/.test(bad1.msg), bad1);
  const ghost = await papi('POST', '/login', { username: 'no_such_admin_' + ts, password: 'whatever' });
  check('不存在的账号提示相同（不暴露账号是否存在）', ghost.code === 400 && /用户名或密码错误/.test(ghost.msg), ghost);

  const noBody = await papi('POST', '/login', {});
  check('空参数被拒', noBody.code === 400, noBody);

  const login = await papi('POST', '/login', { username: 'administrator', password: 'Aa111111' });
  check('内置超管可登录', login.code === 0 && !!login.data.token, login);
  check('登录返回管理员信息', login.data && login.data.admin && login.data.admin.username === 'administrator', login.data && login.data.admin);
  const at = login.data.token;

  // 连续失败锁定：用一个不存在的账号，避免锁到 administrator
  const lockUser = 'lock_' + ts;
  let lastCode = 0;
  for (let i = 0; i < 6; i++) {
    const r = await papi('POST', '/login', { username: lockUser, password: 'x' });
    lastCode = r.code;
  }
  check('连续失败 5 次后锁定（429→403）', lastCode === 403, lastCode);

  // ---------- 2. 权限隔离 ----------
  console.log('\n[2] 权限隔离');
  const noTok = await papi('GET', '/stats');
  check('无 token 不能访问', noTok.code === 401, noTok);
  const fake = await papi('GET', '/stats', null, 'a.b.c');
  check('伪造 token 不能访问', fake.code === 401, fake);

  const reg = (await fapi('POST', '/auth/register', {
    nickname: 'PA' + ts, password: 'Admin@123', familyName: '平台测试家庭' + ts,
  })).data;
  const pt = reg.token;
  const parentOnAdmin = await papi('GET', '/stats', null, pt);
  check('家长 token 不能访问平台接口', parentOnAdmin.code === 401, parentOnAdmin);

  const adminOnFamily = await fapi('GET', '/members', null, at);
  check('超管 token 不能访问家庭端', adminOnFamily.code === 401, adminOnFamily);

  // ---------- 3. 概览与列表 ----------
  console.log('\n[3] 概览与家庭列表');
  const stats = (await papi('GET', '/stats', null, at)).data;
  check('概览字段齐全', ['families', 'familiesActive', 'familiesDisabled', 'parents', 'children', 'pets']
    .every((k) => typeof stats[k] === 'number'), stats);
  check('概览里家庭数至少 1', stats.families >= 1, stats.families);

  const list = (await papi('GET', '/families?q=' + encodeURIComponent('平台测试家庭' + ts), null, at)).data;
  check('按家庭名搜索命中', list.total === 1 && list.items.length === 1, list.total);
  const fam = list.items[0];
  check('列表带主家长与统计', fam.owner_nickname === 'PA' + ts && fam.child_count === 0, fam);
  check('列表带邀请码', /^[A-Z0-9]{4,12}$/.test(fam.invite_code), fam.invite_code);

  const byCode = (await papi('GET', '/families?q=' + fam.invite_code, null, at)).data;
  check('按家庭码搜索命中', byCode.total >= 1 && byCode.items.some((x) => x.id === fam.id), byCode.total);

  const byOwner = (await papi('GET', '/families?q=' + encodeURIComponent('PA' + ts), null, at)).data;
  check('按主家长昵称搜索命中', byOwner.items.some((x) => x.id === fam.id), byOwner.total);

  const paged = (await papi('GET', '/families?page=1&size=5', null, at)).data;
  check('分页参数生效', paged.items.length <= 5 && paged.page === 1 && paged.size === 5, paged.items.length);

  const st1 = (await papi('GET', '/families?status=1&size=100', null, at)).data;
  check('按状态=正常筛选，结果全为正常', st1.items.every((x) => Number(x.status) === 1), st1.items.map((x) => x.status));

  // ---------- 4. 家庭详情 ----------
  console.log('\n[4] 家庭详情');
  const kid = (await fapi('POST', '/members/child', {
    nickname: '小明', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, pt)).data;
  await fapi('POST', '/points/adjust', { childId: kid.id, delta: 60, reason: '测试', idempotencyKey: 'pa' + ts }, pt);
  await fapi('POST', '/pets/first-pick', { petTemplateId: 1 }, (await fapi('POST', '/auth/child-login', {
    inviteCode: fam.invite_code, childId: kid.id,
  })).data.token);

  const detail = (await papi('GET', '/families/' + fam.id, null, at)).data;
  check('详情返回家庭信息', detail.family && detail.family.id === fam.id, detail.family && detail.family.id);
  check('详情含 3 个成员（主家长+孩子）'.replace('3 个', '2 个'), detail.members.length === 2, detail.members.length);
  check('成员带余额与宠物数', detail.members.some((m) => m.role === 'child' && Number(m.balance) === 60 && m.pet_count === 1),
    detail.members.map((m) => [m.role, m.balance, m.pet_count]));
  check('详情含宠物', detail.pets.length === 1, detail.pets.length);
  check('详情含积分流水', detail.transactions.length >= 1, detail.transactions.length);

  const notFound = await papi('GET', '/families/99999999', null, at);
  check('不存在的家庭返回 404', notFound.code === 404, notFound);
  const badId = await papi('GET', '/families/abc', null, at);
  check('非法 id 返回 400', badId.code === 400, badId);

  // ---------- 5. 禁用 / 启用 ----------
  console.log('\n[5] 禁用与启用家庭');
  const dis = await papi('PATCH', '/families/' + fam.id, { status: 0 }, at);
  check('禁用成功', dis.code === 0 && dis.data.changed === true && Number(dis.data.status) === 0, dis);
  const dis2 = await papi('PATCH', '/families/' + fam.id, { status: 0 }, at);
  check('重复禁用幂等', dis2.code === 0 && dis2.data.changed === false, dis2);

  const badStatus = await papi('PATCH', '/families/' + fam.id, { status: 5 }, at);
  check('非法 status 被拒', badStatus.code === 400, badStatus);

  const parentLoginOff = await fapi('POST', '/auth/login', {
    inviteCode: fam.invite_code, nickname: 'PA' + ts, password: 'Admin@123',
  });
  check('禁用后家长无法登录', parentLoginOff.code === 403 && /停用/.test(parentLoginOff.msg), parentLoginOff);

  const childLoginOff = await fapi('POST', '/auth/child-login', { inviteCode: fam.invite_code, childId: kid.id });
  check('禁用后孩子无法登录', childLoginOff.code === 403, childLoginOff);

  const profilesOff = await fapi('GET', '/auth/child-profiles?inviteCode=' + fam.invite_code);
  check('禁用后查不到孩子列表', profilesOff.code === 403, profilesOff);

  const tokOff = await fapi('GET', '/members', null, pt);
  check('禁用后已登录的家长 token 立即失效', tokOff.code === 403 && /停用/.test(tokOff.msg), tokOff);

  const disabledList = (await papi('GET', '/families?status=0&size=100', null, at)).data;
  check('禁用家庭出现在「已禁用」筛选里', disabledList.items.some((x) => x.id === fam.id), disabledList.total);

  const en = await papi('PATCH', '/families/' + fam.id, { status: 1 }, at);
  check('恢复成功', en.code === 0 && Number(en.data.status) === 1, en);

  const relogin = await fapi('POST', '/auth/login', { inviteCode: fam.invite_code, nickname: 'PA' + ts, password: 'Admin@123' });
  check('恢复后家长可登录', relogin.code === 0 && !!relogin.data.token, relogin);
  const tokBack = await fapi('GET', '/members', null, pt);
  check('恢复后旧 token 又能用', tokBack.code === 0, tokBack);

  // ---------- 6. 重置主家长密码 ----------
  console.log('\n[6] 重置主家长密码');
  const r1 = await papi('POST', '/families/' + fam.id + '/reset-owner-password', {}, at);
  check('不传密码时生成随机密码', r1.code === 0 && r1.data.generated === true && r1.data.password.length >= 8, r1.data);
  check('随机密码含字母和数字', /[A-Za-z]/.test(r1.data.password) && /[0-9]/.test(r1.data.password), r1.data.password);

  const oldPwdTry = await fapi('POST', '/auth/login', { inviteCode: fam.invite_code, nickname: 'PA' + ts, password: 'Admin@123' });
  check('旧密码已失效', oldPwdTry.code !== 0, oldPwdTry.code);
  const newPwdTry = await fapi('POST', '/auth/login', { inviteCode: fam.invite_code, nickname: 'PA' + ts, password: r1.data.password });
  check('新密码可登录', newPwdTry.code === 0 && !!newPwdTry.data.token, newPwdTry.code);

  const weak = await papi('POST', '/families/' + fam.id + '/reset-owner-password', { password: 'abc123' }, at);
  check('弱密码被拒（少于 8 位）', weak.code === 400 && /至少 8 位/.test(weak.msg), weak);

  const noNum = await papi('POST', '/families/' + fam.id + '/reset-owner-password', { password: 'abcdefgh' }, at);
  check('纯字母密码被拒', noNum.code === 400, noNum);

  const custom = 'Abc' + String(ts).slice(-5) + '9';
  const r2 = await papi('POST', '/families/' + fam.id + '/reset-owner-password', { password: custom }, at);
  check('可指定自定义密码', r2.code === 0 && r2.data.generated === false && r2.data.password === custom, r2.data);
  const customLogin = await fapi('POST', '/auth/login', { inviteCode: fam.invite_code, nickname: 'PA' + ts, password: custom });
  check('自定义新密码可登录', customLogin.code === 0, customLogin.code);

  // ---------- 7. 操作日志 ----------
  console.log('\n[7] 平台操作日志');
  const logs = (await papi('GET', '/logs?limit=50', null, at)).data;
  check('日志记录了停用', logs.some((l) => l.action === 'family.disable' && Number(l.target_family_id) === fam.id), logs.length);
  check('日志记录了恢复', logs.some((l) => l.action === 'family.enable' && Number(l.target_family_id) === fam.id));
  check('日志记录了重置密码', logs.some((l) => l.action === 'family.reset_owner_password' && Number(l.target_family_id) === fam.id));
  check('日志带管理员名与家庭名', logs.every((l) => l.admin_name === 'administrator') && logs.some((l) => l.family_name), logs[0]);

  const famLogs = (await papi('GET', '/families/' + fam.id, null, at)).data.platformLogs;
  check('家庭详情里能看到平台操作记录', famLogs.length >= 3, famLogs.length);

  // ---------- 8. 修改自己的密码（改完立刻改回） ----------
  console.log('\n[8] 修改超管密码');
  const wrongOld = await papi('POST', '/change-password', { oldPassword: 'nope', newPassword: 'NewPass123' }, at);
  check('原密码错误被拒', wrongOld.code === 400 && /原密码/.test(wrongOld.msg), wrongOld);
  const weakNew = await papi('POST', '/change-password', { oldPassword: 'Aa111111', newPassword: 'short' }, at);
  check('新密码太弱被拒', weakNew.code === 400, weakNew);
  const samePwd = await papi('POST', '/change-password', { oldPassword: 'Aa111111', newPassword: 'Aa111111' }, at);
  check('新旧密码相同被拒', samePwd.code === 400, samePwd);

  try {
    const chg = await papi('POST', '/change-password', { oldPassword: 'Aa111111', newPassword: 'TmpAdmin2026' }, at);
    check('改密码成功', chg.code === 0, chg);
    const oldLogin = await papi('POST', '/login', { username: 'administrator', password: 'Aa111111' });
    check('旧密码不能再登录', oldLogin.code === 400, oldLogin.code);
    const newLogin = await papi('POST', '/login', { username: 'administrator', password: 'TmpAdmin2026' });
    check('新密码可登录', newLogin.code === 0, newLogin.code);
  } finally {
    // 无论上面哪步失败，都把密码改回内置值，避免污染环境
    const back = await (async () => {
      const l = await papi('POST', '/login', { username: 'administrator', password: 'TmpAdmin2026' });
      if (l.code === 0) return papi('POST', '/change-password', { oldPassword: 'TmpAdmin2026', newPassword: 'Aa111111' }, l.data.token);
      const l2 = await papi('POST', '/login', { username: 'administrator', password: 'Aa111111' });
      return { code: l2.code === 0 ? 0 : 500, msg: '已经是内置密码' };
    })();
    check('密码已还原为内置值', back.code === 0, back);
  }
  const finalLogin = await papi('POST', '/login', { username: 'administrator', password: 'Aa111111' });
  check('还原后可用 Aa111111 登录', finalLogin.code === 0, finalLogin.code);

  // ---------- 9. 前端页面 ----------
  console.log('\n[9] 前端页面');
  const s1 = openAdmin();
  await sleep(300);
  check('未登录时渲染登录页', !!s1.doc.querySelector('.ad-login') && !!s1.doc.querySelector('#l_user'), s1.doc.body.textContent.slice(0, 40));
  check('登录页不显示主界面', !s1.doc.querySelector('#ad-tbody'));
  type(s1.w, s1.doc.querySelector('#l_user'), 'administrator');
  type(s1.w, s1.doc.querySelector('#l_pwd'), 'wrong');
  click(s1.w, s1.doc.querySelector('#l_go'));
  await sleep(600);
  check('密码错误时就地提示', /用户名或密码错误/.test((s1.doc.querySelector('#l_err') || {}).textContent || ''),
    (s1.doc.querySelector('#l_err') || {}).textContent);
  check('登录页无脚本错误', s1.errs.length === 0, s1.errs.join(' | '));
  s1.w.close();

  const login2 = await papi('POST', '/login', { username: 'administrator', password: 'Aa111111' });
  const s2 = openAdmin({ hpp_admin: JSON.stringify({ token: login2.data.token, admin: login2.data.admin }) });
  await sleep(1500);
  check('带 token 直接进主界面', !!s2.doc.querySelector('#ad-tbody') && !!s2.doc.querySelector('.ad-header'), s2.doc.body.textContent.slice(0, 50));
  check('概览渲染 8 张卡片', s2.doc.querySelectorAll('#ad-cards .ad-card').length === 8, s2.doc.querySelectorAll('#ad-cards .ad-card').length);
  check('表格渲染出家庭行', s2.doc.querySelectorAll('#ad-tbody tr[data-id]').length >= 1, s2.doc.querySelectorAll('#ad-tbody tr[data-id]').length);
  check('每行有详情/禁用/重置三个按钮', s2.doc.querySelectorAll('#ad-tbody button[data-act]').length >= 3);
  check('主界面无脚本错误', s2.errs.length === 0, s2.errs.join(' | '));

  // 打开详情弹窗
  const firstDetailBtn = s2.doc.querySelector('#ad-tbody button[data-act="detail"]');
  click(s2.w, firstDetailBtn);
  await sleep(900);
  check('详情弹窗打开', !!s2.doc.querySelector('#ad-mask .ad-sheet'), s2.doc.body.textContent.slice(0, 40));
  check('详情含成员/宠物小节', /成员/.test(s2.doc.querySelector('#ad-mask').textContent) && /宠物/.test(s2.doc.querySelector('#ad-mask').textContent));
  const closeBtn = s2.doc.querySelector('#ad-mask #d_close') || s2.doc.querySelector('#ad-mask #ad-x');
  click(s2.w, closeBtn);
  await sleep(200);
  check('弹窗可关闭', !s2.doc.querySelector('#ad-mask'));

  // 状态筛选切到「已禁用」
  const segOff = s2.doc.querySelector('#ad-seg button[data-st="0"]');
  click(s2.w, segOff);
  await sleep(900);
  check('切到「已禁用」后空态或仅禁用家庭', s2.doc.querySelectorAll('#ad-tbody tr[data-id]').length === 0 ||
    Array.from(s2.doc.querySelectorAll('#ad-tbody .ad-badge')).every((b) => b.classList.contains('off')),
    s2.doc.querySelector('#ad-tbody').textContent.slice(0, 60));
  check('切筛选无脚本错误', s2.errs.length === 0, s2.errs.join(' | '));
  s2.w.close();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
