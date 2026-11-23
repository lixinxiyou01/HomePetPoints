// 奖励模块：列表（含周限余量）、增改、上下架、软删
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { audit } = require('../utils/audit');
const asyncHandler = require('../utils/handler');

// 列表（家长：全部未删含下架；孩子：仅上架）
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const isChild = req.user.role === 'child';
  let sql = `SELECT id, name, cost, icon, description, stock, weekly_limit, need_fulfil, enabled, sort
               FROM reward WHERE family_id = ? AND deleted_at IS NULL`;
  const params = [famId];
  if (isChild) sql += ' AND enabled = 1';
  sql += ' ORDER BY sort, id';
  const [rows] = await pool.execute(sql, params);

  if (isChild) {
    const [w] = await pool.execute(
      `SELECT reward_id, COUNT(*) AS c FROM redemption
         WHERE family_id = ? AND status IN ('approved','completed')
           AND created_at >= DATE_SUB(CURDATE(), INTERVAL ((DAYOFWEEK(CURDATE()) + 5) % 7) DAY)
         GROUP BY reward_id`,
      [famId]
    );
    const map = {};
    w.forEach((x) => { map[x.reward_id] = x.c; });
    rows.forEach((r) => { r.weeklyUsed = map[r.id] || 0; });
  }
  return ok(res, rows);
}));

// 新增奖励
router.post('/', authenticate, requireParent, asyncHandler(async (req, res) => {
  const { name, cost, icon, description, stock, weekly_limit, need_fulfil, sort } = req.body || {};
  if (!name || String(name).length > 15) return fail(res, Err.BAD, '名称必填且≤15字');
  if (!(Number(cost) >= 0)) return fail(res, Err.BAD, '所需积分须≥0');
  const [r] = await pool.execute(
    `INSERT INTO reward (family_id, name, cost, icon, description, stock, weekly_limit, need_fulfil, enabled, sort)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
    [
      req.user.familyId, name, Number(cost), icon || '🎁', description || null,
      stock === undefined ? -1 : Number(stock), Number(weekly_limit) || 0,
      need_fulfil === undefined ? 1 : (need_fulfil ? 1 : 0), Number(sort) || 0,
    ]
  );
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'reward.create', targetType: 'reward', targetId: r.insertId });
  return ok(res, { id: r.insertId });
}));

// 修改 / 上下架
router.patch('/:id', authenticate, requireParent, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { name, cost, icon, description, stock, weekly_limit, need_fulfil, enabled, sort } = req.body || {};
  const sets = [];
  const vals = [];
  if (name !== undefined) { if (String(name).length > 15) return fail(res, Err.BAD, '名称≤15字'); sets.push('name = ?'); vals.push(name); }
  if (cost !== undefined) { if (!(Number(cost) >= 0)) return fail(res, Err.BAD, '积分须≥0'); sets.push('cost = ?'); vals.push(Number(cost)); }
  if (icon !== undefined) { sets.push('icon = ?'); vals.push(icon); }
  if (description !== undefined) { sets.push('description = ?'); vals.push(description); }
  if (stock !== undefined) { sets.push('stock = ?'); vals.push(Number(stock)); }
  if (weekly_limit !== undefined) { sets.push('weekly_limit = ?'); vals.push(Number(weekly_limit) || 0); }
  if (need_fulfil !== undefined) { sets.push('need_fulfil = ?'); vals.push(need_fulfil ? 1 : 0); }
  if (enabled !== undefined) { sets.push('enabled = ?'); vals.push(enabled ? 1 : 0); }
  if (sort !== undefined) { sets.push('sort = ?'); vals.push(Number(sort) || 0); }
  if (!sets.length) return fail(res, Err.BAD, '无更新字段');
  vals.push(id, req.user.familyId);
  await pool.execute(`UPDATE reward SET ${sets.join(', ')} WHERE id = ? AND family_id = ? AND deleted_at IS NULL`, vals);
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'reward.update', targetType: 'reward', targetId: id });
  return ok(res, null, '已更新');
}));

// 软删除（仅主家长）
router.delete('/:id', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role !== 'owner') return fail(res, Err.FORBIDDEN, '仅主家长可删除奖励');
  const id = Number(req.params.id);
  await pool.execute('UPDATE reward SET deleted_at = NOW(), enabled = 0 WHERE id = ? AND family_id = ? AND deleted_at IS NULL', [id, req.user.familyId]);
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'reward.delete', targetType: 'reward', targetId: id });
  return ok(res, null, '已删除');
}));

module.exports = router;
