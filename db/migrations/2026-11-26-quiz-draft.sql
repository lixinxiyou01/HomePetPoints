-- 答题进度草稿：孩子答到一半退出，下次进来接着答同一张卷子
--   同一孩子 + 题型 + 自然日 只有一条；交卷成功 / 换一批题时删除
--   token 存本次题面的密封票据（含答案），过期也能解出来原题重签，题目不会变形
-- 幂等：可重复执行
USE homepet_points;

CREATE TABLE IF NOT EXISTS quiz_draft (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id    BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  type         ENUM('math','poem','idiom','word') NOT NULL,
  biz_date     DATE            NOT NULL,              -- 北京时间自然日
  token        MEDIUMTEXT      NOT NULL,              -- 本次题面票据（过期后原样重签）
  answers_json JSON            NULL,                  -- 已填答案，按题号下标
  cur          TINYINT         NOT NULL DEFAULT 0,    -- 当前题号（0 基）
  answered     TINYINT         NOT NULL DEFAULT 0,    -- 已答题数
  total        TINYINT         NOT NULL DEFAULT 0,    -- 本次题目总数
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_type_day (user_id, type, biz_date),
  KEY idx_date (biz_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
