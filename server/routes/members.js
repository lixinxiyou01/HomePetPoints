// 成员模块：列表、新增孩子（初始化账户，首只宠物由孩子首次登录自选）、修改、停用
const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { authenticate, requireOwner } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { withTransaction } = require('../services/account');
const { audit } = require('../utils/audit');
const asyncHandler = require('../utils/handler');

// 成员列表（家长看全部，孩子只看自己）
router.get('/', authenticate, asyncHandler(async (req, res) => {
  if (req.user.role === 'child') {
    const [me] = await pool.execute(
      'SELECT id, nickname, avatar_key, grade, role, status FROM user WHERE id = ?',
      [req.user.userId]
    );
    return ok(res, me[0] ? [me[0]] : []);
  }
  const [rows] = await pool.execute(
    'SELECT id, nickname, avatar_key, grade, role, status, created_at FROM user WHERE family_id = ? ORDER BY FIELD(role,"owner","guardian","child"), id',
    [req.user.familyId]
  );
  return ok(res, rows);
}));

// 新增孩子（仅主家长；需监护人同意；初始化账户，首只宠物由孩子首次登录自选）
router.post('/child', authenticate, requireOwner, asyncHandler(async (req, res) => {
  const { nickname, grade, avatarKey, pin, guardianConsent } = req.body || {};
  if (!nickname) return fail(res, Err.BAD, '昵称必填');
  if (!guardianConsent) return fail(res, Err.BAD, '需勾选监护人同意');
  let gradeVal = null;
  if (grade !== undefined && grade !== null && grade !== '') {
    gradeVal = Number(grade);
    if (!Number.isInteger(gradeVal) || gradeVal < 1 || gradeVal > 12)
      return fail(res, Err.BAD, '年级须为 1-12 的整数');
  }
  let pinHash = null;
  if (pin) {
    if (!/^\d{4}$/.test(pin)) return fail(res, Err.BAD, 'PIN 须为 4 位数字');
    pinHash = await bcrypt.hash(pin, 10);
  }
  const famId = req.user.familyId;
  const result = await withTransaction(async (conn) => {
    const [u] = await conn.execute(
      'INSERT INTO user (family_id, role, nickname, avatar_key, grade, pin_hash) VALUES (?, ?, ?, ?, ?, ?)',
      [famId, 'child', nickname, avatarKey || '', gradeVal, pinHash]
    );
    const userId = u.insertId;
    await conn.execute(
      'INSERT INTO account (user_id, balance, total_earn, total_spend, version) VALUES (?, 0, 0, 0, 0)',
      [userId]
    );
    // 首只宠物不随建档创建：孩子首次登录时在十二生肖里免费自选
    // （POST /pets/first-pick，服务端校验该孩子名下没有任何宠物）
    return { userId, petId: null };
  });
  await audit({ familyId: famId, operatorId: req.user.userId, action: 'member.child.create', targetType: 'user', targetId: result.userId });
  return ok(res, { id: result.userId, petId: result.petId });
}));

// 新增共同家长（仅主家长）。新家长用「家庭码 + 昵称 + 密码」在家长登录页进入
router.post('/parent', authenticate, requireOwner, asyncHandler(async (req, res) => {
  const { nickname, password } = req.body || {};
  const nick = String(nickname || '').trim();
  if (!nick) return fail(res, Err.BAD, '昵称必填');
  if (nick.length > 20) return fail(res, Err.BAD, '昵称最多 20 个字');
  if (String(password || '').length < 6) return fail(res, Err.BAD, '密码至少 6 位');
  // 家长登录按「家庭码 + 昵称」定位，同家庭内的家长昵称必须唯一
  const [dup] = await pool.execute(
    'SELECT id FROM user WHERE family_id = ? AND role IN ("owner","guardian") AND nickname = ?',
    [req.user.familyId, nick]
  );
  if (dup.length) return fail(res, Err.BAD, '这个昵称已经有家长在用');
  const hash = await bcrypt.hash(password, 10);
  const [u] = await pool.execute(
    'INSERT INTO user (family_id, role, nickname, password_hash) VALUES (?, "guardian", ?, ?)',
    [req.user.familyId, nick, hash]
  );
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'member.parent.create', targetType: 'user', targetId: u.insertId });
  return ok(res, { id: u.insertId }, '已添加家长');
}));

// 修改成员（主家长/共同家长可改本家庭任意成员；孩子只能改自己）
router.patch('/:id', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (req.user.role === 'child' && req.user.userId !== id)
    return fail(res, Err.FORBIDDEN, '孩子只能修改自己');
  if (req.user.role !== 'owner' && req.user.role !== 'guardian' && req.user.userId !== id)
    return fail(res, Err.FORBIDDEN, '无权限');
  // 只能改本家庭的成员
  const [target] = await pool.execute(
    'SELECT id FROM user WHERE id = ? AND family_id = ?',
    [id, req.user.familyId]
  );
  if (!target.length) return fail(res, Err.NOTFOUND, '成员不存在');

  const { nickname, grade, avatarKey, pin } = req.body || {};
  const sets = [];
  const vals = [];
  if (nickname !== undefined) {
    const nick = String(nickname).trim();
    if (!nick) return fail(res, Err.BAD, '昵称必填');
    if (nick.length > 20) return fail(res, Err.BAD, '昵称最多 20 个字');
    sets.push('nickname = ?'); vals.push(nick);
  }
  if (grade !== undefined) {
    let g = null;
    if (grade !== null && grade !== '') {
      g = Number(grade);
      if (!Number.isInteger(g) || g < 1 || g > 12)
        return fail(res, Err.BAD, '年级须为 1-12 的整数');
    }
    sets.push('grade = ?'); vals.push(g);
  }
  if (avatarKey !== undefined) { sets.push('avatar_key = ?'); vals.push(String(avatarKey)); }
  if (pin !== undefined) {
    if (pin === null || pin === '') {
      sets.push('pin_hash = NULL');               // 清空密码：登录时不再要求
    } else {
      const p = String(pin);
      if (!/^\d{4}$/.test(p)) return fail(res, Err.BAD, '密码须为 4 位数字');
      sets.push('pin_hash = ?'); vals.push(await bcrypt.hash(p, 10));
    }
  }
  if (!sets.length) return fail(res, Err.BAD, '无更新字段');
  vals.push(id, req.user.familyId);
  await pool.execute(`UPDATE user SET ${sets.join(', ')} WHERE id = ? AND family_id = ?`, vals);
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'member.update', targetType: 'user', targetId: id });
  return ok(res, null, '已更新');
}));

// 停用成员（仅主家长，禁止停用自己）
router.post('/:id/disable', authenticate, requireOwner, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.user.userId) return fail(res, Err.BAD, '不能停用自己');
  await pool.execute('UPDATE user SET status = 0 WHERE id = ? AND family_id = ?', [id, req.user.familyId]);
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'member.disable', targetType: 'user', targetId: id });
  return ok(res, null, '已停用');
}));

module.exports = router;
