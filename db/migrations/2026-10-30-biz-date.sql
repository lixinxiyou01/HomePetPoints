-- =============================================================
-- 业务归属时间迁移（2026-10-30）
-- 目的：申请类积分按「孩子申请提交时间」归属，而不是家长审批时刻。
--   给 point_transaction 增加 biz_at；历史申请通过的流水回填为申请时间。
-- 执行：mysql -u <user> -p homepet_points < db/migrations/2026-10-30-biz-date.sql
-- 注意：ADD COLUMN 不可重复执行（若已存在会报 1060，可忽略）。
-- =============================================================

USE homepet_points;

ALTER TABLE point_transaction
  ADD COLUMN biz_at DATETIME NULL COMMENT '业务归属时间（申请类=申请提交时间；空则用 created_at）' AFTER balance_after;

-- 历史审批通过的申请：把归属时间回填为申请提交时间
UPDATE point_transaction t
  JOIN point_apply a ON a.tx_id = t.id
   SET t.biz_at = a.created_at
 WHERE t.biz_at IS NULL;
