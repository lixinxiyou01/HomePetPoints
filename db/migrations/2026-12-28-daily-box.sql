-- =============================================================
-- 2026-12-28 每日登录盲盒
--
-- 新增表：
--   daily_box  每个孩子每天第一次进入系统拆一次盲盒，随机获得一个商城道具
--              （按价格加权：越贵越难得）；unique(user_id, biz_date) 保证一天一次
--
-- 幂等：CREATE TABLE IF NOT EXISTS，可重复执行。
-- =============================================================

USE homepet_points;

CREATE TABLE IF NOT EXISTS daily_box (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id     BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  biz_date      DATE            NOT NULL,
  item_id       BIGINT UNSIGNED NOT NULL,
  item_code     VARCHAR(32)     NOT NULL DEFAULT '',
  item_name     VARCHAR(40)     NOT NULL,
  item_category VARCHAR(16)     NOT NULL DEFAULT '',
  item_price    INT             NOT NULL DEFAULT 0,
  item_rarity   VARCHAR(16)     NOT NULL DEFAULT 'common',
  avatar_key    VARCHAR(48)     NOT NULL DEFAULT '',
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_day (user_id, biz_date),
  KEY idx_family (family_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 核对：SHOW TABLES LIKE 'daily_box';
