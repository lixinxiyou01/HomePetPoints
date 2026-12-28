-- =============================================================
-- 2026-12-28 趣味性 & 粘性增强（第一批 10 项玩法）
--
-- 新增表：
--   wishlist        心愿单（孩子想要的道具/宠物）
--   daily_flip      每日翻牌小惊喜（每人每天一条，含 7 天累计宝箱）
--   daily_event     宠物每日小事件（每人每天一条）
--   user_scene      场景装扮：已解锁场景 + 当前启用
--   user_milestone  成长回忆册（自动记录关键第一次）
--   pet_wish        宠物今日心愿（每只宠物每天一个）
--   parent_praise   家长表扬卡（孩子端烟花展示，ack 后不再提示）
--
-- 幂等：全部 CREATE TABLE IF NOT EXISTS，可重复执行。
-- =============================================================

USE homepet_points;

CREATE TABLE IF NOT EXISTS wishlist (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  family_id   BIGINT UNSIGNED NOT NULL,
  kind        ENUM('item','pet') NOT NULL,
  ref_id      BIGINT UNSIGNED NOT NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_kind_ref (user_id, kind, ref_id),
  KEY idx_family (family_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS daily_flip (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id    BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  biz_date     DATE            NOT NULL,
  reward_kind  ENUM('points','mood','sticker') NOT NULL DEFAULT 'points',
  reward_value INT             NOT NULL DEFAULT 0,
  reward_text  VARCHAR(80)     NOT NULL DEFAULT '',
  icon         VARCHAR(16)     NOT NULL DEFAULT '',
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_day (user_id, biz_date),
  KEY idx_family (family_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS daily_event (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id    BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  biz_date     DATE            NOT NULL,
  event_key    VARCHAR(24)     NOT NULL,
  title        VARCHAR(40)     NOT NULL,
  text         VARCHAR(160)    NOT NULL,
  icon         VARCHAR(16)     NOT NULL DEFAULT '',
  reward_kind  VARCHAR(16)     NULL,
  reward_value INT             NOT NULL DEFAULT 0,
  reward_text  VARCHAR(60)     NOT NULL DEFAULT '',
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_day (user_id, biz_date),
  KEY idx_family (family_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS user_scene (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id   BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  scene_key   VARCHAR(24)     NOT NULL,
  active      TINYINT         NOT NULL DEFAULT 0,
  unlocked_at DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_scene (user_id, scene_key),
  KEY idx_user_active (user_id, active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS user_milestone (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id   BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  kind        VARCHAR(24)     NOT NULL,
  ref_key     VARCHAR(48)     NOT NULL,
  title       VARCHAR(60)     NOT NULL,
  detail      VARCHAR(160)    NOT NULL DEFAULT '',
  icon        VARCHAR(16)     NOT NULL DEFAULT '',
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_kind_ref (user_id, kind, ref_key),
  KEY idx_user_time (user_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS pet_wish (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id    BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  user_pet_id  BIGINT UNSIGNED NOT NULL,
  biz_date     DATE            NOT NULL,
  item_id      BIGINT UNSIGNED NOT NULL,
  item_code    VARCHAR(32)     NOT NULL DEFAULT '',
  item_name    VARCHAR(20)     NOT NULL,
  item_category VARCHAR(16)    NOT NULL,
  fulfilled    TINYINT         NOT NULL DEFAULT 0,
  fulfilled_at DATETIME        NULL,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pet_day (user_pet_id, biz_date),
  KEY idx_family (family_id),
  KEY idx_user_day (user_id, biz_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS parent_praise (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id   BIGINT UNSIGNED NOT NULL,
  parent_id   BIGINT UNSIGNED NOT NULL,
  child_id    BIGINT UNSIGNED NOT NULL,
  message     VARCHAR(120)    NOT NULL,
  icon        VARCHAR(16)     NOT NULL DEFAULT '🌟',
  acked       TINYINT         NOT NULL DEFAULT 0,
  acked_at    DATETIME        NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_child_acked (child_id, acked),
  KEY idx_family (family_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 核对：
-- SHOW TABLES LIKE 'wishlist'; SHOW TABLES LIKE 'daily_flip'; SHOW TABLES LIKE 'daily_event';
-- SHOW TABLES LIKE 'user_scene'; SHOW TABLES LIKE 'user_milestone'; SHOW TABLES LIKE 'pet_wish';
-- SHOW TABLES LIKE 'parent_praise';
