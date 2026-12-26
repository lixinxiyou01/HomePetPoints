-- 2026-11-20 新增 6 枚成就徽章 + 3 个新条件类型
-- 幂等：ENUM 追加可重复执行；INSERT 按 code upsert
ALTER TABLE badge_def MODIFY COLUMN cond_type ENUM(
  'total_earn','balance','rule_count','category_count','streak_days','streak_no_deduct',
  'pet_level','pet_action','redeem_count','spend_total','item_collect','register_days',
  'pet_count','pet_max_level_count','wear_owned'
) NOT NULL;

INSERT INTO badge_def (code, name, category, cond_type, cond_json, description, sort, enabled)
VALUES
  ('max_level_keeper', '满级训练师', 'pet',     'pet_max_level_count', '{"tiers":[1,2,3]}',                      '养满 10 级的宠物数量达到目标',   13, 1),
  ('feeder',           '金牌饲养员', 'pet',     'pet_action',          '{"action":"feed","tiers":[50,200,500]}', '喂食宠物累计次数达到目标',       14, 1),
  ('cleaner',          '清洁小能手', 'pet',     'pet_action',          '{"action":"clean","tiers":[30,120,300]}','给宠物清洁累计次数达到目标',     15, 1),
  ('player',           '陪玩达人',   'pet',     'pet_action',          '{"action":"play","tiers":[30,120,300]}', '陪宠物玩耍累计次数达到目标',     16, 1),
  ('pet_collector',    '宠物收藏家', 'collect', 'pet_count',           '{"tiers":[3,6,10]}',                     '拥有的宠物数量达到目标',         17, 1),
  ('suit_collector',   '套装收藏家', 'collect', 'wear_owned',          '{"tiers":[2,4,8]}',                      '收集不同套装的数量达到目标',     18, 1)
ON DUPLICATE KEY UPDATE
  name        = VALUES(name),
  category    = VALUES(category),
  cond_type   = VALUES(cond_type),
  cond_json   = VALUES(cond_json),
  description = VALUES(description),
  sort        = VALUES(sort),
  enabled     = VALUES(enabled);
