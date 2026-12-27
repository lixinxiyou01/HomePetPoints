-- =============================================================
-- HomePetPoints 种子数据 v1.3（12 生肖 + 独角兽/熊猫/月影灵狐/乌龟悠然）
-- 仅插入系统级静态数据（宠物模板 / 形态 / 升级曲线 / 道具模板）。
-- 家庭、默认规则、账户、宠物实例等由运行时业务逻辑创建。
-- =============================================================

USE homepet_points;

-- -------------------------------------------------------------
-- 9. pet_template 宠物模板（12 生肖 + unicorn/panda/moonfox/turtle/capybara/ragdoll/squirrel/redpanda · 20 种）
--    species 与前端 public/js/zodiac.js 的物种键一一对应
-- -------------------------------------------------------------
INSERT INTO pet_template (code, name, species, rarity, price, description, default_avatar)
VALUES
  ('rat',      '子鼠·灵灵',   'rat',     'common',   20,  '机灵的小老鼠，新手最贴心的伙伴',                              'rat'),
  ('ox',       '丑牛·憨憨',   'ox',      'common',   20,  '踏实勤恳的小牛，稳稳的陪伴',                                  'ox'),
  ('tiger',    '寅虎·威威',   'tiger',   'rare',    30,  '虎头虎脑，勇气满满的小老虎',                                  'tiger'),
  ('rabbit',   '卯兔·乖乖',   'rabbit',  'rare',    30,  '软软糯糯的长耳兔',                                            'rabbit'),
  ('dragon',   '辰龙·星星',   'dragon',  'legend',   50,  '传说中自带星光的幼龙',                                        'dragon'),
  ('snake',    '巳蛇·溜溜',   'snake',   'common',   20,  '滑溜溜的小青蛇，温柔又机灵',                                  'snake'),
  ('horse',    '午马·奔奔',   'horse',   'rare',    30,  '爱奔跑的小马驹，停不下来',                                    'horse'),
  ('goat',     '未羊·绵绵',   'goat',    'common',   20,  '绵软的小羊，咩咩超治愈',                                      'goat'),
  ('monkey',   '申猴·皮皮',   'monkey',  'rare',    30,  '上蹿下跳的小皮猴',                                            'monkey'),
  ('rooster',  '酉鸡·喔喔',   'rooster', 'common',   20,  '神气的小公鸡，每天叫醒你',                                    'rooster'),
  ('dog',      '戌狗·汪汪',   'dog',     'common',   20,  '忠心的小狗狗，摇尾巴等你回家',                                'dog'),
  ('pig',      '亥猪·胖胖',   'pig',     'common',   20,  '粉嘟嘟的小猪，吃了睡睡了吃',                                  'pig'),
  ('unicorn',  '星光独角兽', 'unicorn', 'legend',   50,  '传说中踏着星光而来的独角兽，彩虹鬃毛会随心情流动',            'unicorn'),
  ('panda',    '熊猫',       'panda',   'rare',    30,  '黑白团子，抱着竹子的国宝小可爱，据说是竹林里最会撒娇的一只',  'panda'),
  ('moonfox',  '月影灵狐',   'moonfox', 'legend',   50,  '踏月而行的白狐，皮毛上的紫色月纹会在月圆之夜发出微光，传说它有两条尾巴', 'moonfox'),
  ('turtle',   '乌龟悠然',   'turtle',  'rare',    30,  '慢悠悠的小乌龟，背着小绿壳，走得慢但从不缺席',                   'turtle'),
  ('capybara', '卡皮·巴拉', 'capybara', 'legend',   50,  '佛系水豚，泡在温水里能发呆一整天，据说和谁都能处成朋友',          'capybara'),
  ('ragdoll',  '布偶·糯糯', 'ragdoll',  'rare',    30,  '软乎乎的布偶猫，被抱起来就整只瘫在你身上，最喜欢跟在小主人脚边转', 'ragdoll'),
  ('squirrel', '松鼠·蓬蓬', 'squirrel', 'common',   20,  '尾巴比身体还大的小松鼠，抱着橡果不撒手，最爱把好吃的藏在树洞里', 'squirrel'),
  ('redpanda', '小熊猫·圈圈', 'redpanda', 'rare',   30,  '红棕毛白脸纹的小熊猫，顶着环纹大尾巴爱在树梢打盹，一逗就吐小舌头', 'redpanda');

-- -------------------------------------------------------------
-- 10. pet_stage 形态（每只宠物 3 形态：幼年 1-4 / 成长 5-9 / 终极 10）
--     avatar_key = species + 阶段后缀，前端据 species + stage 绘制形象
-- -------------------------------------------------------------
INSERT INTO pet_stage (pet_template_id, stage, level_min, level_max, avatar_key, unlock_desc)
SELECT t.id, s.stage, s.level_min, s.level_max,
       CONCAT(t.species, s.suffix),
       CASE s.stage WHEN 1 THEN '' WHEN 2 THEN 'Lv.5 进化' ELSE 'Lv.10 终极进化' END
FROM pet_template t
CROSS JOIN (
  SELECT 1 AS stage, 1 AS level_min, 4 AS level_max, '_baby' AS suffix
  UNION ALL SELECT 2, 5, 9, '_grown'
  UNION ALL SELECT 3, 10, 10, '_ultra'
) s;

-- -------------------------------------------------------------
-- 11. level_config 升级曲线（1~10）
--     exp_need = 升到下一级所需经验 = 40 + 20×(level-1)
--     Lv.5 解锁第二形态，Lv.10 解锁终极形态（已满级 exp_need=0）
-- -------------------------------------------------------------
INSERT INTO level_config (level, exp_need, unlock_type, unlock_ref)
VALUES
  (1, 40,  'none',   NULL),
  (2, 60,  'none',   NULL),
  (3, 80,  'none',   NULL),
  (4, 100, 'none',   NULL),
  (5, 120, 'stage',  'stage2'),
  (6, 140, 'none',   NULL),
  (7, 160, 'none',   NULL),
  (8, 180, 'none',   NULL),
  (9, 200, 'none',   NULL),
  (10, 0,   'stage', 'stage3');

-- -------------------------------------------------------------
-- 13. item_template 道具模板（24 种在售 · 与线上数据一致）
--     effect_json：食品/清洁/玩具即时生效；wear 为装饰；appearance 为特殊
--     价格口径：**以线上库为准**（2026-11-03 全表对齐，见 db/migrations/2026-11-03-item-price-sync.sql）。
--     2026-12-02 起默认价改以「樱桃园🍒」家庭设定的价格为系统初始化价格（见 2026-12-02-shop-default-price.sql）：
--     宠物按稀有度 common 20 / rare 30 / legend 50；食品玩具的低价款沿用樱桃园调低后的数值。
--       早先 2026-10-25 的平衡值（db/archive/migrate-rebalance-items.sql）已被线上实价取代，
--       那份脚本里的价格是旧的、偏高的，不要再拿它覆盖线上。
--     装扮按品级定价：普通 50 / 稀有 75 / 传说(epic) 100（与线上一致，未变动）
--     已下架的老装扮已清理，由 suit_* 套装体系取代
--     本表是**全局默认模板**：家长在商城管理里改的价格/上下架/消耗属性写入
--       family_item_setting 覆盖表（按 family_id 隔离），不修改本表。
-- -------------------------------------------------------------
INSERT INTO item_template (code, name, category, slot, price, rarity, avatar_key, effect_json, description, stackable, enabled)
VALUES
  -- 食品 ------------------------------------------------------
  ('carrot',      '脆脆胡萝卜', 'food',       NULL,   3,  'common', 'carrot',      '{"exp": 3, "mood": 3, "satiety": 10}',    '饱食+10，心情+3，经验+3',       1, 1),
  ('fish',        '小饼干',     'food',       NULL,   2,  'common', 'fish',        '{"exp": 2, "satiety": 13}',             '饱食+13，经验+2',              1, 1),
  ('apple',       '红苹果',     'food',       NULL,   4,  'common', 'apple',       '{"exp": 5, "mood": 5, "satiety": 16}',    '饱食+16，心情+5，经验+5',       1, 1),
  ('milk',        '牛奶',       'food',       NULL,   5,  'common', 'milk',        '{"exp": 5, "mood": 7, "satiety": 22}',    '饱食+22，心情+7，经验+8',       1, 1),
  ('pudding',     '布丁',       'food',       NULL,   8,  'common', 'pudding',     '{"exp": 8, "mood": 8, "satiety": 28}',   '饱食+28，心情+8，经验+8',      1, 1),
  ('cake',        '小蛋糕',     'food',       NULL,  10,  'common', 'cake',        '{"exp": 10, "mood": 11, "satiety": 37}',  '饱食+37，心情+11，经验+10',     1, 1),
  ('bone',        '香烤骨头',   'food',       NULL,  14,  'rare',   'bone',        '{"exp": 14, "mood": 16, "satiety": 52}',  '饱食+52，心情+16，经验+14',     1, 1),
  ('tart',        '超长蛋挞',   'food',       NULL,  18,  'rare',   'tart',        '{"exp": 22, "mood": 19, "satiety": 64}',  '饱食+64，心情+19，经验+22',     1, 1),
  ('can',         '营养罐头',   'food',       NULL,  20,  'epic',   'can',         '{"exp": 20, "mood": 26, "satiety": 88}',  '饱食+88，心情+26，经验+20',     1, 1),
  -- 清洁用品 --------------------------------------------------
  ('comb',        '小梳子',     'clean',      NULL,   2,  'common', 'comb',        '{"exp": 2, "mood": 3, "clean": 5}',       '清洁+5，心情+3，经验+2',        1, 1),
  ('soap',        '香皂',       'clean',      NULL,   4,  'common', 'soap',        '{"exp": 4, "clean": 11}',               '清洁+11，经验+4',              1, 1),
  ('shampoo',     '泡泡浴液',   'clean',      NULL,   8,  'common', 'shampoo',     '{"exp": 8, "clean": 24}',              '清洁+24，经验+8',             1, 1),
  ('facewash',    '洗面奶',     'clean',      NULL,   6,  'common', 'facewash',    '{"exp": 6, "mood": 5, "clean": 34}',    '清洁+34，心情+5，经验+6',       1, 1),
  ('bathtub',     '大浴盆',     'clean',      NULL,  15,  'rare',   'bathtub',     '{"exp": 15, "mood": 12, "clean": 88}',  '清洁+88，心情+12，经验+15',     1, 1),
  -- 玩具 ------------------------------------------------------
  ('ball',        '玩具球',     'toy',        NULL,   2,  'common', 'ball',        '{"exp": 4, "mood": 7}',                 '心情+7，经验+4',               1, 1),
  ('yarn',        '毛线球',     'toy',        NULL,   3,  'common', 'yarn',        '{"exp": 5, "mood": 10}',                '心情+10，经验+5',              1, 1),
  ('frisbee',     '飞盘',       'toy',        NULL,   5,  'rare',   'frisbee',     '{"exp": 8, "mood": 16}',                '心情+16，经验+8',              1, 1),
  ('nest',        '小窝',       'toy',        NULL,  8 ,  'rare',   'nest',        '{"mood": 29}',                        '舒适小窝，心情+29',            1, 1),
  ('musicbox',    '音乐盒',     'toy',        NULL,  10,  'rare',   'musicbox',    '{"exp": 15, "mood": 38}',               '心情+38，经验+15',             1, 1),
  -- 装扮 ------------------------------------------------------
  ('suit_winter',    '冬日毛线装', 'wear', 'body',  50,  'common', 'suit_winter',    NULL, '毛线帽+围巾+毛衣，暖冬三件套',              1, 1),
  ('suit_student',   '学院学生装', 'wear', 'body',  50,  'common', 'suit_student',   NULL, '白衬衫+藏青西装+红领结+格纹短裤+双肩包，上学去咯', 1, 1),
  ('suit_hero',      '星辉英雄装', 'wear', 'body',  75,  'rare',   'suit_hero',      NULL, '星辉披风+英雄胸甲，气场全开',                1, 1),
  ('suit_christmas', '圣诞节日装', 'wear', 'body',  75,  'rare',   'suit_christmas', NULL, '圣诞帽+雪花毛衣+条纹围巾+红手套，节日氛围拉满',   1, 1),
  ('suit_astronaut', '宇航服',     'wear', 'body', 100,  'epic',   'suit_astronaut', NULL, '玻璃头盔+控制板，全副武装',                  1, 1),
  ('suit_princess',  '梦幻公主裙', 'wear', 'body', 100,  'epic',   'suit_princess',  NULL, '皇冠+渐层纱裙+星星魔法棒，一秒变公主',        1, 1),
  ('suit_hanfu',     '古风汉服',   'wear', 'body',  50,  'common', 'suit_hanfu',     NULL, '交领右衽+宽袖腰封+云纹刺绣，男款月白长袍、女款粉襦裙', 1, 1),
  ('suit_evening',   '晚礼服',     'wear', 'body',  50,  'common', 'suit_evening',   NULL, '黑色西装+白衬衫+黑领结，女款深蓝星空及地长裙+白披肩', 1, 1),
  -- 外观 ------------------------------------------------------
  ('dye',         '染色剂',     'appearance', NULL,  20,  'rare',   'dye',         '{"color": 1}',                        '解锁一种宠物配色',             1, 1)
ON DUPLICATE KEY UPDATE
  name        = VALUES(name),
  category    = VALUES(category),
  slot        = VALUES(slot),
  price       = VALUES(price),
  rarity      = VALUES(rarity),
  avatar_key  = VALUES(avatar_key),
  effect_json = VALUES(effect_json),
  description = VALUES(description),
  stackable   = VALUES(stackable),
  enabled     = VALUES(enabled);

-- -------------------------------------------------------------
-- 18. badge_def 徽章定义（系统预设 · 18 枚，每枚 3 级：铜/银/金）
--     cond_json.tiers = [铜, 银, 金] 三个递增阈值
--     图标走 public/assets/badges/<code>.svg（不使用 emoji）
-- -------------------------------------------------------------
INSERT INTO badge_def (code, name, category, cond_type, cond_json, description, sort, enabled)
VALUES
  ('point_winner', '积分赢家', 'points',    'total_earn',
   '{"tiers":[500,2000,5000]}',           '累计获得积分达到目标',           1, 1),
  ('rich_kid',     '小富翁',   'points',    'balance',
   '{"tiers":[200,500,1000]}',            '账户余额达到目标',               2, 1),
  ('bookworm',     '好学宝宝', 'habit',     'category_count',
   '{"metric":"study","tiers":[20,60,150]}',  '学习类规则累计打卡达到目标',   3, 1),
  ('athlete',      '运动健将', 'habit',     'category_count',
   '{"metric":"sport","tiers":[20,60,150]}',  '运动类规则累计打卡达到目标',   4, 1),
  ('pet_buddy',    '宠物伙伴', 'pet',       'pet_action',
   '{"action":"pat","tiers":[30,100,300]}','抚摸宠物累计次数达到目标',       5, 1),
  ('streak_earn',  '坚持打卡', 'habit',     'streak_days',
   '{"tiers":[7,30,100]}',                '连续获得积分的天数达到目标',     6, 1),
  ('exchanger',    '兑换达人', 'exchange',  'redeem_count',
   '{"tiers":[5,20,50]}',                 '完成兑换的次数达到目标',         7, 1),
  ('pet_master',   '神兽养成', 'pet',       'pet_level',
   '{"tiers":[3,6,10]}',                  '宠物等级达到目标（3/6/10 级对齐三形态）', 8, 1),
  ('collector',    '百宝箱',   'collect',   'item_collect',
   '{"tiers":[10,25,40]}',                '收集不同道具的种类达到目标',     9, 1),
  ('month_old',    '满月会员', 'milestone', 'register_days',
   '{"tiers":[30,100,365]}',              '加入家庭的天数达到目标',         10, 1),
  ('no_deduct',    '乖宝宝',   'habit',     'streak_no_deduct',
   '{"tiers":[7,30,100]}',                '连续没有扣分的天数达到目标',     11, 1),
  ('shopper',      '购物狂',   'exchange',  'spend_total',
   '{"tiers":[500,2000,5000]}',           '累计在商城消费的积分达到目标',   12, 1),
  ('max_level_keeper', '满级训练师', 'pet',     'pet_max_level_count',
   '{"tiers":[1,2,3]}',                   '养满 10 级的宠物数量达到目标',   13, 1),
  ('feeder',       '金牌饲养员', 'pet',      'pet_action',
   '{"action":"feed","tiers":[50,200,500]}',  '喂食宠物累计次数达到目标',     14, 1),
  ('cleaner',      '清洁小能手', 'pet',      'pet_action',
   '{"action":"clean","tiers":[30,120,300]}', '给宠物清洁累计次数达到目标',   15, 1),
  ('player',       '陪玩达人', 'pet',        'pet_action',
   '{"action":"play","tiers":[30,120,300]}',  '陪宠物玩耍累计次数达到目标',   16, 1),
  ('pet_collector','宠物收藏家', 'collect',  'pet_count',
   '{"tiers":[3,6,10]}',                  '拥有的宠物数量达到目标',         17, 1),
  ('suit_collector','套装收藏家', 'collect', 'wear_owned',
   '{"tiers":[2,4,8]}',                   '收集不同套装的数量达到目标',     18, 1)
ON DUPLICATE KEY UPDATE
  name        = VALUES(name),
  category    = VALUES(category),
  cond_type   = VALUES(cond_type),
  cond_json   = VALUES(cond_json),
  description = VALUES(description),
  sort        = VALUES(sort),
  enabled     = VALUES(enabled);

-- -------------------------------------------------------------
-- 平台超级管理员（内置账号，密码 Aa111111）
--   已有同名账号时不覆盖（ON DUPLICATE 只写回 username），避免把改过的密码冲掉
-- -------------------------------------------------------------
INSERT INTO platform_admin (username, password_hash, status)
VALUES ('administrator', '$2a$10$KigqCRJoGauSKK2ZqiTOWOztsbLUYMdvFGUcyTRvTuwPgOQyCgT8y', 1)
ON DUPLICATE KEY UPDATE username = VALUES(username);
