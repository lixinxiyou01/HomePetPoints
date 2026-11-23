-- 2026-11-19 新增两个清洁用品：洗面奶（6 分）/ 大浴盆（15 分）
-- 幂等：按 uk_code 唯一键 upsert，可重复执行，不会产生重复道具
-- 仅新增/校正全局模板；家庭覆盖（family_item_setting）不受影响
INSERT INTO item_template (code, name, category, slot, price, rarity, avatar_key, effect_json, description, stackable, enabled)
VALUES
  ('facewash', '洗面奶', 'clean', NULL,  6, 'common', 'facewash', '{"exp": 6, "mood": 5, "clean": 34}',  '清洁+34，心情+5，经验+6',  1, 1),
  ('bathtub',  '大浴盆', 'clean', NULL, 15, 'rare',   'bathtub',  '{"exp": 15, "mood": 12, "clean": 88}', '清洁+88，心情+12，经验+15', 1, 1)
ON DUPLICATE KEY UPDATE
  name        = VALUES(name),
  category    = VALUES(category),
  slot        = VALUES(slot),
  price       = VALUES(price),
  rarity      = VALUES(rarity),
  avatar_key  = VALUES(avatar_key),
  effect_json = VALUES(effect_json),
  description = VALUES(description),
  stackable   = VALUES(stackable),
  enabled     = VALUES(enabled);
