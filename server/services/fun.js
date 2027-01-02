// 趣味性玩法服务：每日翻牌、宠物小事件、场景装扮、心愿、成长回忆册、家长表扬
// 约定：所有随机奖励都能用幂等键兜底；不发负数、不扣分；奖励以小额积分 / 心情 / 贴纸为主
const pool = require('../db');
const { postTransaction } = require('./account');
const { beijingDay, TYPES } = require('./quiz');

// ---------------- 场景装扮 ----------------
// 默认 meadow 免费；其余用积分解锁（价格 20~35，不能为 0，避免 delta=0 流水）
const SCENES = [
  { key: 'meadow', name: '云朵草地', desc: '默认小屋，软绵绵的云朵草地', price: 0, icon: '🌤️' },
  { key: 'beach', name: '海边沙滩', desc: '海浪、沙滩和暖暖的太阳', price: 20, icon: '🏖️' },
  { key: 'starry', name: '星空夜晚', desc: '满天小星星陪着它入睡', price: 25, icon: '🌌' },
  { key: 'snow', name: '雪地冬日', desc: '雪花飘呀飘，像在过冬天', price: 25, icon: '❄️' },
  { key: 'candy', name: '糖果乐园', desc: '粉色糖果屋，甜甜的味道', price: 30, icon: '🍬' },
  { key: 'space', name: '太空探险', desc: '在星球之间快乐散步', price: 35, icon: '🚀' },
];
const sceneOf = (key) => SCENES.find((s) => s.key === key) || null;

// ---------------- 每日翻牌奖励 ----------------
const STICKERS = [
  { key: 'star', name: '小星星', icon: '⭐' },
  { key: 'rainbow', name: '小彩虹', icon: '🌈' },
  { key: 'candy', name: '小糖果', icon: '🍬' },
  { key: 'flower', name: '小花朵', icon: '🌸' },
  { key: 'crown', name: '小皇冠', icon: '👑' },
  { key: 'rocket', name: '小火箭', icon: '🚀' },
  { key: 'cloud', name: '小云朵', icon: '☁️' },
  { key: 'dino', name: '小恐龙', icon: '🦖' },
  { key: 'cat', name: '小猫咪', icon: '🐱' },
  { key: 'dog', name: '小狗', icon: '🐶' },
  { key: 'rabbit', name: '小兔子', icon: '🐰' },
  { key: 'bear', name: '小熊', icon: '🐻' },
  { key: 'panda', name: '小熊猫', icon: '🐼' },
  { key: 'fox', name: '小狐狸', icon: '🦊' },
  { key: 'lion', name: '小狮子', icon: '🦁' },
  { key: 'tiger', name: '小老虎', icon: '🐯' },
  { key: 'monkey', name: '小猴子', icon: '🐵' },
  { key: 'koala', name: '考拉', icon: '🐨' },
  { key: 'frog', name: '小青蛙', icon: '🐸' },
  { key: 'pig', name: '小猪', icon: '🐷' },
  { key: 'cow', name: '小奶牛', icon: '🐮' },
  { key: 'chick', name: '小鸡', icon: '🐤' },
  { key: 'penguin', name: '小企鹅', icon: '🐧' },
  { key: 'owl', name: '猫头鹰', icon: '🦉' },
  { key: 'unicorn', name: '独角兽', icon: '🦄' },
  { key: 'bee', name: '小蜜蜂', icon: '🐝' },
  { key: 'butterfly', name: '小蝴蝶', icon: '🦋' },
  { key: 'ladybug', name: '小瓢虫', icon: '🐞' },
  { key: 'turtle', name: '小乌龟', icon: '🐢' },
  { key: 'fish', name: '小鱼儿', icon: '🐟' },
  { key: 'whale', name: '小鲸鱼', icon: '🐳' },
  { key: 'dolphin', name: '小海豚', icon: '🐬' },
  { key: 'octopus', name: '小章鱼', icon: '🐙' },
  { key: 'crab', name: '小螃蟹', icon: '🦀' },
  { key: 'snail', name: '小蜗牛', icon: '🐌' },
  { key: 'hedgehog', name: '小刺猬', icon: '🦔' },
  { key: 'squirrel', name: '小松鼠', icon: '🐿️' },
  { key: 'deer', name: '小鹿', icon: '🦌' },
  { key: 'elephant', name: '大象', icon: '🐘' },
  { key: 'giraffe', name: '长颈鹿', icon: '🦒' },
  { key: 'zebra', name: '小斑马', icon: '🦓' },
  { key: 'sheep', name: '小绵羊', icon: '🐑' },
  { key: 'horse', name: '小马', icon: '🐴' },
  { key: 'duck', name: '小鸭子', icon: '🦆' },
  { key: 'swan', name: '小天鹅', icon: '🦢' },
  { key: 'parrot', name: '小鹦鹉', icon: '🦜' },
  { key: 'peacock', name: '孔雀', icon: '🦚' },
  { key: 'flamingo', name: '火烈鸟', icon: '🦩' },
  { key: 'dragon', name: '小龙', icon: '🐲' },
  { key: 'ghost', name: '小幽灵', icon: '👻' },
  { key: 'robot', name: '小机器人', icon: '🤖' },
  { key: 'alien', name: '小外星人', icon: '👽' },
  { key: 'snowman', name: '小雪人', icon: '⛄' },
  { key: 'angel', name: '小天使', icon: '👼' },
  { key: 'wizard', name: '小魔法师', icon: '🧙' },
  { key: 'fairy', name: '小精灵', icon: '🧚' },
  { key: 'mermaid', name: '小美人鱼', icon: '🧜' },
  { key: 'apple', name: '小苹果', icon: '🍎' },
  { key: 'strawberry', name: '小草莓', icon: '🍓' },
  { key: 'cherry', name: '小樱桃', icon: '🍒' },
  { key: 'grape', name: '小葡萄', icon: '🍇' },
  { key: 'watermelon', name: '小西瓜', icon: '🍉' },
  { key: 'orange', name: '小橘子', icon: '🍊' },
  { key: 'lemon', name: '小柠檬', icon: '🍋' },
  { key: 'peach', name: '小桃子', icon: '🍑' },
  { key: 'pear', name: '小梨子', icon: '🍐' },
  { key: 'banana', name: '小香蕉', icon: '🍌' },
  { key: 'pineapple', name: '小菠萝', icon: '🍍' },
  { key: 'coconut', name: '小椰子', icon: '🥥' },
  { key: 'carrot', name: '小胡萝卜', icon: '🥕' },
  { key: 'corn', name: '小玉米', icon: '🌽' },
  { key: 'mushroom', name: '小蘑菇', icon: '🍄' },
  { key: 'cupcake', name: '小蛋糕', icon: '🧁' },
  { key: 'donut', name: '小甜甜圈', icon: '🍩' },
  { key: 'cookie', name: '小饼干', icon: '🍪' },
  { key: 'lollipop', name: '棒棒糖', icon: '🍭' },
  { key: 'icecream', name: '冰淇淋', icon: '🍦' },
  { key: 'chocolate', name: '巧克力', icon: '🍫' },
  { key: 'honey', name: '小蜂蜜', icon: '🍯' },
  { key: 'bread', name: '小面包', icon: '🍞' },
  { key: 'cheese', name: '小奶酪', icon: '🧀' },
  { key: 'milk', name: '小牛奶', icon: '🥛' },
  { key: 'tea', name: '小茶杯', icon: '🍵' },
  { key: 'popcorn', name: '爆米花', icon: '🍿' },
  { key: 'sun', name: '小太阳', icon: '☀️' },
  { key: 'moon', name: '小月亮', icon: '🌙' },
  { key: 'snowflake', name: '小雪花', icon: '❄️' },
  { key: 'leaf', name: '小叶子', icon: '🍃' },
  { key: 'tree', name: '小树', icon: '🌳' },
  { key: 'cactus', name: '小仙人掌', icon: '🌵' },
  { key: 'clover', name: '四叶草', icon: '🍀' },
  { key: 'tulip', name: '小郁金香', icon: '🌷' },
  { key: 'sunflower', name: '小向日葵', icon: '🌻' },
  { key: 'rose', name: '小玫瑰', icon: '🌹' },
  { key: 'earth', name: '小地球', icon: '🌍' },
  { key: 'comet', name: '小流星', icon: '☄️' },
  { key: 'balloon', name: '小气球', icon: '🎈' },
  { key: 'gift', name: '小礼物', icon: '🎁' },
  { key: 'heart', name: '小爱心', icon: '💖' },
  { key: 'key', name: '小钥匙', icon: '🔑' },
];
// 贴纸套组：按贴纸类型分组，集齐一整套额外奖励 10~50 分（幂等键 stickerset:{uid}:{setKey}）
// 注意：STICKERS 的下标是 daily_flip.reward_value 的存储值，STICKERS 顺序不能动
const STICKER_SETS = [
  { key: 'love', name: '小小心意', icon: '🎀', reward: 10, desc: '皇冠、气球、礼物、爱心和小钥匙',
    stickers: ['crown', 'balloon', 'gift', 'heart', 'key'] },
  { key: 'table', name: '田园餐桌', icon: '🥕', reward: 10, desc: '蔬菜和餐桌上的小美味',
    stickers: ['carrot', 'corn', 'mushroom', 'cheese', 'milk', 'tea'] },
  { key: 'plant', name: '花草树木', icon: '🌷', reward: 15, desc: '花花草草和小树苗',
    stickers: ['flower', 'leaf', 'tree', 'cactus', 'clover', 'tulip', 'sunflower', 'rose'] },
  { key: 'sky', name: '天空宇宙', icon: '🌙', reward: 20, desc: '太阳、月亮、星星和彩虹',
    stickers: ['star', 'rainbow', 'cloud', 'sun', 'moon', 'snowflake', 'earth', 'comet', 'rocket'] },
  { key: 'farm', name: '农场伙伴', icon: '🐄', reward: 20, desc: '农场里的小动物们',
    stickers: ['pig', 'cow', 'sheep', 'horse', 'chick', 'duck', 'frog', 'snail', 'hedgehog', 'squirrel'] },
  { key: 'sweets', name: '甜点零食', icon: '🧁', reward: 20, desc: '蛋糕、甜甜圈和糖果',
    stickers: ['candy', 'cupcake', 'donut', 'cookie', 'lollipop', 'icecream', 'chocolate', 'popcorn', 'bread', 'honey'] },
  { key: 'wild', name: '森林飞鸟', icon: '🦒', reward: 25, desc: '森林里的大朋友和天上的飞鸟',
    stickers: ['deer', 'elephant', 'giraffe', 'zebra', 'owl', 'penguin', 'swan', 'parrot', 'peacock', 'flamingo'] },
  { key: 'pets', name: '萌宠朋友', icon: '🐾', reward: 25, desc: '最可爱的小宠物们',
    stickers: ['cat', 'dog', 'rabbit', 'bear', 'panda', 'fox', 'lion', 'tiger', 'monkey', 'koala'] },
  { key: 'nature', name: '自然探索', icon: '🐢', reward: 30, desc: '水里游的、天上飞的，还有小恐龙',
    stickers: ['turtle', 'fish', 'whale', 'dolphin', 'octopus', 'crab', 'bee', 'butterfly', 'ladybug', 'dino'] },
  { key: 'magic', name: '魔法世界', icon: '🪄', reward: 35, desc: '独角兽、小龙和会魔法的小伙伴',
    stickers: ['unicorn', 'dragon', 'ghost', 'robot', 'alien', 'snowman', 'angel', 'wizard', 'fairy', 'mermaid'] },
  { key: 'fruit', name: '缤纷水果', icon: '🍎', reward: 50, desc: '一年四季的水果都在这',
    stickers: ['apple', 'strawberry', 'cherry', 'grape', 'watermelon', 'orange', 'lemon', 'peach', 'pear', 'banana', 'pineapple', 'coconut'] },
];
// 每张贴纸回填所属套组（set），并给每个套组算出贴纸下标列表（idx）
const STICKER_SET_OF = {};
STICKER_SETS.forEach((st) => {
  st.idx = st.stickers.map((k) => STICKERS.findIndex((s) => s.key === k));
  st.stickers.forEach((k) => { STICKER_SET_OF[k] = st.key; });
});
STICKERS.forEach((s) => { s.set = STICKER_SET_OF[s.key] || ''; });

const FLIP_CHEST_DAYS = 7;
const FLIP_CHEST_POINTS = 5;
function nextChestIn(totalDays) {
  return FLIP_CHEST_DAYS - (Number(totalDays || 0) % FLIP_CHEST_DAYS);
}

// 每日翻牌 100% 得贴纸：优先抽还没收集过的；100 张全齐后给重复贴纸并在文案里注明
function pickFlipReward({ ownedStickerIdx }) {
  const owned = ownedStickerIdx || [];
  let idxs = STICKERS.map((_, i) => i).filter((i) => !owned.includes(i));
  const duplicate = !idxs.length;
  if (duplicate) idxs = STICKERS.map((_, i) => i);
  const idx = idxs[Math.floor(Math.random() * idxs.length)];
  const s = STICKERS[idx];
  return { kind: 'sticker', value: idx, icon: s.icon, text: duplicate ? `贴纸「${s.name}」（重复）` : `贴纸「${s.name}」`, duplicate };
}

// 某个用户已收集的贴纸下标 → 各套组进度（done=集齐）
function stickerSetsState(ownedIdx) {
  const owned = ownedIdx || [];
  return STICKER_SETS.map((st) => {
    const own = st.idx.filter((i) => owned.includes(i)).length;
    return {
      key: st.key, name: st.name, icon: st.icon, desc: st.desc, reward: st.reward,
      total: st.idx.length, owned: own, done: own === st.idx.length,
    };
  });
}

// ---------------- 宠物每日小事件 ----------------
// {pet} 会被替换成宠物名字；带 reward 的才发奖（尽量小额，不扣分）
const EVENTS = [
  { key: 'star', icon: '⭐', title: '捡到小星星', text: '{pet}在门口捡到一颗亮晶晶的小星星！', reward: { kind: 'mood', value: 10 } },
  { key: 'rainbow', icon: '🌈', title: '看见彩虹', text: '雨后的天空出现了彩虹，{pet}看呆了～', reward: { kind: 'mood', value: 8 } },
  { key: 'breeze', icon: '🍃', title: '微风拂面', text: '一阵凉凉的微风吹过来，{pet}舒服地眯起了眼睛。', reward: { kind: 'mood', value: 6 } },
  { key: 'butterfly', icon: '🦋', title: '蝴蝶来访', text: '一只小蝴蝶飞过来停在{pet}的鼻尖上，又飞走啦！', reward: { kind: 'mood', value: 8 } },
  { key: 'poem', icon: '📜', title: '想听古诗', text: '{pet}晃着脑袋说：好想听你背一首古诗呀！', reward: null },
  { key: 'ball', icon: '🎾', title: '想玩球', text: '{pet}盯着柜子上的小球看，好像很想玩一会儿。', reward: null },
  { key: 'clean', icon: '🛁', title: '想洗香香', text: '{pet}在地上打了个滚，沾了点灰，想洗个香喷喷的澡～', reward: null },
  { key: 'treasure', icon: '🪙', title: '发现小宝藏', text: '{pet}在沙发缝里发现了一枚亮闪闪的金币！', reward: { kind: 'points', value: 1 } },
];
const pickEvent = () => EVENTS[Math.floor(Math.random() * EVENTS.length)];

// ---------------- 宠物心愿 ----------------
const WISH_REWARD = 2;   // 实现心愿 +2 分
const WISH_CATS = ['food', 'clean', 'toy'];

async function ensurePetWish(exec, { familyId, userId, petId }) {
  const day = beijingDay();
  const [pets] = await exec.execute(
    'SELECT id, pet_name, is_active FROM user_pet WHERE id = ? AND user_id = ? AND family_id = ?',
    [petId, userId, familyId]
  );
  if (!pets.length) return null;
  const [rows] = await exec.execute(
    'SELECT * FROM pet_wish WHERE user_pet_id = ? AND biz_date = ?', [petId, day]
  );
  if (rows.length) return Object.assign({}, rows[0], { pet: pets[0] });
  const [items] = await exec.execute(
    `SELECT it.id, it.code, it.name, it.category FROM item_template it
       LEFT JOIN family_item_setting s ON s.item_id = it.id AND s.family_id = ?
      WHERE it.enabled = 1 AND COALESCE(s.enabled, 1) = 1
        AND it.category IN ('food','clean','toy') ORDER BY RAND() LIMIT 1`,
    [familyId]
  );
  if (!items.length) return null;
  const it = items[0];
  try {
    await exec.execute(
      `INSERT INTO pet_wish (family_id, user_id, user_pet_id, biz_date, item_id, item_code, item_name, item_category)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [familyId, userId, petId, day, it.id, it.code || '', it.name, it.category]
    );
  } catch (e) {
    if (e.code !== 'ER_DUP_ENTRY') throw e;
  }
  const [rows2] = await exec.execute(
    'SELECT * FROM pet_wish WHERE user_pet_id = ? AND biz_date = ?', [petId, day]
  );
  return rows2.length ? Object.assign({}, rows2[0], { pet: pets[0] }) : null;
}

// 消费 1 件道具后：若是这只宠物今天的心愿 → 标记实现 + 发 +2 分（幂等）
async function fulfillWishIfMatch(conn, { familyId, userId, petId, itemId }) {
  const day = beijingDay();
  const [w] = await conn.execute(
    'SELECT id, item_id, item_name FROM pet_wish WHERE user_pet_id = ? AND biz_date = ? AND fulfilled = 0 LIMIT 1',
    [petId, day]
  );
  if (!w.length || Number(w[0].item_id) !== Number(itemId)) return { fulfilled: false, reward: 0 };
  const [up] = await conn.execute(
    'UPDATE pet_wish SET fulfilled = 1, fulfilled_at = NOW() WHERE id = ? AND fulfilled = 0', [w[0].id]
  );
  if (!up.affectedRows) return { fulfilled: false, reward: 0 };
  const tx = await postTransaction(conn, {
    familyId, userId, delta: WISH_REWARD, type: 'bonus', ruleName: '实现宠物心愿', bizType: 'wish',
    remark: `实现心愿：${w[0].item_name} +${WISH_REWARD}`, operatorId: userId,
    idempotencyKey: `wish:${userId}:${petId}:${day}`,
  });
  await addMilestone(conn, {
    familyId, userId, kind: 'wish', refKey: 'first', title: '第一次实现宠物心愿',
    detail: `用「${w[0].item_name}」满足了它的心愿`, icon: '💝',
  });
  return { fulfilled: true, reward: tx.duplicated ? 0 : WISH_REWARD, balance: tx.balanceAfter };
}

// ---------------- 成长回忆册 ----------------
// exec 可以是 pool 或事务 conn；INSERT IGNORE 保证同一件事只记一次
async function addMilestone(exec, { familyId, userId, kind, refKey, title, detail, icon, at }) {
  try {
    await exec.execute(
      `INSERT IGNORE INTO user_milestone (family_id, user_id, kind, ref_key, title, detail, icon, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [familyId, userId, kind, String(refKey).slice(0, 48), String(title).slice(0, 60),
        String(detail || '').slice(0, 160), String(icon || '').slice(0, 16), at || new Date()]
    );
  } catch (e) {
    // 回忆册写入失败不能影响主流程
    if (e && e.code === 'ER_DUP_ENTRY') return;
    console.error('[milestone]', e && e.message ? e.message : e);
  }
}

// 把已有的领养 / 升级 / 满分 / 套装 / 徽章补记成回忆（老账号打开回忆册也能看到）
async function ensureDerivedMilestones(userId, familyId) {
  const q = async (sql, params) => {
    const [r] = await pool.execute(sql, params);
    return r;
  };
  const pets = await q(
    'SELECT id, pet_name, adopted_at FROM user_pet WHERE user_id = ? AND family_id = ? ORDER BY adopted_at, id',
    [userId, familyId]
  );
  for (const p of pets) {
    await addMilestone(pool, {
      familyId, userId, kind: 'adopt', refKey: 'pet:' + p.id,
      title: `领养了「${p.pet_name}」`, detail: '从今天起，它就是你的家人啦', icon: '🐾', at: p.adopted_at,
    });
  }
  const quizFirst = await q(
    `SELECT type, MIN(created_at) AS t FROM quiz_attempt
      WHERE user_id = ? AND correct >= pass_line GROUP BY type`,
    [userId]
  );
  for (const r of quizFirst) {
    const nm = (TYPES[r.type] && TYPES[r.type].name) || r.type;
    await addMilestone(pool, {
      familyId, userId, kind: 'quiz', refKey: r.type,
      title: `第一次通过「${nm}」`, detail: '达标就拿到积分，真棒', icon: '📚', at: r.t,
    });
  }
  const quizPerfect = await q(
    `SELECT type, MIN(created_at) AS t FROM quiz_attempt
      WHERE user_id = ? AND total > 0 AND correct = total GROUP BY type`,
    [userId]
  );
  for (const r of quizPerfect) {
    const nm = (TYPES[r.type] && TYPES[r.type].name) || r.type;
    await addMilestone(pool, {
      familyId, userId, kind: 'perfect', refKey: r.type,
      title: `「${nm}」第一次满分！`, detail: '全部答对，太厉害了', icon: '💯', at: r.t,
    });
  }
  const lv = await q(
    "SELECT MIN(created_at) AS t FROM pet_action_log WHERE user_id = ? AND action = 'levelup'",
    [userId]
  );
  if (lv.length && lv[0].t) {
    await addMilestone(pool, {
      familyId, userId, kind: 'level', refKey: 'first',
      title: '第一次升级！', detail: '宠物长大了一级', icon: '⬆️', at: lv[0].t,
    });
  }
  const suits = await q(
    `SELECT e.item_id, t.name, MIN(e.equipped_at) AS t
       FROM pet_equipment e JOIN user_pet p ON p.id = e.user_pet_id
       JOIN item_template t ON t.id = e.item_id
      WHERE p.user_id = ? GROUP BY e.item_id, t.name`,
    [userId]
  );
  for (const r of suits) {
    await addMilestone(pool, {
      familyId, userId, kind: 'suit', refKey: 'item:' + r.item_id,
      title: `第一次穿上「${r.name}」`, detail: '新衣服真好看', icon: '👕', at: r.t,
    });
  }
  const badge = await q(
    'SELECT MIN(earned_at) AS t FROM user_badge WHERE user_id = ? AND earned_at IS NOT NULL', [userId]
  );
  if (badge.length && badge[0].t) {
    await addMilestone(pool, {
      familyId, userId, kind: 'badge', refKey: 'first',
      title: '获得第一枚徽章', detail: '成长路上的第一份荣誉', icon: '🏅', at: badge[0].t,
    });
  }
}

// 家长表扬卡：图标候选（前端用同一份）
const PRAISE_ICONS = ['🌟', '👏', '💪', '❤️', '🎉', '🏆'];
const PRAISE_PRESETS = ['你真棒！', '今天很自觉，继续保持～', '看到你的进步啦，加油！', '辛苦了，抱抱你～'];

// ---------------- 每日登录盲盒 ----------------
// 随机给一个商城道具。权重 ∝ 1 / 价格^1.5：越贵越难得，最低 1 保证每个上架道具都有机会。
function boxWeight(price) {
  const p = Math.max(1, Number(price) || 1);
  return Math.max(1, Math.round(100 / Math.pow(p, 1.5)));
}
// rng 可注入（测试用确定性随机）；商品为空返回 null
function pickBoxReward(items, rng) {
  const list = (items || []).filter((i) => i && Number(i.price) > 0);
  if (!list.length) return null;
  const rand = typeof rng === 'function' ? rng : Math.random;
  const weighted = list.map((item) => ({ item, weight: boxWeight(item.price) }));
  const total = weighted.reduce((s, r) => s + r.weight, 0);
  let roll = rand() * total;
  for (const r of weighted) {
    if (roll < r.weight) return r.item;
    roll -= r.weight;
  }
  return weighted[weighted.length - 1].item;
}

module.exports = {
  SCENES, sceneOf, STICKERS, STICKER_SETS, FLIP_CHEST_DAYS, FLIP_CHEST_POINTS, nextChestIn,
  pickFlipReward, stickerSetsState, pickEvent, EVENTS, WISH_REWARD, WISH_CATS, ensurePetWish, fulfillWishIfMatch,
  addMilestone, ensureDerivedMilestones, PRAISE_ICONS, PRAISE_PRESETS, beijingDay, TYPES,
  boxWeight, pickBoxReward,
};
