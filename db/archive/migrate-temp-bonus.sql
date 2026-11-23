-- =============================================================
-- 临时奖励：point_transaction.type 增加 'bonus'
-- 背景：家长需要一次性给孩子加分/扣分，自定义名称与分值，
--       不挂任何规则（grant/deduct 都强制绑定 ruleId 且分值由规则决定）。
-- rule_id 本就可空，无需改表结构，只需扩展 ENUM。
-- 幂等：可重复执行（MODIFY 到同一枚举集结果不变）。
-- =============================================================
USE homepet_points;

ALTER TABLE point_transaction
  MODIFY COLUMN type ENUM('grant','deduct','apply','redeem','refund','buy','adjust','bonus') NOT NULL;
