-- 新增宠物：月影灵狐（传说 legend / 50 积分 / 3 阶段）
INSERT INTO pet_template (code, name, species, rarity, price, description, default_avatar, enabled)
VALUES ('moonfox', '月影灵狐', 'moonfox', 'legend', 50,
        '踏月而行的白狐，皮毛上的紫色月纹会在月圆之夜发出微光，传说它有两条尾巴', 'moonfox', 1)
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
WHERE t.code = 'moonfox'
  AND NOT EXISTS (
    SELECT 1 FROM (SELECT pet_template_id, stage FROM pet_stage) ps
    WHERE ps.pet_template_id = t.id AND ps.stage = s.stage
  );

SELECT t.code, t.name, t.rarity, t.price, COUNT(ps.id) AS stages
FROM pet_template t LEFT JOIN pet_stage ps ON ps.pet_template_id = t.id
WHERE t.code = 'moonfox' GROUP BY t.id, t.code, t.name, t.rarity, t.price;
