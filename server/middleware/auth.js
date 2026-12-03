// 鉴权中间件与角色权限助手
// 采用无状态 Bearer Token（不含 Cookie），天然规避 CSRF；
// 每次请求回查 user 表以校验状态（停用）与家庭归属，保证数据隔离。
// 平台超管是另一套身份（platform_admin 表），Token 带 scope=admin，两套 Token 互不通用。
const jwt = require('jsonwebtoken');
const config = require('../config');
const pool = require('../db');
const { fail, Err } = require('../utils/response');

function signToken(payload) {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: config.jwtExpiresIn });
}

// 平台超管 Token：多一个 scope 标记，家长/孩子接口一律拒收
function signAdminToken(admin) {
  return jwt.sign({ aid: admin.id, scope: 'admin', name: admin.username }, config.jwtSecret,
    { expiresIn: config.adminJwtExpiresIn });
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
  // 超管 Token 不能访问家长/孩子接口
  if (payload.scope === 'admin') return fail(res, Err.UNAUTH, '平台账号不能用于家庭端');
  try {
    const [rows] = await pool.execute(
      `SELECT u.id, u.family_id, u.role, u.status, u.nickname, f.status AS family_status
         FROM user u JOIN family f ON f.id = u.family_id
        WHERE u.id = ?`,
      [payload.uid]
    );
    if (!rows.length) return fail(res, Err.UNAUTH, '账号不存在');
    const u = rows[0];
    if (u.status === 0) return fail(res, Err.FORBIDDEN, '账号已停用，请联系家长');
    if (u.family_id !== payload.fid) return fail(res, Err.FORBIDDEN, '家庭归属异常');
    // 平台禁用家庭后，已登录的 Token 立即失效（不必等过期）
    if (Number(u.family_status) === 0) return fail(res, Err.FORBIDDEN, '这个家庭已被平台停用，请联系管理员');
    req.user = { userId: u.id, familyId: u.family_id, role: u.role, nickname: u.nickname };
    next();
  } catch (e) {
    console.error('[auth]', e);
    return fail(res, Err.FAIL, '服务器错误');
  }
}

// 平台超管鉴权：只认 scope=admin 的 Token，并回查 platform_admin 状态
async function authenticateAdmin(req, res, next) {
  const auth = req.headers['authorization'] || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m) return fail(res, Err.UNAUTH, '未登录');
  let payload;
  try {
    payload = jwt.verify(m[1], config.jwtSecret);
  } catch (e) {
    return fail(res, Err.UNAUTH, '登录已过期，请重新登录');
  }
  if (payload.scope !== 'admin' || !payload.aid) return fail(res, Err.UNAUTH, '需要平台管理员身份');
  try {
    const [rows] = await pool.execute(
      'SELECT id, username, status FROM platform_admin WHERE id = ?',
      [payload.aid]
    );
    if (!rows.length) return fail(res, Err.UNAUTH, '账号不存在');
    if (rows[0].status === 0) return fail(res, Err.FORBIDDEN, '该管理员账号已被停用');
    req.admin = { id: rows[0].id, username: rows[0].username };
    next();
  } catch (e) {
    console.error('[auth:admin]', e);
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

module.exports = {
  signToken, signAdminToken, authenticate, authenticateAdmin,
  requireParent, requireOwner, requireChild,
};
