/* 宠物衰减 E2E 回归（接口 + 直连数据库造时间）
 * 规则：只有出战（is_active=1）的宠物会衰减；休息中的宠物状态冻结，
 *       切回出战时计时重置，不会把休息期间一次性补算回来。
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.pet-decay.test.js
 */
const BASE = process.env.HPP_BASE || 'http://localhost:3200';

let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + JSON.stringify(extra)); }
}

async function api(method, p, body, token) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api' + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}

const near = (v, want, tol = 3) => Math.abs(Number(v) - want) <= tol;

(async () => {
  console.log('=== 宠物衰减（只算出战）测试 ===');
  const pool = require('../server/db');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 1. 造数据：家长 + 孩子 + 充值 + 首选出战宠物 + 领养第二只（默认不出战）
  const reg = await api('POST', '/auth/register', { nickname: 'D' + ts, password: 'Admin@123', familyName: 'DF' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小衰', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', {
    childId: child.id, delta: 600, reason: '测试充值', idempotencyKey: 'dc_' + ts,
  }, parentToken);
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;

  const fp = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (fp && fp.available && fp.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: fp.options[0].id }, login.token);
  }
  const tpls = (await api('GET', '/pets/templates', null, login.token)).data;
  const ownedTplIds = new Set(((await api('GET', '/pets/mine', null, login.token)).data || []).map((p) => p.pet_template_id));
  const target = tpls.find((t) => !ownedTplIds.has(t.id) && t.price <= 600);
  check('找到可领养的第二只宠物', !!target, { total: tpls.length, owned: [...ownedTplIds] });

  const adopted = await api('POST', '/pets/adopt', { petTemplateId: target.id }, login.token);
  check('领养第二只成功', adopted.code === 0, adopted);

  let pets = (await api('GET', '/pets/mine', null, login.token)).data;
  check('拥有 2 只宠物', pets.length === 2, pets.length);
  const activePet = pets.find((p) => p.is_active === 1);
  const restPet = pets.find((p) => p.is_active !== 1);
  check('一只有出战、一只在休息', !!activePet && !!restPet, pets.map((p) => [p.id, p.is_active]));

  // 2. 把两只都设成「10 小时前刚结算、状态全满」，看下一轮结算谁掉
  await pool.execute(
    `UPDATE user_pet
        SET satiety = 100, mood = 100, clean = 100, level = 1, last_calc_at = DATE_SUB(NOW(), INTERVAL 10 HOUR)
      WHERE id IN (?, ?)`,
    [activePet.id, restPet.id]
  );
  pets = (await api('GET', '/pets/mine', null, login.token)).data;
  const a1 = pets.find((p) => p.id === activePet.id);
  const r1 = pets.find((p) => p.id === restPet.id);
  check('出战宠物 10h 后饱食下降（约 20）', near(a1.satiety, 80), a1.satiety);
  check('出战宠物 10h 后心情下降（约 30）', near(a1.mood, 70), a1.mood);
  check('出战宠物 10h 后清洁下降（约 15）', near(a1.clean, 85), a1.clean);
  check('未出战宠物饱食不变', r1.satiety === 100, r1.satiety);
  check('未出战宠物心情不变', r1.mood === 100, r1.mood);
  check('未出战宠物清洁不变', r1.clean === 100, r1.clean);

  // 3. 切换出战：新出战的那只不能把休息期间补算回来
  const sw = await api('PATCH', `/pets/${restPet.id}/active`, null, login.token);
  check('切换出战成功', sw.code === 0, sw);
  pets = (await api('GET', '/pets/mine', null, login.token)).data;
  const a2 = pets.find((p) => p.id === restPet.id);
  const r2 = pets.find((p) => p.id === activePet.id);
  check('新出战宠物仍是满状态（休息期不补算）',
    a2.satiety === 100 && a2.mood === 100 && a2.clean === 100,
    { satiety: a2.satiety, mood: a2.mood, clean: a2.clean });
  check('换下的宠物保留切换时的状态（约 80/70/85）',
    near(r2.satiety, 80) && near(r2.mood, 70) && near(r2.clean, 85),
    { satiety: r2.satiety, mood: r2.mood, clean: r2.clean });

  // 4. 再放 5 小时：只有当前出战的掉，休息的完全不动
  await pool.execute(
    `UPDATE user_pet SET last_calc_at = DATE_SUB(NOW(), INTERVAL 5 HOUR) WHERE id IN (?, ?)`,
    [restPet.id, activePet.id]
  );
  pets = (await api('GET', '/pets/mine', null, login.token)).data;
  const a3 = pets.find((p) => p.id === restPet.id);
  const r3 = pets.find((p) => p.id === activePet.id);
  check('出战宠物再过 5h 继续下降', near(a3.satiety, 90) && near(a3.mood, 85), { satiety: a3.satiety, mood: a3.mood });
  check('休息宠物 5h 后三项都不变',
    r3.satiety === r2.satiety && r3.mood === r2.mood && r3.clean === r2.clean,
    { before: [r2.satiety, r2.mood, r2.clean], after: [r3.satiety, r3.mood, r3.clean] });

  // 5. 家庭关掉衰减开关时，出战宠物也不掉
  await pool.execute('UPDATE family SET pet_decay_enabled = 0 WHERE id = ?', [login.family.id]);
  await pool.execute('UPDATE user_pet SET last_calc_at = DATE_SUB(NOW(), INTERVAL 8 HOUR) WHERE id = ?', [restPet.id]);
  const off = (await api('GET', '/pets/mine', null, login.token)).data.find((p) => p.id === restPet.id);
  check('关闭衰减开关后出战宠物也不掉', off.satiety === a3.satiety, { before: a3.satiety, after: off.satiety });
  await pool.execute('UPDATE family SET pet_decay_enabled = 1 WHERE id = ?', [login.family.id]);

  // 6. 已满级宠物豁免（保持原规则）
  await pool.execute(
    'UPDATE user_pet SET level = 10, satiety = 100, mood = 100, clean = 100, last_calc_at = DATE_SUB(NOW(), INTERVAL 10 HOUR) WHERE id = ?',
    [restPet.id]
  );
  const maxed = (await api('GET', '/pets/mine', null, login.token)).data.find((p) => p.id === restPet.id);
  check('满级宠物不衰减', maxed.satiety === 100 && maxed.mood === 100 && maxed.clean === 100,
    { satiety: maxed.satiety, mood: maxed.mood, clean: maxed.clean });

  console.log(`\n结果: ${pass} PASS / ${fail} FAIL`);
  await pool.end();
  process.exit(fail ? 1 : 0);
})().catch(async (e) => {
  console.error('测试异常:', e);
  try { await require('../server/db').end(); } catch (_) { /* ignore */ }
  process.exit(1);
});
