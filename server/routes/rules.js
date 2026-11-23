// 积分规则模块：列表（含今日已用次数）、增改、软删、模板导入、排序
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { audit } = require('../utils/audit');
const asyncHandler = require('../utils/handler');

// PRD 15.3 默认规则模板（8 加 4 扣）
const TEMPLATE = [
  { name: '按时起床', category: 'life', direction: 'add', score: 5, daily_limit: 1, allow_apply: 0 },
  { name: '自己整理书包', category: 'life', direction: 'add', score: 5, daily_limit: 1, allow_apply: 0 },
  { name: '完成作业', category: 'study', direction: 'add', score: 10, daily_limit: 1, allow_apply: 0 },
  { name: '阅读 20 分钟', category: 'study', direction: 'add', score: 10, daily_limit: 2, allow_apply: 1 },
  { name: '运动 30 分钟', category: 'sport', direction: 'add', score: 10, daily_limit: 1, allow_apply: 1 },
  { name: '主动做家务', category: 'chore', direction: 'add', score: 15, daily_limit: 2, allow_apply: 1 },
  { name: '帮家人做一件事', category: 'moral', direction: 'add', score: 10, daily_limit: 1, allow_apply: 1 },
  { name: '早睡（21:30 前）', category: 'life', direction: 'add', score: 5, daily_limit: 1, allow_apply: 0 },
  { name: '超时看电视/玩平板', category: 'life', direction: 'deduct', score: 10, daily_limit: 0, allow_apply: 0 },
  { name: '未完成作业', category: 'study', direction: 'deduct', score: 15, daily_limit: 0, allow_apply: 0 },
  { name: '乱发脾气/顶嘴', category: 'moral', direction: 'deduct', score: 10, daily_limit: 0, allow_apply: 0 },
  { name: '乱丢东西不收拾', category: 'chore', direction: 'deduct', score: 5, daily_limit: 0, allow_apply: 0 },
];
const ICONS = { study: '📚', life: '🌞', sport: '⚽', moral: '💡', chore: '🧹', other: '⭐' };

// 列表（家长：全部启用；孩子：仅启用的加分规则）
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  let sql = `SELECT id, name, category, direction, score, icon, daily_limit, limit_cycle, allow_apply, sort, enabled
               FROM point_rule WHERE family_id = ? AND deleted_at IS NULL`;
  const params = [famId];
  if (req.user.role === 'child') {
    sql += ' AND enabled = 1 AND direction = "add"';
  } else {
    sql += ' AND enabled = 1';
  }
  sql += ' ORDER BY sort, id';
  const [rules] = await pool.execute(sql, params);

  // 已用次数（按规则的 limit_cycle 取当日或本周，归属时间用 biz_at：申请类按申请提交时间）
  const [counts] = await pool.execute(
    `SELECT rule_id,
            SUM(CASE WHEN DATE(COALESCE(biz_at, created_at)) = CURDATE() THEN 1 ELSE 0 END) AS today,
            SUM(CASE WHEN YEARWEEK(COALESCE(biz_at, created_at), 1) = YEARWEEK(NOW(), 1) THEN 1 ELSE 0 END) AS wk
       FROM point_transaction
      WHERE family_id = ? AND type IN ('grant','apply')
        AND COALESCE(biz_at, created_at) >= DATE_SUB(CURDATE(), INTERVAL 7 DAY)
      GROUP BY rule_id`,
    [famId]
  );
  const countMap = {};
  counts.forEach((r) => { countMap[r.rule_id] = r; });

  // 孩子端：本周期内是否已有待审批申请（同一规则不再重复提交，前端据此置灰）
  const pendingMap = {};
  if (req.user.role === 'child' && rules.length) {
    const dayIds = rules.filter((r) => r.limit_cycle !== 'week').map((r) => r.id);
    const weekIds = rules.filter((r) => r.limit_cycle === 'week').map((r) => r.id);
    const loadPending = async (ids, cond) => {
      if (!ids.length) return;
      const ph = ids.map(() => '?').join(',');
      const [rows] = await pool.execute(
        `SELECT rule_id, COUNT(*) AS c FROM point_apply
          WHERE family_id = ? AND user_id = ? AND status = 'pending'
            AND rule_id IN (${ph}) AND ${cond}
          GROUP BY rule_id`,
        [famId, req.user.userId, ...ids]
      );
      rows.forEach((r) => { pendingMap[r.rule_id] = Number(r.c); });
    };
    await loadPending(dayIds, 'DATE(created_at) = CURDATE()');
    await loadPending(weekIds, 'YEARWEEK(created_at, 1) = YEARWEEK(NOW(), 1)');
  }

  const data = rules.map((r) => ({
    ...r,
    todayUsed: r.limit_cycle === 'week'
      ? (countMap[r.id] ? Number(countMap[r.id].wk) : 0)
      : (countMap[r.id] ? Number(countMap[r.id].today) : 0),
    pendingApply: (pendingMap[r.id] || 0) > 0,
  }));
  return ok(res, data);
}));

// 新增规则
router.post('/', authenticate, requireParent, asyncHandler(async (req, res) => {
  const { name, category, direction, score, icon, daily_limit, limit_cycle, allow_apply, sort } = req.body || {};
  if (!name || String(name).length > 12) return fail(res, Err.BAD, '名称必填且≤12字');
  if (!['study', 'life', 'sport', 'moral', 'chore', 'other'].includes(category))
    return fail(res, Err.BAD, '分类非法');
  if (!['add', 'deduct'].includes(direction)) return fail(res, Err.BAD, '方向非法');
  if (!(Number(score) >= 1 && Number(score) <= 100)) return fail(res, Err.BAD, '分值 1~100');
  const cycle = limit_cycle === 'week' ? 'week' : 'day';
  const [r] = await pool.execute(
    `INSERT INTO point_rule (family_id, name, category, direction, score, icon, daily_limit, limit_cycle, allow_apply, sort, enabled)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`,
    [
      req.user.familyId, name, category, direction, Number(score), icon || ICONS[category] || '⭐',
      Number(daily_limit) || 0, cycle, allow_apply ? 1 : 0, Number(sort) || 0,
    ]
  );
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'rule.create', targetType: 'rule', targetId: r.insertId });
  return ok(res, { id: r.insertId });
}));

// 修改规则
router.patch('/:id', authenticate, requireParent, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { name, category, direction, score, icon, daily_limit, limit_cycle, allow_apply, enabled, sort } = req.body || {};
  const sets = [];
  const vals = [];
  if (name !== undefined) { if (String(name).length > 12) return fail(res, Err.BAD, '名称≤12字'); sets.push('name = ?'); vals.push(name); }
  if (category !== undefined) { if (!['study','life','sport','moral','chore','other'].includes(category)) return fail(res, Err.BAD, '分类非法'); sets.push('category = ?'); vals.push(category); }
  if (direction !== undefined) { if (!['add','deduct'].includes(direction)) return fail(res, Err.BAD, '方向非法'); sets.push('direction = ?'); vals.push(direction); }
  if (score !== undefined) { if (!(Number(score) >= 1 && Number(score) <= 100)) return fail(res, Err.BAD, '分值 1~100'); sets.push('score = ?'); vals.push(Number(score)); }
  if (icon !== undefined) { sets.push('icon = ?'); vals.push(icon); }
  if (daily_limit !== undefined) { sets.push('daily_limit = ?'); vals.push(Number(daily_limit) || 0); }
  if (limit_cycle !== undefined) { if (!['day','week'].includes(limit_cycle)) return fail(res, Err.BAD, '上限周期非法'); sets.push('limit_cycle = ?'); vals.push(limit_cycle); }
  if (allow_apply !== undefined) { sets.push('allow_apply = ?'); vals.push(allow_apply ? 1 : 0); }
  if (enabled !== undefined) { sets.push('enabled = ?'); vals.push(enabled ? 1 : 0); }
  if (sort !== undefined) { sets.push('sort = ?'); vals.push(Number(sort) || 0); }
  if (!sets.length) return fail(res, Err.BAD, '无更新字段');
  vals.push(id, req.user.familyId);
  await pool.execute(`UPDATE point_rule SET ${sets.join(', ')} WHERE id = ? AND family_id = ? AND deleted_at IS NULL`, vals);
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'rule.update', targetType: 'rule', targetId: id });
  return ok(res, null, '已更新');
}));

// 软删除规则（仅主家长）
router.delete('/:id', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'owner') return fail(res, Err.FORBIDDEN, '仅主家长可删除规则');
  const id = Number(req.params.id);
  await pool.execute(
    'UPDATE point_rule SET deleted_at = NOW(), enabled = 0 WHERE id = ? AND family_id = ? AND deleted_at IS NULL',
    [id, req.user.familyId]
  );
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'rule.delete', targetType: 'rule', targetId: id });
  return ok(res, null, '已删除');
}));

// 一键导入默认规则（仅家庭规则为空时）
router.post('/import-template', authenticate, requireParent, asyncHandler(async (req, res) => {
  const [exist] = await pool.execute(
    'SELECT COUNT(*) AS c FROM point_rule WHERE family_id = ? AND deleted_at IS NULL',
    [req.user.familyId]
  );
  if (exist[0].c > 0) return fail(res, Err.CONFLICT, '已有规则，请先删除后再导入');
  const famId = req.user.familyId;
  for (const t of TEMPLATE) {
    await pool.execute(
      `INSERT INTO point_rule (family_id, name, category, direction, score, icon, daily_limit, limit_cycle, allow_apply, sort, enabled)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'day', ?, 0, 1)`,
      [famId, t.name, t.category, t.direction, t.score, ICONS[t.category] || '⭐', t.daily_limit, t.allow_apply ? 1 : 0]
    );
  }
  await audit({ familyId: famId, operatorId: req.user.userId, action: 'rule.import_template', targetId: TEMPLATE.length });
  return ok(res, { count: TEMPLATE.length });
}));

// 批量排序（用 POST：PATCH /:id 会抢走 /sort 路径）
router.post('/sort', authenticate, requireParent, asyncHandler(async (req, res) => {
  const orders = req.body && req.body.orders;
  if (!Array.isArray(orders)) return fail(res, Err.BAD, 'orders 必须为数组');
  for (const o of orders) {
    if (o && Number.isInteger(Number(o.id))) {
      await pool.execute(
        'UPDATE point_rule SET sort = ? WHERE id = ? AND family_id = ? AND deleted_at IS NULL',
        [Number(o.sort) || 0, Number(o.id), req.user.familyId]
      );
    }
  }
  return ok(res, null, '已排序');
}));

module.exports = router;
