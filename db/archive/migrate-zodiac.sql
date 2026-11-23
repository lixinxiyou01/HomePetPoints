-- =============================================================
-- 迁移：宠物形象升级为「十二生肖 · 初/中/高三阶段」
-- 适用于已有旧数据的 homepet_points 库；新建库直接导入 schema+seed 即可。
-- =============================================================
USE homepet_points;

-- 1) species 由固定 ENUM 改为字符串，容纳十二生肖键
ALTER TABLE pet_template MODIFY species VARCHAR(32) NOT NULL;

-- 2) 清理旧宠物相关数据（装备 → 行为日志 → 实例 → 形态 → 模板）
DELETE FROM pet_equipment;
DELETE FROM pet_action_log;
DELETE FROM user_pet;
DELETE FROM pet_stage;
DELETE FROM pet_template;
ALTER TABLE pet_template AUTO_INCREMENT = 1;
ALTER TABLE pet_stage AUTO_INCREMENT = 1;
ALTER TABLE user_pet AUTO_INCREMENT = 1;
ALTER TABLE pet_action_log AUTO_INCREMENT = 1;
ALTER TABLE pet_equipment AUTO_INCREMENT = 1;

-- 3) 十二生肖模板
INSERT INTO pet_template (code, name, species, rarity, price, description, default_avatar)
VALUES
  ('rat',     '子鼠·机灵', 'rat',     'common', 0,    '机灵的小老鼠，新手最贴心的伙伴', 'rat'),
  ('ox',      '丑牛·憨憨', 'ox',      'common', 120,  '踏实勤恳的小牛，稳稳的陪伴',     'ox'),
  ('tiger',   '寅虎·威风', 'tiger',   'rare',   260,  '虎头虎脑，勇气满满的小老虎',     'tiger'),
  ('rabbit',  '卯兔·软糯', 'rabbit',  'rare',   300,  '软软糯糯的长耳兔',               'rabbit'),
  ('dragon',  '辰龙·星辰', 'dragon',  'legend', 1200, '传说中自带星光的幼龙',           'dragon'),
  ('snake',   '巳蛇·灵动', 'snake',   'common', 150,  '滑溜溜的小青蛇，温柔又机灵',     'snake'),
  ('horse',   '午马·追风', 'horse',   'rare',   320,  '爱奔跑的小马驹，停不下来',       'horse'),
  ('goat',    '未羊·棉花', 'goat',    'common', 180,  '绵软的小羊，咩咩超治愈',         'goat'),
  ('monkey',  '申猴·顽皮', 'monkey',  'rare',   280,  '上蹿下跳的小皮猴',               'monkey'),
  ('rooster', '酉鸡·喔喔', 'rooster', 'common', 160,  '神气的小公鸡，每天叫醒你',       'rooster'),
  ('dog',     '戌狗·豆豆', 'dog',     'common', 140,  '忠心的小狗狗，摇尾巴等你回家',   'dog'),
  ('pig',     '亥猪·粉粉', 'pig',     'common', 200,  '粉嘟嘟的小猪，吃了睡睡了吃',     'pig');

-- 4) 三阶段形态
INSERT INTO pet_stage (pet_template_id, stage, level_min, level_max, avatar_key, unlock_desc)
SELECT t.id, s.stage, s.level_min, s.level_max,
       CONCAT(t.species, s.suffix),
       CASE s.stage WHEN 1 THEN '' WHEN 2 THEN 'Lv.5 进化' ELSE 'Lv.10 终极进化' END
FROM pet_template t
CROSS JOIN (
  SELECT 1 AS stage, 1 AS level_min, 4 AS level_max, '_baby' AS suffix
  UNION ALL SELECT 2, 5, 9, '_grown'
  UNION ALL SELECT 3, 10, 10, '_ultra'
) s;

-- 5) 给现有在册孩子补一只默认宠物（子鼠·机灵）
INSERT INTO user_pet (family_id, user_id, pet_template_id, pet_name, level, exp, satiety, mood, clean, last_calc_at, is_active)
SELECT u.family_id, u.id,
       (SELECT id FROM pet_template WHERE price = 0 ORDER BY id LIMIT 1),
       (SELECT name FROM pet_template WHERE price = 0 ORDER BY id LIMIT 1),
       1, 0, 100, 100, 100, NOW(), 1
FROM user u
WHERE u.role = 'child' AND u.status = 1
  AND NOT EXISTS (SELECT 1 FROM user_pet p WHERE p.user_id = u.id);

SELECT CONCAT('pet_template=', COUNT(*)) AS msg FROM pet_template
UNION ALL SELECT CONCAT('pet_stage=', COUNT(*)) FROM pet_stage
UNION ALL SELECT CONCAT('user_pet=', COUNT(*)) FROM user_pet;
