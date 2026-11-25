-- =============================================================
-- 乌龟悠然上架（pet_template + pet_stage，可重复执行）
-- 1) 新增商城可领养宠物：乌龟悠然（rare / 30 分 / enabled=1）
-- 2) 补齐 3 个形态：幼年 1-4、成长 5-9、终极 10
-- 说明：6 套套装沿用全局 item_template 的 suit_*，无需按物种写数据；
--       立绘资源已随补丁放在 public/assets/pets/3d/turtle*.png。
-- =============================================================

USE homepet_points;

-- 1. 宠物模板 -------------------------------------------------
INSERT INTO pet_template (code, name, species, rarity, price, description, default_avatar, enabled)
VALUES ('turtle', '乌龟悠然', 'turtle', 'rare', 30,
        '慢悠悠的小乌龟，背着小绿壳，走得慢但从不缺席', 'turtle', 1)
ON DUPLICATE KEY UPDATE
  name = VALUES(name),
  species = VALUES(species),
  rarity = VALUES(rarity),
  price = VALUES(price),
  description = VALUES(description),
  default_avatar = VALUES(default_avatar),
  enabled = VALUES(enabled);

-- 2. 三形态（缺哪一阶补哪一阶） --------------------------------
INSERT INTO pet_stage (pet_template_id, stage, level_min, level_max, avatar_key, unlock_desc)
SELECT t.id, s.stage, s.level_min, s.level_max,
       CONCAT('turtle', s.suffix),
       CASE s.stage WHEN 1 THEN '' WHEN 2 THEN 'Lv.5 进化' ELSE 'Lv.10 终极进化' END
FROM pet_template t
CROSS JOIN (
  SELECT 1 AS stage, 1 AS level_min, 4 AS level_max, '_baby' AS suffix
  UNION ALL SELECT 2, 5, 9, '_grown'
  UNION ALL SELECT 3, 10, 10, '_ultra'
) s
WHERE t.code = 'turtle'
  AND NOT EXISTS (
    SELECT 1 FROM pet_stage ps WHERE ps.pet_template_id = t.id AND ps.stage = s.stage
  );

-- 3. 校验 -----------------------------------------------------
SELECT 'pet_template' AS item, code, name, species, rarity, price, enabled
FROM pet_template WHERE code = 'turtle';

SELECT 'pet_stage' AS item, ps.stage, ps.level_min, ps.level_max, ps.avatar_key, ps.unlock_desc
FROM pet_stage ps
JOIN pet_template t ON t.id = ps.pet_template_id
WHERE t.code = 'turtle'
ORDER BY ps.stage;

SELECT 'shop_total' AS item, COUNT(*) AS enabled_pets FROM pet_template WHERE enabled = 1;
