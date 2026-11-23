-- 新增食物道具：超长蛋挞（25 分，rare；原价 50，2026-10-25 全品类减半）
-- 效果按价位插值：紧邻 bone(24 rare: 饱36/心12/经18)，略高于它
-- 幂等：可重复执行（按 code 唯一键更新）
INSERT INTO item_template (code, name, category, slot, price, rarity, avatar_key, effect_json, description)
VALUES
  ('tart', '超长蛋挞', 'food', NULL, 25, 'rare', 'tart', '{"satiety":40,"mood":14,"exp":20}', '饱食+40，心情+14，经验+20')
ON DUPLICATE KEY UPDATE
  name        = VALUES(name),
  category    = VALUES(category),
  price       = VALUES(price),
  rarity      = VALUES(rarity),
  avatar_key  = VALUES(avatar_key),
  effect_json = VALUES(effect_json),
  description = VALUES(description);
