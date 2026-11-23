-- =============================================================
-- 第二弹套装：圣诞主题装 + 学生装
-- 背景：已有 3 套套装（winter/hero/astronaut），各 12 生肖 × 2 阶段立绘。
--       本次新增 2 套，立绘资产 24 张/套，命名规则与既有一致：
--       {species}-{suitKey}.png（少年期） / {species}-3-{suitKey}.png（成年期）
-- 幂等：可重复执行（ON DUPLICATE KEY UPDATE）。
-- 配套资产：
--   public/assets/pets/3d/{species}-christmas.png / {species}-3-christmas.png
--   public/assets/pets/3d/{species}-student.png  / {species}-3-student.png
--   public/assets/items/suit_christmas.png(+@128) / suit_student.png(+@128)
-- =============================================================
USE homepet_points;

INSERT INTO item_template
  (code, name, category, slot, price, rarity, avatar_key, description)
VALUES
  ('suit_christmas', '圣诞节日装', 'wear', 'body', 75, 'rare',   'suit_christmas', '圣诞帽+雪花毛衣+条纹围巾+红手套，节日氛围拉满'),
  ('suit_student',   '学院学生装', 'wear', 'body', 35, 'common', 'suit_student',   '白衬衫+藏青西装+红领结+格纹短裤+双肩包，上学去咯')
ON DUPLICATE KEY UPDATE
  enabled = 1, category = 'wear', slot = 'body',
  name = VALUES(name), price = VALUES(price), rarity = VALUES(rarity),
  avatar_key = VALUES(avatar_key), description = VALUES(description);
