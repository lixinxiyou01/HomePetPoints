// MySQL 连接池（Promise 版），供全项目复用
const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  host: config.db.host,
  port: config.db.port,
  user: config.db.user,
  password: config.db.password,
  database: config.db.database,
  connectionLimit: config.db.connectionLimit,
  waitForConnections: config.db.waitForConnections,
  timezone: config.db.timezone,
  charset: 'utf8mb4',
});

// 启动探测连接（不阻塞）
pool.getConnection()
  .then((conn) => { conn.release(); console.log('[db] MySQL 连接池就绪'); })
  .catch((e) => { console.error('[db] 连接失败:', e.message); });

module.exports = pool;
