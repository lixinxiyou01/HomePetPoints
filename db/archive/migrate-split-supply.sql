-- 用品(supply)拆分为「清洁用品(clean)」与「玩具(toy)」两个并列分类（版本 ap）
-- 阶段一：扩展枚举，新增 clean / toy（保留 supply 以兼容存量数据）
ALTER TABLE item_template
  MODIFY COLUMN category ENUM('food','supply','wear','appearance','clean','toy') NOT NULL;

-- 阶段二：迁移现有用品数据
--   清洁类（梳子/香皂/浴液）归入 clean；其余（球/毛线/飞盘/窝/音乐盒）归入 toy
UPDATE item_template
   SET category = CASE WHEN code IN ('comb','soap','shampoo') THEN 'clean' ELSE 'toy' END
 WHERE category = 'supply';

-- 阶段三：收缩枚举，移除已无数据的 supply
ALTER TABLE item_template
  MODIFY COLUMN category ENUM('food','clean','toy','wear','appearance') NOT NULL;
