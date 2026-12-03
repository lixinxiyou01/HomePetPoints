// 家庭模块：创建、信息查询、设置修改、邀请加入
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { signToken, authenticate, requireOwner } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { genInviteCode, normalizeInviteCode } = require('../utils/id');
const { withTransaction } = require('../services/account');
const { audit } = require('../utils/audit');
const asyncHandler = require('../utils/handler');

async function uniqueInviteCode() {
  for (let i = 0; i < 20; i++) {
    const invite = genInviteCode();
    const [d] = await pool.execute('SELECT id FROM family WHERE invite_code = ?', [invite]);
    if (!d.length) return invite;
  }
  throw new Error('生成家庭码失败，请稍后重试');
}

// 创建家庭（已登录 owner 可用；V1.0 单家庭优化，会切换到新家庭）
// inviteCode 可选：自定义家庭码，留空自动生成
router.post('/', authenticate, requireOwner, asyncHandler(async (req, res) => {
  const { name } = req.body || {};
  if (!name) return fail(res, Err.BAD, '家庭名称必填');
  const userId = req.user.userId;

  const rawCode = req.body && req.body.inviteCode;
  const wantCustom = rawCode !== undefined && rawCode !== null && String(rawCode).trim() !== '';
  let invite;
  if (wantCustom) {
    const r = normalizeInviteCode(rawCode);
    if (r.error) return fail(res, Err.BAD, r.error);
    invite = r.code;
    const [dup] = await pool.execute('SELECT id FROM family WHERE invite_code = ?', [invite]);
    if (dup.length) return fail(res, Err.CONFLICT, `家庭码 ${invite} 已被占用，换一个吧`);
  } else {
    invite = await uniqueInviteCode();
  }

  let result;
  try {
    result = await withTransaction(async (conn) => {
      const [f] = await conn.execute(
        'INSERT INTO family (name, invite_code, owner_user_id) VALUES (?, ?, 0)',
        [name, invite]
      );
      const familyId = f.insertId;
      await conn.execute('UPDATE user SET family_id = ? WHERE id = ?', [familyId, userId]);
      await conn.execute('UPDATE family SET owner_user_id = ? WHERE id = ?', [userId, familyId]);
      return { familyId };
    });
  } catch (e) {
    if (e && (e.code === 'ER_DUP_ENTRY' || e.errno === 1062))
      return fail(res, Err.CONFLICT, `家庭码 ${invite} 已被占用，换一个吧`);
    throw e;
  }
  await audit({ familyId: result.familyId, operatorId: userId, action: 'family.create', targetType: 'family', targetId: result.familyId });
  const token = signToken({ uid: userId, fid: result.familyId, role: 'owner' });
  return ok(res, { token, family: { id: result.familyId, name, inviteCode: invite } });
}));

// 家庭信息与设置
router.get('/current', authenticate, asyncHandler(async (req, res) => {
  const [fam] = await pool.execute(
    `SELECT id, name, invite_code, owner_user_id, timezone, allow_child_redeem,
            auto_approve_cost, pet_decay_enabled, vacation_mode
       FROM family WHERE id = ?`,
    [req.user.familyId]
  );
  if (!fam.length) return fail(res, Err.NOTFOUND, '家庭不存在');
  return ok(res, fam[0]);
}));

// vacation_mode：1 = 法定节假日与周末不衰减（调休补班日仍衰减，按国务院放假安排自动判定），0 = 全年照常衰减
// 修改家庭设置（仅主家长）
router.patch('/current', authenticate, requireOwner, asyncHandler(async (req, res) => {
  const { name, allow_child_redeem, auto_approve_cost, pet_decay_enabled, vacation_mode } = req.body || {};
  const sets = [];
  const vals = [];
  // 家庭名称：支持 emoji（utf8mb4），按码点计最多 30，去除首尾空白
  if (name !== undefined) {
    const n = String(name).trim();
    if (!n) return fail(res, Err.BAD, '家庭名称不能为空');
    if ([...n].length > 30) return fail(res, Err.BAD, '家庭名称最多 30 个字符');
    sets.push('name = ?'); vals.push(n);
  }
  if (allow_child_redeem !== undefined) { sets.push('allow_child_redeem = ?'); vals.push(allow_child_redeem ? 1 : 0); }
  if (auto_approve_cost !== undefined) { sets.push('auto_approve_cost = ?'); vals.push(Number(auto_approve_cost) || 0); }
  if (pet_decay_enabled !== undefined) { sets.push('pet_decay_enabled = ?'); vals.push(pet_decay_enabled ? 1 : 0); }
  if (vacation_mode !== undefined) { sets.push('vacation_mode = ?'); vals.push(vacation_mode ? 1 : 0); }
  if (!sets.length) return fail(res, Err.BAD, '无更新字段');
  vals.push(req.user.familyId);
  await pool.execute(`UPDATE family SET ${sets.join(', ')} WHERE id = ?`, vals);
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'family.update' });
  return ok(res, null, '已更新');
}));

// 邀请码加入（成为共同家长 guardian）
router.post('/join', authenticate, asyncHandler(async (req, res) => {
  const { inviteCode } = req.body || {};
  if (!inviteCode) return fail(res, Err.BAD, '邀请码必填');
  const [fam] = await pool.execute('SELECT id, owner_user_id FROM family WHERE invite_code = ?', [inviteCode]);
  if (!fam.length) return fail(res, Err.NOTFOUND, '邀请码不存在');
  if (fam[0].owner_user_id === req.user.userId) return fail(res, Err.BAD, '不能加入自己的家庭');
  await pool.execute('UPDATE user SET family_id = ?, role = "guardian" WHERE id = ?', [fam[0].id, req.user.userId]);
  const token = signToken({ uid: req.user.userId, fid: fam[0].id, role: 'guardian' });
  await audit({ familyId: fam[0].id, operatorId: req.user.userId, action: 'family.join' });
  return ok(res, { token, family: { id: fam[0].id } });
}));

module.exports = router;
