-- =============================================================
-- 道具价格与线上库对齐（2026-11-03）
-- 背景：本机/线上库的消耗品价格此前被单独调过，但 db/seed.sql 与
--       db/archive/migrate-rebalance-items.sql 仍是 2026-10-25 那版较高的价格，
--       导致「用 seed.sql 建新库」比线上贵 1.3~2.5 倍（例如小饼干 5 vs 2、营养罐头 30 vs 20）。
-- 结论：**以库为准**。本脚本把 18 个消耗品/外观价格写成线上的绝对值，可重复执行（幂等）。
--       装扮（suit_*，50/75/100）与宠物模板价格本来就一致，不在此列。
-- 执行：mysql -u root -p homepet_points < db/migrations/2026-11-03-item-price-sync.sql
-- =============================================================

UPDATE item_template SET price = CASE code
    WHEN 'carrot'   THEN 3
    WHEN 'fish'     THEN 2
    WHEN 'apple'    THEN 5
    WHEN 'milk'     THEN 5
    WHEN 'pudding'  THEN 8
    WHEN 'cake'     THEN 10
    WHEN 'bone'     THEN 14
    WHEN 'tart'     THEN 18
    WHEN 'can'      THEN 20
    WHEN 'comb'     THEN 2
    WHEN 'soap'     THEN 4
    WHEN 'shampoo'  THEN 8
    WHEN 'ball'     THEN 4
    WHEN 'yarn'     THEN 5
    WHEN 'frisbee'  THEN 8
    WHEN 'nest'     THEN 10
    WHEN 'musicbox' THEN 15
    WHEN 'dye'      THEN 20
    ELSE price
  END
WHERE code IN ('carrot','fish','apple','milk','pudding','cake','bone','tart','can',
               'comb','soap','shampoo','ball','yarn','frisbee','nest','musicbox','dye');
