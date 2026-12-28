// 核心闭环冒烟测试：注册 -> 建家庭 -> 导入规则 -> 创建孩子 -> 发卡 -> 兑换 -> 领养宠物 -> 互动升级 -> 统计
const BASE = (process.env.HPP_BASE || 'http://localhost:3200') + '/api';
const pool = require('../server/db');

function j(r) { return r.json(); }
async function req(method, path, body, token) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = 'Bearer ' + token;
  const res = await fetch(BASE + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data };
}

const log = (label, r) => {
  console.log(`\n=== ${label} ===`);
  console.log('status:', r.status, 'code:', r.data.code, 'msg:', r.data.msg);
  if (r.data.data !== undefined) console.log('data:', JSON.stringify(r.data.data).slice(0, 400));
};

(async () => {
  // 1. health
  let r = await req('GET', '/health');
  log('health', r);

  // 2. register parent (creates family + owner)
  const ts = Date.now();
  r = await req('POST', '/auth/register', {
    nickname: '爸爸' + ts,
    password: 'Admin@123',
    familyName: '幸福之家' + ts,
  });
  log('register', r);
  const family = r.data.data.family;
  const owner = r.data.data.user;
  const parentToken = r.data.data.token;
  const inviteCode = family.inviteCode;

  // 3. login parent
  r = await req('POST', '/auth/login', {
    inviteCode, nickname: owner.nickname, password: 'Admin@123',
  });
  log('parent login', r);

  // 4. import 12 default rules
  r = await req('POST', '/rules/import-template', {}, parentToken);
  log('import rules', r);

  // 5. list rules (parent sees all)
  r = await req('GET', '/rules', null, parentToken);
  log('list rules (parent)', { status: r.status, data: { code: r.data.code, msg: r.data.msg, count: r.data.data?.length } });
  const addRule = (r.data.data || []).find((x) => x.direction === 'add');

  // 6. create child member
  r = await req('POST', '/members/child', {
    nickname: '小明', avatarKey: 'bear', grade: 3, guardianConsent: true,
  }, parentToken);
  log('create child', r);
  const child = r.data.data;
  const childId = child.id;

  // 7. grant points to child via an add-rule (idempotent)
  r = await req('POST', '/points/grant', {
    ruleId: addRule.id, childId, idempotencyKey: 'smoke_grant_' + ts,
  }, parentToken);
  log('grant points', r);
  const grantTxId = r.data.data.txId;
  // 7b. 幂等校验：相同幂等键再 grant 不应重复加分
  const grantBal = r.data.data.balance;
  r = await req('POST', '/points/grant', {
    ruleId: addRule.id, childId, idempotencyKey: 'smoke_grant_' + ts,
  }, parentToken);
  const grantBal2 = r.data.data.balance;
  console.log('idempotency check -> sameKeyBalanceUnchanged:', grantBal === grantBal2, '(', grantBal, 'vs', grantBal2, ')');

  // 7c. owner 调账补足余额（供兑换/领养扣费）
  r = await req('POST', '/points/adjust', {
    childId, delta: 500, reason: '测试充值', idempotencyKey: 'smoke_adjust_' + ts,
  }, parentToken);
  log('adjust topup', r);

  // 8. child login (no pin)
  r = await req('POST', '/auth/child-login', {
    inviteCode, avatarKey: 'bear',
  });
  log('child login', r);
  const childToken = r.data.data.token;

  // 9. create a reward
  r = await req('POST', '/rewards', {
    name: '乐高积木', cost: 200, stock: 5,
  }, parentToken);
  log('create reward', r);
  const rewardId = r.data.data.id;

  // 10. child redeem reward (immediate deduct)
  r = await req('POST', '/redemptions', {
    rewardId, idempotencyKey: 'smoke_redeem_' + ts,
  }, childToken);
  log('child redeem', r);
  const redemptionId = r.data.data.id;

  // 11. parent approve redemption
  r = await req('POST', `/redemptions/${redemptionId}/approve`, {}, parentToken);
  log('approve redemption', r);

  // 12. child balance check via summary
  r = await req('GET', '/points/summary', null, childToken);
  log('child summary', r);

  // 13. list pet templates
  r = await req('GET', '/pets/templates', null, childToken);
  log('pet templates', { status: r.status, data: { code: r.data.code, count: r.data.data?.length } });
  const templates = r.data.data;
  const paidTpl = templates.find((t) => t.price > 0);

  // 14. adopt a paid pet (tests deduct + owned-check)
  r = await req('POST', '/pets/adopt', { petTemplateId: paidTpl.id }, childToken);
  log('adopt paid pet', { status: r.status, data: { code: r.data.code, msg: r.data.msg, petId: r.data.data?.petId, balance: r.data.data?.balance } });

  // 15. my pets (child already auto-adopted a default pet on creation)
  r = await req('GET', '/pets/mine', null, childToken);
  log('my pets', { status: r.status, data: { code: r.data.code, count: r.data.data?.length } });
  const myPet = r.data.data[0];
  const petId = myPet.id;

  // 16. pet interact (pat) several times to test level-up & pat limit
  for (let i = 0; i < 4; i++) {
    r = await req('POST', `/pets/${petId}/interact`, { action: 'pat' }, childToken);
    if (i === 0) log('pet pat #1', r);
  }
  log('pet pat #4 (last)', { status: r.status, data: { code: r.data.code, pet: r.data.data?.pet ? { exp: r.data.data.pet.exp, level: r.data.data.pet.level, satiety: r.data.data.pet.satiety, mood: r.data.data.pet.mood, clean: r.data.data.pet.clean } : undefined } });

  // feed via bought item (validates shop -> feed loop)
  r = await req('GET', '/items?category=food', null, childToken);
  const foodItem = r.data.data[0];
  r = await req('POST', `/items/${foodItem.id}/buy`, { idempotencyKey: 'smoke_buyfood_' + ts }, childToken);
  log('buy food', { status: r.status, data: { code: r.data.code, msg: r.data.msg, balance: r.data.data?.balance } });
  // 饱食已满时喂食会被拒（新规则），先把饱食压低再验证「买 → 喂」闭环
  await pool.execute('UPDATE user_pet SET satiety = 50, last_calc_at = NOW() WHERE id = ?', [petId]);
  r = await req('POST', `/pets/${petId}/interact`, { action: 'feed', itemId: foodItem.id }, childToken);
  log('pet feed (with item)', r);

  // 16. stats overview (parent)
  r = await req('GET', '/stats/overview', null, parentToken);
  log('stats overview', r);

  // 16b. 撤销记账（5 分钟内 owner 可撤销；反向流水，不修改原记录）
  r = await req('POST', `/points/${grantTxId}/reverse`, {}, parentToken);
  log('reverse grant', r);

  // 17. todos aggregation
  r = await req('GET', '/todos', null, parentToken);
  log('todos', r);

  // 18. reconcile endpoint sanity (via stats or direct)
  await pool.end();
  console.log('\n=== ALL SMOKE TESTS DONE ===');
})().catch(e => { console.error('TEST ERROR:', e); process.exit(1); });
