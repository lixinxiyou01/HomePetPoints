// 鉴权中间件与角色权限助手
// 采用无状态 Bearer Token（不含 Cookie），天然规避 CSRF；
// 每次请求回查 user 表以校验状态（停用）与家庭归属，保证数据隔离。
const jwt = require('jsonwebtoken');
const config = require('../config');
const pool = require('../db');
const { fail, Err } = require('../utils/response');

function signToken(payload) {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

// 鉴权：校验 Token -> 载入用户 -> 校验状态与归属
async function authenticate(req, res, next) {
  const auth = req.headers['authorization'] || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return fail(res, Err.UNAUTH, '未登录');
  let payload;
  try {
    payload = jwt.verify(m[1], config.jwtSecret);
  } catch (e) {
    return fail(res, Err.UNAUTH, '登录已过期，请重新登录');
  }
  try {
    const [rows] = await pool.execute(
      'SELECT id, family_id, role, status, nickname FROM user WHERE id = ?',
      [payload.uid]
    );
    if (!rows.length) return fail(res, Err.UNAUTH, '账号不存在');
    const u = rows[0];
    if (u.status === 0) return fail(res, Err.FORBIDDEN, '账号已停用，请联系家长');
    if (u.family_id !== payload.fid) return fail(res, Err.FORBIDDEN, '家庭归属异常');
    req.user = { userId: u.id, familyId: u.family_id, role: u.role, nickname: u.nickname };
    next();
  } catch (e) {
    console.error('[auth]', e);
    return fail(res, Err.FAIL, '服务器错误');
  }
}

// 角色助手（须在 authenticate 之后）
function requireParent(req, res, next) {
  if (req.user.role !== 'owner' && req.user.role !== 'guardian')
    return fail(res, Err.FORBIDDEN, '需要家长权限');
  next();
}
function requireOwner(req, res, next) {
  if (req.user.role !== 'owner') return fail(res, Err.FORBIDDEN, '需要主家长权限');
  next();
}
function requireChild(req, res, next) {
  if (req.user.role !== 'child') return fail(res, Err.FORBIDDEN, '需要孩子权限');
  next();
}

module.exports = { signToken, authenticate, requireParent, requireOwner, requireChild };
