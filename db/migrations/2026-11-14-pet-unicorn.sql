-- -------------------------------------------------------------
-- 2026-11-14 新增传说级宠物：独角兽·闪闪（unicorn）
-- 适用：已有数据库增量升级；可重复执行
-- 说明：宠物形象由前端按 species + 阶段后缀取图
--       少年 unicorn.png / 幼年 unicorn-1.png / 成年 unicorn-3.png
--       套装 unicorn-<suit>.png / unicorn-3-<suit>.png
-- -------------------------------------------------------------
INSERT INTO pet_template (code, name, species, rarity, price, description, default_avatar, enabled)
VALUES ('unicorn', '独角兽·闪闪', 'unicorn', 'legend', 50,
        '传说中踏着星光而来的独角兽，彩虹鬃毛会随心情流动', 'unicorn', 1)
ON DUPLICATE KEY UPDATE
  name           = VALUES(name),
  species        = VALUES(species),
  rarity         = VALUES(rarity),
  price          = VALUES(price),
  description    = VALUES(description),
  default_avatar = VALUES(default_avatar),
  enabled        = 1;

INSERT INTO pet_stage (pet_template_id, stage, level_min, level_max, avatar_key, unlock_desc)
SELECT t.id, s.stage, s.level_min, s.level_max, CONCAT(t.species, s.suffix),
       CASE s.stage WHEN 1 THEN '' WHEN 2 THEN 'Lv.5 进化' ELSE 'Lv.10 终极进化' END
FROM pet_template t
CROSS JOIN (
  SELECT 1 AS stage, 1 AS level_min, 4 AS level_max, '_baby' AS suffix
  UNION ALL SELECT 2, 5, 9, '_grown'
  UNION ALL SELECT 3, 10, 10, '_ultra'
) s
WHERE t.code = 'unicorn'
  AND NOT EXISTS (
    SELECT 1 FROM (SELECT pet_template_id, stage FROM pet_stage) ps
    WHERE ps.pet_template_id = t.id AND ps.stage = s.stage
  );

-- 校验：应输出 1 行，stages = 3，rarity = legend，price = 50
SELECT t.code, t.name, t.rarity, t.price, COUNT(ps.id) AS stages
FROM pet_template t
LEFT JOIN pet_stage ps ON ps.pet_template_id = t.id
WHERE t.code = 'unicorn'
GROUP BY t.id, t.code, t.name, t.rarity, t.price;
