// 徽章模块：我的徽章（含三日评估）、已读确认、家庭开关与阈值配置
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const asyncHandler = require('../utils/handler');
const { evaluateBadges, familyTiers } = require('../services/badge');

// 徽章指标单位（家长配置阈值时提示用）
const UNIT = {
  total_earn: '分',
  balance: '分',
  rule_count: '次',
  category_count: '次',
  streak_days: '天',
  streak_no_deduct: '天',
  pet_level: '级',
  pet_action: '次',
  redeem_count: '次',
  spend_total: '分',
  item_collect: '件',
  register_days: '天',
  pet_count: '只',
  pet_max_level_count: '只',
  wear_owned: '套',
};

// 校验家长提交的三级阈值：3 个正整数且严格递增
function normalizeTiers(input) {
  if (!Array.isArray(input) || input.length !== 3) return null;
  const t = input.map((x) => Number(x));
  if (t.some((x) => !Number.isInteger(x) || x < 1 || x > 1000000)) return null;
  if (!(t[0] < t[1] && t[1] < t[2])) return null;
  return t;
}

// 查看某人的徽章；家长可指定 childId，孩子只能看自己
async function resolveTarget(req) {
  const famId = req.user.familyId;
  if (req.user.role === 'child') return { uid: req.user.userId, famId };
  const cid = req.query.childId ? Number(req.query.childId) : null;
  if (!cid) return { error: '请指定孩子' };
  const [u] = await pool.execute(
    "SELECT id FROM user WHERE id = ? AND family_id = ? AND role = 'child'",
    [cid, famId]
  );
  if (!u.length) return { error: '孩子不存在' };
  return { uid: cid, famId };
}

// 我的徽章（评估并把进度落库；返回 badges + 本次新解锁/升级事件用于 toast）
router.get('/mine', authenticate, asyncHandler(async (req, res) => {
  const t = await resolveTarget(req);
  if (t.error) return fail(res, t.error === '孩子不存在' ? Err.NOTFOUND : Err.BAD, t.error);
  const { badges, events } = await evaluateBadges(t.uid, t.famId);
  return ok(res, { badges, events });
}));

// 清除未读红点（孩子看过后调用）
router.post('/ack', authenticate, asyncHandler(async (req, res) => {
  await pool.execute('UPDATE user_badge SET is_new = 0 WHERE user_id = ?', [req.user.userId]);
  return ok(res, null, '已读');
}));

// 家长：所有徽章定义 + 本家庭开关状态 + 生效阈值 / 系统默认阈值
router.get('/settings', authenticate, requireParent, asyncHandler(async (req, res) => {
  const famId = req.user.familyId;
  const [defs] = await pool.execute(
    'SELECT id, code, name, category, cond_type, cond_json, description, sort FROM badge_def WHERE enabled = 1 ORDER BY sort, id'
  );
  const [st] = await pool.execute(
    'SELECT badge_code, enabled, tiers_json FROM family_badge_setting WHERE family_id = ?',
    [famId]
  );
  const m = new Map(st.map((s) => [s.badge_code, s]));
  return ok(res, defs.map((d) => {
    const row = m.get(d.code);
    const baseTiers = ((d.cond_json && d.cond_json.tiers) || []).map(Number);
    const custom = row ? familyTiers(row.tiers_json) : null;
    return {
      id: d.id,
      code: d.code,
      name: d.name,
      category: d.category,
      cond_type: d.cond_type,
      description: d.description || '',
      sort: d.sort,
      enabled: row ? Number(row.enabled) === 1 : true,
      tiers: custom || baseTiers,          // 当前生效阈值
      base_tiers: baseTiers,               // 系统默认阈值
      custom: !!custom,                    // 是否被家庭覆盖
      unit: UNIT[d.cond_type] || '',
    };
  }));
}));

// 家长：开/关某徽章，或自定义铜/银/金阈值（tiers: [n,n,n] 覆盖，null 恢复默认）
router.patch('/settings', authenticate, requireParent, asyncHandler(async (req, res) => {
  const body = req.body || {};
  const { code, enabled } = body;
  if (!code) return fail(res, Err.BAD, '缺少徽章');
  const [d] = await pool.execute('SELECT id FROM badge_def WHERE code = ?', [code]);
  if (!d.length) return fail(res, Err.NOTFOUND, '徽章不存在');

  const hasTiers = Object.prototype.hasOwnProperty.call(body, 'tiers');
  let nextTiers = null;
  if (hasTiers && body.tiers !== null) {
    nextTiers = normalizeTiers(body.tiers);
    if (!nextTiers) return fail(res, Err.BAD, '阶段目标需为 3 个递增的正整数');
  }

  const famId = req.user.familyId;
  const [cur] = await pool.execute(
    'SELECT enabled, tiers_json FROM family_badge_setting WHERE family_id = ? AND badge_code = ?',
    [famId, code]
  );
  const nextEnabled = typeof enabled === 'undefined'
    ? (cur.length ? Number(cur[0].enabled) : 1)
    : (enabled ? 1 : 0);
  // 只改开关时保留已有自定义阈值，避免调一次开关就把家长设的数值清掉
  const finalTiers = hasTiers ? nextTiers : familyTiers(cur.length ? cur[0].tiers_json : null);

  await pool.execute(
    `INSERT INTO family_badge_setting (family_id, badge_code, enabled, tiers_json) VALUES (?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE enabled = VALUES(enabled), tiers_json = VALUES(tiers_json)`,
    [famId, code, nextEnabled, finalTiers ? JSON.stringify(finalTiers) : null]
  );
  return ok(res, { code, enabled: nextEnabled === 1, tiers: finalTiers }, '已更新');
}));

module.exports = router;
