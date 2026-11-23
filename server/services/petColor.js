// 宠物配色表：服务端只认这里的 key，避免脏数据写进 user_pet.color_key
// hue / sat 供前端做 filter 染色（同一份表前端也有一份，改这里要同步 public/js/app.js）
const PET_COLORS = [
  { key: 'original', name: '原色',   hue: 0,    sat: 1 },
  { key: 'sakura',   name: '樱花粉', hue: -45,  sat: 1.1 },
  { key: 'lemon',    name: '柠檬黄', hue: 30,   sat: 1.25 },
  { key: 'mint',     name: '薄荷绿', hue: 110,  sat: 1.05 },
  { key: 'sky',      name: '天空蓝', hue: 185,  sat: 1.05 },
  { key: 'grape',    name: '葡萄紫', hue: 255,  sat: 1.0 },
  { key: 'ember',    name: '烈焰红', hue: -75,  sat: 1.2 },
  { key: 'mist',     name: '星空灰', hue: 0,    sat: 0.15 },
];

const COLOR_KEYS = PET_COLORS.map((c) => c.key).filter((k) => k !== 'original');
const isColor = (k) => COLOR_KEYS.includes(String(k));

module.exports = { PET_COLORS, COLOR_KEYS, isColor };
