/* 执行一个 .sql 文件（支持多条语句），用于 db/*.sql 迁移
 * 用法：NODE_PATH=<ws>/node_modules node tools/run-sql.js db/migrate-appearance.sql
 * 连接参数复用 server/config.js，避免两处配置漂移
 */
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../server/config');

(async () => {
  const file = process.argv[2];
  if (!file) { console.error('用法: node tools/run-sql.js <file.sql>'); process.exit(1); }
  const abs = path.isAbsolute(file) ? file : path.join(__dirname, '..', file);
  const sql = fs.readFileSync(abs, 'utf8');
  const conn = await mysql.createConnection({
    host: config.db.host,
    port: config.db.port,
    user: config.db.user,
    password: config.db.password,
    database: config.db.database,
    multipleStatements: true,
    charset: 'utf8mb4',
  });
  try {
    await conn.query(sql);
    console.log('OK', path.basename(abs));
  } finally {
    await conn.end();
  }
})().catch((e) => { console.error('FAIL', e.message); process.exit(1); });
