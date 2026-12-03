// 认证模块：注册（建家庭）、家长登录、孩子登录、退出、孩子头像查询
const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const pool = require('../db');
const { signToken, authenticate } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { genInviteCode, normalizeInviteCode } = require('../utils/id');
const { withTransaction } = require('../services/account');
const { audit } = require('../utils/audit');
const asyncHandler = require('../utils/handler');

// 生成一个保证唯一的邀请码
async function uniqueInviteCode() {
  for (let i = 0; i < 20; i++) {
    const invite = genInviteCode();
    const [d] = await pool.execute('SELECT id FROM family WHERE invite_code = ?', [invite]);
    if (!d.length) return invite;
  }
  // 连撞 20 次说明码池异常（或有人疯狂注册），宁可报错也别插进一个重复码
  throw new Error('生成家庭码失败，请稍后重试');
}

// 注册家长并自动创建家庭，当前用户成为主家长（owner）
// inviteCode 可选：填了就用家长自定义的家庭码，留空则自动生成 6 位
router.post('/register', asyncHandler(async (req, res) => {
  const { nickname, password, familyName } = req.body || {};
  if (!nickname || !password || !familyName)
    return fail(res, Err.BAD, '昵称、密码、家庭名称必填');
  if (String(password).length < 6) return fail(res, Err.BAD, '密码至少 6 位');

  const rawCode = req.body && req.body.inviteCode;
  const wantCustom = rawCode !== undefined && rawCode !== null && String(rawCode).trim() !== '';
  let invite;
  if (wantCustom) {
    const r = normalizeInviteCode(rawCode);
    if (r.error) return fail(res, Err.BAD, r.error);
    invite = r.code;
    // 先查一次给出友好提示；并发下仍可能撞，事务里的唯一键会兜住
    const [dup] = await pool.execute('SELECT id FROM family WHERE invite_code = ?', [invite]);
    if (dup.length) return fail(res, Err.CONFLICT, `家庭码 ${invite} 已被占用，换一个吧`);
  } else {
    invite = await uniqueInviteCode();
  }

  const passwordHash = await bcrypt.hash(password, 10);

  let result;
  try {
    result = await withTransaction(async (conn) => {
      const [f] = await conn.execute(
        'INSERT INTO family (name, invite_code, owner_user_id) VALUES (?, ?, 0)',
        [familyName, invite]
      );
      const familyId = f.insertId;
      const [u] = await conn.execute(
        'INSERT INTO user (family_id, role, nickname, password_hash) VALUES (?, ?, ?, ?)',
        [familyId, 'owner', nickname, passwordHash]
      );
      await conn.execute('UPDATE family SET owner_user_id = ? WHERE id = ?', [u.insertId, familyId]);
      return { familyId, userId: u.insertId };
    });
  } catch (e) {
    if (e && (e.code === 'ER_DUP_ENTRY' || e.errno === 1062))
      return fail(res, Err.CONFLICT, `家庭码 ${invite} 已被占用，换一个吧`);
    throw e;
  }

  await audit({ familyId: result.familyId, operatorId: result.userId, action: 'family.create', targetType: 'family', targetId: result.familyId });
  const token = signToken({ uid: result.userId, fid: result.familyId, role: 'owner' });
  return ok(res, {
    token,
    user: { id: result.userId, nickname, role: 'owner' },
    family: { id: result.familyId, name: familyName, inviteCode: invite },
  });
}));

// 家长登录（家庭码 + 昵称 + 密码）
router.post('/login', asyncHandler(async (req, res) => {
  const { inviteCode, nickname, password } = req.body || {};
  if (!inviteCode || !nickname || !password)
    return fail(res, Err.BAD, '家庭码、昵称、密码必填');
  const [fam] = await pool.execute(
    'SELECT id, name, invite_code, allow_child_redeem, status FROM family WHERE invite_code = ?',
    [inviteCode]
  );
  if (!fam.length) return fail(res, Err.NOTFOUND, '家庭码不存在');
  if (Number(fam[0].status) === 0) return fail(res, Err.FORBIDDEN, '这个家庭已被平台停用，请联系管理员');
  const [users] = await pool.execute(
    'SELECT * FROM user WHERE family_id = ? AND nickname = ? AND role IN ("owner","guardian")',
    [fam[0].id, nickname]
  );
  if (!users.length) return fail(res, Err.NOTFOUND, '用户不存在');
  const u = users[0];
  if (u.status === 0) return fail(res, Err.FORBIDDEN, '账号已停用，请联系主家长');
  const okPw = await bcrypt.compare(password, u.password_hash);
  if (!okPw) return fail(res, Err.BAD, '密码错误');
  const token = signToken({ uid: u.id, fid: u.family_id, role: u.role });
  return ok(res, {
    token,
    user: { id: u.id, nickname: u.nickname, role: u.role },
    family: {
      id: fam[0].id,
      name: fam[0].name,
      invite_code: fam[0].invite_code,
      allow_child_redeem: !!fam[0].allow_child_redeem,
    },
  });
}));

// 孩子端：按家庭码查询孩子列表（登录页直接选人，不再让家长/孩子从通用头像里猜）
// has_pin 用于前端决定是否展示 PIN 输入框——没设 PIN 的孩子一路直达，不必每次都被拦一道
router.get('/child-profiles', asyncHandler(async (req, res) => {
  const { inviteCode } = req.query || {};
  if (!inviteCode) return fail(res, Err.BAD, '家庭码必填');
  const [fam] = await pool.execute('SELECT id, status FROM family WHERE invite_code = ?', [inviteCode]);
  if (!fam.length) return fail(res, Err.NOTFOUND, '家庭码不存在');
  if (Number(fam[0].status) === 0) return fail(res, Err.FORBIDDEN, '这个家庭已被平台停用，请联系管理员');
  const [rows] = await pool.execute(
    `SELECT id, nickname, avatar_key, grade, (pin_hash IS NOT NULL) AS has_pin
       FROM user WHERE family_id = ? AND role = "child" AND status = 1 ORDER BY id`,
    [fam[0].id]
  );
  // has_pin 在 mysql2 里是 0/1，统一成布尔，避免前端 0 被当 falsy 之外的类型差异坑到
  return ok(res, rows.map(r => ({ ...r, has_pin: !!Number(r.has_pin) })));
}));

// 孩子登录：家庭码 + 孩子（childId 优先，avatarKey 兼容旧调用）+ 可选 PIN
// 只传家庭码、且该家庭仅一个孩子时直接放行——「不用每次都选头像」的核心
router.post('/child-login', asyncHandler(async (req, res) => {
  const { inviteCode, childId, avatarKey, pin } = req.body || {};
  if (!inviteCode) return fail(res, Err.BAD, '家庭码必填');
  const [fam] = await pool.execute(
    'SELECT id, name, invite_code, status FROM family WHERE invite_code = ?',
    [inviteCode]
  );
  if (!fam.length) return fail(res, Err.NOTFOUND, '家庭码不存在');
  if (Number(fam[0].status) === 0) return fail(res, Err.FORBIDDEN, '这个家庭已被平台停用，请联系管理员');

  let u = null;
  if (childId) {
    const [rows] = await pool.execute(
      'SELECT * FROM user WHERE id = ? AND family_id = ? AND role = "child" AND status = 1',
      [childId, fam[0].id]
    );
    if (!rows.length) return fail(res, Err.NOTFOUND, '未找到该孩子');
    u = rows[0];
  } else if (avatarKey) {
    const [rows] = await pool.execute(
      'SELECT * FROM user WHERE family_id = ? AND avatar_key = ? AND role = "child" AND status = 1 ORDER BY id',
      [fam[0].id, avatarKey]
    );
    // 多个孩子撞了同一头像时，靠 PIN 区分：先挑 PIN 能对上的那个
    if (!rows.length) return fail(res, Err.NOTFOUND, '未找到该头像对应的孩子');
    u = rows.find(r => r.pin_hash && pin && bcrypt.compareSync(pin, r.pin_hash)) || rows[0];
  } else {
    const [rows] = await pool.execute(
      'SELECT * FROM user WHERE family_id = ? AND role = "child" AND status = 1 ORDER BY id',
      [fam[0].id]
    );
    if (!rows.length) return fail(res, Err.NOTFOUND, '该家庭还没有孩子，请家长先添加');
    if (rows.length > 1) return fail(res, Err.BAD, '这个家庭有多个孩子，请选择是谁');
    u = rows[0];
  }

  if (u.pin_hash) {
    if (!pin) return fail(res, Err.BAD, '需要密码');
    const okPin = await bcrypt.compare(pin, u.pin_hash);
    if (!okPin) return fail(res, Err.BAD, '密码错误');
  }
  const token = signToken({ uid: u.id, fid: u.family_id, role: 'child' });
  return ok(res, {
    token,
    user: { id: u.id, nickname: u.nickname, role: 'child', grade: u.grade, avatar_key: u.avatar_key },
    family: { id: fam[0].id, name: fam[0].name, invite_code: fam[0].invite_code },
  });
}));

// 退出（无状态 Token：服务端只记审计，凭证以客户端清除为准）
router.post('/logout', authenticate, asyncHandler(async (req, res) => {
  await audit({ familyId: req.user.familyId, operatorId: req.user.userId, action: 'user.logout', targetType: 'user', targetId: req.user.userId });
  return ok(res, null, '已退出');
}));

module.exports = router;
