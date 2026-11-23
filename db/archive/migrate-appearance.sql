-- -------------------------------------------------------------
-- 外观类道具接通：染色剂 + 配饰槽扩展
--   1) pet_equipment.slot 由 ENUM 改为 VARCHAR，支持第 5 个槽位 'extra'
--   2) 新增 pet_color_unlock：记录该宠物已解锁的配色（染色剂一次性解锁，之后可自由切换）
-- 幂等：可重复执行
-- -------------------------------------------------------------

-- 1) 槽位放开（原 ENUM('head','body','neck','back') 无法插入 'extra'）
ALTER TABLE pet_equipment
  MODIFY COLUMN slot VARCHAR(16) NOT NULL COMMENT '佩戴位置：head/neck/back/body/extra';

-- 2) 已解锁配色
CREATE TABLE IF NOT EXISTS pet_color_unlock (
  id            BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_pet_id   BIGINT UNSIGNED NOT NULL,
  color_key     VARCHAR(24)     NOT NULL,
  unlocked_at   DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_pet_color (user_pet_id, color_key),
  KEY idx_color_pet (user_pet_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci COMMENT='宠物已解锁配色';
