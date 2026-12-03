// 平台管理端：超级管理员登录、家庭监管、重置主家长密码
//
// 身份体系与家长端完全独立：
//   · 账号存 platform_admin，不属于任何家庭
//   · Token 带 scope=admin，家庭端 authenticate 会拒收；这里只认 scope=admin
//   · 所有写操作写 platform_log（不混进家庭的 audit_log）
const express = require('express');
const router = express.Router();
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const pool = require('../db');
const { signAdminToken, authenticateAdmin } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const asyncHandler = require('../utils/handler');

// ---------------- 登录失败限流（内存即可，重启后重置） ----------------
const LOGIN_MAX_FAILS = 5;
const LOGIN_LOCK_MS = 5 * 60 * 1000;
const loginFails = new Map(); // username -> { count, until }

function lockedUntil(name) {
  const rec = loginFails.get(name);
  if (!rec) return 0;
  if (rec.until && rec.until > Date.now()) return rec.until;
  if (rec.until && rec.until <= Date.now()) loginFails.delete(name);
  return 0;
}
function noteFail(name) {
  const rec = loginFails.get(name) || { count: 0, until: 0 };
  rec.count += 1;
  if (rec.count >= LOGIN_MAX_FAILS) { rec.until = Date.now() + LOGIN_LOCK_MS; rec.count = 0; }
  loginFails.set(name, rec);
}
function clearFail(name) { loginFails.delete(name); }

function clientIp(req) {
  const xf = req.headers['x-forwarded-for'];
  if (xf) return String(xf).split(',')[0].trim().slice(0, 45);
  return String(req.ip || '').replace(/^::ffff:/, '').slice(0, 45) || null;
}

// 超管操作留痕（失败不影响主流程）
async function plog(req, action, { familyId = null, userId = null, detail = null } = {}) {
  try {
    await pool.execute(
      `INSERT INTO platform_log (admin_id, admin_name, action, target_family_id, target_user_id, detail_json, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [req.admin.id, req.admin.username, action, familyId, userId,
        detail ? JSON.stringify(detail) : null, clientIp(req)]
    );
  } catch (e) {
    console.error('[platform-log]', e.message);
  }
}

// 随机密码：10 位，至少各含一个大写/小写/数字，排除易混字符
function genPassword(len = 10) {
  const UP = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  const LOW = 'abcdefghijkmnpqrstuvwxyz';
  const NUM = '23456789';
  const ALL = UP + LOW + NUM;
  const pick = (s) => s[crypto.randomInt(s.length)];
  const out = [pick(UP), pick(LOW), pick(NUM)];
  while (out.length < len) out.push(pick(ALL));
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out.join('');
}

// 密码规则：至少 8 位，且同时含字母和数字
function validPassword(pwd) {
  if (typeof pwd !== 'string' || pwd.length < 8) return '密码至少 8 位';
  if (!/[A-Za-z]/.test(pwd) || !/[0-9]/.test(pwd)) return '密码需同时包含字母和数字';
  if (pwd.length > 64) return '密码过长';
  return null;
}

const publicAdmin = (a) => ({ id: a.id, username: a.username, lastLoginAt: a.last_login_at || null });

// -------------------------------------------------------------
// 登录 / 当前身份 / 改密
// -------------------------------------------------------------
router.post('/login', asyncHandler(async (req, res) => {
  const username = String((req.body && req.body.username) || '').trim();
  const password = String((req.body && req.body.password) || '');
  if (!username || !password) return fail(res, Err.BAD, '请输入用户名和密码');

  const lock = lockedUntil(username);
  if (lock) {
    const mins = Math.ceil((lock - Date.now()) / 60000);
    return fail(res, Err.FORBIDDEN, `密码错误次数过多，请 ${mins} 分钟后再试`);
  }

  const [rows] = await pool.execute(
    'SELECT id, username, password_hash, status, last_login_at FROM platform_admin WHERE username = ?',
    [username]
  );
  // 用户不存在与密码错误给同一句提示，避免探测账号
  if (!rows.length) { noteFail(username); return fail(res, Err.BAD, '用户名或密码错误'); }
  const a = rows[0];
  if (a.status === 0) return fail(res, Err.FORBIDDEN, '该管理员账号已被停用');

  const okPw = await bcrypt.compare(password, a.password_hash);
  if (!okPw) { noteFail(username); return fail(res, Err.BAD, '用户名或密码错误'); }
  clearFail(username);

  await pool.execute('UPDATE platform_admin SET last_login_at = NOW() WHERE id = ?', [a.id]);
  const token = signAdminToken(a);
  return ok(res, { token, admin: publicAdmin(a) });
}));

router.get('/me', authenticateAdmin, asyncHandler(async (req, res) => {
  const [rows] = await pool.execute(
    'SELECT id, username, last_login_at FROM platform_admin WHERE id = ?',
    [req.admin.id]
  );
  return ok(res, rows.length ? publicAdmin(rows[0]) : null);
}));

router.post('/change-password', authenticateAdmin, asyncHandler(async (req, res) => {
  const oldPwd = String((req.body && req.body.oldPassword) || '');
  const newPwd = String((req.body && req.body.newPassword) || '');
  if (!oldPwd || !newPwd) return fail(res, Err.BAD, '请填写原密码和新密码');
  const bad = validPassword(newPwd);
  if (bad) return fail(res, Err.BAD, bad);

  const [rows] = await pool.execute('SELECT password_hash FROM platform_admin WHERE id = ?', [req.admin.id]);
  if (!rows.length) return fail(res, Err.NOTFOUND, '账号不存在');
  const okOld = await bcrypt.compare(oldPwd, rows[0].password_hash);
  if (!okOld) return fail(res, Err.BAD, '原密码不正确');
  if (oldPwd === newPwd) return fail(res, Err.BAD, '新密码不能与原密码相同');

  await pool.execute('UPDATE platform_admin SET password_hash = ? WHERE id = ?',
    [await bcrypt.hash(newPwd, 10), req.admin.id]);
  await plog(req, 'admin.change_password');
  return ok(res, { changed: true });
}));

// -------------------------------------------------------------
// 概览
// -------------------------------------------------------------
router.get('/stats', authenticateAdmin, asyncHandler(async (req, res) => {
  const [rows] = await pool.execute(`
    SELECT
      (SELECT COUNT(*) FROM family)                                             AS families,
      (SELECT COUNT(*) FROM family WHERE status = 1)                            AS familiesActive,
      (SELECT COUNT(*) FROM family WHERE status = 0)                            AS familiesDisabled,
      (SELECT COUNT(*) FROM user WHERE role IN ('owner','guardian'))            AS parents,
      (SELECT COUNT(*) FROM user WHERE role = 'child')                          AS children,
      (SELECT COUNT(*) FROM user_pet)                                           AS pets,
      (SELECT COUNT(*) FROM family WHERE DATE(created_at) = CURDATE())          AS newFamiliesToday,
      (SELECT COUNT(*) FROM user WHERE role = 'child' AND DATE(created_at) = CURDATE()) AS newChildrenToday,
      (SELECT COUNT(*) FROM user WHERE role = 'child' AND status = 0)           AS childrenDisabled
  `);
  return ok(res, rows[0]);
}));

// -------------------------------------------------------------
// 家庭列表（搜索 + 状态筛选 + 分页）
// -------------------------------------------------------------
router.get('/families', authenticateAdmin, asyncHandler(async (req, res) => {
  const q = String((req.query && req.query.q) || '').trim();
  const statusRaw = req.query && req.query.status;
  const page = Math.max(1, Number(req.query.page) || 1);
  const size = Math.min(100, Math.max(5, Number(req.query.size) || 20));
  const offset = (page - 1) * size;

  const where = [];
  const params = [];
  if (q) {
    where.push('(f.name LIKE ? OR f.invite_code LIKE ? OR o.nickname LIKE ?)');
    const like = `%${q}%`;
    params.push(like, like, like);
  }
  if (statusRaw === '0' || statusRaw === '1') {
    where.push('f.status = ?');
    params.push(Number(statusRaw));
  }
  const whereSql = where.length ? ' WHERE ' + where.join(' AND ') : '';

  const [cnt] = await pool.execute(
    `SELECT COUNT(*) AS n FROM family f LEFT JOIN user o ON o.id = f.owner_user_id${whereSql}`,
    params
  );

  // LIMIT/OFFSET 走数字拼接（mysql2 的预处理对 LIMIT 占位符不友好）
  const [rows] = await pool.execute(
    `SELECT f.id, f.name, f.invite_code, f.status, f.created_at,
            o.id AS owner_id, o.nickname AS owner_nickname, o.status AS owner_status,
            (SELECT COUNT(*) FROM user x WHERE x.family_id = f.id AND x.role IN ('owner','guardian')) AS parent_count,
            (SELECT COUNT(*) FROM user x WHERE x.family_id = f.id AND x.role = 'child') AS child_count,
            (SELECT COUNT(*) FROM user_pet p WHERE p.family_id = f.id) AS pet_count,
            (SELECT COALESCE(SUM(acc.balance), 0) FROM account acc
               JOIN user x ON x.id = acc.user_id WHERE x.family_id = f.id) AS points_total,
            (SELECT MAX(pt.created_at) FROM point_transaction pt WHERE pt.family_id = f.id) AS last_active_at
       FROM family f
       LEFT JOIN user o ON o.id = f.owner_user_id${whereSql}
      ORDER BY f.created_at DESC, f.id DESC
      LIMIT ${size} OFFSET ${offset}`,
    params
  );

  return ok(res, { total: Number(cnt[0].n), page, size, items: rows });
}));

// -------------------------------------------------------------
// 家庭详情：基本信息 + 成员 + 宠物 + 最近流水
// -------------------------------------------------------------
router.get('/families/:id', authenticateAdmin, asyncHandler(async (req, res) => {
  const fid = Number(req.params.id);
  if (!Number.isInteger(fid) || fid <= 0) return fail(res, Err.BAD, '家庭 id 不合法');

  const [famRows] = await pool.execute(
    `SELECT f.*, o.nickname AS owner_nickname
       FROM family f LEFT JOIN user o ON o.id = f.owner_user_id
      WHERE f.id = ?`, [fid]
  );
  if (!famRows.length) return fail(res, Err.NOTFOUND, '家庭不存在');
  const fam = famRows[0];

  const [members] = await pool.execute(
    `SELECT u.id, u.role, u.nickname, u.grade, u.status, u.created_at,
            (u.password_hash IS NOT NULL) AS has_password,
            (u.pin_hash IS NOT NULL) AS has_pin,
            COALESCE(acc.balance, 0) AS balance,
            (SELECT COUNT(*) FROM user_pet p WHERE p.user_id = u.id) AS pet_count
       FROM user u LEFT JOIN account acc ON acc.user_id = u.id
      WHERE u.family_id = ?
      ORDER BY FIELD(u.role, 'owner', 'guardian', 'child'), u.id`, [fid]
  );

  const [pets] = await pool.execute(
    `SELECT p.id, p.user_id, u.nickname AS child_nickname, t.code, t.name AS template_name,
            p.pet_name, p.level, p.exp, p.satiety, p.mood, p.clean, p.adopted_at
       FROM user_pet p
       JOIN pet_template t ON t.id = p.pet_template_id
       JOIN user u ON u.id = p.user_id
      WHERE p.family_id = ?
      ORDER BY p.adopted_at DESC LIMIT 50`, [fid]
  );

  const [txs] = await pool.execute(
    `SELECT id, user_id, delta, balance_after, type, remark, rule_name_snapshot, biz_at, created_at
       FROM point_transaction WHERE family_id = ?
      ORDER BY id DESC LIMIT 10`, [fid]
  );

  const [logs] = await pool.execute(
    `SELECT id, admin_name, action, detail_json, created_at
       FROM platform_log WHERE target_family_id = ?
      ORDER BY id DESC LIMIT 20`, [fid]
  );

  return ok(res, { family: fam, members, pets, transactions: txs, platformLogs: logs });
}));

// -------------------------------------------------------------
// 禁用 / 启用家庭
// -------------------------------------------------------------
router.patch('/families/:id', authenticateAdmin, asyncHandler(async (req, res) => {
  const fid = Number(req.params.id);
  if (!Number.isInteger(fid) || fid <= 0) return fail(res, Err.BAD, '家庭 id 不合法');
  const statusRaw = req.body && req.body.status;
  if (statusRaw !== 0 && statusRaw !== 1) return fail(res, Err.BAD, 'status 只能是 0（禁用）或 1（启用）');
  const status = Number(statusRaw);

  const [rows] = await pool.execute('SELECT id, name, invite_code, status FROM family WHERE id = ?', [fid]);
  if (!rows.length) return fail(res, Err.NOTFOUND, '家庭不存在');
  const before = rows[0];
  if (Number(before.status) === status) return ok(res, { id: fid, status, changed: false });

  await pool.execute('UPDATE family SET status = ? WHERE id = ?', [status, fid]);
  await plog(req, status === 0 ? 'family.disable' : 'family.enable', {
    familyId: fid, detail: { from: Number(before.status), to: status, name: before.name },
  });
  return ok(res, { id: fid, status, changed: true });
}));

// -------------------------------------------------------------
// 重置主家长密码（不传 password 则生成随机密码，明文只在这次返回）
// -------------------------------------------------------------
router.post('/families/:id/reset-owner-password', authenticateAdmin, asyncHandler(async (req, res) => {
  const fid = Number(req.params.id);
  if (!Number.isInteger(fid) || fid <= 0) return fail(res, Err.BAD, '家庭 id 不合法');

  const [owners] = await pool.execute(
    'SELECT id, nickname FROM user WHERE family_id = ? AND role = "owner" ORDER BY id LIMIT 1',
    [fid]
  );
  if (!owners.length) return fail(res, Err.NOTFOUND, '这个家庭没有主家长账号');
  const owner = owners[0];

  const custom = req.body && req.body.password !== undefined && String(req.body.password).trim() !== '';
  let pwd;
  if (custom) {
    pwd = String(req.body.password);
    const bad = validPassword(pwd);
    if (bad) return fail(res, Err.BAD, bad);
  } else {
    pwd = genPassword(10);
  }

  await pool.execute('UPDATE user SET password_hash = ? WHERE id = ?', [await bcrypt.hash(pwd, 10), owner.id]);
  await plog(req, 'family.reset_owner_password', {
    familyId: fid, userId: owner.id, detail: { owner: owner.nickname, custom: !!custom },
  });
  return ok(res, {
    ownerId: owner.id,
    ownerNickname: owner.nickname,
    password: pwd,          // 仅本次返回，平台不保存明文
    generated: !custom,
  });
}));

// -------------------------------------------------------------
// 平台操作日志
// -------------------------------------------------------------
router.get('/logs', authenticateAdmin, asyncHandler(async (req, res) => {
  const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
  const [rows] = await pool.execute(
    `SELECT l.id, l.admin_name, l.action, l.target_family_id, l.target_user_id,
            l.detail_json, l.ip, l.created_at, f.name AS family_name
       FROM platform_log l LEFT JOIN family f ON f.id = l.target_family_id
      ORDER BY l.id DESC LIMIT ${limit}`
  );
  return ok(res, rows);
}));

module.exports = router;
