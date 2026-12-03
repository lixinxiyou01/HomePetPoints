// 异步路由错误处理包装：捕获 service 抛出的 { code, msg }
// 注意：MySQL 错误的 code 是字符串（ER_BAD_FIELD_ERROR 等），不能直接当业务码回传；
// 只认数字（Err.BAD / FORBIDDEN / ...），其余一律 500，避免把数据库细节暴露给客户端。
function asyncHandler(fn) {
  return (req, res) => {
    Promise.resolve(fn(req, res)).catch((e) => {
      console.error('[route error]', e && e.message ? e.message : e);
      const code = e && typeof e.code === 'number' ? e.code : 500;
      const msg = e && e.msg ? e.msg : '服务器错误';
      if (!res.headersSent) res.json({ code, msg, data: null });
    });
  };
}

module.exports = asyncHandler;
