-- =============================================================
-- 晚礼服套装上架（2026-12-26）
-- 用途：给「已存在」的 homepet_points 库上架 1 件装扮道具。
--       第 8 套套装，普通品质、50 分（与「冬日毛线装 / 学院学生装 / 古风汉服」同级）。
--       立绘走 public/assets/pets/3d/<species>[-3]-evening.png（19 物种 × 少年/成年 = 38 张）。
--       款式：男款黑色西装礼服（鼠牛虎羊龙马猴鸡狗熊猫龟 + 卡皮巴拉），
--             女款深蓝星空及地长裙（兔蛇猪独角兽灵狐布偶猫松鼠）。
-- 顺带修复：小马少年期「冬装 / 圣诞装」四足 → 双足（改图，无 SQL）。
-- 新库无需本文件（db/seed.sql 已内含）；本文件可重复执行（幂等）。
-- 执行：mysql -h127.0.0.1 -P3366 -uroot -p homepet_points < db/migrations/2026-12-26-suit-evening.sql
-- =============================================================

INSERT INTO item_template (code, name, category, slot, price, rarity, avatar_key, effect_json, description, stackable, enabled)
VALUES
  ('suit_evening', '晚礼服', 'wear', 'body', 50, 'common', 'suit_evening', NULL, '黑色西装+白衬衫+黑领结，女款深蓝星空及地长裙+白披肩', 1, 1)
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
