-- 新增宠物：卡皮·巴拉（传说 legend / 50 积分 / 3 阶段）
-- 形象：水豚（capybara），立绘 public/assets/pets/3d/capybara-1|capybara|capybara-3.png
INSERT INTO pet_template (code, name, species, rarity, price, description, default_avatar, enabled)
VALUES ('capybara', '卡皮·巴拉', 'capybara', 'legend', 50,
        '佛系水豚，泡在温水里能发呆一整天，据说和谁都能处成朋友', 'capybara', 1)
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
WHERE t.code = 'capybara'
  AND NOT EXISTS (
    SELECT 1 FROM (SELECT pet_template_id, stage FROM pet_stage) ps
    WHERE ps.pet_template_id = t.id AND ps.stage = s.stage
  );

SELECT t.code, t.name, t.rarity, t.price, COUNT(ps.id) AS stages
FROM pet_template t LEFT JOIN pet_stage ps ON ps.pet_template_id = t.id
WHERE t.code = 'capybara' GROUP BY t.id, t.code, t.name, t.rarity, t.price;
