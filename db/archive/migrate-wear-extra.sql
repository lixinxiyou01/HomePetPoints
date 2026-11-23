-- -------------------------------------------------------------
-- 新增 2 件可叠加的配饰：眼镜（头部）与小翅膀（背部）
-- 目的：让「配饰槽扩展」买到的第 5 个槽位真正能用——
--       原来只有 4 件配饰恰好占满 4 个槽，永远没有"同部位第二件"的场合
-- 幂等：可重复执行
-- -------------------------------------------------------------
INSERT INTO item_template (code, name, category, slot, price, rarity, avatar_key, effect_json, description)
VALUES
  ('glasses', '眼镜',   'wear', 'head', 35,  'rare', 'glasses', '{"decor":1}', '头部装饰，可与帽子叠戴'),
  ('wings',   '小翅膀', 'wear', 'back', 55, 'rare', 'wings',   '{"decor":1}', '背部装饰，可与披风叠戴')
ON DUPLICATE KEY UPDATE
  name        = VALUES(name),
  slot        = VALUES(slot),
  price       = VALUES(price),
  rarity      = VALUES(rarity),
  avatar_key  = VALUES(avatar_key),
  effect_json = VALUES(effect_json),
  description = VALUES(description),
  enabled     = 1;
