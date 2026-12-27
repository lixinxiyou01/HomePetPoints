-- 新增宠物：小熊猫·圈圈（稀有 rare / 30 积分 / 3 阶段）
-- 形象：小熊猫（redpanda），立绘 public/assets/pets/3d/redpanda-1|redpanda|redpanda-3.png
--       2026-12-27 按用户提供的小熊猫照片生成：3D 黏土毛绒、红棕毛+白耳缘/白脸颊纹+深色四肢+环纹大尾巴
--       幼年坐姿、少年直立、成年更高大挺拔（头身比更成熟）
-- 幂等：可重复执行
USE homepet_points;

INSERT INTO pet_template (code, name, species, rarity, price, description, default_avatar, enabled)
VALUES ('redpanda', '小熊猫·圈圈', 'redpanda', 'rare', 30,
        '红棕毛白脸纹的小熊猫，顶着环纹大尾巴爱在树梢打盹，一逗就吐小舌头', 'redpanda', 1)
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
WHERE t.code = 'redpanda'
  AND NOT EXISTS (
    SELECT 1 FROM (SELECT pet_template_id, stage FROM pet_stage) ps
    WHERE ps.pet_template_id = t.id AND ps.stage = s.stage
  );

SELECT t.code, t.name, t.rarity, t.price, COUNT(ps.id) AS stages
FROM pet_template t LEFT JOIN pet_stage ps ON ps.pet_template_id = t.id
WHERE t.code = 'redpanda' GROUP BY t.id, t.code, t.name, t.rarity, t.price;
