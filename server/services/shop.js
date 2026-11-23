// 家庭商城配置：全局 item_template 是默认值，family_item_setting 存本家庭的覆盖值。
// 所有读取商城/购买/使用道具的地方都必须经过这里，避免「孩子看到 A 价、扣了 B 分」
// 或「管理页显示的属性与实际生效的不一致」。
// 覆盖表各列 SQL NULL = 跟随全局；没有行 = 全部跟随。
const { Err } = require('../utils/response');

const CONSUMABLE = ['food', 'clean', 'toy'];
const EFFECT_KEYS = ['satiety', 'mood', 'clean', 'exp'];
const EFFECT_ORDER = ['satiety', 'clean', 'mood', 'exp'];
const EFFECT_LABEL = { satiety: '饱食', clean: '清洁', mood: '心情', exp: '经验' };

// MySQL 的 COALESCE(JSON, JSON) 在不同版本可能返回字符串，统一解析成对象
function parseEffect(v) {
  if (v === null || v === undefined || v === '') return {};
  if (typeof v === 'string') {
    try { v = JSON.parse(v); } catch (_) { return {}; }
  }
  if (!v || typeof v !== 'object' || Array.isArray(v)) return {};
  return v;
}

// 校验并规范化家长提交的消耗品属性（仅 food/clean/toy 可改）
function validateEffect(input, category) {
  if (!CONSUMABLE.includes(category))
    throw { code: Err.BAD, msg: '装扮 / 外观没有消耗属性可调整' };
  if (!input || typeof input !== 'object' || Array.isArray(input))
    throw { code: Err.BAD, msg: '消耗属性格式不正确' };
  const out = {};
  for (const k of Object.keys(input)) {
    if (!EFFECT_KEYS.includes(k))
      throw { code: Err.BAD, msg: `不支持的属性：${k}` };
    const n = Number(input[k]);
    if (!Number.isInteger(n) || n < 0 || n > 999)
      throw { code: Err.BAD, msg: `${EFFECT_LABEL[k]}须为 0~999 的整数` };
    if (n > 0) out[k] = n;
  }
  return out;
}

// 属性是否真的变化（键顺序无关，0 与缺失等价）
function effectChanged(a, b) {
  const norm = (v) => {
    const o = parseEffect(v);
    return EFFECT_KEYS.filter(k => Number(o[k]) > 0).map(k => k + ':' + Number(o[k])).join(',');
  };
  return norm(a) !== norm(b);
}

// 按属性生成说明文案（保证商城卡片说明与实际效果永远一致）
function describeEffect(effect) {
  const parts = EFFECT_ORDER.filter(k => Number(effect[k]) > 0)
    .map(k => `${EFFECT_LABEL[k]}+${Number(effect[k])}`);
  return parts.length ? parts.join('，') : '无额外效果';
}

// 统一归一化：effect_json 成对象，数值字段成 number
function normalizeRow(r) {
  if (!r) return r;
  return {
    ...r,
    price: Number(r.price),
    enabled: Number(r.enabled),
    base_price: Number(r.base_price),
    base_enabled: Number(r.base_enabled),
    effect_json: parseEffect(r.effect_json),
    base_effect_json: parseEffect(r.base_effect_json),
    customized: !!Number(r.customized),
  };
}

// 有效配置 SELECT（LEFT JOIN 覆盖表；? = family_id）
const CATALOG_SELECT = `
  SELECT t.id, t.code, t.name, t.category, t.slot, t.rarity, t.avatar_key, t.stackable,
         COALESCE(s.price, t.price)                AS price,
         COALESCE(s.enabled, t.enabled)            AS enabled,
         COALESCE(s.description, t.description)    AS description,
         COALESCE(s.effect_json, t.effect_json)    AS effect_json,
         t.price                                  AS base_price,
         t.enabled                                 AS base_enabled,
         t.description                             AS base_description,
         t.effect_json                             AS base_effect_json,
         (s.item_id IS NOT NULL)                   AS customized
    FROM item_template t
    LEFT JOIN family_item_setting s
      ON s.item_id = t.id AND s.family_id = ?`;

// 商城列表：孩子只看上架；家长管理页看全部（含下架）
async function catalog(conn, familyId, { onlyEnabled = true, category } = {}) {
  let sql = CATALOG_SELECT;
  const params = [familyId];
  const where = [];
  if (onlyEnabled) where.push('COALESCE(s.enabled, t.enabled) = 1');
  if (category) { where.push('t.category = ?'); params.push(category); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY t.category, COALESCE(s.price, t.price), t.id';
  const [rows] = await conn.execute(sql, params);
  return rows.map(normalizeRow);
}

// 单件（购买 / 使用道具时走这里，conn 可为事务连接）
async function catalogOne(conn, familyId, itemId) {
  const [rows] = await conn.execute(CATALOG_SELECT + ' WHERE t.id = ?', [familyId, itemId]);
  return rows.length ? normalizeRow(rows[0]) : null;
}

// 家长保存覆盖：先读现有行再整行 upsert，保证未提交的字段保留原覆盖值
async function saveOverride(conn, familyId, itemId, patch) {
  const [cur] = await conn.execute(
    'SELECT price, enabled, effect_json, description FROM family_item_setting WHERE family_id = ? AND item_id = ?',
    [familyId, itemId]
  );
  const row = cur[0] || { price: null, enabled: null, effect_json: null, description: null };
  const next = {
    price: patch.price !== undefined ? patch.price : row.price,
    enabled: patch.enabled !== undefined ? patch.enabled : row.enabled,
    effect_json: patch.effect_json !== undefined ? patch.effect_json : row.effect_json,
    description: patch.description !== undefined ? patch.description : row.description,
  };
  // JSON 列可能回传对象或字符串，统一按对象重新序列化，避免二次编码
  const effVal = next.effect_json === null || next.effect_json === undefined
    ? null : JSON.stringify(parseEffect(next.effect_json));
  await conn.execute(
    `INSERT INTO family_item_setting (family_id, item_id, price, enabled, effect_json, description)
       VALUES (?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       price = VALUES(price), enabled = VALUES(enabled),
       effect_json = VALUES(effect_json), description = VALUES(description)`,
    [familyId, itemId, next.price, next.enabled, effVal, next.description]
  );
  return next;
}

// ---------------- 宠物领养：家庭覆盖 ----------------
// 与道具同一套规则：全局 pet_template 是默认值，family_pet_setting 存本家庭覆盖值。
// 商城展示价 / 领养扣分 / 上下架一律走这里，避免「孩子看到 A 价、扣了 B 分」。
const PET_CATALOG_SELECT = `
  SELECT t.id, t.code, t.name, t.species, t.rarity, t.description, t.default_avatar,
         COALESCE(s.price, t.price)        AS price,
         COALESCE(s.enabled, t.enabled)    AS enabled,
         t.price                          AS base_price,
         t.enabled                        AS base_enabled,
         (s.pet_template_id IS NOT NULL)  AS customized
    FROM pet_template t
    LEFT JOIN family_pet_setting s
      ON s.pet_template_id = t.id AND s.family_id = ?`;

function normalizePetRow(r) {
  if (!r) return r;
  return {
    ...r,
    price: Number(r.price), enabled: Number(r.enabled),
    base_price: Number(r.base_price), base_enabled: Number(r.base_enabled),
    customized: !!Number(r.customized),
  };
}

// 商城列表：孩子只看上架；家长管理页看全部（含下架）
async function petCatalog(conn, familyId, { onlyEnabled = true } = {}) {
  let sql = PET_CATALOG_SELECT;
  const params = [familyId];
  if (onlyEnabled) sql += ' WHERE COALESCE(s.enabled, t.enabled) = 1';
  sql += ' ORDER BY COALESCE(s.price, t.price), t.id';
  const [rows] = await conn.execute(sql, params);
  return rows.map(normalizePetRow);
}

// 单只（领养时走这里，conn 可为事务连接）
async function petCatalogOne(conn, familyId, petId) {
  const [rows] = await conn.execute(PET_CATALOG_SELECT + ' WHERE t.id = ?', [familyId, petId]);
  return rows.length ? normalizePetRow(rows[0]) : null;
}

// 家长保存覆盖：先读现有行再整行 upsert，保证未提交的字段保留原覆盖值
async function savePetOverride(conn, familyId, petId, patch) {
  const [cur] = await conn.execute(
    'SELECT price, enabled FROM family_pet_setting WHERE family_id = ? AND pet_template_id = ?',
    [familyId, petId]
  );
  const row = cur[0] || { price: null, enabled: null };
  const next = {
    price: patch.price !== undefined ? patch.price : row.price,
    enabled: patch.enabled !== undefined ? patch.enabled : row.enabled,
  };
  await conn.execute(
    `INSERT INTO family_pet_setting (family_id, pet_template_id, price, enabled)
       VALUES (?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE price = VALUES(price), enabled = VALUES(enabled)`,
    [familyId, petId, next.price, next.enabled]
  );
  return next;
}

module.exports = {
  CONSUMABLE, EFFECT_KEYS, EFFECT_LABEL,
  parseEffect, validateEffect, describeEffect, effectChanged,
  normalizeRow, catalog, catalogOne, saveOverride,
  normalizePetRow, petCatalog, petCatalogOne, savePetOverride,
};
