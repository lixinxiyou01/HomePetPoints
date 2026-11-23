// 兑换模块：提交（即时扣分）、列表、审批/拒绝/完成/取消（完整状态机）
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { withTransaction, postTransaction } = require('../services/account');
const asyncHandler = require('../utils/handler');
const { evaluateBadges } = require('../services/badge');

// 提交兑换（孩子；提交即扣分，命中免审批额度直达 approved/completed）
router.post('/', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'child') return fail(res, Err.FORBIDDEN, '仅孩子可提交兑换');
  const { rewardId, idempotencyKey } = req.body || {};
  if (!idempotencyKey) return fail(res, Err.BAD, '缺少幂等键 idempotencyKey');
  if (!rewardId) return fail(res, Err.BAD, '缺少奖励');
  const famId = req.user.familyId;
  const uid = req.user.userId;

  const [fam] = await pool.execute('SELECT allow_child_redeem, auto_approve_cost FROM family WHERE id = ?', [famId]);
  if (fam[0].allow_child_redeem !== 1) return fail(res, Err.FORBIDDEN, '家长未开启孩子自主兑换');

  const [rewards] = await pool.execute(
    'SELECT * FROM reward WHERE id = ? AND family_id = ? AND deleted_at IS NULL AND enabled = 1',
    [rewardId, famId]
  );
  if (!rewards.length) return fail(res, Err.NOTFOUND, '奖励不存在或已下架');
  const rw = rewards[0];

  // 幂等快速路径：同键重放直接返回首次结果（先于余额/库存校验，避免重放被误拦）
  const [pre] = await pool.execute(
    `SELECT r.id, r.status, t.balance_after AS balance
       FROM point_transaction t JOIN redemption r ON r.id = t.biz_id
      WHERE t.idempotency_key = ? AND t.biz_type = 'redemption' AND t.type = 'redeem'
      ORDER BY t.id ASC LIMIT 1`,
    [idempotencyKey]
  );
  if (pre.length) return ok(res, { id: pre[0].id, status: pre[0].status, balance: pre[0].balance, duplicated: true });

  const [acc] = await pool.execute('SELECT balance FROM account WHERE user_id = ?', [uid]);
  if (!acc.length) return fail(res, Err.NOTFOUND, '账户不存在');
  if (acc[0].balance < rw.cost) return fail(res, Err.BAD, `还差 ${rw.cost - acc[0].balance} 分`);

  if (rw.stock === 0) return fail(res, Err.CONFLICT, '已兑完');

  if (rw.weekly_limit > 0) {
    const [w] = await pool.execute(
      `SELECT COUNT(*) AS c FROM redemption
         WHERE reward_id = ? AND family_id = ? AND status IN ('approved','completed')
           AND created_at >= DATE_SUB(CURDATE(), INTERVAL ((DAYOFWEEK(CURDATE()) + 5) % 7) DAY)`,
      [rewardId, famId]
    );
    if (w[0].c >= rw.weekly_limit) return fail(res, Err.CONFLICT, '本周兑换次数已用完');
  }

  const result = await withTransaction(async (conn) => {
    // 幂等预检：同键重放直接返回首次结果，不重复建单（postTransaction 的重放只防扣分，防不了上面的 INSERT）
    const [exist] = await conn.execute(
      `SELECT r.id, r.status, t.balance_after AS balance
         FROM point_transaction t JOIN redemption r ON r.id = t.biz_id
        WHERE t.idempotency_key = ? AND t.biz_type = 'redemption' AND t.type = 'redeem'
        ORDER BY t.id ASC LIMIT 1`,
      [idempotencyKey]
    );
    if (exist.length) return { rid: exist[0].id, status: exist[0].status, balance: exist[0].balance, duplicated: true };
    const [rd] = await conn.execute(
      "INSERT INTO redemption (family_id, user_id, reward_id, reward_name_snapshot, cost, status, apply_tx_id) VALUES (?, ?, ?, ?, ?, 'pending', 0)",
      [famId, uid, rewardId, rw.name, rw.cost]
    );
    const rid = rd.insertId;
    const tx = await postTransaction(conn, {
      familyId: famId, userId: uid, delta: -rw.cost, type: 'redeem', bizType: 'redemption', bizId: rid,
      remark: `兑换 ${rw.name} -${rw.cost}`, operatorId: uid, idempotencyKey,
    });
    let status = 'pending';
    if (fam[0].auto_approve_cost >= rw.cost) status = rw.need_fulfil ? 'approved' : 'completed';
    await conn.execute('UPDATE redemption SET apply_tx_id = ?, status = ? WHERE id = ?', [tx.txId, status, rid]);
    if (rw.stock > 0) await conn.execute('UPDATE reward SET stock = stock - 1 WHERE id = ? AND stock > 0', [rewardId]);
    return { rid, status, balance: tx.balanceAfter };
  });
  evaluateBadges(uid, famId).catch(() => {});
  return ok(res, { id: result.rid, status: result.status, balance: result.balance, duplicated: !!result.duplicated });
}));

// 兑换单列表（孩子仅自己）
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const { status } = req.query || {};
  const famId = req.user.familyId;
  const isChild = req.user.role === 'child';
  let sql = `SELECT r.id, r.user_id, r.reward_id, r.reward_name_snapshot, r.cost, r.status, r.reason,
                    r.created_at, r.completed_at, u.nickname AS child_name
               FROM redemption r JOIN user u ON u.id = r.user_id
              WHERE r.family_id = ?`;
  const params = [famId];
  if (isChild) { sql += ' AND r.user_id = ?'; params.push(req.user.userId); }
  if (status && ['pending', 'approved', 'rejected', 'cancelled', 'completed'].includes(status)) {
    sql += ' AND r.status = ?'; params.push(status);
  }
  sql += ' ORDER BY r.id DESC';
  const [rows] = await pool.execute(sql, params);
  return ok(res, rows);
}));

// 审批通过（pending -> approved；若无需履约则直接 completed）
router.post('/:id/approve', authenticate, requireParent, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [rw] = await pool.execute(
    `SELECT r.id, r.user_id, r.reward_id, r.cost, r.status, w.need_fulfil
       FROM redemption r JOIN reward w ON w.id = r.reward_id
      WHERE r.id = ? AND r.family_id = ? AND r.status = 'pending'`,
    [id, req.user.familyId]
  );
  if (!rw.length) return fail(res, Err.CONFLICT, '兑换单已处理或不存在');
  const newStatus = rw[0].need_fulfil ? 'approved' : 'completed';
  await pool.execute(
    'UPDATE redemption SET status = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ? AND status = "pending"',
    [newStatus, req.user.userId, id]
  );
  return ok(res, { status: newStatus });
}));

// 拒绝（pending -> rejected，退分、库存回补）
router.post('/:id/reject', authenticate, requireParent, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { reason } = req.body || {};
  const result = await withTransaction(async (conn) => {
    const [rd] = await conn.execute(
      'SELECT * FROM redemption WHERE id = ? AND family_id = ? AND status = "pending"', [id, req.user.familyId]);
    if (!rd.length) return { conflict: true };
    const r = rd[0];
    const tx = await postTransaction(conn, {
      familyId: req.user.familyId, userId: r.user_id, delta: r.cost, type: 'refund', bizType: 'redemption',
      bizId: r.id, remark: `拒绝退还 ${r.reward_name_snapshot} +${r.cost}`, operatorId: req.user.userId,
      idempotencyKey: `reject_refund_${id}_${req.user.userId}`,
    });
    await conn.execute(
      'UPDATE redemption SET status = "rejected", refund_tx_id = ?, reason = ?, reviewed_by = ?, reviewed_at = NOW() WHERE id = ?',
      [tx.txId, reason || null, req.user.userId, id]
    );
    if (r.cost > 0) await conn.execute('UPDATE reward SET stock = stock + 1 WHERE id = ? AND stock <> -1', [r.reward_id]);
    return { tx };
  });
  if (result.conflict) return fail(res, Err.CONFLICT, '兑换单已处理或不存在');
  return ok(res, { status: 'rejected', balance: result.tx.balanceAfter });
}));

// 标记已履约（approved -> completed）
router.post('/:id/complete', authenticate, requireParent, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const [r] = await pool.execute(
    'UPDATE redemption SET status = "completed", completed_at = NOW() WHERE id = ? AND family_id = ? AND status = "approved"',
    [id, req.user.familyId]
  );
  if (r.affectedRows === 0) return fail(res, Err.CONFLICT, '兑换单状态不允许完成');
  const [u] = await pool.execute('SELECT user_id FROM redemption WHERE id = ?', [id]);
  if (u.length) evaluateBadges(u[0].user_id, req.user.familyId).catch(() => {});
  return ok(res, { status: 'completed' });
}));

// 取消（pending/approved -> cancelled，退分、库存回补）
router.post('/:id/cancel', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const famId = req.user.familyId;
  const [rd] = await pool.execute(
    'SELECT * FROM redemption WHERE id = ? AND family_id = ? AND status IN ("pending","approved")', [id, famId]);
  if (!rd.length) return fail(res, Err.CONFLICT, '该兑换单不可取消');
  const r = rd[0];
  if (req.user.role === 'child' && (r.user_id !== req.user.userId || r.status !== 'pending'))
    return fail(res, Err.FORBIDDEN, '无权取消');
  const result = await withTransaction(async (conn) => {
    const tx = await postTransaction(conn, {
      familyId: famId, userId: r.user_id, delta: r.cost, type: 'refund', bizType: 'redemption',
      bizId: r.id, remark: `取消退还 ${r.reward_name_snapshot} +${r.cost}`, operatorId: req.user.userId,
      idempotencyKey: `cancel_refund_${id}_${req.user.userId}`,
    });
    await conn.execute(
      'UPDATE redemption SET status = "cancelled", refund_tx_id = ?, reason = ? WHERE id = ?',
      [tx.txId, '用户取消', id]
    );
    await conn.execute('UPDATE reward SET stock = stock + 1 WHERE id = ? AND stock <> -1', [r.reward_id]);
    return { tx };
  });
  return ok(res, { status: 'cancelled', balance: result.tx.balanceAfter });
}));

module.exports = router;
