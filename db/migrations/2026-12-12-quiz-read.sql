-- -------------------------------------------------------------
-- 阅读理解题库（第 6 类题型 read）
--   一篇短文可拆成多个「题组」（set_no 1..n），每组 5 题，针对不同段落/不同角度。
--   排重粒度是**题组**而不是篇：同一篇的不同段落出不同题，不算重复。
--   一天 2 组共 10 题，达标 9 题；同一天的两组必须来自不同篇（不然孩子一天读两遍同一篇）。
--   每组题量配比固定：1 字词 + 2 提取 + 1 推断 + 1 主旨，顺序固定。
--
--   正文必须下发（孩子要读），所以正文里不能出现任何答案标记；
--   选项与正确答案仍走票据，判分在服务端。
--
--   30 天不重复靠 quiz_read_set_log 记录「谁哪天做过哪篇的第几组」，
--   选题时排除最近 30 天出现过的题组；某年级题组出完后按最早出现时间轮转。
--
--   数据来源：db/quiz-read/grade{1..6}.json，用 tools/import-quiz-read.js 导入。
-- -------------------------------------------------------------
CREATE TABLE IF NOT EXISTS quiz_passage (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  grade       TINYINT         NOT NULL,               -- 适用年级 1~6
  title       VARCHAR(40)     NOT NULL,               -- 篇名（家长端/错题本展示用）
  body        TEXT            NOT NULL,               -- 短文正文（段落用 \n 分隔）
  char_count  SMALLINT        NOT NULL DEFAULT 0,     -- 正文字数（不含标点）
  tag         VARCHAR(20)     NOT NULL DEFAULT '',    -- 题材：动物/校园/家庭/自然/品德/科学
  enabled     TINYINT         NOT NULL DEFAULT 1,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_title_grade (title, grade),
  KEY idx_grade (enabled, grade)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS quiz_read_question (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  passage_id  BIGINT UNSIGNED NOT NULL,
  set_no      TINYINT         NOT NULL DEFAULT 1,     -- 题组号：同一篇的不同组针对不同段落/角度
  focus       VARCHAR(60)     NOT NULL DEFAULT '',    -- 本组聚焦点，如「第1段·种橡果的经过」
  seq         TINYINT         NOT NULL,               -- 1~5，组内固定顺序
  dim         ENUM('word','extract','infer','theme') NOT NULL,  -- 考察维度
  qtype       ENUM('choice','judge','blank')          NOT NULL DEFAULT 'choice',
  prompt      VARCHAR(200)    NOT NULL,               -- 题干
  options     JSON            NOT NULL,               -- 选项数组；judge 为 ["对","错"]
  answer      VARCHAR(64)     NOT NULL,               -- 正确答案文本（与选项逐字一致）
  `explain`   VARCHAR(300)    NOT NULL DEFAULT '',    -- 讲解：说明依据在原文哪一句（explain 是 MySQL 关键字，引用时必须加反引号）
  enabled     TINYINT         NOT NULL DEFAULT 1,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_passage_set_seq (passage_id, set_no, seq),
  KEY idx_passage_set (passage_id, set_no)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- 已出过的题组：选题时排除最近 30 天内的记录，保证 30 天不重复
CREATE TABLE IF NOT EXISTS quiz_read_set_log (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  passage_id  BIGINT UNSIGNED NOT NULL,
  set_no      TINYINT         NOT NULL DEFAULT 1,
  biz_date    DATE            NOT NULL,               -- 北京时间自然日
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user_date (user_id, biz_date),
  KEY idx_user_set (user_id, passage_id, set_no),
  KEY idx_date (biz_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;
