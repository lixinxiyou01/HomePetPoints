-- =============================================================
-- 套装化迁移：下架单件配饰与配饰槽扩展，上架 3 套套装
-- 背景：SVG 叠加配饰无法感知宠物真实轮廓，错位不可修复，
--       改为「每只宠物 × 每套套装」独立出图，前端直接换图。
-- 幂等：可重复执行。
-- 配套：tools/refund-retired-items.js 负责把玩家手里（背包+已穿戴）
--       的下架道具折算退分。
-- =============================================================
USE homepet_points;

-- 1. 下架 6 件单件配饰 + 槽扩展（保留模板行，历史流水仍可追溯）
UPDATE item_template SET enabled = 0
 WHERE code IN ('scarf','hat','glasses','wings','cape','spacesuit','slot_expand');

-- 2. 上架 3 套套装（category=wear, slot=body，一只宠物同一时间只穿一套）
INSERT INTO item_template
  (code, name, category, slot, price, rarity, avatar_key, description)
VALUES
  ('suit_winter',    '冬日毛线装', 'wear', 'body', 30,  'common', 'suit_winter',    '毛线帽+围巾+毛衣，暖冬三件套'),
  ('suit_hero',      '星辉英雄装', 'wear', 'body', 60,  'rare',   'suit_hero',      '星辉披风+英雄胸甲，气场全开'),
  ('suit_astronaut', '宇航服',     'wear', 'body', 100, 'epic',   'suit_astronaut', '玻璃头盔+控制板，全副武装')
ON DUPLICATE KEY UPDATE
  enabled = 1, category = 'wear', slot = 'body',
  name = VALUES(name), price = VALUES(price), rarity = VALUES(rarity),
  avatar_key = VALUES(avatar_key), description = VALUES(description);
