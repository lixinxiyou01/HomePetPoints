-- =============================================================
-- 2026-12-02 商城默认价定版：以「樱桃园🍒」家庭设定的价格作为系统初始化价格
--
-- 做法说明（为什么不复制覆盖行）：
--   全局 item_template / pet_template 就是「新建家庭的默认值」。把樱桃园这套价
--   升格为全局价后，新家庭一建出来天然就是这套价，覆盖表保持空白，
--   家长点「恢复默认」也会回到这套价（而不是跳回旧的 200/300/500）。
--
-- 只改 price，不动 enabled / effect_json / description：
--   樱桃园另外调过消耗品属性和描述，那属于该家庭的运营选择，不作为系统默认。
--
-- 幂等：全部按 code 逐条 UPDATE，重复执行结果一致。
-- =============================================================

USE homepet_points;

-- -------------------------------------------------------------
-- 1. 宠物价格：按稀有度定价（common 20 / rare 30 / legend 50）
--    老生肖此前是 200 / 300 / 500，与新宠物（panda/turtle/ragdoll/squirrel 等）不一致，
--    樱桃园把老生肖统一到了新档，这里把同一套数固化为全局默认。
-- -------------------------------------------------------------
UPDATE pet_template SET price = 20 WHERE code IN ('rat', 'ox', 'snake', 'goat', 'rooster', 'dog', 'pig', 'squirrel');
UPDATE pet_template SET price = 30 WHERE code IN ('tiger', 'rabbit', 'horse', 'monkey', 'panda', 'turtle', 'ragdoll');
UPDATE pet_template SET price = 50 WHERE code IN ('dragon', 'unicorn', 'moonfox', 'capybara');

-- -------------------------------------------------------------
-- 2. 道具价格：樱桃园调低的 6 件（其余保持全局原价）
--    顺带把 soap / pudding 对齐到线上值（部分环境还是早期的 2 / 6）
-- -------------------------------------------------------------
UPDATE item_template SET price = 4  WHERE code = 'apple';     -- 5 → 4
UPDATE item_template SET price = 2  WHERE code = 'ball';      -- 4 → 2
UPDATE item_template SET price = 8  WHERE code = 'nest';      -- 10 → 8
UPDATE item_template SET price = 3  WHERE code = 'yarn';      -- 5 → 3
UPDATE item_template SET price = 5  WHERE code = 'frisbee';   -- 8 → 5
UPDATE item_template SET price = 10 WHERE code = 'musicbox';  -- 15 → 10
UPDATE item_template SET price = 4  WHERE code = 'soap';      -- 对齐线上 4
UPDATE item_template SET price = 8  WHERE code = 'pudding';   -- 对齐线上 8

-- -------------------------------------------------------------
-- 3. 樱桃园的价格覆盖已无意义（和新的全局价相同），清掉让家里跟随全局：
--    以后统一调价时它会一起生效，不会再出现「全局改了、这家没变」。
--    该家庭改过的消耗品属性/描述保留（那是它的自定义，不是价格）。
-- -------------------------------------------------------------
UPDATE family_item_setting s
  JOIN family f ON f.id = s.family_id
   SET s.price = NULL
 WHERE f.invite_code = '666666';

-- 宠物覆盖行只有 price / enabled 两列，enabled 本来就是 NULL，
-- 清掉价格后整行全空 —— 直接删行，避免管理页错误显示「已自定义」。
DELETE s FROM family_pet_setting s
  JOIN family f ON f.id = s.family_id
 WHERE f.invite_code = '666666';

-- -------------------------------------------------------------
-- 4. 核对（执行后人工确认）
-- -------------------------------------------------------------
-- SELECT rarity, GROUP_CONCAT(CONCAT(code, ':', price) ORDER BY id) FROM pet_template GROUP BY rarity;
-- SELECT code, price FROM item_template ORDER BY category, id;
-- SELECT COUNT(*) FROM family_item_setting WHERE price IS NOT NULL;
-- SELECT COUNT(*) FROM family_pet_setting;
