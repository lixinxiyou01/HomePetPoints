-- =============================================================
-- 2026-12-02 家庭码支持自定义
--
-- 原来 family.invite_code 是 CHAR(6)，只能放 6 位自动生成的码。
-- 需求：注册时可以自己定一个好记的家庭码。
-- 放宽到 VARCHAR(12)：4~12 位字母/数字，后端统一转大写后入库。
--
-- 幂等：MODIFY 到相同定义不会产生变化，可重复执行。
-- 已有数据（都是 6 位）不受影响，uk_invite_code 唯一键保留。
-- =============================================================

USE homepet_points;

ALTER TABLE family
  MODIFY COLUMN invite_code VARCHAR(12)
    CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci NOT NULL;

-- 核对：
-- SHOW CREATE TABLE family\G
-- SELECT id, name, invite_code, CHAR_LENGTH(invite_code) AS len FROM family;
