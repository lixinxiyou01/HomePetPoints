/* 套装收藏家徽章：把第 8 套「晚礼服」纳入计数目标
 * 背景：阈值原为 [2,4,7]，等于旧 7 套集齐即金牌，新增晚礼服不计数。
 * 断言：阈值 [2,4,8]；拥有 7 套旧套装只到银级、补齐晚礼服才金；已获等级不因移除道具而降。
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.badge-suit-evening.test.js
 */
const fs = require('fs');
const path = require('path');
const pool = require('../server/db');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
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
const collector = (res) => ((res.data && res.data.badges) || []).find((b) => b.code === 'suit_collector');

(async () => {
  console.log('=== 套装收藏家 · 晚礼服计数 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  const reg = await api('POST', '/auth/register', { nickname: 'EC' + ts, password: 'Admin@123', familyName: 'EF' + ts });
  const parentToken = reg.data.token;
  const child = (await api('POST', '/members/child', {
    nickname: '小满', grade: 2, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;

  // 1. 商城当前 wear 分类：应为 8 套且含晚礼服
  const [wear] = await pool.execute(
    "SELECT id, code FROM item_template WHERE category = 'wear' AND enabled = 1 ORDER BY id"
  );
  check('wear 套装共 8 套', wear.length === 8, wear.map((w) => w.code).join(','));
  const evening = wear.find((w) => w.code === 'suit_evening');
  check('套装清单含 suit_evening', !!evening);

  // 2. 阈值已改为 [2,4,8]
  let res = await api('GET', '/badges/mine?childId=' + child.id, null, parentToken);
  let sc = collector(res);
  check('徽章返回 suit_collector', !!sc);
  check('三级阈值 [2,4,8]', !!sc && JSON.stringify(sc.tiers) === JSON.stringify([2, 4, 8]), sc && JSON.stringify(sc.tiers));
  check('初始未解锁（0 套）', !!sc && sc.level === 0 && sc.cur === 0, sc && `lv${sc.level}/cur${sc.cur}`);

  // 3. 收齐 7 套旧套装（不含晚礼服）→ 只到银级
  const olds = wear.filter((w) => w.code !== 'suit_evening');
  for (const w of olds) {
    await pool.execute(
      'INSERT INTO inventory (user_id, item_id, qty) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE qty = 1',
      [child.id, w.id]
    );
  }
  res = await api('GET', '/badges/mine?childId=' + child.id, null, parentToken);
  sc = collector(res);
  check('7 套时计数为 7', !!sc && sc.cur === 7, sc && 'cur=' + sc.cur);
  check('7 套只到银级（未金牌）', !!sc && sc.level === 2, sc && 'lv=' + sc.level);
  check('下一目标 8、还差 1', !!sc && sc.next === 8 && sc.remain === 1, sc && `next=${sc.next}/${sc.remain}`);

  // 4. 补上晚礼服 → 金牌
  await pool.execute(
    'INSERT INTO inventory (user_id, item_id, qty) VALUES (?, ?, 1) ON DUPLICATE KEY UPDATE qty = 1',
    [child.id, evening.id]
  );
  res = await api('GET', '/badges/mine?childId=' + child.id, null, parentToken);
  sc = collector(res);
  check('8 套时计数为 8（晚礼服已计入）', !!sc && sc.cur === 8, sc && 'cur=' + sc.cur);
  check('8 套达到金级', !!sc && sc.level === 3, sc && 'lv=' + sc.level);
  check('金级后无下一目标、进度 100%', !!sc && sc.next === null && sc.progress === 100, sc && `next=${sc.next}/p=${sc.progress}`);
  check('本次有升级事件', ((res.data && res.data.events) || []).some((e) => e.code === 'suit_collector' && e.type === 'upgrade'),
    JSON.stringify((res.data && res.data.events) || []));

  // 5. 移除晚礼服：已获等级不降（服务端 Math.max(lv, prevLv)），避免误判「掉级」
  await pool.execute('DELETE FROM inventory WHERE user_id = ? AND item_id = ?', [child.id, evening.id]);
  res = await api('GET', '/badges/mine?childId=' + child.id, null, parentToken);
  sc = collector(res);
  check('移除晚礼服后计数回到 7', !!sc && sc.cur === 7, sc && 'cur=' + sc.cur);
  check('已获金牌不降级', !!sc && sc.level === 3, sc && 'lv=' + sc.level);

  // 6. 种子口径：库里存的就是 [2,4,8]（新库建库/清洗后不会回退）
  const [def] = await pool.execute("SELECT cond_json FROM badge_def WHERE code = 'suit_collector'");
  check('badge_def 落库为 [2,4,8]', JSON.stringify((def[0].cond_json || {}).tiers) === '[2,4,8]', JSON.stringify(def[0].cond_json));

  // 清理本用例造的背包与徽章（家庭保留，与其他 e2e 一致）
  await pool.execute('DELETE FROM inventory WHERE user_id = ?', [child.id]);
  await pool.execute('DELETE FROM user_badge WHERE user_id = ?', [child.id]);

  console.log(`\n结果：PASS ${pass} / FAIL ${fail}`);
  await pool.end();
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
