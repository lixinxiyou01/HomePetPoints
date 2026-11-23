-- =============================================================
-- 购物狂徽章口径修正（2026-11-03）
-- 问题：spend_total 早先只统计 redemption（兑换奖励）的 cost，
--       直接购买道具 / 购买宠物（point_transaction.type = 'buy'）完全没算，
--       导致「购物狂」长期不涨，孩子买再多道具也解锁不了。
-- 修正：改为从流水统计 type IN ('redeem','buy','refund') 的净支出，
--       与「支出」统计口径一致，退款自动冲减。
--       （代码在 server/services/badge.js 的 computeMetric / spend_total 分支）
-- 本文件只同步徽章文案，可重复执行（幂等）。
-- 执行：mysql -u root -p homepet_points < db/migrations/2026-11-03-badge-shopper-spend.sql
-- =============================================================

UPDATE badge_def
   SET description    = '累计在商城消费的积分达到目标',
       cond_type      = 'spend_total',
       cond_json      = '{"tiers":[500,2000,5000]}',
       enabled        = 1
 WHERE code = 'shopper';
