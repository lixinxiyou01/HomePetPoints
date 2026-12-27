-- =============================================================
-- 2026-12-27 宠物展示形象（升级解锁往期形态后孩子可自选展示）
--
-- 需求：宠物升级后解锁了多个阶段的形象，让孩子自己选择使用哪个阶段的形象展示。
-- 口径：
--   · user_pet.display_stage NULL = 跟随当前等级形态（默认，升级自动换新形态）
--     1/2/3 = 自选展示某个已解锁（≤ 当前等级形态）的往期形象，纯外观，不影响等级/衰减/穿戴限制
--   · 升到新形态时后端把 display_stage 清回 NULL（回到跟随当前形态），旧选择不残留
--
-- 幂等：先查 information_schema，列已存在则跳过 ALTER。
-- =============================================================

USE homepet_points;

SET @col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'user_pet'
     AND COLUMN_NAME = 'display_stage'
);
SET @ddl := IF(@col = 0,
  'ALTER TABLE user_pet ADD COLUMN display_stage TINYINT NULL DEFAULT NULL COMMENT ''展示形象阶段：NULL=跟随当前等级形态，1/2/3=自选已解锁形态'' AFTER color_key',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;

-- 核对：
-- SHOW COLUMNS FROM user_pet LIKE 'display_stage';
-- SELECT id, pet_name, level, display_stage FROM user_pet ORDER BY id DESC LIMIT 5;
