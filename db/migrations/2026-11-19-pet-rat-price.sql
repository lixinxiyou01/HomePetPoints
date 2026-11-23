-- 2026-11-19 子鼠恢复为普通宠物价格
-- 背景：原 price=0 仅用于「建档自动赠送」，现改为孩子首次登录在十二生肖中免费自选一只
-- 幂等：按 code 精确更新，可重复执行
UPDATE pet_template SET price = 200 WHERE code = 'rat';
