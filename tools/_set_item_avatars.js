// 执行 db/migrate-item-icons.sql，把 avatar_key 刷成 code
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');

(async () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'migrate-item-icons.sql'), 'utf8');
  const conn = await mysql.createConnection({
    host: '127.0.0.1', port: 3366, user: 'root', password: 'root',
    database: 'homepet_points', multipleStatements: true,
  });
  const [r] = await conn.query(sql);
  console.log('affected rows:', Array.isArray(r) ? r.map((x) => x.affectedRows) : r.affectedRows);
  const [rows] = await conn.query('SELECT code, name, avatar_key FROM item_template ORDER BY id');
  rows.forEach((x) => console.log(`  ${String(x.code).padEnd(12)} ${x.name.padEnd(6)} -> ${x.avatar_key || '(空)'}`));
  const empty = rows.filter((x) => !x.avatar_key).length;
  console.log(empty === 0 ? 'ALL OK' : `仍有 ${empty} 条为空`);
  await conn.end();
})().catch((e) => { console.error(e.message); process.exit(1); });
