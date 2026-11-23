// 待办聚合：待审批兑换 + 待确认申请 + 待履约兑换
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const asyncHandler = require('../utils/handler');

router.get('/', authenticate, requireParent, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const [pr] = await pool.execute("SELECT COUNT(*) AS c FROM redemption WHERE family_id = ? AND status = 'pending'", [famId]);
  const [pa] = await pool.execute("SELECT COUNT(*) AS c FROM point_apply WHERE family_id = ? AND status = 'pending'", [famId]);
  const [pf] = await pool.execute("SELECT COUNT(*) AS c FROM redemption WHERE family_id = ? AND status = 'approved'", [famId]);
  const [redeems] = await pool.execute(
    `SELECT r.id, r.reward_name_snapshot AS name, r.cost, r.created_at, u.nickname AS child_name
       FROM redemption r JOIN user u ON u.id = r.user_id
      WHERE r.family_id = ? AND r.status = 'pending' ORDER BY r.id DESC`,
    [famId]
  );
  const [applies] = await pool.execute(
    `SELECT a.id, a.score, a.created_at, u.nickname AS child_name, r.name AS rule_name
       FROM point_apply a JOIN user u ON u.id = a.user_id LEFT JOIN point_rule r ON r.id = a.rule_id
      WHERE a.family_id = ? AND a.status = 'pending' ORDER BY a.id DESC`,
    [famId]
  );
  const [fulfils] = await pool.execute(
    `SELECT r.id, r.reward_name_snapshot AS name, r.cost, u.nickname AS child_name
       FROM redemption r JOIN user u ON u.id = r.user_id
      WHERE r.family_id = ? AND r.status = 'approved' ORDER BY r.id DESC`,
    [famId]
  );
  return ok(res, {
    counts: {
      pendingRedeem: pr[0].c, pendingApply: pa[0].c, pendingFulfil: pf[0].c,
      total: pr[0].c + pa[0].c + pf[0].c,
    },
    pendingRedeems: redeems,
    pendingApplies: applies,
    pendingFulfils: fulfils,
  });
}));

module.exports = router;
