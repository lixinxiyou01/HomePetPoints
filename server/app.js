// HomePetPoints 后端入口
const express = require('express');
const path = require('path');
const config = require('./config');
const { ok, fail, Err } = require('./utils/response');
const { reconcile } = require('./services/account');

const authRoutes = require('./routes/auth');
const familyRoutes = require('./routes/families');
const memberRoutes = require('./routes/members');
const ruleRoutes = require('./routes/rules');
const pointRoutes = require('./routes/points');
const applyRoutes = require('./routes/applies');
const rewardRoutes = require('./routes/rewards');
const redeemRoutes = require('./routes/redemptions');
const petRoutes = require('./routes/pets');
const itemRoutes = require('./routes/items');
const statsRoutes = require('./routes/stats');
const todoRoutes = require('./routes/todos');
const badgeRoutes = require('./routes/badges');
const quizRoutes = require('./routes/quiz');
const funRoutes = require('./routes/fun');
const platformRoutes = require('./routes/platform');

const app = express();
app.use(express.json({ limit: '1mb' }));
// 前端为原生脚本、无构建哈希：HTML 不缓存，JS/CSS 每次协商（ETag 命中 304，内容变更立即 200）
app.use(express.static(path.join(__dirname, '..', 'public'), {
  etag: true,
  lastModified: true,
  setHeaders(res, filePath) {
    // 答题语音文件名是内容哈希（sha1(语种|文本)），永不变化 → 长缓存，重播零往返、首播不等待
    if (/[\\/]audio[\\/]/i.test(filePath)) {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
      return;
    }
    res.setHeader('Cache-Control', /\.html?$/i.test(filePath) ? 'no-store, must-revalidate' : 'no-cache, must-revalidate');
  },
}));

app.get('/api/health', (req, res) => ok(res, { status: 'ok' }));

// API 一律不缓存：避免客户端拿到旧的「今日已用/已达上限」等状态
app.use('/api', (req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

app.use('/api/auth', authRoutes);
app.use('/api/families', familyRoutes);
app.use('/api/members', memberRoutes);
app.use('/api/rules', ruleRoutes);
app.use('/api/points', pointRoutes);
app.use('/api/applies', applyRoutes);
app.use('/api/rewards', rewardRoutes);
app.use('/api/redemptions', redeemRoutes);
app.use('/api/pets', petRoutes);
app.use('/api/items', itemRoutes);
app.use('/api/stats', statsRoutes);
app.use('/api/todos', todoRoutes);
app.use('/api/badges', badgeRoutes);
app.use('/api/quiz', quizRoutes);
app.use('/api/fun', funRoutes);
app.use('/api/platform', platformRoutes);

app.use('/api', (req, res) => fail(res, Err.NOTFOUND, '接口不存在'));
app.use((err, req, res, next) => {
  console.error('[unhandled]', err);
  if (!res.headersSent) res.json({ code: 500, msg: '服务器错误', data: null });
});

app.listen(config.port, () => {
  console.log(`[server] HomePetPoints API listening on http://localhost:${config.port}`);
});

// 每日对账（PRD FR-037）：启动即跑一次，之后每 24h 一次
function runReconcile() {
  reconcile()
    .then((bad) => {
      if (bad.length) console.warn('[reconcile] 余额不一致:', JSON.stringify(bad));
      else console.log('[reconcile] 对账通过');
    })
    .catch((e) => console.error('[reconcile] 失败', e));
}
runReconcile();
setInterval(runReconcile, 24 * 3600 * 1000);
