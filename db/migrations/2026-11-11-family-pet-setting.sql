-- =============================================================
-- 家庭宠物领养配置表（2026-11-11）
-- 用途：给「已存在」的 homepet_points 库补建 family_pet_setting。
--      家长在「商城管理 → 宠物」里改的领养价 / 上下架只对本家庭生效，
--      存在这张覆盖表里，不修改全局 pet_template，也不影响其他家庭。
-- 新库无需本文件（db/schema.sql 已内含）；本文件可重复执行（幂等）。
-- 执行：mysql -u root -p homepet_points < db/migrations/2026-11-11-family-pet-setting.sql
-- =============================================================

USE homepet_points;

CREATE TABLE IF NOT EXISTS family_pet_setting (
  family_id       BIGINT UNSIGNED NOT NULL,
  pet_template_id BIGINT UNSIGNED NOT NULL,
  price           INT             NULL,               -- NULL = 跟随全局
  enabled         TINYINT         NULL,               -- NULL = 跟随全局
  updated_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (family_id, pet_template_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
