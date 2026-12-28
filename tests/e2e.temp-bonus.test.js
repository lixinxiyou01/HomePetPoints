/* 家长端「临时奖励」E2E 回归（jsdom + 真实后端）
 *
 * 需求：家长可以一次性给孩子加分或扣分，自定义加分名称和分值（不挂规则）。
 * 后端：新增 POST /points/bonus（type=bonus，rule_id 可空），迁移扩展 point_transaction.type ENUM。
 *
 * 覆盖：
 *   1) 接口层：自定义名称+分值入账、余额正确、流水落库（type=bonus、remark=自定义名）
 *   2) 扣分方向：delta 为负、余额不足钳位到 0 并记差额
 *   3) 参数校验：空名称 / 超长名称 / 分值 0 / 非整数 / 超范围 / 跨家庭 childId 全部拒绝
 *   4) 幂等：同 key 重放不重复入账
 *   5) UI 层：记分页有「临时奖励」入口 → 弹窗 → 走完奖励/扣分全流程 → 余额局部刷新
 *   6) 账本页能显示自定义名称（remark 优先于 type）
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.temp-bonus.test.js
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
async function renderPage(token, user, family, hash) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token, user, family }));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(1000);
  return { w, doc: w.document, errs };
}
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
async function dbQuery(sql, params) {
  const c = await mysql.createConnection({ ...conf.db });
  const [r] = await c.execute(sql, params || []);
  await c.end();
  return r;
}

(async () => {
  console.log('=== 家长端「临时奖励」测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const parentUser = reg.data.user || null;
  const parentFamily = reg.data.family;
  const child = (await api('POST', '/members/child', {
    nickname: '小红', grade: 2, avatarKey: 'rabbit', guardianConsent: true,
  }, parentToken)).data;

  // 另一个家庭，用于跨家庭越权校验
  const reg2 = await api('POST', '/auth/register', { nickname: 'Q' + ts, password: 'Admin@123', familyName: 'G' + ts });
  const child2 = (await api('POST', '/members/child', {
    nickname: '小蓝', grade: 3, avatarKey: 'ox', guardianConsent: true,
  }, reg2.data.token)).data;

  // ---------- 1. 接口层：自定义加分 ----------
  console.log('\n[1] 自定义加分入账');
  let r = await api('POST', '/points/bonus', { childId: child.id, name: '主动帮忙做家务', delta: 20, idempotencyKey: 'bn1_' + ts }, parentToken);
  check('加分成功', r.code === 0 && r.data && r.data.delta === 20, JSON.stringify(r).slice(0, 120));
  check('余额 = 20', r.data && r.data.balance === 20, r.data && r.data.balance);
  let sum = (await api('GET', '/points/summary?childId=' + child.id, null, parentToken)).data;
  check('summary 余额同步 20', sum.balance === 20, sum.balance);
  let rows = await dbQuery("SELECT id, rule_id, rule_name_snapshot, delta, type, remark FROM point_transaction WHERE family_id = ? AND type = 'bonus'", [parentFamily.id]);
  check('流水落库 1 条', rows.length === 1, rows.length);
  check('type=bonus', rows[0] && rows[0].type === 'bonus', rows[0] && rows[0].type);
  check('rule_id 为空（不挂规则）', rows[0] && rows[0].rule_id === null, rows[0] && rows[0].rule_id);
  check('rule_name_snapshot = 自定义名称', rows[0] && rows[0].rule_name_snapshot === '主动帮忙做家务', rows[0] && rows[0].rule_name_snapshot);
  check('remark 含名称与分值', rows[0] && /主动帮忙做家务 \+20/.test(rows[0].remark), rows[0] && rows[0].remark);

  // ---------- 2. 扣分 ----------
  console.log('\n[2] 自定义扣分');
  r = await api('POST', '/points/bonus', { childId: child.id, name: '看电视超时', delta: -5, idempotencyKey: 'bn2_' + ts }, parentToken);
  check('扣分成功', r.code === 0 && r.data && r.data.delta === -5, JSON.stringify(r).slice(0, 120));
  check('余额 20 → 15', r.data && r.data.balance === 15, r.data && r.data.balance);
  // 余额不足：钳位到 0 并记差额
  r = await api('POST', '/points/bonus', { childId: child.id, name: '大额扣分测试', delta: -100, idempotencyKey: 'bn3_' + ts }, parentToken);
  check('超额扣分钳位到 0', r.code === 0 && r.data && r.data.balance === 0, JSON.stringify(r).slice(0, 120));
  const clampRows = await dbQuery("SELECT delta, remark FROM point_transaction WHERE family_id = ? AND rule_name_snapshot = '大额扣分测试'", [parentFamily.id]);
  check('实际只扣了 15', clampRows[0] && clampRows[0].delta === -15, clampRows[0] && clampRows[0].delta);
  check('备注记录了差额', clampRows[0] && /应扣 100，实际扣 15/.test(clampRows[0].remark), clampRows[0] && clampRows[0].remark);

  // ---------- 3. 参数校验 ----------
  console.log('\n[3] 参数与权限校验');
  const bad = [];
  bad.push(['空名称', await api('POST', '/points/bonus', { childId: child.id, name: '  ', delta: 10, idempotencyKey: 'v1_' + ts }, parentToken)]);
  bad.push(['超长名称', await api('POST', '/points/bonus', { childId: child.id, name: '一二三四五六七八九十一二三四五六七八九十一', delta: 10, idempotencyKey: 'v2_' + ts }, parentToken)]);
  bad.push(['分值 0', await api('POST', '/points/bonus', { childId: child.id, name: '零分', delta: 0, idempotencyKey: 'v3_' + ts }, parentToken)]);
  bad.push(['非整数分值', await api('POST', '/points/bonus', { childId: child.id, name: '小数', delta: 2.5, idempotencyKey: 'v4_' + ts }, parentToken)]);
  bad.push(['分值超范围', await api('POST', '/points/bonus', { childId: child.id, name: '超大', delta: 200, idempotencyKey: 'v5_' + ts }, parentToken)]);
  bad.push(['跨家庭 childId', await api('POST', '/points/bonus', { childId: child2.id, name: '越权', delta: 10, idempotencyKey: 'v6_' + ts }, parentToken)]);
  bad.push(['缺少幂等键', await api('POST', '/points/bonus', { childId: child.id, name: '无键', delta: 10 }, parentToken)]);
  bad.push(['孩子身份调用', await api('POST', '/points/bonus', { childId: child.id, name: '孩子调的', delta: 10, idempotencyKey: 'v8_' + ts }, null)]);
  for (const [label, res] of bad) check(`拒绝：${label}`, res.code !== 0, res.code + ' ' + (res.msg || ''));
  // 越权必须真的没入账
  const c2sum = (await api('GET', '/points/summary?childId=' + child2.id, null, reg2.data.token)).data;
  check('跨家庭越权未给孩子2入账', c2sum.balance === 0, c2sum.balance);

  // ---------- 4. 幂等 ----------
  console.log('\n[4] 幂等重放');
  await api('POST', '/points/bonus', { childId: child.id, name: '重复提交测试', delta: 30, idempotencyKey: 'idem_' + ts }, parentToken);
  const again = await api('POST', '/points/bonus', { childId: child.id, name: '重复提交测试', delta: 30, idempotencyKey: 'idem_' + ts }, parentToken);
  check('重放返回 duplicated', again.code === 0 && again.data && again.data.duplicated === true, JSON.stringify(again).slice(0, 120));
  const afterSum = (await api('GET', '/points/summary?childId=' + child.id, null, parentToken)).data;
  check('重放后余额只加一次（30）', afterSum.balance === 30, afterSum.balance);
  const dupCount = await dbQuery("SELECT COUNT(*) AS c FROM point_transaction WHERE family_id = ? AND rule_name_snapshot = '重复提交测试'", [parentFamily.id]);
  check('只落 1 条流水', dupCount[0].c === 1, dupCount[0].c);

  // ---------- 5. UI 全流程 ----------
  console.log('\n[5] UI 流程');
  let { w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/score');
  const bonusBtn = doc.getElementById('btn_bonus');
  check('记分页有「临时奖励」入口', !!bonusBtn && /临时奖励/.test(bonusBtn.textContent), !!bonusBtn);
  click(w, bonusBtn);
  await sleep(400);
  check('弹窗打开', !doc.getElementById('modal').classList.contains('hidden'), 'modal hidden');
  check('弹窗标题正确', /临时奖励/.test(doc.getElementById('modal-title').textContent), doc.getElementById('modal-title').textContent);
  check('单孩子时不展示孩子下拉', !doc.getElementById('b_child'), 'b_child present when only 1 child');
  check('有名称输入', !!doc.getElementById('b_name'), 'no name');
  check('有分值输入', !!doc.getElementById('b_score'), 'no score');
  const segs = Array.from(doc.querySelectorAll('#b_seg .seg-b'));
  check('奖励/扣分分段切换存在', segs.length === 2, segs.length);
  check('默认选中「奖励」', segs[0].classList.contains('on') && !segs[1].classList.contains('on'), segs.map((s) => s.className).join(','));

  // 5-0. 校验失败：就地提示，不弹新窗口
  doc.getElementById('b_name').value = '';
  click(w, doc.querySelector('#modal-actions .btn-primary'));
  await sleep(300);
  const mBody = doc.getElementById('modal-body');
  const fe = mBody.querySelector('.form-err');
  check('校验失败时弹窗保持打开', !doc.getElementById('modal').classList.contains('hidden'), 'modal closed');
  check('弹窗内就地显示错误', !!fe && /请填写事项名称/.test(fe.textContent), fe ? fe.textContent : 'no .form-err');
  check('出错字段被高亮', doc.getElementById('b_name').classList.contains('invalid'), doc.getElementById('b_name').className);
  const tst = doc.getElementById('toast');
  check('不弹出新的提示窗口', !tst.classList.contains('popup') && !tst.classList.contains('show'), tst.className + ' | ' + tst.textContent);
  doc.getElementById('b_name').value = '主动擦黑板';
  doc.getElementById('b_name').dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(120);
  check('重新输入后错误提示自动消失', !mBody.querySelector('.form-err'), 'still there');
  check('高亮同时清除', !doc.getElementById('b_name').classList.contains('invalid'), doc.getElementById('b_name').className);

  // 5a. 奖励流程
  doc.getElementById('b_name').value = '主动擦黑板';
  doc.getElementById('b_score').value = '12';
  click(w, doc.querySelector('#modal-actions .btn-primary'));
  await sleep(1400);
  check('奖励后弹窗关闭', doc.getElementById('modal').classList.contains('hidden'), 'modal still open');
  let sum2 = (await api('GET', '/points/summary?childId=' + child.id, null, parentToken)).data;
  check('余额 30 → 42', sum2.balance === 42, sum2.balance);
  check('无脚本错误', errs.length === 0, errs.join(' | '));

  // 5b. 扣分流程（切到扣分段）
  click(w, doc.getElementById('btn_bonus'));
  await sleep(400);
  click(w, doc.querySelector('#b_seg .seg-b[data-dir="sub"]'));
  await sleep(120);
  check('切到扣分后提示更新', /将扣 10 分/.test(doc.getElementById('b_hint').textContent), doc.getElementById('b_hint').textContent);
  doc.getElementById('b_name').value = '未按时完成作业';
  doc.getElementById('b_score').value = '7';
  click(w, doc.querySelector('#modal-actions .btn-primary'));
  await sleep(1400);
  const sum3 = (await api('GET', '/points/summary?childId=' + child.id, null, parentToken)).data;
  check('余额 42 → 35', sum3.balance === 35, sum3.balance);
  w.close();

  // ---------- 6. 账本显示 ----------
  console.log('\n[6] 账本显示自定义名称');
  ({ w, doc } = await renderPage(parentToken, parentUser, parentFamily, '#/p/ledger'));
  await sleep(600);
  const ledgerText = doc.getElementById('screen').textContent;
  check('账本显示「主动擦黑板」', /主动擦黑板/.test(ledgerText), 'not in ledger');
  check('账本显示「未按时完成作业」', /未按时完成作业/.test(ledgerText), 'not in ledger');
  check('账本显示分值标签', /\+12/.test(ledgerText) && /-7/.test(ledgerText), 'delta tags missing');
  check('单孩子时账本不展示孩子筛选', !doc.getElementById('lg_child'), 'lg_child present when only 1 child');
  w.close();

  // ---------- 7. 多孩子时展示孩子下拉 ----------
  console.log('\n[7] 多孩子展示下拉');
  await api('POST', '/members/child', { nickname: '小多', grade: 1, avatarKey: 'tiger', guardianConsent: true }, parentToken);
  ({ w, doc, errs } = await renderPage(parentToken, parentUser, parentFamily, '#/p/score'));
  await sleep(600);
  check('多孩子时记分页有孩子下拉', !!doc.getElementById('sc_child'), 'no sc_child');
  click(w, doc.getElementById('btn_bonus'));
  await sleep(400);
  check('多孩子时临时奖励弹窗有孩子下拉', !!doc.getElementById('b_child'), 'no b_child');
  w.close();
  // 账本同样：多孩子展示「查看孩子」筛选
  ({ w, doc } = await renderPage(parentToken, parentUser, parentFamily, '#/p/ledger'));
  await sleep(600);
  check('多孩子时账本展示孩子筛选', !!doc.getElementById('lg_child'), 'no lg_child');
  w.close();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
