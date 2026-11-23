-- =============================================================
-- 梦幻公主裙套装上架（2026-10-31）
-- 用途：给「已存在」的 homepet_points 库上架 1 件装扮道具。
--       第 6 套套装，传说品质、100 分（与「宇航服」同级）。
--       立绘走 public/assets/pets/3d/<species>[-3]-princess.png（12 生肖 × 少年/成年）。
-- 新库无需本文件（db/seed.sql 已内含）；本文件可重复执行（幂等）。
-- 执行：mysql -u root -p homepet_points < db/migrations/2026-10-31-suit-princess.sql
-- =============================================================

INSERT INTO item_template (code, name, category, slot, price, rarity, avatar_key, effect_json, description, stackable, enabled)
VALUES
  ('suit_princess', '梦幻公主裙', 'wear', 'body', 100, 'epic', 'suit_princess', NULL, '皇冠+渐层纱裙+星星魔法棒，一秒变公主', 1, 1)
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
