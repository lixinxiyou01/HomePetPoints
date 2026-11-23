-- =============================================================
-- 家庭商城配置表（2026-11-11）
-- 用途：给「已存在」的 homepet_points 库补建 family_item_setting。
--      新库无需本文件（db/schema.sql 已内含）；本文件可重复执行（幂等）。
-- 背景：item_template 是全局模板（默认价格/效果），家长在「商城管理」里
--      改的上下架 / 价格 / 消耗属性只对本家庭生效，通过本表覆盖，
--      不修改全局模板，也不会影响其他家庭或让 seed.sql 与运行时分叉。
-- 执行：mysql -u root -p homepet_points < db/migrations/2026-11-11-family-item-setting.sql
-- =============================================================

USE homepet_points;

CREATE TABLE IF NOT EXISTS family_item_setting (
  family_id   BIGINT UNSIGNED NOT NULL,
  item_id     BIGINT UNSIGNED NOT NULL,
  price       INT             NULL,
  enabled     TINYINT         NULL,
  effect_json JSON            NULL,
  description VARCHAR(120)    NULL,
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (family_id, item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
