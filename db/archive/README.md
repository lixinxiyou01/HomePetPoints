# db/archive 历史迁移脚本

2026-10-25 整理：`schema.sql` + `seed.sql` 已成为唯一的建库入口，以下脚本的**结构变更已并入 schema.sql、数据已并入 seed.sql**，仅留档备查，新库不需要执行。

| 文件 | 原用途 | 去向 |
|---|---|---|
| migrate-zodiac.sql | 旧库升级十二生肖（species 改 VARCHAR + 重灌宠物模板/形态/补默认宠物） | 结构进 schema.sql，数据进 seed.sql |
| migrate-item-icons.sql | 给道具补 avatar_key | seed.sql 已含 avatar_key |
| migrate-appearance.sql | pet_equipment.slot 改 VARCHAR + 建 pet_color_unlock 表 | 结构进 schema.sql |
| migrate-wear-extra.sql | 新增眼镜、小翅膀 | 道具已于 2026-10-25 清理（无人持有） |
| migrate-suits.sql | 下架单件配饰、上架 3 套套装 | 数据进 seed.sql，老配饰已删除 |
| migrate-suits-2.sql | 新增圣诞装、学生装 | 数据进 seed.sql |
| migrate-more-items.sql | 食品/用品各 +5 | 数据进 seed.sql |
| migrate-tart.sql | 新增超长蛋挞 | 数据进 seed.sql |
| migrate-split-supply.sql | category 枚举 supply 拆为 clean / toy | 结构进 schema.sql |
| migrate-half-price.sql | 全品类价格减半 | 价格已是 seed.sql 的初始值 |
| migrate-rename-fish.sql | 小鱼干改名小饼干 | seed.sql 已是小饼干 |
| migrate-temp-bonus.sql | point_transaction.type 增加 bonus | 结构进 schema.sql |
| migrate-rebalance-items.sql | 2026-10-25 消耗品数值平衡（抬价版） | **已作废**：线上实价更低，以库为准，见 db/migrations/2026-11-03-item-price-sync.sql |
| migrate-pet-price-double.sql | 宠物领养价翻倍（辰龙保持 1200） | 价格已写入 seed.sql；2026-11-13 从 db/ 根目录归档 |
| migrate-wear-price-tiers.sql | 装扮按品级定价 50/75/100 | 价格已写入 seed.sql；2026-11-13 从 db/ 根目录归档 |

`removed-legacy-wear-2026-10-25.sql` 是**删除记录的回滚脚本**：恢复 7 个已下架且持有量为 0 的老装扮（围巾/帽子/披风/太空服/配饰槽扩展/眼镜/小翅膀）及其背包空记录，已保留原 id，可直接执行回滚。
