-- =============================================================
-- 古风汉服套装上架（2026-12-13）
-- 用途：给「已存在」的 homepet_points 库上架 1 件装扮道具。
--       第 7 套套装，普通品质、50 分（与「冬日毛线装 / 学院学生装」同级）。
--       立绘走 public/assets/pets/3d/<species>[-3]-hanfu.png（18 物种 × 少年/成年 = 36 张）。
--       款式按本体外观定：男款长袍/短打（鼠牛虎羊龙马猴鸡狗熊龟），
--                         女款襦裙（兔蛇猪独角兽灵狐布偶猫松鼠）。
-- 新库无需本文件（db/seed.sql 已内含）；本文件可重复执行（幂等）。
-- 执行：mysql -h127.0.0.1 -P3366 -uroot -p homepet_points < db/migrations/2026-12-13-suit-hanfu.sql
-- =============================================================

INSERT INTO item_template (code, name, category, slot, price, rarity, avatar_key, effect_json, description, stackable, enabled)
VALUES
  ('suit_hanfu', '古风汉服', 'wear', 'body', 50, 'common', 'suit_hanfu', NULL, '交领右衽+宽袖腰封+云纹刺绣，男款月白长袍、女款粉襦裙', 1, 1)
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
