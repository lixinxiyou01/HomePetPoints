-- =============================================================
-- 装扮（wear）按品级统一积分
--   普通 common  → 50 分
--   稀有 rare    → 75 分
--   传说 epic    → 100 分
-- 只影响 category='wear' 的套装；外观（appearance，如染色剂）不在范围内。
-- 幂等：写绝对目标价，可重复执行，不会二次调整。
-- =============================================================
UPDATE item_template SET price = 50  WHERE category = 'wear' AND rarity IN ('common');
UPDATE item_template SET price = 75  WHERE category = 'wear' AND rarity IN ('rare');
UPDATE item_template SET price = 100 WHERE category = 'wear' AND rarity IN ('epic', 'legend');
