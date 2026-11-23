-- 2026-10-25 宠物领养积分调整
-- 辰龙（dragon）保持 1200 分不变，其余 11 只全部翻倍。
--   rat     0 -> 0（新手免费，翻倍仍为 0）
--   ox    120 -> 240      tiger  260 -> 520
--   rabbit 300 -> 600     snake  150 -> 300
--   horse  320 -> 640     goat   180 -> 360
--   monkey 280 -> 560     rooster 160 -> 320
--   dog    140 -> 280     pig    200 -> 400
-- 幂等：写绝对目标价，重复执行结果一致。

UPDATE pet_template SET price = CASE code
  WHEN 'rat'     THEN 0
  WHEN 'ox'      THEN 240
  WHEN 'tiger'   THEN 520
  WHEN 'rabbit'  THEN 600
  WHEN 'snake'   THEN 300
  WHEN 'horse'   THEN 640
  WHEN 'goat'    THEN 360
  WHEN 'monkey'  THEN 560
  WHEN 'rooster' THEN 320
  WHEN 'dog'     THEN 280
  WHEN 'pig'     THEN 400
  ELSE price
END
WHERE code IN ('rat','ox','tiger','rabbit','snake','horse','goat','monkey','rooster','dog','pig');
