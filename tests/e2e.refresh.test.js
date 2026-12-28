/* 刷新页面回归测试（jsdom）
 * 覆盖回归点：给 location.hash 赋相同值不触发 hashchange，导致刷新时停在「加载中」
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.refresh.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const ZODIAC = fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0;
let fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + extra); }
}

async function api(method, p, body, token) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api' + p, {
    method, headers: h, body: body ? JSON.stringify(body) : undefined,
  });
  return r.json();
}

// 建一套真实数据：家长 + 孩子
async function seedFamily() {
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', {
    nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts,
  });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  await api('POST', '/members/child', {
    nickname: '小明', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, parentToken);
  const login = await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' });
  // 首只宠物由孩子首次登录免费自选（建档不再赠送）
  const opts = (await api('GET', '/pets/first-pick', null, login.data.token)).data;
  if (opts && opts.available && opts.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: opts.options[0].id }, login.data.token);
  }
  return { parent: reg.data, child: login.data };
}

// 在指定 hash 下「刷新」（全新 DOM，localStorage 预置会话）
async function refreshAt(hash, session) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => {
    if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message);
  });
  const dom = new JSDOM(HTML, {
    url: BASE + '/' + hash,
    runScripts: 'outside-only',
    pretendToBeVisual: true,
    virtualConsole: vc,
  });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  if (session) {
    w.localStorage.setItem('hpp_store', JSON.stringify({
      token: session.token, user: session.user, family: session.family,
    }));
  }
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(900);
  const app = w.document.getElementById('app');
  const text = (app ? app.textContent : '').replace(/\s+/g, ' ').trim();
  const stillLoading = !!w.document.getElementById('loading');
  // jsdom 26 起 window.close() 之后文档不可再查，DOM 事实必须在 close 之前取证
  const result = {
    text,
    stillLoading,
    errs,
    hash: w.location.hash,
    stored: w.localStorage.getItem('hpp_store'),
    hasStage: !!w.document.querySelector('.pet-stage, .pet-3d-wrap'),
    actCount: w.document.querySelectorAll('[data-act]').length,
    doc: w.document,
  };
  w.close();
  return result;
}

(async () => {
  console.log('=== 刷新回归测试 ===');
  const { parent, child } = await seedFamily();

  // 1. 孩子刷新在宠物页（原 bug：卡在「加载中」）
  console.log('\n[1] 孩子刷新在 #/c/pet');
  let r = await refreshAt('#/c/pet', child);
  check('不再停在加载中', !r.stillLoading, r.stillLoading ? '仍有 #loading 节点' : '');
  check('渲染出宠物舞台', r.hasStage, r.text.slice(0, 80));
  check('渲染出互动按钮', r.actCount === 4, r.actCount);
  check('无脚本错误', r.errs.length === 0, r.errs.join(' | '));

  // 2. 孩子刷新在「我的」页
  console.log('\n[2] 孩子刷新在 #/c/mine');
  r = await refreshAt('#/c/mine', child);
  check('不再停在加载中', !r.stillLoading);
  check('渲染出我的页', /我的积分|当前积分/.test(r.text), r.text.slice(0, 80));

  // 3. 家长刷新在概览页
  console.log('\n[3] 家长刷新在 #/p/overview');
  r = await refreshAt('#/p/overview', parent);
  check('不再停在加载中', !r.stillLoading);
  check('渲染出家长概览', /概览|本周|待办/.test(r.text), r.text.slice(0, 80));

  // 4. 无会话刷新在子页 → 应回登录页，而不是空白
  console.log('\n[4] 无会话刷新在 #/c/pet');
  r = await refreshAt('#/c/pet', null);
  check('落到登录页', /登录|家庭码/.test(r.text), r.text.slice(0, 80));
  check('不再停在加载中', !r.stillLoading);

  // 5. 无效 token 刷新 → 清会话回登录页
  console.log('\n[5] 无效 token 刷新在 #/c/pet');
  r = await refreshAt('#/c/pet', {
    token: 'invalid.token.value', user: child.user, family: child.family,
  });
  await sleep(600);
  check('落回登录页', /登录|家庭码/.test(r.text), r.text.slice(0, 80));
  check('会话已清除', !r.stored || r.stored === 'null', r.stored);

  // 6. 带会话直接访问根路径（无 hash）→ 应直接进首页，不闪登录页
  console.log('\n[6] 孩子带会话访问根路径');
  r = await refreshAt('', child);
  check('落到孩子首页', r.hash === '#/c/pet', r.hash);
  check('渲染宠物页而非登录页', r.hasStage, r.text.slice(0, 80));

  console.log('\n[7] 家长带会话访问根路径');
  r = await refreshAt('', parent);
  check('落到家长概览', r.hash === '#/p/overview', r.hash);
  check('渲染概览而非登录页', /概览|本周|待办/.test(r.text), r.text.slice(0, 80));

  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
