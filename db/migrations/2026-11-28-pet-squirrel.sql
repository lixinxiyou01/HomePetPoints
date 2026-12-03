-- 新增宠物：松鼠·蓬蓬（普通 common / 20 积分 / 3 阶段）
-- 形象：松鼠（squirrel），立绘 public/assets/pets/3d/squirrel-1|squirrel|squirrel-3.png
--       2026-11-28 按十二生肖风格生成：3D 黏土毛绒、大头大眼、大蓬松尾巴、耳尖簇毛
-- 幂等：可重复执行
USE homepet_points;

INSERT INTO pet_template (code, name, species, rarity, price, description, default_avatar, enabled)
VALUES ('squirrel', '松鼠·蓬蓬', 'squirrel', 'common', 20,
        '尾巴比身体还大的小松鼠，抱着橡果不撒手，最爱把好吃的藏在树洞里', 'squirrel', 1)
ON DUPLICATE KEY UPDATE
  name = VALUES(name), species = VALUES(species), rarity = VALUES(rarity),
  price = VALUES(price), description = VALUES(description),
  default_avatar = VALUES(default_avatar), enabled = 1;

INSERT INTO pet_stage (pet_template_id, stage, level_min, level_max, avatar_key, unlock_desc)
SELECT t.id, s.stage, s.level_min, s.level_max, CONCAT(t.species, s.suffix),
       CASE s.stage WHEN 1 THEN '' WHEN 2 THEN 'Lv.5 进化' ELSE 'Lv.10 终极进化' END
FROM pet_template t
CROSS JOIN (
  SELECT 1 AS stage, 1 AS level_min, 4 AS level_max, '_baby' AS suffix
  UNION ALL SELECT 2, 5, 9, '_grown'
  UNION ALL SELECT 3, 10, 10, '_ultra'
) s
WHERE t.code = 'squirrel'
  AND NOT EXISTS (
    SELECT 1 FROM (SELECT pet_template_id, stage FROM pet_stage) ps
    WHERE ps.pet_template_id = t.id AND ps.stage = s.stage
  );

SELECT t.code, t.name, t.rarity, t.price, COUNT(ps.id) AS stages
FROM pet_template t LEFT JOIN pet_stage ps ON ps.pet_template_id = t.id
WHERE t.code = 'squirrel' GROUP BY t.id, t.code, t.name, t.rarity, t.price;
