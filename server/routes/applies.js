// 加分申请模块：孩子提交、家长审批
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { withTransaction, postTransaction } = require('../services/account');
const asyncHandler = require('../utils/handler');

// 孩子提交加分申请
router.post('/', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'child') return fail(res, Err.FORBIDDEN, '仅孩子可提交申请');
  const { ruleId, idempotencyKey } = req.body || {};
  if (!idempotencyKey) return fail(res, Err.BAD, '缺少幂等键 idempotencyKey');
  if (!ruleId) return fail(res, Err.BAD, '缺少规则');
  const [rules] = await pool.execute(
    'SELECT * FROM point_rule WHERE id = ? AND family_id = ? AND deleted_at IS NULL AND enabled = 1 AND allow_apply = 1',
    [ruleId, req.user.familyId]
  );
  if (!rules.length) return fail(res, Err.NOTFOUND, '该规则不可申请或已关闭');
  const rule = rules[0];
  // 本周期内已有待审批申请 → 不再受理（与孩子端按钮置灰口径一致）
  const cycleWord = rule.limit_cycle === 'week' ? '本周' : '今日';
  const pendCond = rule.limit_cycle === 'week'
    ? 'YEARWEEK(created_at, 1) = YEARWEEK(NOW(), 1)'
    : 'DATE(created_at) = CURDATE()';
  const [dup] = await pool.execute(
    `SELECT id FROM point_apply WHERE family_id = ? AND rule_id = ? AND user_id = ?
        AND status = 'pending' AND ${pendCond} LIMIT 1`,
    [req.user.familyId, ruleId, req.user.userId]
  );
  if (dup.length) return fail(res, Err.CONFLICT, `${cycleWord}已经提交过「${rule.name}」的申请，等家长审批就行`);
  // 额度已满 → 不再受理（家长已加满或申请已通过都会占额度）
  if (rule.daily_limit > 0) {
    const usedCond = rule.limit_cycle === 'week'
      ? 'YEARWEEK(COALESCE(biz_at, created_at), 1) = YEARWEEK(NOW(), 1)'
      : 'DATE(COALESCE(biz_at, created_at)) = CURDATE()';
    const [used] = await pool.execute(
      `SELECT COUNT(*) AS c FROM point_transaction
         WHERE family_id = ? AND rule_id = ? AND type IN ('grant', 'apply') AND ${usedCond}`,
      [req.user.familyId, ruleId]
    );
    if (Number(used[0].c) >= Number(rule.daily_limit))
      return fail(res, Err.CONFLICT, `${cycleWord}这项已经加满了（${rule.daily_limit}/${rule.daily_limit}）`);
  }
  const [r] = await pool.execute(
    'INSERT INTO point_apply (family_id, user_id, rule_id, score, status) VALUES (?, ?, ?, ?, "pending")',
    [req.user.familyId, req.user.userId, ruleId, rule.score]
  );
  return ok(res, { id: r.insertId, status: 'pending' });
}));

// 申请列表（家长；可按状态筛，默认 pending）
router.get('/', authenticate, requireParent, asyncHandler(async (req, res) => {
  const { status } = req.query || {};
  let sql = `SELECT a.id, a.user_id, a.rule_id, a.score, a.status, a.created_at, a.reviewed_at,
                    u.nickname AS child_name, r.name AS rule_name
               FROM point_apply a
               JOIN user u ON u.id = a.user_id
               LEFT JOIN point_rule r ON r.id = a.rule_id
              WHERE a.family_id = ?`;
  const params = [req.user.familyId];
  if (status && ['pending', 'approved', 'rejected'].includes(status)) {
    sql += ' AND a.status = ?';
    params.push(status);
  }
  sql += ' ORDER BY a.id DESC';
  const [rows] = await pool.execute(sql, params);
  return ok(res, rows);
}));

// 通过申请并入账
router.post('/:id/approve', authenticate, requireParent, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const famId = req.user.familyId;
  const [apps] = await pool.execute(
    `SELECT a.*, r.name AS rule_name FROM point_apply a
       LEFT JOIN point_rule r ON r.id = a.rule_id
      WHERE a.id = ? AND a.family_id = ? AND a.status = 'pending'`,
    [id, famId]
  );
  if (!apps.length) return fail(res, Err.CONFLICT, '申请已处理或不存在');
  const app = apps[0];
  const ruleName = app.rule_name || '申请加分';   // 规则可能已删，兜底
  const result = await withTransaction(async (conn) => {
    const tx = await postTransaction(conn, {
      familyId: famId, userId: app.user_id, ruleId: app.rule_id, ruleName,
      delta: app.score, type: 'apply', remark: `申请通过：${ruleName}`, operatorId: req.user.userId,
      idempotencyKey: `apply_approve_${id}_${req.user.userId}`,
      bizAt: app.created_at,   // 积分归属按申请提交时间，而非审批时刻（避免隔天审批占用当天额度/日期）
    });
    await conn.execute(
      'UPDATE point_apply SET status = "approved", reviewed_by = ?, reviewed_at = NOW(), tx_id = ? WHERE id = ?',
      [req.user.userId, tx.txId, id]
    );
    return tx;
  });
  return ok(res, { balance: result.balanceAfter, status: 'approved' });
}));

// 拒绝申请
router.post('/:id/reject', authenticate, requireParent, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [r] = await pool.execute(
    'UPDATE point_apply SET status = "rejected", reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND family_id = ? AND status = "pending"',
    [req.user.userId, id, req.user.familyId]
  );
  if (r.affectedRows === 0) return fail(res, Err.CONFLICT, '申请已处理或不存在');
  return ok(res, { status: 'rejected' });
}));

module.exports = router;
