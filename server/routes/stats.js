// 报表模块：周期概览、近7日趋势、规则命中 TOP5
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const asyncHandler = require('../utils/handler');

function ymd(d) {
  return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// 周期概览（本周/本月 获得/消耗/净变化/兑换次数）
router.get('/overview', authenticate, requireParent, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const { childId } = req.query || {};
  let uidFilter = '';
  const params = [famId];
  if (childId) { uidFilter = 'AND user_id = ?'; params.push(Number(childId)); }
  const weekCond = 'COALESCE(biz_at, created_at) >= DATE_SUB(CURDATE(), INTERVAL ((DAYOFWEEK(CURDATE()) + 5) % 7) DAY)';
  const monthCond = "DATE(COALESCE(biz_at, created_at)) >= DATE_FORMAT(CURDATE(), '%Y-%m-01')";
  const [week] = await pool.execute(
    `SELECT COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0) AS earn,
            COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0) AS spend
       FROM point_transaction WHERE family_id = ? ${uidFilter} AND ${weekCond}`,
    params
  );
  const [month] = await pool.execute(
    `SELECT COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0) AS earn,
            COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0) AS spend
       FROM point_transaction WHERE family_id = ? ${uidFilter} AND ${monthCond}`,
    params
  );
  const [redeem] = await pool.execute(
    `SELECT COUNT(*) AS c FROM redemption WHERE family_id = ? ${uidFilter} AND status IN ('approved','completed')`,
    params
  );
  return ok(res, {
    week: { earn: week[0].earn, spend: week[0].spend, net: week[0].earn - week[0].spend },
    month: { earn: month[0].earn, spend: month[0].spend, net: month[0].earn - month[0].spend },
    redeemCount: redeem[0].c,
  });
}));

// 近 7 日趋势
router.get('/trend', authenticate, requireParent, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const [rows] = await pool.execute(
    `SELECT DATE(COALESCE(biz_at, created_at)) AS day,
            COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0) AS earn,
            COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0) AS spend
       FROM point_transaction WHERE family_id = ? AND COALESCE(biz_at, created_at) >= DATE_SUB(CURDATE(), INTERVAL 6 DAY)
      GROUP BY DATE(COALESCE(biz_at, created_at)) ORDER BY day`,
    [famId]
  );
  const map = {};
  rows.forEach((r) => { map[ymd(new Date(r.day))] = r; });
  const days = [];
  const now = new Date();
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getTime() - i * 86400000);
    const key = ymd(d);
    const rec = map[key] || { earn: 0, spend: 0 };
    days.push({ day: key, earn: rec.earn, spend: rec.spend });
  }
  return ok(res, days);
}));

// 周期收支汇总（周/月/全部）+ 今日 + 按收支项构成
// 收入构成按 rule_name_snapshot 聚合（兑换归「兑换」兜底「其他」）；支出构成见下方按「消费/扣分」拆分
router.get('/summary', authenticate, requireParent, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const { childId, range } = req.query || {};
  let uidFilter = '';
  const params = [famId];
  if (childId) { uidFilter = 'AND user_id = ?'; params.push(Number(childId)); }
  // 周期条件：week 本周 / month 本月 / 其它(含 all) 不限制
  let rangeCond = '1=1';
  if (range === 'week') rangeCond = 'COALESCE(biz_at, created_at) >= DATE_SUB(CURDATE(), INTERVAL ((DAYOFWEEK(CURDATE()) + 5) % 7) DAY)';
  else if (range === 'month') rangeCond = "DATE(COALESCE(biz_at, created_at)) >= DATE_FORMAT(CURDATE(), '%Y-%m-01')";
  const todayCond = 'DATE(COALESCE(biz_at, created_at)) = CURDATE()';

  const agg = (extra) =>
    `SELECT COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0) AS earn,
            COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0) AS spend
       FROM point_transaction WHERE family_id = ? ${uidFilter} AND ${extra}`;
  const [period] = await pool.execute(agg(rangeCond), params);
  const [today] = await pool.execute(agg(todayCond), params);

  // 收入构成按规则名（加分项）；支出构成按「消费 / 扣分」两类拆分
  const itemsSql = (sign) =>
    `SELECT COALESCE(t.rule_name_snapshot, CASE t.type WHEN 'redeem' THEN '兑换' ELSE '其他' END) AS name,
            SUM(ABS(t.delta)) AS value
       FROM point_transaction t
      WHERE t.family_id = ? ${uidFilter} AND ${sign} AND ${rangeCond}
      GROUP BY name ORDER BY value DESC LIMIT 12`;
  // 支出侧：商城消费(buy=道具/宠物购买、redeem=兑换)=消费；其余(delta<0)按扣分计(负 bonus/负 adjust/扣分项)
  const spendSql =
    `SELECT CASE WHEN t.type IN ('redeem','buy') THEN '消费' ELSE '扣分' END AS name,
            SUM(ABS(t.delta)) AS value
       FROM point_transaction t
      WHERE t.family_id = ? ${uidFilter} AND t.delta < 0 AND ${rangeCond}
      GROUP BY name ORDER BY value DESC LIMIT 12`;
  const [earnItems] = await pool.execute(itemsSql('t.delta > 0'), params);
  const [spendItems] = await pool.execute(spendSql, params);

  const earn = Number(period[0].earn), spend = Number(period[0].spend);
  return ok(res, {
    range: range || 'all',
    earn,
    spend,
    net: earn - spend,
    todayEar: Number(today[0].earn),
    todaySpend: Number(today[0].spend),
    earnItems: earnItems.map(r => ({ name: r.name, value: Number(r.value) })),
    spendItems: spendItems.map(r => ({ name: r.name, value: Number(r.value) })),
  });
}));

// 规则命中 TOP5
router.get('/rules-top', authenticate, requireParent, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const [rows] = await pool.execute(
    `SELECT t.rule_id, t.rule_name_snapshot AS name, COUNT(*) AS cnt
       FROM point_transaction t
      WHERE t.family_id = ? AND t.type IN ('grant','apply','deduct')
      GROUP BY t.rule_id, t.rule_name_snapshot
      ORDER BY cnt DESC LIMIT 5`,
    [famId]
  );
  return ok(res, rows);
}));

module.exports = router;
