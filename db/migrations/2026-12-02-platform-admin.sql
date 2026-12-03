-- =============================================================
-- 2026-12-02 平台管理端（超级管理员）
--
-- 1) platform_admin  平台超管账号（独立于 family/user，不属于任何家庭）
-- 2) platform_log    超管操作流水（与家庭内部 audit_log 分开，避免混进家长的日志）
-- 3) family.status   家庭启用状态：1=正常，0=被平台禁用（禁用后全员无法登录）
--
-- 内置超管：administrator / Aa111111（bcrypt 存哈希；首次登录后请在页面里改掉）
-- 幂等：CREATE TABLE IF NOT EXISTS + 幂等 ALTER + INSERT ... WHERE NOT EXISTS
-- =============================================================

USE homepet_points;

-- -------------------------------------------------------------
-- 1. platform_admin 平台管理员
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_admin (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(32)     NOT NULL,
  password_hash VARCHAR(100)    NOT NULL,
  status        TINYINT         NOT NULL DEFAULT 1,       -- 1 正常 0 停用
  last_login_at DATETIME        NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 内置超级管理员（密码 Aa111111，bcrypt cost=10）
INSERT INTO platform_admin (username, password_hash, status)
SELECT 'administrator', '$2a$10$KigqCRJoGauSKK2ZqiTOWOztsbLUYMdvFGUcyTRvTuwPgOQyCgT8y', 1
  FROM DUAL
 WHERE NOT EXISTS (SELECT 1 FROM platform_admin WHERE username = 'administrator');

-- -------------------------------------------------------------
-- 2. platform_log 超管操作流水
--    target_* 记录被操作的家庭/成员；detail_json 存改动前后
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS platform_log (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id         BIGINT UNSIGNED NOT NULL,
  admin_name       VARCHAR(32)     NOT NULL,
  action           VARCHAR(40)     NOT NULL,              -- family.disable / family.enable / family.reset_owner_pwd
  target_family_id BIGINT UNSIGNED NULL,
  target_user_id   BIGINT UNSIGNED NULL,
  detail_json      JSON            NULL,
  ip               VARCHAR(45)     NULL,
  created_at       DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_family (target_family_id, created_at),
  KEY idx_created (created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 3. family.status 家庭启用状态
--    幂等：先查 information_schema，列已存在则跳过 ALTER
-- -------------------------------------------------------------
SET @ddl = (
  SELECT IF(COUNT(*) = 0,
    'ALTER TABLE family ADD COLUMN status TINYINT NOT NULL DEFAULT 1 COMMENT ''1=正常 0=平台禁用'' AFTER vacation_mode',
    'SELECT 1')
  FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = 'homepet_points' AND TABLE_NAME = 'family' AND COLUMN_NAME = 'status'
);
PREPARE stmt FROM @ddl; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- 核对：
-- SELECT id, username, status, created_at FROM platform_admin;
-- SELECT id, name, invite_code, status FROM family;
