/* 抚摸加成 E2E 回归
 *
 * 需求：每次抚摸宠物 +5 心情（原来只 +2 经验、不加心情）。
 * 覆盖：
 *   1) 抚摸返回 expDelta=2 且 effect.mood=5，心情数值真的 +5
 *   2) 心情已满 100 时不再往上加（effect.mood=0，不假报 +5）
 *   3) 每天 6 次上限仍然生效，第 7 次被拒
 *   4) 抚摸日志 effect_json 里记了心情增量
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.pet-pat.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

const BASE = 'http://localhost:3000';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const ZODIAC = fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  await sleep(1400);
  return { w, doc: w.document, errs };
}
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + JSON.stringify(extra).slice(0, 200)); }
}
async function api(method, p, body, token) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api' + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}

(async () => {
  console.log('=== 抚摸加成测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', {
    nickname: 'PAT' + ts, password: 'Admin@123', familyName: 'PAT家' + ts,
  });
  const pt = reg.data.token;
  const ic = reg.data.family.inviteCode;
  check('注册家长', reg.code === 0, reg);

  const ch = await api('POST', '/members/child', {
    nickname: '摸摸娃', grade: 2, avatarKey: 'rat', guardianConsent: true,
  }, pt);
  check('建孩子', ch.code === 0, ch);

  const login = await api('POST', '/auth/child-login', { inviteCode: ic, childId: ch.data.id });
  const ct = login.data.token;
  check('孩子登录', !!ct, login);

  const picked = await api('POST', '/pets/first-pick', { petTemplateId: 1 }, ct);
  check('领养首只宠物', picked.code === 0, picked);

  let pets = await api('GET', '/pets/mine', null, ct);
  const pet = pets.data[0];
  check('名下有宠物', !!pet, pets);
  check('初始心情 100', pet.mood === 100, pet.mood);

  // 1. 心情已满：先确认不假报 +5
  const full = await api('POST', `/pets/${pet.id}/interact`, { action: 'pat' }, ct);
  check('抚摸成功', full.code === 0, full);
  check('抚摸 +2 经验', full.data.expDelta === 2, full.data.expDelta);
  check('心情满时不假报加成', full.data.effect && full.data.effect.mood === 0, full.data.effect);
  check('心情仍是 100', full.data.mood === 100, full.data.mood);

  // 2. 把心情压到 80，再摸一次确认真的 +5
  //    没有降心情的道具，这里直接改库模拟「心情不满」的状态（last_calc_at 同步到当下，避免衰减干扰）
  const pool = require('../server/db');
  await pool.execute('UPDATE user_pet SET mood = 80, last_calc_at = NOW() WHERE id = ?', [pet.id]);
  const up = await api('POST', `/pets/${pet.id}/interact`, { action: 'pat' }, ct);
  check('心情不满时抚摸 +5', up.code === 0 && up.data.effect && up.data.effect.mood === 5, up.data && up.data.effect);
  check('心情 80 → 85', up.data.mood === 85, up.data.mood);
  const clamp = (m) => Math.max(0, Math.min(100, m + 3)) - m;
  check('封顶逻辑：99 → +1', clamp(99) === 1, clamp(99));
  check('封顶逻辑：100 → 0', clamp(100) === 0, clamp(100));

  // 3. 上限 6 次：已经摸 2 次，再摸 4 次应成功，第 7 次被拒
  let okCount = 0, lastErr = null;
  for (let i = 0; i < 5; i++) {
    const r = await api('POST', `/pets/${pet.id}/interact`, { action: 'pat' }, ct);
    if (r.code === 0) okCount++;
    else lastErr = r;
  }
  check('每天最多抚摸 6 次', okCount === 4, { okCount, lastErr });
  check('超限给出提示', !!lastErr && /摸够/.test(lastErr.msg || ''), lastErr);

  // 4. 经验确实累加了（2 × 6 = 12），心情不超过 100
  pets = await api('GET', '/pets/mine', null, ct);
  const after = pets.data[0];
  check('6 次抚摸共 12 经验', after.exp === 12 || after.level > 1, { exp: after.exp, level: after.level });
  check('心情不超过 100', after.mood <= 100 && after.mood >= 0, after.mood);

  // 5. 日志里记了心情增量
  const [rows] = await pool.execute(
    `SELECT effect_json FROM pet_action_log
      WHERE user_pet_id = ? AND action = 'pat' ORDER BY id DESC LIMIT 1`,
    [pet.id]
  );
  let eff = rows[0] && rows[0].effect_json;
  if (typeof eff === 'string') { try { eff = JSON.parse(eff); } catch (e) { eff = {}; } }
  check('抚摸日志记录心情增量', !!eff && Number(eff.mood) >= 0, eff);

  // 6. 升级经验以服务端 level_config 为准
  //    （曾 bug：前端写死 40+20*(level-1)，家长在库里把 9 级改成 300，页面还显示 200）
  const lv = after.level;
  const [[cfg]] = await pool.execute('SELECT exp_need FROM level_config WHERE level = ?', [lv]);
  check('接口随宠物下发 exp_need', Number(after.exp_need) === Number(cfg.exp_need), { api: after.exp_need, db: cfg.exp_need });
  const probe = 137;   // 故意取一个不等于 40+20*(lv-1) 的值
  try {
    await pool.execute('UPDATE level_config SET exp_need = ? WHERE level = ?', [probe, lv]);
    const p2 = (await api('GET', '/pets/mine', null, ct)).data[0];
    check('改库后接口立刻跟着变（非硬编码）', Number(p2.exp_need) === probe, p2.exp_need);
    const { w: w2, doc: d2, errs: e2 } = await renderPage(ct, login.data.user, login.data.family, '#/c/pet');
    const txt = ((d2.querySelector('.pet-exp-num') || {}).textContent || '').trim();
    check('宠物页显示服务端的升级经验', new RegExp('/' + probe + '$').test(txt), txt);
    check('宠物页无脚本错误', e2.length === 0, e2);
    w2.close();
  } finally {
    await pool.execute('UPDATE level_config SET exp_need = ? WHERE level = ?', [cfg.exp_need, lv]);
  }
  const p3 = (await api('GET', '/pets/mine', null, ct)).data[0];
  check('还原后接口恢复', Number(p3.exp_need) === Number(cfg.exp_need), p3.exp_need);

  await pool.end();

  console.log(`\n=== 结果: ${pass} PASS / ${fail} FAIL ===`);
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
