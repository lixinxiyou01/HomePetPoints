// 徽章服务：指标计算 + 三级判定 + 增量评估颁发
// 设计：每枚徽章固定 3 级（铜/银/金），user_badge.level 记当前最高级，只升不降。
// 条件由 badge_def.cond_json 描述，tiers 为长度 3 的递增阈值。
const pool = require('../db');

// 把 'YYYY-MM-DD' 数组求「最长连续日历段」
function longestRun(keys) {
  if (!keys.length) return 0;
  let best = 1;
  let cur = 1;
  for (let i = 1; i < keys.length; i++) {
    const a = new Date(keys[i - 1] + 'T00:00:00');
    const b = new Date(keys[i] + 'T00:00:00');
    const diff = Math.round((b - a) / 86400000);
    if (diff === 1) cur += 1;
    else if (diff === 0) continue; // 同一天（理论上已去重）
    else cur = 1;
    if (cur > best) best = cur;
  }
  return best;
}

// 连续获积分天数
async function streakEarn(uid) {
  const [rows] = await pool.execute(
    `SELECT DATE_FORMAT(DATE(created_at),'%Y-%m-%d') d
       FROM point_transaction WHERE user_id = ? AND type = 'grant'
      GROUP BY d ORDER BY d`,
    [uid]
  );
  return longestRun(rows.map((r) => r.d));
}

// 连续无扣分天数（在有行为的日子里，不含任何 deduct 的一段最长连续）
async function streakNoDeduct(uid) {
  const [rows] = await pool.execute(
    `SELECT DATE_FORMAT(DATE(created_at),'%Y-%m-%d') d,
            MAX(CASE WHEN type = 'deduct' THEN 1 ELSE 0 END) hd
       FROM point_transaction WHERE user_id = ?
      GROUP BY d ORDER BY d`,
    [uid]
  );
  const clean = rows.filter((r) => Number(r.hd) === 0).map((r) => r.d);
  return longestRun(clean);
}

async function one(sql, params) {
  const [r] = await pool.execute(sql, params);
  return r;
}

// 计算某用户在某徽章定义上的当前指标值
async function computeMetric(uid, def) {
  const c = def.cond_json || {};
  switch (def.cond_type) {
    case 'total_earn': {
      const r = await one('SELECT total_earn AS v FROM account WHERE user_id = ?', [uid]);
      return r.length ? Number(r[0].v) : 0;
    }
    case 'balance': {
      const r = await one('SELECT balance AS v FROM account WHERE user_id = ?', [uid]);
      return r.length ? Number(r[0].v) : 0;
    }
    case 'category_count': {
      const r = await one(
        `SELECT COUNT(*) AS v FROM point_transaction t
           JOIN point_rule pr ON pr.id = t.rule_id
          WHERE t.user_id = ? AND t.type = 'grant' AND pr.category = ?`,
        [uid, c.metric]
      );
      return Number(r[0].v);
    }
    case 'rule_count': {
      const r = await one(
        "SELECT COUNT(*) AS v FROM point_transaction WHERE user_id = ? AND type = 'grant' AND rule_id = ?",
        [uid, Number(c.metric)]
      );
      return Number(r[0].v);
    }
    case 'pet_level': {
      const r = await one('SELECT COALESCE(MAX(level),0) AS v FROM user_pet WHERE user_id = ?', [uid]);
      return Number(r[0].v);
    }
    case 'pet_action': {
      const r = await one(
        'SELECT COUNT(*) AS v FROM pet_action_log WHERE user_id = ? AND action = ?',
        [uid, c.action || 'pat']
      );
      return Number(r[0].v);
    }
    case 'redeem_count': {
      const r = await one(
        "SELECT COUNT(*) AS v FROM redemption WHERE user_id = ? AND status IN ('approved','completed')",
        [uid]
      );
      return Number(r[0].v);
    }
    case 'spend_total': {
      // 商城消费 = 兑换奖励(redeem) + 直接购买道具/宠物(buy)，退款(refund)冲减。
      // 口径与「支出」一致，直接读流水而不是读 redemption 表——
      // 早先只统计 redemption.cost，买道具、买宠物都不算，购物狂长期不涨。
      const r = await one(
        `SELECT COALESCE(-SUM(delta), 0) AS v
           FROM point_transaction
          WHERE user_id = ? AND type IN ('redeem', 'buy', 'refund')`,
        [uid]
      );
      return Math.max(0, Number(r[0].v));
    }
    case 'item_collect': {
      const r = await one(
        'SELECT COUNT(DISTINCT item_id) AS v FROM inventory WHERE user_id = ? AND qty > 0',
        [uid]
      );
      return Number(r[0].v);
    }
    case 'register_days': {
      const r = await one('SELECT DATEDIFF(CURDATE(), DATE(created_at)) AS v FROM user WHERE id = ?', [uid]);
      return r.length ? Number(r[0].v) : 0;
    }
    case 'pet_count': {
      const r = await one('SELECT COUNT(*) AS v FROM user_pet WHERE user_id = ?', [uid]);
      return Number(r[0].v);
    }
    case 'pet_max_level_count': {
      const r = await one('SELECT COUNT(*) AS v FROM user_pet WHERE user_id = ? AND level >= 10', [uid]);
      return Number(r[0].v);
    }
    case 'wear_owned': {
      // 背包里 + 已穿戴的套装，按不同套装去重
      const r = await one(
        `SELECT COUNT(DISTINCT t.item_id) AS v FROM (
           SELECT item_id FROM inventory WHERE user_id = ? AND qty > 0
           UNION
           SELECT e.item_id FROM pet_equipment e JOIN user_pet p ON p.id = e.user_pet_id WHERE p.user_id = ?
         ) t JOIN item_template it ON it.id = t.item_id AND it.category = 'wear'`,
        [uid, uid]
      );
      return Number(r[0].v);
    }
    case 'streak_days': return streakEarn(uid);
    case 'streak_no_deduct': return streakNoDeduct(uid);
    default: return 0;
  }
}

// 家庭覆盖阈值解析：tiers_json 可为对象/数组/字符串（驱动差异），非法时回退全局
function familyTiers(raw) {
  let v = raw;
  if (typeof v === 'string') { try { v = JSON.parse(v); } catch (e) { return null; } }
  if (!Array.isArray(v) || v.length !== 3) return null;
  const t = v.map(Number);
  if (t.some((x) => !Number.isFinite(x) || x < 1)) return null;
  if (!(t[0] < t[1] && t[1] < t[2])) return null;
  return t;
}

// 由三级阈值与当前值判定级别（0 未解锁 / 1 铜 / 2 银 / 3 金）
function computeLevel(tiers, cur) {
  let lv = 0;
  for (let i = 0; i < 3; i++) {
    if (cur >= Number(tiers[i] || 0)) lv = i + 1;
  }
  return lv;
}

// 评估某用户全部徽章：写入/升级 user_badge，返回 { badges, events }
// events: [{type:'unlock'|'upgrade', code, level, from?}]
async function evaluateBadges(uid, famId) {
  const [defs] = await pool.execute('SELECT * FROM badge_def WHERE enabled = 1 ORDER BY sort, id');
  const [settings] = await pool.execute(
    'SELECT badge_code, enabled, tiers_json FROM family_badge_setting WHERE family_id = ?',
    [famId]
  );
  const disabled = new Set(settings.filter((s) => Number(s.enabled) === 0).map((s) => s.badge_code));
  // 家长自定义的阈值（家庭维度覆盖全局），没有覆盖时保持 null
  const tierMap = new Map();
  settings.forEach((s) => {
    const t = familyTiers(s.tiers_json);
    if (t) tierMap.set(s.badge_code, t);
  });
  const active = defs.filter((d) => !disabled.has(d.code));

  const [existing] = await pool.execute(
    'SELECT id, badge_def_id, level, earned_at, upgraded_at, is_new FROM user_badge WHERE user_id = ?',
    [uid]
  );
  const existMap = new Map(existing.map((e) => [e.badge_def_id, e]));

  const badges = [];
  const events = [];

  for (const def of active) {
    const baseTiers = ((def.cond_json && def.cond_json.tiers) || [0, 0, 0]).map(Number);
    const tiers = tierMap.get(def.code) || baseTiers;
    const cur = await computeMetric(uid, def);
    const lv = computeLevel(tiers, cur);
    const prev = existMap.get(def.id);
    const prevLv = prev ? Number(prev.level) : 0;

    let isNew = prev ? Number(prev.is_new) : 0;
    let earnedAt = prev ? prev.earned_at : null;
    let upgradedAt = prev ? prev.upgraded_at : null;

    if (lv > prevLv) {
      upgradedAt = new Date();
      isNew = 1;
      if (prevLv === 0) {
        earnedAt = earnedAt || new Date();
        events.push({ type: 'unlock', code: def.code, level: lv });
      } else {
        events.push({ type: 'upgrade', code: def.code, from: prevLv, to: lv });
      }
      if (!prev) {
        await pool.execute(
          `INSERT INTO user_badge (family_id, user_id, badge_def_id, level, progress_json, earned_at, upgraded_at, is_new)
             VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
          [famId, uid, def.id, lv, JSON.stringify({ cur }), earnedAt, upgradedAt]
        );
      } else {
        await pool.execute(
          `UPDATE user_badge SET level = ?, progress_json = ?, earned_at = COALESCE(earned_at, ?), upgraded_at = ?, is_new = 1
             WHERE id = ?`,
          [lv, JSON.stringify({ cur }), earnedAt, upgradedAt, prev.id]
        );
      }
    } else if (prev) {
      await pool.execute('UPDATE user_badge SET progress_json = ? WHERE id = ?', [
        JSON.stringify({ cur }),
        prev.id,
      ]);
    }

    // 已获得的等级只升不降：家长把目标调高后，历史等级仍然显示（库里也没降）
    const shown = Math.max(lv, prevLv);
    const nextTarget = shown < 3 ? Number(tiers[shown]) : null;
    const nextLevel = shown < 3 ? shown + 1 : null;
    const prevTarget = shown === 0 ? 0 : Number(tiers[shown - 1]);
    const progress = nextTarget
      ? Math.max(0, Math.min(100, Math.round(((cur - prevTarget) / (nextTarget - prevTarget)) * 100)))
      : 100;

    badges.push({
      code: def.code,
      name: def.name,
      icon: def.icon || '',
      category: def.category,
      cond_type: def.cond_type,
      description: def.description || '',
      tiers: tiers.map(Number),
      baseTiers,                       // 全局默认阈值，前端「恢复默认」用
      customTiers: tierMap.has(def.code),
      level: shown,
      cur,
      next: nextTarget, // 下一级阈值（已满级为 null）
      nextLevel,
      remain: nextTarget ? Math.max(0, nextTarget - cur) : 0,
      progress,
      earned_at: earnedAt,
      upgraded_at: upgradedAt,
      is_new: isNew,
    });
  }

  return { badges, events };
}

module.exports = { evaluateBadges, computeMetric, computeLevel, longestRun, familyTiers };
