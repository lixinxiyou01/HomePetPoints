-- 2026-11-20 家长可自定义徽章铜/银/金阶段目标
-- 全局默认阈值仍在 badge_def.cond_json.tiers；本列存家庭覆盖，NULL = 跟随全局。
-- 幂等：先查 information_schema，列已存在则跳过 ALTER。
SET @col := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE()
     AND TABLE_NAME = 'family_badge_setting'
     AND COLUMN_NAME = 'tiers_json'
);
SET @ddl := IF(@col = 0,
  'ALTER TABLE family_badge_setting ADD COLUMN tiers_json JSON DEFAULT NULL AFTER enabled',
  'DO 0'
);
PREPARE stmt FROM @ddl;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;
