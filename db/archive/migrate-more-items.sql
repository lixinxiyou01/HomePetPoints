-- -------------------------------------------------------------
-- 扩充食品 / 用品道具（各 5 件）
-- 目的：原来只有 3 种食品 + 3 种用品，喂食/清洁/玩耍的弹窗里翻不出花，
--       不同价位段也缺失（8 分到 80 分之间是空的），孩子攒分没有中间目标
-- 效果字段沿用 services/pet.js interact 支持的 satiety / mood / clean / exp
-- 幂等：可重复执行
-- -------------------------------------------------------------
INSERT INTO item_template (code, name, category, slot, price, rarity, avatar_key, effect_json, description)
VALUES
  -- 食品 ------------------------------------------------------
  ('carrot',  '脆脆胡萝卜', 'food', NULL, 4,  'common', 'carrot',  '{"satiety":12,"mood":3,"exp":6}',  '饱食+12，心情+3，经验+6'),
  ('apple',   '红苹果',     'food', NULL, 7,  'common', 'apple',   '{"satiety":16,"mood":6,"exp":7}',  '饱食+16，心情+6，经验+7'),
  ('pudding', '布丁',       'food', NULL, 13, 'common', 'pudding', '{"satiety":20,"mood":16,"exp":10}','饱食+20，心情+16，经验+10'),
  ('bone',    '香烤骨头',   'food', NULL, 24, 'rare',   'bone',    '{"satiety":36,"mood":12,"exp":18}','饱食+36，心情+12，经验+18'),
  ('can',     '营养罐头',   'food', NULL, 41, 'epic',   'can',     '{"satiety":55,"mood":18,"exp":28}','饱食+55，心情+18，经验+28'),
  -- 用品 ------------------------------------------------------
  ('comb',     '小梳子',   'clean', NULL, 5,  'common', 'comb',     '{"clean":20,"mood":4,"exp":6}',  '清洁+20，心情+4，经验+6'),
  ('yarn',     '毛线球',   'toy',    NULL, 11, 'common', 'yarn',     '{"mood":24,"exp":11}',           '心情+24，经验+11'),
  ('shampoo',  '泡泡浴液', 'clean',  NULL, 14, 'common', 'shampoo',  '{"clean":55,"exp":12}',          '清洁+55，经验+12'),
  ('frisbee',  '飞盘',     'toy',    NULL, 17, 'rare',   'frisbee',  '{"mood":30,"exp":15}',           '心情+30，经验+15'),
  ('musicbox', '音乐盒',   'toy',    NULL, 48, 'rare',   'musicbox', '{"mood":48,"exp":22}',           '心情+48，经验+22')
ON DUPLICATE KEY UPDATE
  name        = VALUES(name),
  category    = VALUES(category),
  price       = VALUES(price),
  rarity      = VALUES(rarity),
  avatar_key  = VALUES(avatar_key),
  effect_json = VALUES(effect_json),
  description = VALUES(description),
  enabled     = 1;
