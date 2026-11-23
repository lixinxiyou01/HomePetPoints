-- ⚠️ 已归档（2026-11-03）：本脚本里的价格是 2026-10-25 那版，**高于线上实价**。
--    线上库后来另行调价，口径已改为「以库为准」，见 db/migrations/2026-11-03-item-price-sync.sql。
--    不要在新库/线上重复执行本文件，否则会把价格抬回去。
--
-- 2026-10-25 消耗品数值平衡（食品 / 清洁用品 / 玩具）
--
-- 一、平衡依据
--   收入端：默认 8 条加分规则日上限合计 95 分（按时起床5/整理书包5/完成作业10/
--           阅读20分钟10×2/运动10/家务15×2/帮家人10/早睡5），实际日均 35~50 分；
--           另有减分规则（-5~-15/次）会压低净收入。
--   衰减：饱食 2/小时、清洁 1.5/小时、心情 1/小时（config.petDecay），下限 20。
--   指标：用「每分能维持多少小时」统一衡量性价比。
--
-- 二、目标
--   1) 三类「养满一天」成本都落在 16~19 分，合计约 50~55 分/天；
--      实际孩子不会天天养满，日均消耗约 17~25 分 ≈ 收入的 40%~60%，剩一半可攒装扮/宠物。
--   2) 单次「食品+清洁+玩具」用最低档约 13~16 分，一天收入能覆盖 2~3 轮。
--   3) 价格越高每分维持时长越高（严格单调），1.25 → 1.47，避免「买贵反而亏」。
--   4) 经验按主属性价值的 ~30~35%（食品）/ ~45%（清洁）/ ~55%（玩具）配比。
--
-- 三、调整前的问题
--   食品 1.25→1.10 h/分（越贵越亏）；清洁 2.67（全场最划算）；玩具小窝 0.75（最坑）。
--   每日维持成本 食品 16~36 / 清洁 9 / 玩具 12~32，三类差 4 倍。
--
-- 幂等：全部写绝对目标值，重复执行结果一致。

UPDATE item_template SET price = CASE code
    WHEN 'carrot'  THEN 4
    WHEN 'fish'    THEN 5
    WHEN 'apple'   THEN 6
    WHEN 'milk'    THEN 8
    WHEN 'pudding' THEN 10
    WHEN 'cake'    THEN 13
    WHEN 'bone'    THEN 18
    WHEN 'tart'    THEN 22
    WHEN 'can'     THEN 30
    WHEN 'comb'    THEN 4
    WHEN 'soap'    THEN 6
    WHEN 'shampoo' THEN 11
    WHEN 'ball'    THEN 5
    WHEN 'yarn'    THEN 7
    WHEN 'frisbee' THEN 11
    WHEN 'nest'    THEN 20
    WHEN 'musicbox' THEN 26
    ELSE price
  END,
  effect_json = CASE code
    WHEN 'carrot'  THEN '{"satiety":10,"mood":3,"exp":4}'
    WHEN 'fish'    THEN '{"satiety":13,"exp":5}'
    WHEN 'apple'   THEN '{"satiety":16,"mood":5,"exp":6}'
    WHEN 'milk'    THEN '{"satiety":22,"mood":7,"exp":8}'
    WHEN 'pudding' THEN '{"satiety":28,"mood":8,"exp":10}'
    WHEN 'cake'    THEN '{"satiety":37,"mood":11,"exp":13}'
    WHEN 'bone'    THEN '{"satiety":52,"mood":16,"exp":18}'
    WHEN 'tart'    THEN '{"satiety":64,"mood":19,"exp":22}'
    WHEN 'can'     THEN '{"satiety":88,"mood":26,"exp":31}'
    WHEN 'comb'    THEN '{"clean":8,"mood":3,"exp":4}'
    WHEN 'soap'    THEN '{"clean":13,"exp":6}'
    WHEN 'shampoo' THEN '{"clean":24,"exp":11}'
    WHEN 'ball'    THEN '{"mood":7,"exp":4}'
    WHEN 'yarn'    THEN '{"mood":10,"exp":5}'
    WHEN 'frisbee' THEN '{"mood":16,"exp":9}'
    WHEN 'nest'    THEN '{"mood":29}'
    WHEN 'musicbox' THEN '{"mood":38,"exp":15}'
    ELSE effect_json
  END,
  description = CASE code
    WHEN 'carrot'  THEN '饱食+10，心情+3，经验+4'
    WHEN 'fish'    THEN '饱食+13，经验+5'
    WHEN 'apple'   THEN '饱食+16，心情+5，经验+6'
    WHEN 'milk'    THEN '饱食+22，心情+7，经验+8'
    WHEN 'pudding' THEN '饱食+28，心情+8，经验+10'
    WHEN 'cake'    THEN '饱食+37，心情+11，经验+13'
    WHEN 'bone'    THEN '饱食+52，心情+16，经验+18'
    WHEN 'tart'    THEN '饱食+64，心情+19，经验+22'
    WHEN 'can'     THEN '饱食+88，心情+26，经验+31'
    WHEN 'comb'    THEN '清洁+8，心情+3，经验+4'
    WHEN 'soap'    THEN '清洁+13，经验+6'
    WHEN 'shampoo' THEN '清洁+24，经验+11'
    WHEN 'ball'    THEN '心情+7，经验+4'
    WHEN 'yarn'    THEN '心情+10，经验+5'
    WHEN 'frisbee' THEN '心情+16，经验+9'
    WHEN 'nest'    THEN '舒适小窝，心情+29'
    WHEN 'musicbox' THEN '心情+38，经验+15'
    ELSE description
  END
WHERE code IN ('carrot','fish','apple','milk','pudding','cake','bone','tart','can',
               'comb','soap','shampoo','ball','yarn','frisbee','nest','musicbox');
