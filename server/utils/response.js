// 统一响应格式：{ code, msg, data }，code=0 成功
function ok(res, data = null, msg = 'ok') {
  return res.json({ code: 0, msg, data });
}

// 业务错误码（HTTP 仍用 200，前端按 code 判断；必要处用 HTTP 状态）
const Err = {
  BAD: 400,        // 参数错误
  UNAUTH: 401,     // 未登录
  FORBIDDEN: 403,  // 无权限 / 跨家庭
  NOTFOUND: 404,   // 资源不存在
  CONFLICT: 409,   // 状态冲突（如已处理）
  FAIL: 500,       // 服务器错误
};

function fail(res, code = Err.FAIL, msg = 'error', data = null) {
  return res.json({ code, msg, data });
}

module.exports = { ok, fail, Err };
