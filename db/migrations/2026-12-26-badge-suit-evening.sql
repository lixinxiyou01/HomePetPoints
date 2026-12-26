-- 套装收藏家：把第 8 套「晚礼服」纳入金银铜目标
-- 原阈值 [2,4,7] 是 7 套时代的配置，集齐旧 7 套即金牌，新增晚礼服等于不计数。
-- 改为 [2,4,8]：铜 2 套、银 4 套、金 8 套（当前全部套装：winter/student/hero/christmas/astronaut/princess/hanfu/evening）。
-- 注意：user_badge.level 只升不降（服务端 Math.max(lv, prevLv)），已拿金牌的用户不会降级，
--       只是新用户/未满级用户需要把晚礼服也收进来才能到金。
-- 幂等：可重复执行。
USE homepet_points;

UPDATE badge_def
   SET cond_json = JSON_SET(COALESCE(cond_json, JSON_OBJECT()), '$.tiers', JSON_ARRAY(2, 4, 8))
 WHERE code = 'suit_collector';

-- 家庭自定义覆盖里，仍等于旧默认 [2,4,7] 的同步到 [2,4,8]；
-- 家长自己设过别的值（如 [1,3,5]）保持不动，不做覆盖。
UPDATE family_badge_setting
   SET tiers_json = JSON_ARRAY(2, 4, 8)
 WHERE badge_code = 'suit_collector'
   AND tiers_json = JSON_ARRAY(2, 4, 7);
