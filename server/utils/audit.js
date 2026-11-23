// 审计日志写入（关键写操作留痕，失败不阻断主流程）
const pool = require('../db');

async function audit({ familyId, operatorId, action, targetType, targetId, before, after, ip }) {
  try {
    await pool.execute(
      `INSERT INTO audit_log (family_id, operator_id, action, target_type, target_id, before_json, after_json, ip)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        familyId, operatorId, action, targetType || null, targetId || null,
        before ? JSON.stringify(before) : null,
        after ? JSON.stringify(after) : null,
        ip || null,
      ]
    );
  } catch (e) {
    console.error('[audit] 写入失败:', e.message);
  }
}

module.exports = { audit };
