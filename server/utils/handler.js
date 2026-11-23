// 异步路由错误处理包装：捕获 service 抛出的 { code, msg }
function asyncHandler(fn) {
  return (req, res) => {
    Promise.resolve(fn(req, res)).catch((e) => {
      console.error('[route error]', e && e.message ? e.message : e);
      const code = e && e.code ? e.code : 500;
      const msg = e && e.msg ? e.msg : '服务器错误';
      if (!res.headersSent) res.json({ code, msg, data: null });
    });
  };
}

module.exports = asyncHandler;
