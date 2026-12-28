-- =============================================================
-- HomePetPoints 家庭积分激励系统 · 数据库 Schema v1.0
-- MySQL 8.0 | utf8mb4_general_ci | InnoDB
-- 依据 PRD 第十章 10.2 节（核心 17 表）
-- 约定：主键 BIGINT UNSIGNED AUTO_INCREMENT；时间 DATETIME；
--       软删除用 deleted_at；积分/金额一律 INT 整数，禁止浮点。
-- 说明：不建 FOREIGN KEY 约束（family<->user 循环引用 + 软删除），
--       引用完整性由应用层保证；仅建业务索引。
-- =============================================================

SET NAMES utf8mb4;

CREATE DATABASE IF NOT EXISTS homepet_points
  DEFAULT CHARACTER SET utf8mb4
  DEFAULT COLLATE utf8mb4_general_ci;
USE homepet_points;

-- -------------------------------------------------------------
-- 1. family 家庭
-- -------------------------------------------------------------
CREATE TABLE family (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name               VARCHAR(30)     NOT NULL,
  invite_code        VARCHAR(12)     NOT NULL,   -- 家庭码：4~12 位字母/数字，可自定义，统一大写
  owner_user_id      BIGINT UNSIGNED NOT NULL,
  timezone           VARCHAR(40)     NOT NULL DEFAULT 'Asia/Shanghai',
  allow_child_redeem TINYINT         NOT NULL DEFAULT 1,
  auto_approve_cost  INT             NOT NULL DEFAULT 0,
  pet_decay_enabled  TINYINT         NOT NULL DEFAULT 1,
  vacation_mode      TINYINT         NOT NULL DEFAULT 0, -- 1=法定节假日不衰减（原「假期模式」）
  status             TINYINT         NOT NULL DEFAULT 1, -- 1=正常 0=平台禁用（禁用后全员无法登录）
  created_at         DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at         DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_invite_code (invite_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 2. user 成员
-- -------------------------------------------------------------
CREATE TABLE user (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id    BIGINT UNSIGNED NOT NULL,
  role         ENUM('owner','guardian','child') NOT NULL,
  nickname     VARCHAR(20)     NOT NULL,
  avatar_key   VARCHAR(64)     NOT NULL DEFAULT '',
  grade        TINYINT         NULL,
  password_hash VARCHAR(100)   NULL,
  pin_hash     VARCHAR(100)    NULL,
  status       TINYINT         NOT NULL DEFAULT 1,            -- 1 正常 0 停用
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_family_role (family_id, role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 3. account 积分账户（仅 child 持有）
-- -------------------------------------------------------------
CREATE TABLE account (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  balance     INT UNSIGNED    NOT NULL DEFAULT 0,
  total_earn  INT             NOT NULL DEFAULT 0,
  total_spend INT             NOT NULL DEFAULT 0,
  version     INT             NOT NULL DEFAULT 0,             -- 乐观锁
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user (user_id),
  CONSTRAINT chk_balance CHECK (balance >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 4. point_rule 积分规则
-- -------------------------------------------------------------
CREATE TABLE point_rule (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id    BIGINT UNSIGNED NOT NULL,
  name         VARCHAR(24)     NOT NULL,
  category     ENUM('study','life','sport','moral','chore','other') NOT NULL,
  direction    ENUM('add','deduct') NOT NULL,
  score        INT             NOT NULL,
  icon         VARCHAR(64)     NOT NULL DEFAULT '',
  daily_limit  INT             NOT NULL DEFAULT 0,             -- 当前周期内的次数上限（配合 limit_cycle），0=不限
  limit_cycle  ENUM('day','week') NOT NULL DEFAULT 'day',     -- day=每日上限, week=每周上限
  allow_apply  TINYINT         NOT NULL DEFAULT 0,             -- 孩子可否申请
  sort         INT             NOT NULL DEFAULT 0,
  enabled      TINYINT         NOT NULL DEFAULT 1,
  deleted_at   DATETIME        NULL,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_family (family_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 5. point_transaction 积分流水（唯一事实源，只追加）
-- -------------------------------------------------------------
CREATE TABLE point_transaction (
  id                 BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id          BIGINT UNSIGNED NOT NULL,
  user_id            BIGINT UNSIGNED NOT NULL,                -- 孩子
  rule_id            BIGINT UNSIGNED NULL,
  rule_name_snapshot VARCHAR(24)     NULL,
  delta              INT             NOT NULL,                -- 正负均可，禁止 0
  type               ENUM('grant','deduct','apply','redeem','refund','buy','adjust','bonus') NOT NULL,
  biz_type           VARCHAR(20)     NULL,                    -- redemption / buy_pet / buy_item / null
  biz_id             BIGINT UNSIGNED NULL,
  balance_after      INT             NOT NULL,
  biz_at             DATETIME        NULL,                     -- 业务归属时间（申请类=申请提交时间；空则用 created_at）
  remark             VARCHAR(100)    NULL,
  operator_id        BIGINT UNSIGNED NOT NULL,
  reversed_tx_id     BIGINT UNSIGNED NULL,                    -- 被撤销的原流水
  idempotency_key    VARCHAR(64)     NOT NULL,
  created_at         DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user_time (user_id, created_at),
  KEY idx_family_time (family_id, created_at),
  UNIQUE KEY uk_idem (idempotency_key)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 6. point_apply 加分申请
-- -------------------------------------------------------------
CREATE TABLE point_apply (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id   BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  rule_id     BIGINT UNSIGNED NOT NULL,
  score       INT             NOT NULL,                       -- 提交时规则分值快照
  status      ENUM('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  reviewed_by BIGINT UNSIGNED NULL,
  reviewed_at DATETIME        NULL,
  tx_id       BIGINT UNSIGNED NULL,                           -- 通过后生成的流水
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_family_status (family_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 7. reward 奖励库
-- -------------------------------------------------------------
CREATE TABLE reward (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id     BIGINT UNSIGNED NOT NULL,
  name          VARCHAR(30)     NOT NULL,
  cost          INT             NOT NULL,
  icon          VARCHAR(64)     NOT NULL DEFAULT '',
  description   VARCHAR(200)    NULL,
  stock         INT             NOT NULL DEFAULT -1,           -- -1 不限
  weekly_limit  INT             NOT NULL DEFAULT 0,            -- 0 不限
  need_fulfil   TINYINT         NOT NULL DEFAULT 1,            -- 是否需家长点「已完成」
  enabled       TINYINT         NOT NULL DEFAULT 1,
  sort          INT             NOT NULL DEFAULT 0,
  deleted_at    DATETIME        NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_family (family_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 8. redemption 兑换单
-- -------------------------------------------------------------
CREATE TABLE redemption (
  id                BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id         BIGINT UNSIGNED NOT NULL,
  user_id           BIGINT UNSIGNED NOT NULL,
  reward_id         BIGINT UNSIGNED NOT NULL,
  reward_name_snapshot VARCHAR(30) NOT NULL,
  cost              INT             NOT NULL,
  status            ENUM('pending','approved','rejected','cancelled','completed') NOT NULL DEFAULT 'pending',
  apply_tx_id       BIGINT UNSIGNED NOT NULL,                  -- 扣分流水
  refund_tx_id      BIGINT UNSIGNED NULL,                      -- 退分流水
  reason            VARCHAR(100)    NULL,
  reviewed_by       BIGINT UNSIGNED NULL,
  reviewed_at       DATETIME        NULL,
  completed_at      DATETIME        NULL,
  created_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at        DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_user_status (user_id, status),
  KEY idx_family_status (family_id, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 9. pet_template 宠物模板
-- -------------------------------------------------------------
CREATE TABLE pet_template (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code          VARCHAR(32)     NOT NULL,
  name          VARCHAR(20)     NOT NULL,
  species       VARCHAR(32)     NOT NULL,                       -- 物种：rat/ox/tiger/rabbit/dragon/snake/horse/goat/monkey/rooster/dog/pig + unicorn/panda
  rarity        ENUM('common','rare','epic','legend') NOT NULL DEFAULT 'common',
  price         INT             NOT NULL DEFAULT 0,             -- 领养价（子鼠 200）
  description   VARCHAR(200)    NOT NULL DEFAULT '',
  default_avatar VARCHAR(128)    NOT NULL DEFAULT '',
  enabled       TINYINT         NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 10. pet_stage 形态
-- -------------------------------------------------------------
CREATE TABLE pet_stage (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  pet_template_id BIGINT UNSIGNED NOT NULL,
  stage         TINYINT         NOT NULL,                      -- 1 幼年 / 2 成长 / 3 终极
  level_min     TINYINT         NOT NULL,
  level_max     TINYINT         NOT NULL,
  avatar_key    VARCHAR(128)    NOT NULL DEFAULT '',
  unlock_desc   VARCHAR(60)     NOT NULL DEFAULT '',
  PRIMARY KEY (id),
  KEY idx_template (pet_template_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 11. level_config 升级曲线
-- -------------------------------------------------------------
CREATE TABLE level_config (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  level        TINYINT         NOT NULL,                       -- 1~10
  exp_need     INT             NOT NULL,                       -- 升到下一级所需经验
  unlock_type  ENUM('none','stage','slot','color') NOT NULL DEFAULT 'none',
  unlock_ref   VARCHAR(40)     NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_level (level)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 12. user_pet 我的宠物
-- -------------------------------------------------------------
CREATE TABLE user_pet (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id     BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  pet_template_id BIGINT UNSIGNED NOT NULL,
  pet_name      VARCHAR(16)     NULL,
  level         TINYINT         NOT NULL DEFAULT 1,
  exp           INT             NOT NULL DEFAULT 0,
  satiety       TINYINT         NOT NULL DEFAULT 100,          -- 0~100，可降到 0
  mood          TINYINT         NOT NULL DEFAULT 100,
  clean         TINYINT         NOT NULL DEFAULT 100,
  color_key     VARCHAR(32)     NULL,
  display_stage TINYINT         NULL DEFAULT NULL,              -- 展示形象：NULL=跟随等级，1/2/3=自选已解锁形态
  slot_extra    TINYINT         NOT NULL DEFAULT 0,
  is_active     TINYINT         NOT NULL DEFAULT 1,            -- 当前出战
  last_calc_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  adopted_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  version       INT             NOT NULL DEFAULT 0,            -- 乐观锁
  PRIMARY KEY (id),
  KEY idx_user_active (user_id, is_active)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 13. item_template 道具模板
-- -------------------------------------------------------------
CREATE TABLE item_template (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code         VARCHAR(32)     NOT NULL,
  name         VARCHAR(20)     NOT NULL,
  category     ENUM('food','clean','toy','wear','appearance') NOT NULL,
  slot         VARCHAR(16)     NULL,                           -- 服装槽位 head/neck/back/body（extra 由穿戴时决定，不写在模板里）
  price        INT             NOT NULL DEFAULT 0,
  rarity       ENUM('common','rare','epic') NOT NULL DEFAULT 'common',
  effect_json  JSON            NULL,                           -- 如 {"satiety":15,"exp":8}
  avatar_key   VARCHAR(128)    NOT NULL DEFAULT '',
  description  VARCHAR(120)    NOT NULL DEFAULT '',
  stackable    TINYINT         NOT NULL DEFAULT 1,
  enabled      TINYINT         NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 14. inventory 背包
-- -------------------------------------------------------------
CREATE TABLE inventory (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id     BIGINT UNSIGNED NOT NULL,
  item_id     BIGINT UNSIGNED NOT NULL,
  qty         INT             NOT NULL DEFAULT 0,
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_item (user_id, item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 15. pet_equipment 穿戴
-- -------------------------------------------------------------
CREATE TABLE pet_equipment (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_pet_id   BIGINT UNSIGNED NOT NULL,
  item_id       BIGINT UNSIGNED NOT NULL,
  slot          VARCHAR(16)     NOT NULL COMMENT '佩戴位置：head/neck/back/body/extra',
  equipped_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pet_slot (user_pet_id, slot)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 15b. pet_color_unlock 已解锁配色（染色剂一次性解锁，之后可自由切换）
-- -------------------------------------------------------------
CREATE TABLE pet_color_unlock (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_pet_id   BIGINT UNSIGNED NOT NULL,
  color_key     VARCHAR(24)     NOT NULL,
  unlocked_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pet_color (user_pet_id, color_key),
  KEY idx_color_pet (user_pet_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='宠物已解锁配色';

-- -------------------------------------------------------------
-- 16. pet_action_log 互动记录
-- -------------------------------------------------------------
CREATE TABLE pet_action_log (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_pet_id   BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  action        ENUM('pat','feed','clean','play','dress','adopt','levelup') NOT NULL,
  item_id       BIGINT UNSIGNED NULL,
  exp_delta     INT             NOT NULL DEFAULT 0,
  effect_json   JSON            NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_pet (user_pet_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 17. audit_log 操作审计
-- -------------------------------------------------------------
CREATE TABLE audit_log (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id     BIGINT UNSIGNED NOT NULL,
  operator_id   BIGINT UNSIGNED NOT NULL,
  action        VARCHAR(40)     NOT NULL,                      -- rule.create / point.adjust ...
  target_type   VARCHAR(20)     NULL,
  target_id     BIGINT          NULL,
  before_json   JSON            NULL,
  after_json    JSON            NULL,
  ip            VARCHAR(45)     NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_family (family_id, created_at)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 18. badge_def 徽章定义（系统预设目录，每枚固定 3 级）
--     cond_json.tiers = 长度 3 的递增阈值数组，对应 铜/银/金
--     例：{"metric":"study","tiers":[20,60,150]}
--         {"action":"pat","tiers":[30,100,300]}
-- -------------------------------------------------------------
CREATE TABLE badge_def (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code         VARCHAR(32)     NOT NULL,                       -- 唯一标识，前端图 /assets/badges/<code>.svg
  name         VARCHAR(20)     NOT NULL,
  category     ENUM('points','habit','pet','exchange','collect','milestone') NOT NULL,
  cond_type    ENUM('total_earn','balance','rule_count','category_count','streak_days','streak_no_deduct',
                    'pet_level','pet_action','redeem_count','spend_total','item_collect','register_days','pet_count','pet_max_level_count','wear_owned') NOT NULL,
  cond_json    JSON            NOT NULL,                       -- 条件参数，tiers 为三级阈值
  description  VARCHAR(120)    NOT NULL DEFAULT '',
  sort         INT             NOT NULL DEFAULT 0,
  enabled      TINYINT         NOT NULL DEFAULT 1,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 19. user_badge 用户已得徽章（一徽章一行，level 记当前最高级）
--     level：0 未解锁 / 1 铜 / 2 银 / 3 金；只升不降
-- -------------------------------------------------------------
CREATE TABLE user_badge (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id     BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  badge_def_id  BIGINT UNSIGNED NOT NULL,
  level         TINYINT         NOT NULL DEFAULT 0,
  progress_json JSON            NULL,                          -- {"cur":18} 当前指标值
  earned_at     DATETIME        NULL,                          -- 首次解锁（升铜）时间
  upgraded_at   DATETIME        NULL,                          -- 最近升级时间
  is_new        TINYINT         NOT NULL DEFAULT 1,            -- 未读红点（解锁/升级置 1）
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_badge (user_id, badge_def_id),
  KEY idx_family_user (family_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 20. family_badge_setting 家庭徽章配置（开关 + 三级阈值覆盖）
--     全局阈值在 badge_def.cond_json.tiers；家长自定义后写本表 tiers_json。
--     tiers_json = NULL 表示跟随全局；有值时为长度 3 的递增整数数组（铜/银/金）。
-- -------------------------------------------------------------
CREATE TABLE family_badge_setting (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id   BIGINT UNSIGNED NOT NULL,
  badge_code  VARCHAR(32)     NOT NULL,
  enabled     TINYINT         NOT NULL DEFAULT 1,
  tiers_json  JSON            DEFAULT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uk_family_badge (family_id, badge_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 21. family_item_setting 家庭商城配置（覆盖全局 item_template）
--     全局模板是系统默认，家长在「商城管理」里改的是本家庭的覆盖值。
--     各列 SQL NULL = 跟随全局默认；无覆盖行 = 全部跟随。
--     effect_json 仅对 food/clean/toy 的消耗属性有意义，JSON 对象格式。
--     下架只影响商城展示与购买，背包里已购买的道具仍可使用/穿戴。
-- -------------------------------------------------------------
CREATE TABLE family_item_setting (
  family_id   BIGINT UNSIGNED NOT NULL,
  item_id     BIGINT UNSIGNED NOT NULL,
  price       INT             NULL,               -- NULL = 跟随全局
  enabled     TINYINT         NULL,               -- NULL = 跟随全局
  effect_json JSON            NULL,               -- NULL = 跟随全局
  description VARCHAR(120)    NULL,               -- NULL = 跟随全局
  updated_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (family_id, item_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 22. family_pet_setting 家庭宠物领养配置（覆盖全局 pet_template）
--     与 family_item_setting 同一套规则：SQL NULL = 跟随全局默认。
--     首只宠物由孩子首次登录时在十二生肖中免费自选（/pets/first-pick），不占售卖配置。
--     下架只影响商城展示与领养，已拥有的宠物不受影响。
-- -------------------------------------------------------------
CREATE TABLE family_pet_setting (
  family_id       BIGINT UNSIGNED NOT NULL,
  pet_template_id BIGINT UNSIGNED NOT NULL,
  price           INT             NULL,               -- NULL = 跟随全局
  enabled         TINYINT         NULL,               -- NULL = 跟随全局
  updated_at      DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (family_id, pet_template_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 23. quiz_bank 成语题库（古诗接句已改为 quiz_poem 现场出题，本表只剩 idiom）
--     题干里 ____ 为填空位；答案只在服务端使用，不下发客户端。
--     题库数据见 db/migrations/2026-11-21-quiz.sql（456 道成语题）。
-- -------------------------------------------------------------
CREATE TABLE quiz_bank (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  type        ENUM('poem','idiom') NOT NULL,
  title       VARCHAR(64)     NOT NULL DEFAULT '',   -- 诗名 / 成语
  author      VARCHAR(32)     NOT NULL DEFAULT '',   -- 作者（诗词）
  grade_min   TINYINT         NOT NULL DEFAULT 1,    -- 适用年级下限
  grade_max   TINYINT         NOT NULL DEFAULT 6,    -- 适用年级上限
  prompt      VARCHAR(255)    NOT NULL,              -- 题干，____ 为填空位
  answer      VARCHAR(64)     NOT NULL,              -- 正确答案
  hint        VARCHAR(255)    NOT NULL DEFAULT '',   -- 出处/释义
  `explain`   TEXT            NULL,                  -- 成语释义（讲解用，长文本）
  enabled     TINYINT         NOT NULL DEFAULT 1,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_type_prompt (type, prompt),
  KEY idx_type_grade (type, grade_min, grade_max, enabled)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 24. quiz_poem 小学必背古诗库（75 首 ∪ 80 首 + 教材增补，111 首）
--     只存「诗」，题目每次出题现场生成（随机诗 + 随机分句 + 随机挖上/下句）
--     数据见 db/migrations/2026-11-21-quiz-poem.sql
-- -------------------------------------------------------------
CREATE TABLE quiz_poem (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  title       VARCHAR(64)  NOT NULL,                  -- 诗题
  author      VARCHAR(32)  NOT NULL DEFAULT '',       -- 作者 / 出处
  grade       TINYINT      NOT NULL DEFAULT 2,        -- 建议年级 1~6，出题按年级放宽 1 级
  content     TEXT         NOT NULL,                  -- 全诗：段落换行分隔，分句用中文逗号
  note        VARCHAR(255) NOT NULL DEFAULT '',       -- 一句大意（现代汉语转述，刻意避开原句以防泄题）
  line_count  SMALLINT     NOT NULL DEFAULT 0,
  enabled     TINYINT      NOT NULL DEFAULT 1,
  created_at  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_poem (title, author, content(40)),
  KEY idx_grade (enabled, grade)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 25. quiz_attempt 答题记录
--     同一天同一类可重做（练习），但发分靠 point_transaction 幂等键
--     quiz:{userId}:{type}:{bizDate} 保证一天只入账一次。
-- -------------------------------------------------------------
CREATE TABLE quiz_attempt (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id   BIGINT UNSIGNED NOT NULL,
  user_id     BIGINT UNSIGNED NOT NULL,
  type        ENUM('math','poem','idiom','word','wordcraft') NOT NULL,
  biz_date    DATE            NOT NULL,              -- 北京时间自然日
  token_id    VARCHAR(32)     NULL,                  -- 本次题目票据 id（防重复提交/同题重交）
  grade       TINYINT         NULL,
  total       TINYINT         NOT NULL,
  correct     TINYINT         NOT NULL,
  pass_line   TINYINT         NOT NULL,
  awarded     SMALLINT        NOT NULL DEFAULT 0,    -- 本次实发积分，0=未达标/已发过
  detail_json JSON            NULL,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_token (token_id),
  KEY idx_user_type_date (user_id, type, biz_date),
  KEY idx_family_date (family_id, biz_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 26. quiz_wrong 错题本
--     答错自动入库；之后出题优先复测（最多 retestMax 道），复测答对 → status=fixed，
--     不再占用优先出题名额；再错一次自动回到 new 且 wrong_count+1。
-- -------------------------------------------------------------
CREATE TABLE quiz_wrong (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id       BIGINT UNSIGNED NOT NULL,
  user_id         BIGINT UNSIGNED NOT NULL,
  type            ENUM('math','poem','idiom','word','wordcraft') NOT NULL,
  qkey            CHAR(40)      NOT NULL,            -- sha1(type|归一化题干)，同题只存一条
  prompt          VARCHAR(255)  NOT NULL,            -- 题干（原样重出）
  answer          VARCHAR(64)   NOT NULL,            -- 正确答案
  options_json    JSON          NULL,                -- 选择题选项（原样重出）
  hint            VARCHAR(120)  NOT NULL DEFAULT '', -- 诗名作者（古诗题）
  note            VARCHAR(255)  NOT NULL DEFAULT '', -- 释义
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

-- -------------------------------------------------------------
-- 27. quiz_word 英语单词库（按年级 1~6 分组）
--     出题现场挖空「中文释义（a_p_e）」，孩子补全并写出完整单词；
--     word 不区分大小写比对（normKey 统一小写、去空格）。
--     数据见 db/migrations/2026-11-25-quiz-word.sql
-- -------------------------------------------------------------
CREATE TABLE quiz_word (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  word        VARCHAR(32)     NOT NULL,              -- 英文单词
  meaning     VARCHAR(64)     NOT NULL,              -- 中文释义
  grade       TINYINT         NOT NULL DEFAULT 1,    -- 适用年级 1~6
  enabled     TINYINT         NOT NULL DEFAULT 1,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_word_grade (word, grade),
  KEY idx_grade (enabled, grade)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 28. quiz_wordcraft 识字组词题库（按年级 1~6 分组）
--     一个常用词 + 挖掉的字 + 3 个同音/形近干扰字；题面形如「花（ ）」，四选一。
--     干扰字由人工校对，保证只有正确答案能组成该词语。
--     数据见 db/migrations/2026-11-28-quiz-wordcraft.sql
-- -------------------------------------------------------------
CREATE TABLE quiz_wordcraft (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  word        VARCHAR(16)     NOT NULL,              -- 完整词语
  answer      CHAR(1)         NOT NULL,              -- 挖掉的字（正确答案）
  distractors JSON            NOT NULL,              -- 3 个干扰字，如 ["圆","原","员"]
  meaning     VARCHAR(64)     NOT NULL DEFAULT '',   -- 词语释义（答题时作提示）
  grade       TINYINT         NOT NULL DEFAULT 1,    -- 适用年级 1~6
  enabled     TINYINT         NOT NULL DEFAULT 1,
  created_at  DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_word_grade (word, grade),
  KEY idx_grade (enabled, grade)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 29. quiz_draft 答题进度草稿
--     每答一题写一次，孩子中途退出下次进来接着答同一张卷子；
--     同一孩子+题型+自然日一条，交卷成功 / 换一批题时删除。
--     token 是本次题面的密封票据：过期也能解出原题，重签有效期即可，题目不变。
-- -------------------------------------------------------------
CREATE TABLE quiz_draft (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id    BIGINT UNSIGNED NOT NULL,
  user_id      BIGINT UNSIGNED NOT NULL,
  type         ENUM('math','poem','idiom','word','wordcraft') NOT NULL,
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

-- -------------------------------------------------------------
-- 30. platform_admin 平台超级管理员（不属于任何家庭）
--     内置 administrator，密码 bcrypt 存哈希；与家长的 user 表完全隔离，
--     超管 Token 带 scope=admin，普通接口的 authenticate 会拒绝。
-- -------------------------------------------------------------
CREATE TABLE platform_admin (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  username      VARCHAR(32)     NOT NULL,
  password_hash VARCHAR(100)    NOT NULL,
  status        TINYINT         NOT NULL DEFAULT 1,       -- 1 正常 0 停用
  last_login_at DATETIME        NULL,
  created_at    DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- -------------------------------------------------------------
-- 31. platform_log 超管操作流水（与家庭内部 audit_log 分开）
-- -------------------------------------------------------------
CREATE TABLE platform_log (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  admin_id         BIGINT UNSIGNED NOT NULL,
  admin_name       VARCHAR(32)     NOT NULL,
  action           VARCHAR(40)     NOT NULL,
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
-- 32. wishlist 心愿单（孩子想要的道具/宠物，商城与宠物页显示攒分进度）
-- -------------------------------------------------------------
CREATE TABLE wishlist (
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

-- -------------------------------------------------------------
-- 33. daily_flip 每日翻牌小惊喜（每人每天一条；累计翻满 7 天开一次宝箱）
-- -------------------------------------------------------------
CREATE TABLE daily_flip (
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

-- -------------------------------------------------------------
-- 34. daily_event 宠物每日小事件（每人每天一条，首次打开宠物页生成）
-- -------------------------------------------------------------
CREATE TABLE daily_event (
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

-- -------------------------------------------------------------
-- 35. user_scene 场景装扮（已解锁场景 + 当前启用；默认 meadow 免费）
-- -------------------------------------------------------------
CREATE TABLE user_scene (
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

-- -------------------------------------------------------------
-- 36. user_milestone 成长回忆册（自动记录关键第一次）
-- -------------------------------------------------------------
CREATE TABLE user_milestone (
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

-- -------------------------------------------------------------
-- 37. pet_wish 宠物今日心愿（每只宠物每天一个，用对应道具互动即实现）
-- -------------------------------------------------------------
CREATE TABLE pet_wish (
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

-- -------------------------------------------------------------
-- 38. parent_praise 家长表扬卡（孩子端烟花展示，ack 后不再提示）
-- -------------------------------------------------------------
CREATE TABLE parent_praise (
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

-- -------------------------------------------------------------
-- 39. daily_box 每日登录盲盒（每人每天第一次进系统拆一次，随机得一个商城道具）
-- -------------------------------------------------------------
CREATE TABLE daily_box (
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
