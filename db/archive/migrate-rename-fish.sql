-- 2026-10-25 「小鱼干」改名「小饼干」
-- 说明：code / avatar_key 保留 fish 作为内部稳定标识，
--       仅改展示名，避免牵连 inventory、e2e 资产清单与历史迁移。
-- 图标文件 fish.png / fish@128.png 同步替换为饼干图。
-- 幂等：按 code 定位，重复执行结果一致。

UPDATE item_template
SET name = '小饼干'
WHERE code = 'fish';
