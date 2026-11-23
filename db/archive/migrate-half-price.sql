-- 2026-10-25 道具商店全品类价格减半
-- 说明：取原价的一半并向上取整（13 -> 7、15 -> 8），避免出现小数价。
-- 幂等：写成绝对目标价，重复执行/任意顺序执行结果都一致（不会二次减半）。
-- 覆盖范围：item_template 全量（含已下架道具），保证未来重新上架时价位口径一致。
-- 配套：seed.sql / migrate-more-items.sql / migrate-tart.sql 内的新库初始价已同步为减半值。

CREATE TABLE IF NOT EXISTS schema_migration (
  name       VARCHAR(64) PRIMARY KEY,
  applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

UPDATE item_template
SET price = CASE code
  -- 食品
  WHEN 'carrot'         THEN 4
  WHEN 'fish'           THEN 5
  WHEN 'apple'          THEN 7
  WHEN 'milk'           THEN 8
  WHEN 'pudding'        THEN 13
  WHEN 'cake'           THEN 15
  WHEN 'bone'           THEN 24
  WHEN 'tart'           THEN 25
  WHEN 'can'            THEN 41
  -- 清洁用品
  WHEN 'comb'           THEN 5
  WHEN 'soap'           THEN 6
  WHEN 'shampoo'        THEN 14
  -- 玩具
  WHEN 'ball'           THEN 10
  WHEN 'yarn'           THEN 11
  WHEN 'frisbee'        THEN 17
  WHEN 'nest'           THEN 40
  WHEN 'musicbox'       THEN 48
  -- 装扮
  WHEN 'suit_winter'    THEN 30
  WHEN 'suit_student'   THEN 35
  WHEN 'suit_hero'      THEN 60
  WHEN 'suit_christmas' THEN 75
  WHEN 'suit_astronaut' THEN 100
  WHEN 'scarf'          THEN 30
  WHEN 'glasses'        THEN 35
  WHEN 'hat'            THEN 45
  WHEN 'wings'          THEN 55
  WHEN 'cape'           THEN 75
  WHEN 'spacesuit'      THEN 150
  -- 外观
  WHEN 'dye'            THEN 50
  WHEN 'slot_expand'    THEN 60
  ELSE price
END
WHERE code IN (
  'carrot','fish','apple','milk','pudding','cake','bone','tart','can',
  'comb','soap','shampoo','ball','yarn','frisbee','nest','musicbox',
  'suit_winter','suit_student','suit_hero','suit_christmas','suit_astronaut',
  'scarf','glasses','hat','wings','cape','spacesuit','dye','slot_expand'
);

INSERT IGNORE INTO schema_migration (name) VALUES ('2026-10-25-half-price');
