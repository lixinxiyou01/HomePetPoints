#!/usr/bin/env node
/**
 * 清理测试数据：只保留指定家庭及其全部关联数据，其余一律删除。
 *
 * 用法：
 *   node tools/cleanup-test-data.js                 # 保留「樱桃树」，直接执行
 *   node tools/cleanup-test-data.js --keep 樱桃树    # 指定要保留的家庭名（支持模糊匹配）
 *   node tools/cleanup-test-data.js --dry-run       # 只统计不删除
 *   node tools/cleanup-test-data.js --list          # 只列出家庭清单
 *
 * 注意：删除不可逆，执行前请先备份（db/backup/*.sql）。
 */
const m = require('mysql2/promise');

const args = process.argv.slice(2);
const DRY = args.includes('--dry-run');
const LIST = args.includes('--list');
const keepIdx = args.indexOf('--keep');
const KEEP = keepIdx >= 0 ? args[keepIdx + 1] : '樱桃树';

const CFG = {
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3366),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || 'root',
  database: process.env.DB_NAME || 'homepet_points',
};

// 依赖 user_id / user_pet_id / family_id 的子表
const BY_FAMILY = ['point_transaction', 'point_apply', 'point_rule', 'redemption', 'reward', 'audit_log', 'user_pet', 'user_badge', 'family_badge_setting', 'family_item_setting', 'family_pet_setting', 'quiz_attempt', 'quiz_wrong', 'quiz_draft', 'wishlist', 'daily_flip', 'daily_event', 'user_scene', 'user_milestone', 'pet_wish', 'parent_praise', 'daily_box'];
const BY_USER = ['account', 'inventory'];
const BY_PET = ['pet_equipment', 'pet_color_unlock', 'pet_action_log'];

(async () => {
  const conn = await m.createConnection({ ...CFG, multipleStatements: false });
  const [fams] = await conn.query('SELECT id, name, invite_code FROM family ORDER BY id');

  if (LIST) {
    console.log('共 ' + fams.length + ' 个家庭：');
    fams.forEach((f) => console.log('  id=' + f.id, f.name, 'invite=' + f.invite_code));
    await conn.end();
    return;
  }

  const keepFams = fams.filter((f) => f.name.includes(KEEP));
  if (keepFams.length !== 1) {
    console.log('❌ 匹配到 ' + keepFams.length + ' 个家庭（关键词「' + KEEP + '」），必须唯一。用 --list 查看清单。');
    keepFams.forEach((f) => console.log('   id=' + f.id, f.name));
    await conn.end();
    process.exit(1);
  }
  const keep = keepFams[0];
  const [users] = await conn.query('SELECT id, role, nickname FROM user WHERE family_id = ?', [keep.id]);
  const [pets] = await conn.query('SELECT id FROM user_pet WHERE family_id = ?', [keep.id]);
  const userIds = users.map((u) => u.id);
  const petIds = pets.map((p) => p.id);

  console.log('✅ 保留家庭：id=' + keep.id + ' 「' + keep.name + '」 invite=' + keep.invite_code);
  console.log('   用户 ' + users.length + ' 个：' + users.map((u) => u.id + '/' + u.role + '/' + u.nickname).join('、'));
  console.log('   宠物 ' + petIds.length + ' 只；将删除其余 ' + (fams.length - 1) + ' 个家庭的数据\n');

  const counts = {};
  for (const t of [...BY_FAMILY, ...BY_USER, ...BY_PET]) {
    const [r] = await conn.query('SELECT COUNT(*) c FROM ' + t);
    counts[t] = r[0].c;
  }

  const stmts = [];
  const petIn = petIds.length ? 'NOT IN (' + petIds.join(',') + ')' : '1=1';
  const userIn = userIds.length ? 'NOT IN (' + userIds.join(',') + ')' : '1=1';
  for (const t of BY_PET) stmts.push(['DELETE FROM ' + t + ' WHERE user_pet_id ' + petIn, t]);
  for (const t of BY_FAMILY) stmts.push(['DELETE FROM ' + t + ' WHERE family_id <> ' + keep.id, t]);
  for (const t of BY_USER) stmts.push(['DELETE FROM ' + t + ' WHERE user_id ' + userIn, t]);
  stmts.push(['DELETE FROM user WHERE family_id <> ' + keep.id, 'user']);
  stmts.push(['DELETE FROM family WHERE id <> ' + keep.id, 'family']);

  if (DRY) {
    console.log('（--dry-run，不执行删除）当前各表总量：');
    for (const t of [...BY_FAMILY, ...BY_USER, ...BY_PET]) console.log('  ' + t.padEnd(18) + counts[t]);
    const [fc] = await conn.query('SELECT COUNT(*) c FROM family');
    const [uc] = await conn.query('SELECT COUNT(*) c FROM user');
    console.log('  ' + 'family'.padEnd(18) + fc[0].c);
    console.log('  ' + 'user'.padEnd(18) + uc[0].c);
    await conn.end();
    return;
  }

  let total = 0;
  await conn.beginTransaction();
  try {
    for (const [sql, t] of stmts) {
      const [r] = await conn.query(sql);
      if (r.affectedRows) console.log('  ' + t.padEnd(18) + ' -' + r.affectedRows);
      total += r.affectedRows;
    }
    await conn.commit();
  } catch (e) {
    await conn.rollback();
    console.log('❌ 删除失败已回滚：' + e.message);
    await conn.end();
    process.exit(1);
  }

  const [fc] = await conn.query('SELECT COUNT(*) c FROM family');
  const [uc] = await conn.query('SELECT COUNT(*) c FROM user');
  console.log('\n共删除 ' + total + ' 行');
  console.log('剩余：family=' + fc[0].c + '  user=' + uc[0].c);
  for (const t of ['account', 'point_transaction', 'point_rule', 'reward', 'redemption', 'point_apply', 'inventory', 'user_pet', 'pet_equipment', 'pet_color_unlock', 'pet_action_log', 'audit_log', 'user_badge', 'family_badge_setting', 'family_item_setting', 'family_pet_setting']) {
    const [r] = await conn.query('SELECT COUNT(*) c FROM ' + t);
    console.log('  ' + t.padEnd(18) + r[0].c);
  }
  await conn.end();
})().catch((e) => { console.log('ERR', e.message); process.exit(1); });
