// 记分与账本模块：grant / deduct / adjust / reverse / transactions / summary
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent, requireOwner } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { withTransaction, postTransaction, getIdempotentResult, reverseTransaction } = require('../services/account');
const { audit } = require('../utils/audit');
const asyncHandler = require('../utils/handler');
const { evaluateBadges } = require('../services/badge');

// 解析目标孩子账户（未指定时取家庭第一个在册孩子）
async function resolveChildId(childId, famId) {
  if (childId) return Number(childId);
  const [u] = await pool.execute(
    "SELECT id FROM user WHERE family_id = ? AND role = 'child' AND status = 1 ORDER BY id LIMIT 1",
    [famId]
  );
  return u.length ? u[0].id : null;
}

// 按时间范围生成 SQL 条件（家庭统一按 +08:00）；归属时间用 biz_at（申请类按申请时间）
function timeRangeCond(range, params) {
  const col = 'COALESCE(t.biz_at, t.created_at)';
  if (range === 'today') return `DATE(${col}) = CURDATE()`;
  if (range === 'week') return `${col} >= DATE_SUB(CURDATE(), INTERVAL ((DAYOFWEEK(CURDATE()) + 5) % 7) DAY)`;
  if (range === 'month') return `DATE(${col}) >= DATE_FORMAT(CURDATE(), '%Y-%m-01')`;
  if (range === 'custom') return `DATE(${col}) BETWEEN ? AND ?`;
  return '1=1';
}

// 一键加分（规则需为 add 方向）
router.post('/grant', authenticate, requireParent, asyncHandler(async (req, res) => {
  const { ruleId, childId, idempotencyKey } = req.body || {};
  if (!idempotencyKey) return fail(res, Err.BAD, '缺少幂等键 idempotencyKey');
  if (!ruleId) return fail(res, Err.BAD, '缺少规则');
  // 幂等预检：同键直接返回首次结果（先于每日上限校验，保证重试安全）
  const idem = await getIdempotentResult(idempotencyKey);
  if (idem) return ok(res, { balance: idem.balanceAfter, txId: idem.txId, delta: idem.delta, duplicated: true });
  const famId = req.user.familyId;
  const [rules] = await pool.execute(
    'SELECT * FROM point_rule WHERE id = ? AND family_id = ? AND deleted_at IS NULL AND enabled = 1',
    [ruleId, famId]
  );
  if (!rules.length) return fail(res, Err.NOTFOUND, '规则不存在或已停用');
  const rule = rules[0];
  if (rule.direction !== 'add') return fail(res, Err.BAD, '该规则为扣分规则，请用 deduct 接口');
  if (rule.daily_limit > 0) {
    const winCond = rule.limit_cycle === 'week'
      ? 'YEARWEEK(COALESCE(biz_at, created_at), 1) = YEARWEEK(NOW(), 1)'
      : 'DATE(COALESCE(biz_at, created_at)) = CURDATE()';
    const cycleText = rule.limit_cycle === 'week' ? '本周' : '今日';
    const [c] = await pool.execute(
      `SELECT COUNT(*) AS c FROM point_transaction WHERE family_id = ? AND rule_id = ? AND type = 'grant' AND ${winCond}`,
      [famId, ruleId]
    );
    if (c[0].c >= rule.daily_limit)
      return fail(res, Err.CONFLICT, `${cycleText}已达上限（${rule.daily_limit}/${rule.daily_limit}）`);
  }
  const uid = await resolveChildId(childId, famId);
  if (!uid) return fail(res, Err.NOTFOUND, '未找到孩子账户');
  const result = await withTransaction(async (conn) => postTransaction(conn, {
    familyId: famId, userId: uid, ruleId: rule.id, ruleName: rule.name,
    delta: rule.score, type: 'grant', remark: `${rule.name} +${rule.score}`,
    operatorId: req.user.userId, idempotencyKey,
  }));
  evaluateBadges(uid, famId).catch(() => {});
  return ok(res, { balance: result.balanceAfter, txId: result.txId, delta: result.delta });
}));

// 一键扣分（规则需为 deduct 方向；不允许负余额，扣至 0 记差额）
router.post('/deduct', authenticate, requireParent, asyncHandler(async (req, res) => {
  const { ruleId, childId, idempotencyKey } = req.body || {};
  if (!idempotencyKey) return fail(res, Err.BAD, '缺少幂等键 idempotencyKey');
  if (!ruleId) return fail(res, Err.BAD, '缺少规则');
  // 幂等预检：同键直接返回首次结果（先于每日上限校验，保证重试安全）
  const idem = await getIdempotentResult(idempotencyKey);
  if (idem) return ok(res, { balance: idem.balanceAfter, txId: idem.txId, delta: idem.delta, duplicated: true });
  const famId = req.user.familyId;
  const [rules] = await pool.execute(
    'SELECT * FROM point_rule WHERE id = ? AND family_id = ? AND deleted_at IS NULL AND enabled = 1',
    [ruleId, famId]
  );
  if (!rules.length) return fail(res, Err.NOTFOUND, '规则不存在或已停用');
  const rule = rules[0];
  if (rule.direction !== 'deduct') return fail(res, Err.BAD, '该规则为加分规则，请用 grant 接口');
  if (rule.daily_limit > 0) {
    const winCond = rule.limit_cycle === 'week'
      ? 'YEARWEEK(COALESCE(biz_at, created_at), 1) = YEARWEEK(NOW(), 1)'
      : 'DATE(COALESCE(biz_at, created_at)) = CURDATE()';
    const cycleText = rule.limit_cycle === 'week' ? '本周' : '今日';
    const [c] = await pool.execute(
      `SELECT COUNT(*) AS c FROM point_transaction WHERE family_id = ? AND rule_id = ? AND type = 'deduct' AND ${winCond}`,
      [famId, ruleId]
    );
    if (c[0].c >= rule.daily_limit)
      return fail(res, Err.CONFLICT, `${cycleText}已达上限（${rule.daily_limit}/${rule.daily_limit}）`);
  }
  const uid = await resolveChildId(childId, famId);
  if (!uid) return fail(res, Err.NOTFOUND, '未找到孩子账户');
  const result = await withTransaction(async (conn) => postTransaction(conn, {
    familyId: famId, userId: uid, ruleId: rule.id, ruleName: rule.name,
    delta: -rule.score, type: 'deduct', remark: `${rule.name} ${rule.score}`,
    operatorId: req.user.userId, idempotencyKey,
  }));
  evaluateBadges(uid, famId).catch(() => {});
  return ok(res, { balance: result.balanceAfter, txId: result.txId, delta: result.delta });
}));

// 临时奖励/扣分：一次性自定义名称与分值，不挂规则（家长均可，无每日上限）
router.post('/bonus', authenticate, requireParent, asyncHandler(async (req, res) => {
  const { childId, name, delta, idempotencyKey } = req.body || {};
  if (!idempotencyKey) return fail(res, Err.BAD, '缺少幂等键 idempotencyKey');
  // 幂等预检：同键直接返回首次结果（保证重复提交不重复入账）
  const idem = await getIdempotentResult(idempotencyKey);
  if (idem) return ok(res, { balance: idem.balanceAfter, txId: idem.txId, delta: idem.delta, duplicated: true });
  const title = String(name || '').trim();
  if (!title) return fail(res, Err.BAD, '请填写事项名称');
  if (title.length > 20) return fail(res, Err.BAD, '名称请控制在 20 字以内');
  const d = Number(delta);
  if (!Number.isInteger(d) || d === 0 || Math.abs(d) > 100) {
    return fail(res, Err.BAD, '分值需为 -100 ~ 100 之间的整数，且不能为 0');
  }
  const famId = req.user.familyId;
  // 必须校验孩子确实属于本家庭（grant/deduct 用的 resolveChildId 不做家庭校验，这里补上）
  const [chk] = await pool.execute(
    "SELECT id FROM user WHERE id = ? AND family_id = ? AND role = 'child' AND status = 1",
    [Number(childId), famId]
  );
  if (!chk.length) return fail(res, Err.NOTFOUND, '未找到孩子账户');
  const result = await withTransaction(async (conn) => postTransaction(conn, {
    familyId: famId, userId: chk[0].id, ruleName: title,
    delta: d, type: 'bonus', remark: `${title} ${d > 0 ? '+' + d : d}`,
    operatorId: req.user.userId, idempotencyKey,
  }));
  await audit({ familyId: famId, operatorId: req.user.userId, action: 'point.bonus', targetType: 'user', targetId: chk[0].id, after: { name: title, delta: d } });
  evaluateBadges(chk[0].id, famId).catch(() => {});
  return ok(res, { balance: result.balanceAfter, txId: result.txId, delta: result.delta });
}));

// 自定义调账（仅主家长；原因必填 ≤50 字）
router.post('/adjust', authenticate, requireOwner, asyncHandler(async (req, res) => {
  const { childId, delta, reason, idempotencyKey } = req.body || {};
  if (!idempotencyKey) return fail(res, Err.BAD, '缺少幂等键 idempotencyKey');
  if (!reason || String(reason).length > 50) return fail(res, Err.BAD, '原因必填且≤50字');
  // 幂等预检：同键直接返回首次结果
  const idem = await getIdempotentResult(idempotencyKey);
  if (idem) return ok(res, { balance: idem.balanceAfter, txId: idem.txId, delta: idem.delta, duplicated: true });
  const d = Number(delta);
  if (!Number.isInteger(d) || d === 0) return fail(res, Err.BAD, '分值须为非零整数');
  const famId = req.user.familyId;
  const uid = await resolveChildId(childId, famId);
  if (!uid) return fail(res, Err.NOTFOUND, '未找到孩子账户');
  const result = await withTransaction(async (conn) => postTransaction(conn, {
    familyId: famId, userId: uid, delta: d, type: 'adjust', remark: `调账：${reason}`,
    operatorId: req.user.userId, idempotencyKey,
  }));
  await audit({ familyId: famId, operatorId: req.user.userId, action: 'point.adjust', targetType: 'account', targetId: uid, before: null, after: { delta: d, reason } });
  evaluateBadges(uid, famId).catch(() => {});
  return ok(res, { balance: result.balanceAfter, txId: result.txId, delta: result.delta });
}));

// 撤销流水（5 分钟内；owner 任意、guardian 仅本人；child 禁止）
router.post('/:txId/reverse', authenticate, asyncHandler(async (req, res) => {
  const txId = Number(req.params.txId);
  const result = await reverseTransaction({
    familyId: req.user.familyId, txId, operatorId: req.user.userId, role: req.user.role,
  });
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'point.reverse', targetType: 'tx', targetId: txId });
  return ok(res, { balance: result.balanceAfter, txId: result.txId });
}));

// 流水查询（家长可指定孩子/全部；孩子仅自己）
router.get('/transactions', authenticate, asyncHandler(async (req, res) => {
  const { timeRange, type, ruleId, childId, page } = req.query || {};
  const famId = req.user.familyId;
  const isChild = req.user.role === 'child';
  const params = [famId];
  let where = 't.family_id = ?';
  // 数据隔离：孩子强制只看自己
  if (isChild) { where += ' AND t.user_id = ?'; params.push(req.user.userId); }
  else if (childId) { where += ' AND t.user_id = ?'; params.push(Number(childId)); }
  // 时间范围
  const tr = timeRangeCond(timeRange, params);
  if (timeRange === 'custom') { params.push(req.query.start, req.query.end); }
  where += ' AND ' + tr;
  // 类型
  if (type === 'earn') where += ' AND t.delta > 0';
  else if (type === 'spend') where += ' AND t.delta < 0';
  else if (type === 'adjust') where += " AND t.type = 'adjust'";
  if (ruleId) { where += ' AND t.rule_id = ?'; params.push(Number(ruleId)); }

  const size = 20;
  const pg = Math.max(1, Number(page) || 1);
  const [totalRows] = await pool.execute(`SELECT COUNT(*) AS c FROM point_transaction t WHERE ${where}`, params);
  const total = totalRows[0].c;
  const [list] = await pool.execute(
    `SELECT t.id, t.user_id, t.rule_id, t.rule_name_snapshot, t.delta, t.type, t.biz_type, t.balance_after,
            t.remark, t.operator_id, t.reversed_tx_id, t.created_at,
            COALESCE(t.biz_at, t.created_at) AS occurred_at, u.nickname AS child_name
       FROM point_transaction t LEFT JOIN user u ON u.id = t.user_id
      WHERE ${where} ORDER BY t.id DESC LIMIT ? OFFSET ?`,
    [...params, size, (pg - 1) * size]
  );
  // 合计（本页或全量？返回筛选后全量合计更直观）
  const [sumRows] = await pool.execute(
    `SELECT COALESCE(SUM(t.delta),0) AS sum_delta, COUNT(*) AS cnt FROM point_transaction t WHERE ${where}`,
    params
  );
  return ok(res, { list, total, sumDelta: sumRows[0].sum_delta, page: pg, size });
}));

// 余额与周期汇总
router.get('/summary', authenticate, asyncHandler(async (req, res) => {
  const { childId } = req.query || {};
  const famId = req.user.familyId;
  const isChild = req.user.role === 'child';
  let uid;
  if (isChild) uid = req.user.userId;
  else { uid = childId ? Number(childId) : await resolveChildId(childId, famId); }
  if (!uid) return fail(res, Err.NOTFOUND, '未找到孩子账户');
  const [acc] = await pool.execute('SELECT balance, total_earn, total_spend FROM account WHERE user_id = ?', [uid]);
  if (!acc.length) return fail(res, Err.NOTFOUND, '账户不存在');
  const weekCond = 'COALESCE(biz_at, created_at) >= DATE_SUB(CURDATE(), INTERVAL ((DAYOFWEEK(CURDATE()) + 5) % 7) DAY)';
  const monthCond = "DATE(COALESCE(biz_at, created_at)) >= DATE_FORMAT(CURDATE(), '%Y-%m-01')";
  const [week] = await pool.execute(
    `SELECT COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0) AS earn,
            COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0) AS spend
       FROM point_transaction WHERE user_id = ? AND ${weekCond}`, [uid]);
  const [month] = await pool.execute(
    `SELECT COALESCE(SUM(CASE WHEN delta>0 THEN delta ELSE 0 END),0) AS earn,
            COALESCE(SUM(CASE WHEN delta<0 THEN -delta ELSE 0 END),0) AS spend
       FROM point_transaction WHERE user_id = ? AND ${monthCond}`, [uid]);
  const [redeem] = await pool.execute(
    "SELECT COUNT(*) AS c FROM redemption WHERE user_id = ? AND status IN ('approved','completed')", [uid]);
  return ok(res, {
    balance: acc[0].balance, totalEarn: acc[0].total_earn, totalSpend: acc[0].total_spend,
    week: { earn: week[0].earn, spend: week[0].spend, net: week[0].earn - week[0].spend },
    month: { earn: month[0].earn, spend: month[0].spend, net: month[0].earn - month[0].spend },
    redeemCount: redeem[0].c,
  });
}));

module.exports = router;
