-- =============================================================
-- 徽章系统迁移（2026-10-30）
-- 用途：给「已存在」的 homepet_points 库补建徽章三表并灌种子。
-- 新库无需本文件（db/schema.sql + db/seed.sql 已内含）；本文件可重复执行（幂等）。
-- 执行：mysql -u root -p homepet_points < db/migrations/2026-10-30-badge-system.sql
-- =============================================================

USE homepet_points;

CREATE TABLE IF NOT EXISTS badge_def (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  code         VARCHAR(32)     NOT NULL,
  name         VARCHAR(20)     NOT NULL,
  category     ENUM('points','habit','pet','exchange','collect','milestone') NOT NULL,
  cond_type    ENUM('total_earn','balance','rule_count','category_count','streak_days','streak_no_deduct',
                    'pet_level','pet_action','redeem_count','spend_total','item_collect','register_days') NOT NULL,
  cond_json    JSON            NOT NULL,
  description  VARCHAR(120)    NOT NULL DEFAULT '',
  sort         INT             NOT NULL DEFAULT 0,
  enabled      TINYINT         NOT NULL DEFAULT 1,
  created_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS user_badge (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id     BIGINT UNSIGNED NOT NULL,
  user_id       BIGINT UNSIGNED NOT NULL,
  badge_def_id  BIGINT UNSIGNED NOT NULL,
  level         TINYINT         NOT NULL DEFAULT 0,
  progress_json JSON            NULL,
  earned_at     DATETIME        NULL,
  upgraded_at   DATETIME        NULL,
  is_new        TINYINT         NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_user_badge (user_id, badge_def_id),
  KEY idx_family_user (family_id, user_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS family_badge_setting (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  family_id   BIGINT UNSIGNED NOT NULL,
  badge_code  VARCHAR(32)     NOT NULL,
  enabled     TINYINT         NOT NULL DEFAULT 1,
  PRIMARY KEY (id),
  UNIQUE KEY uk_family_badge (family_id, badge_code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO badge_def (code, name, category, cond_type, cond_json, description, sort, enabled)
VALUES
  ('point_winner', '积分赢家', 'points',    'total_earn',     '{"tiers":[500,2000,5000]}',              '累计获得积分达到目标',           1, 1),
  ('rich_kid',     '小富翁',   'points',    'balance',        '{"tiers":[200,500,1000]}',              '账户余额达到目标',               2, 1),
  ('bookworm',     '好学宝宝', 'habit',     'category_count', '{"metric":"study","tiers":[20,60,150]}',  '学习类规则累计打卡达到目标',   3, 1),
  ('athlete',      '运动健将', 'habit',     'category_count', '{"metric":"sport","tiers":[20,60,150]}',  '运动类规则累计打卡达到目标',   4, 1),
  ('pet_buddy',    '宠物伙伴', 'pet',       'pet_action',     '{"action":"pat","tiers":[30,100,300]}', '抚摸宠物累计次数达到目标',       5, 1),
  ('streak_earn',  '坚持打卡', 'habit',     'streak_days',    '{"tiers":[7,30,100]}',                  '连续获得积分的天数达到目标',     6, 1),
  ('exchanger',    '兑换达人', 'exchange',  'redeem_count',   '{"tiers":[5,20,50]}',                   '完成兑换的次数达到目标',         7, 1),
  ('pet_master',   '神兽养成', 'pet',       'pet_level',      '{"tiers":[3,6,10]}',                    '宠物等级达到目标（3/6/10 级对齐三形态）', 8, 1),
  ('collector',    '百宝箱',   'collect',   'item_collect',   '{"tiers":[10,25,40]}',                  '收集不同道具的种类达到目标',     9, 1),
  ('month_old',    '满月会员', 'milestone', 'register_days',  '{"tiers":[30,100,365]}',                '加入家庭的天数达到目标',         10, 1),
  ('no_deduct',    '乖宝宝',   'habit',     'streak_no_deduct','{"tiers":[7,30,100]}',                 '连续没有扣分的天数达到目标',     11, 1),
  ('shopper',      '购物狂',   'exchange',  'spend_total',    '{"tiers":[500,2000,5000]}',             '累计兑换花费的积分达到目标',     12, 1)
ON DUPLICATE KEY UPDATE
  name        = VALUES(name),
  category    = VALUES(category),
  cond_type   = VALUES(cond_type),
  cond_json   = VALUES(cond_json),
  description = VALUES(description),
  sort        = VALUES(sort),
  enabled     = VALUES(enabled);
