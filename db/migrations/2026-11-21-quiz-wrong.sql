-- 错题本：孩子答错的题自动入库，之后出题优先复测；复测答对标记 fixed，不再优先
-- 幂等：可重复执行
USE homepet_points;

CREATE TABLE IF NOT EXISTS quiz_wrong (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id       BIGINT UNSIGNED NOT NULL,
  user_id         BIGINT UNSIGNED NOT NULL,
  type            ENUM('math','poem','idiom') NOT NULL,
  qkey            CHAR(40)      NOT NULL,            -- sha1(type|归一化题干)：同一道题只存一条
  prompt          VARCHAR(255)  NOT NULL,            -- 题干（原样重出）
  answer          VARCHAR(64)   NOT NULL,            -- 正确答案
  options_json    JSON          NULL,                -- 选择题选项（原样重出，保证同题同选项）
  hint            VARCHAR(120)  NOT NULL DEFAULT '', -- 诗名作者（古诗题）
  note            VARCHAR(255)  NOT NULL DEFAULT '', -- 释义（复测时可直接看）
  ref_id          BIGINT UNSIGNED NULL,              -- quiz_poem.id / quiz_bank.id
  wrong_count     SMALLINT      NOT NULL DEFAULT 1,  -- 累计答错次数
  status          ENUM('new','fixed') NOT NULL DEFAULT 'new',
  first_wrong_at  DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  last_wrong_at   DATETIME      NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fixed_at        DATETIME      NULL,
  last_attempt_id BIGINT UNSIGNED NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_qkey (user_id, qkey),
  KEY idx_user_status (user_id, status, last_wrong_at),
  KEY idx_family (family_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- quiz_bank.explain（成语释义）在早期库里缺失，补齐（新库 schema.sql 已含）
SET @has_explain := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
   WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'quiz_bank' AND COLUMN_NAME = 'explain'
);
SET @sql := IF(@has_explain = 0,
  'ALTER TABLE quiz_bank ADD COLUMN `explain` TEXT NULL AFTER hint',
  'SELECT 1');
PREPARE st FROM @sql; EXECUTE st; DEALLOCATE PREPARE st;
