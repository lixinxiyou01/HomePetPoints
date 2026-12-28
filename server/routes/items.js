// 道具模块：商城（按分类、按家庭配置）、家长商城管理、购买入包、背包
const express = require('express');
const router = express.Router();
const pool = require('../db');
const { authenticate, requireParent, requireChild } = require('../middleware/auth');
const { ok, fail, Err } = require('../utils/response');
const { withTransaction, postTransaction } = require('../services/account');
const { audit } = require('../utils/audit');
const asyncHandler = require('../utils/handler');
const shop = require('../services/shop');

const CATEGORIES = ['food', 'clean', 'toy', 'wear', 'appearance'];

// 道具商城（孩子/家长看到的都是本家庭有效配置，只含上架）
router.get('/', authenticate, asyncHandler(async (req, res) => {
  const { category } = req.query || {};
  const cat = CATEGORIES.includes(category) ? category : null;
  const rows = await shop.catalog(pool, req.user.familyId, { onlyEnabled: true, category: cat });
  return ok(res, rows);
}));

// 家长管理列表：全部道具（含下架），并带上全局默认值与「是否自定义」标记
router.get('/admin', authenticate, requireParent, asyncHandler(async (req, res) => {
  const rows = await shop.catalog(pool, req.user.familyId, { onlyEnabled: false });
  return ok(res, rows);
}));

// 家长修改本家庭配置：价格 / 上下架 / 消耗品属性 / 说明
// 只写 family_item_setting 覆盖表，绝不改全局 item_template
router.patch('/admin/:id', authenticate, requireParent, asyncHandler(async (req, res) => {
  const itemId = Number(req.params.id);
  const famId = req.user.familyId;
  const body = req.body || {};
  const [tpl] = await pool.execute('SELECT id, code, name, category FROM item_template WHERE id = ?', [itemId]);
  if (!tpl.length) return fail(res, Err.NOTFOUND, '道具不存在');

  const current = await shop.catalogOne(pool, famId, itemId);
  const patch = {};
  if (body.price !== undefined) {
    const n = Number(body.price);
    // 下限 1：0 分购买会产生 delta=0 的异常流水（流水约定禁止 0）
    if (!Number.isInteger(n) || n < 1 || n > 9999) return fail(res, Err.BAD, '价格须为 1~9999 的整数');
    patch.price = n;
  }
  if (body.enabled !== undefined) {
    if (![0, 1, true, false, '0', '1'].includes(body.enabled)) return fail(res, Err.BAD, '上下架参数不正确');
    patch.enabled = (body.enabled === true || body.enabled === 1 || body.enabled === '1') ? 1 : 0;
  }
  if (body.effect !== undefined) {
    try {
      patch.effect_json = shop.validateEffect(body.effect, tpl[0].category);
    } catch (e) { return fail(res, e.code || Err.BAD, e.msg || e.message); }
    // 只有属性真的变了才重写说明，否则商城卡片会出现「写着 +10 实际 +20」；
    // 仅改价格/上下架时保持原有文案（含家长自定义文案）不动
    if (shop.effectChanged(patch.effect_json, current.effect_json))
      patch.description = shop.describeEffect(patch.effect_json);
  }
  if (body.description !== undefined) {
    const d = String(body.description || '').trim();
    if ([...d].length > 120) return fail(res, Err.BAD, '说明≤120字');
    // 空串 = 恢复自动文案（按当前有效属性生成）
    patch.description = d || shop.describeEffect(patch.effect_json || current.effect_json);
  }
  if (!Object.keys(patch).length) return fail(res, Err.BAD, '无更新字段');

  await withTransaction((conn) => shop.saveOverride(conn, famId, itemId, patch));
  const after = await shop.catalogOne(pool, famId, itemId);
  await audit({
    familyId: famId, operatorId: req.user.userId, action: 'shop.update',
    targetType: 'item_template', targetId: itemId,
    before: { price: current.price, enabled: current.enabled, effect_json: current.effect_json, description: current.description },
    after: { price: after.price, enabled: after.enabled, effect_json: after.effect_json, description: after.description },
  });
  return ok(res, after, '已保存');
}));

// 恢复默认：删除本家庭的覆盖行（幂等）
router.delete('/admin/:id', authenticate, requireParent, asyncHandler(async (req, res) => {
  const itemId = Number(req.params.id);
  const famId = req.user.familyId;
  await pool.execute('DELETE FROM family_item_setting WHERE family_id = ? AND item_id = ?', [famId, itemId]);
  await audit({
    familyId: famId, operatorId: req.user.userId, action: 'shop.reset',
    targetType: 'item_template', targetId: itemId,
  });
  return ok(res, await shop.catalogOne(pool, famId, itemId), '已恢复默认');
}));

// 购买入包（扣分，支持批量数量）——价格与上架状态一律取本家庭有效值
router.post('/:id/buy', authenticate, requireChild, asyncHandler(async (req, res) => {
  const itemId = Number(req.params.id);
  const { idempotencyKey } = req.body || {};
  if (!idempotencyKey) return fail(res, Err.BAD, '缺少幂等键 idempotencyKey');
  // 批量购买数量：默认 1；只允许 1~99 的整数（前端仅对「用品」开放批量入口）
  const qtyRaw = req.body ? req.body.qty : undefined;
  const qty = qtyRaw === undefined || qtyRaw === null ? 1 : Number(qtyRaw);
  if (!Number.isInteger(qty) || qty < 1 || qty > 99) {
    return fail(res, Err.BAD, '购买数量必须是 1~99 的整数');
  }
  const famId = req.user.familyId;
  const uid = req.user.userId;
  const result = await withTransaction(async (conn) => {
    const it = await shop.catalogOne(conn, famId, itemId);
    if (!it || it.enabled !== 1) return { notfound: true };
    const [acc] = await conn.execute('SELECT balance FROM account WHERE user_id = ?', [uid]);
    const total = it.price * qty;
    if (acc[0].balance < total) return { insufficient: true, price: total, balance: acc[0].balance };
    const tx = await postTransaction(conn, {
      familyId: famId, userId: uid, delta: -total, type: 'buy', bizType: 'buy_item', bizId: it.id,
      remark: qty > 1 ? `购买 ${it.name} ×${qty} -${total}` : `购买 ${it.name} -${it.price}`, operatorId: uid, idempotencyKey,
    });
    // 幂等重放：流水已存在，直接返回首次结果，绝不重复入包
    // （postTransaction 重放时不抛错，漏判这个标记会让网络重试变成「钱只扣一次、道具发 N 次」）
    if (tx.duplicated) return { balance: tx.balanceAfter, qty, duplicated: true };
    await conn.execute(
      'INSERT INTO inventory (user_id, item_id, qty) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE qty = qty + ?',
      [uid, itemId, qty, qty]
    );
    // 心愿单里的这件道具已经买到了 → 自动移除
    await conn.execute("DELETE FROM wishlist WHERE user_id = ? AND kind = 'item' AND ref_id = ?", [uid, itemId]);
    return { balance: tx.balanceAfter, qty };
  });
  if (result.notfound) return fail(res, Err.NOTFOUND, '道具不存在或已下架');
  if (result.insufficient) return fail(res, Err.BAD, `还差 ${result.price - result.balance} 分`);
  return ok(res, { balance: result.balance, qty: result.qty });
}));

// 我的背包（含已下架但已购买的道具——买过的仍可使用）
router.get('/inventory', authenticate, asyncHandler(async (req, res) => {
  const uid = req.user.userId;
  const [rows] = await pool.execute(
    `SELECT i.item_id, i.qty, t.code, t.name, t.category, t.slot, t.rarity, t.avatar_key,
            COALESCE(s.price, t.price)             AS price,
            COALESCE(s.description, t.description) AS description,
            COALESCE(s.effect_json, t.effect_json) AS effect_json
       FROM inventory i JOIN item_template t ON t.id = i.item_id
       LEFT JOIN family_item_setting s ON s.item_id = t.id AND s.family_id = ?
      WHERE i.user_id = ? AND i.qty > 0 ORDER BY t.category`,
    [req.user.familyId, uid]
  );
  return ok(res, rows.map(r => ({ ...r, effect_json: shop.parseEffect(r.effect_json) })));
}));

module.exports = router;
