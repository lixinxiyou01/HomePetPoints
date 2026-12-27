/* 宠物形象系统（呆萌 Q 版 · 初/中/高三阶段）
 * 纯 SVG 参数化绘制：可缩放、可按部位做动画。
 * 用法：Zodiac.svg(species, stage) → SVG 字符串；Zodiac.thumb(species) → 小图。
 * species ∈ rat,ox,tiger,rabbit,dragon,snake,horse,goat,monkey,rooster,dog,pig,unicorn,panda,moonfox,turtle,capybara,ragdoll,squirrel,redpanda
 */
(function () {
  'use strict';
  const f = (n) => Math.round(n * 10) / 10;
  let UIDC = 0; // 保证每个 SVG 的渐变 id 唯一

  // 三阶段：头身比例与体型变化（初=大头小身、高=身体更壮 + 光环）
  const SP = {
    1: { headR: 52, brx: 40, bry: 36, hcy: 84, bcy: 152 },
    2: { headR: 48, brx: 50, bry: 45, hcy: 84, bcy: 154 },
    3: { headR: 46, brx: 58, bry: 52, hcy: 82, bcy: 156 },
  };

  const PAL = {
    rat:     { main: '#cbb4e6', dark: '#a184ca', light: '#efe6fb', belly: '#f7f1ff', blush: '#ffb3c7', nose: '#7d5a94' },
    ox:      { main: '#c9b197', dark: '#9c8163', light: '#ecddc9', belly: '#f7eddd', blush: '#ffb0a8', nose: '#6f5844', horn: '#f4e9d2' },
    tiger:   { main: '#ffc14f', dark: '#e3941d', light: '#ffe3a6', belly: '#fff4d9', blush: '#ff9e9e', nose: '#a8641f', stripe: '#5c3a17' },
    rabbit:  { main: '#f7eef7', dark: '#dfc9e2', light: '#ffffff', belly: '#fff9fd', blush: '#ffb3c7', nose: '#e585a6', inner: '#ffc6d7' },
    dragon:  { main: '#7fd7ca', dark: '#43a99b', light: '#cbf4ee', belly: '#e7fcf8', blush: '#ffb0b0', nose: '#2f8a7d', horn: '#ffe08a', mane: '#57c0b1' },
    snake:   { main: '#a9dc6c', dark: '#79b23f', light: '#daf2b6', belly: '#f1fbdd', blush: '#ffb3c7', nose: '#5f8f2f', tongue: '#ff6b8a' },
    horse:   { main: '#d0a172', dark: '#a17245', light: '#efceac', belly: '#f7e6d0', blush: '#ffb0a8', nose: '#795331', mane: '#6b4a2a' },
    goat:    { main: '#f5ecd9', dark: '#d8c5a3', light: '#fffdf6', belly: '#fffaf0', blush: '#ffb3c0', nose: '#c0a274', horn: '#eadbb9' },
    monkey:  { main: '#bb854f', dark: '#8a5c33', light: '#e5c095', belly: '#f4ddc4', blush: '#ffb0a8', nose: '#6e4522', face: '#f4ddc4' },
    rooster: { main: '#ffd96e', dark: '#e3ab25', light: '#fff1bb', belly: '#fff8db', blush: '#ff9e9e', nose: '#e09a1f', comb: '#ef5a54', beak: '#ffa726', wattle: '#e8554e', feather1: '#7ec8e3', feather2: '#ff9f68' },
    dog:     { main: '#ecc68f', dark: '#c69a5f', light: '#f8e4c4', belly: '#fdefdb', blush: '#ffb0a8', nose: '#4a3a2a', tongue: '#ff7a8a' },
    pig:     { main: '#ffb4c8', dark: '#ef8aa8', light: '#ffdae5', belly: '#ffe9f0', blush: '#ff8fab', nose: '#d96a8c', snout: '#ffa0ba' },
    unicorn: { main: '#f6efff', dark: '#d3bdec', light: '#ffffff', belly: '#fff7ff', blush: '#ffb3c7', nose: '#8f74b5', horn: '#ffd75e', mane1: '#ffb6d5', mane2: '#a9e5d0', mane3: '#a9d4ff', star: '#b79ce0' },
    panda:   { main: '#f7f7f9', dark: '#dcdce2', light: '#ffffff', belly: '#ffffff', blush: '#ffb3c7', nose: '#3c3c44', patch: '#33333c', inner: '#4a4a55' },
    moonfox: { main: '#f8f6fc', dark: '#e0d8ef', light: '#ffffff', belly: '#ffffff', blush: '#ffb3c7', nose: '#6d5a86', inner: '#d9c6f2', accent: '#9a7bd0' },
    turtle:  { main: '#a9e5a0', dark: '#7ac57a', light: '#e9ffe4', belly: '#fff6cf', blush: '#ffb3c7', nose: '#5b8f55', shell: '#3f8f5a', shellLight: '#6cba7d', shellDark: '#2c6b41' },
    capybara: { main: '#b99a76', dark: '#8f7355', light: '#dfc9ab', belly: '#f0e2cc', blush: '#f0a9a2', nose: '#5f4a35' },
    // 布偶猫：奶白底 + 深咖重点色（面罩/耳朵/尾巴），p.dark 保持浅暖色免得白毛被染脏
    ragdoll: { main: '#f6efe5', dark: '#e0d3c4', light: '#fffdf9', belly: '#fffbf6', blush: '#f7b2be', nose: '#5a3d2f', point: '#6a4a3a', inner: '#f2b0bd' },
    // 松鼠：橙棕短毛 + 奶白肚皮，尾巴比身体略深一档
    squirrel: { main: '#e39d5c', dark: '#cf8442', light: '#f8c98e', belly: '#fff4e2', blush: '#f7a8a0', nose: '#5b3b28', inner: '#f2b6a6', tail: '#c9762c' },
    // 小熊猫：红棕毛 + 白耳缘/白脸颊纹 + 深色肚皮四肢 + 红棕环纹大尾巴
    redpanda: { main: '#e2783c', dark: '#a94f1f', light: '#f6a862', belly: '#4a3024', blush: '#ff9fae', nose: '#3a2820', inner: '#f6e3cf', tail: '#c9682a', mark: '#fff7ee' },
  };
  const NAMES = {
    rat: '子鼠', ox: '丑牛', tiger: '寅虎', rabbit: '卯兔', dragon: '辰龙', snake: '巳蛇',
    horse: '午马', goat: '未羊', monkey: '申猴', rooster: '酉鸡', dog: '戌狗', pig: '亥猪',
    unicorn: '独角兽',
    panda: '熊猫',
    moonfox: '月影灵狐',
    turtle: '乌龟悠然',
    capybara: '卡皮巴拉',
    ragdoll: '布偶糯糯',
    squirrel: '松鼠蓬蓬',
    redpanda: '小熊猫圈圈',
  };

  // ---------- 绘图小工具 ----------
  const ell = (cx, cy, rx, ry, fill, extra) =>
    `<ellipse cx="${f(cx)}" cy="${f(cy)}" rx="${f(rx)}" ry="${f(ry)}" fill="${fill}" ${extra || ''}/>`;
  const circ = (cx, cy, r, fill, extra) =>
    `<circle cx="${f(cx)}" cy="${f(cy)}" r="${f(r)}" fill="${fill}" ${extra || ''}/>`;
  const path = (d, fill, extra) => `<path d="${d}" fill="${fill}" ${extra || ''}/>`;

  // ---------- 五官 ----------
  function face(HY, R, p) {
    const ex1 = 100 - R * 0.38, ex2 = 100 + R * 0.38;
    const ey = HY + R * 0.06, er = R * 0.285;
    const bx = R * 0.66, by = HY + R * 0.40;
    const my = HY + R * 0.48;
    let s = '<g class="z-face">';
    // 腮红
    s += ell(100 - bx, by, R * 0.20, R * 0.12, p.blush, 'opacity="0.5"');
    s += ell(100 + bx, by, R * 0.20, R * 0.12, p.blush, 'opacity="0.5"');
    // 大眼睛（含主高光 / 反光 / 底部柔光）
    s += '<g class="z-eyes">';
    [ex1, ex2].forEach((ex) => {
      s += ell(ex, ey, er, er * 1.10, '#3a2e4f');
      s += circ(ex - er * 0.34, ey - er * 0.40, er * 0.36, '#ffffff');
      s += circ(ex + er * 0.30, ey + er * 0.38, er * 0.16, '#ffffff', 'opacity="0.9"');
      s += circ(ex + er * 0.34, ey - er * 0.34, er * 0.10, '#ffffff', 'opacity="0.6"');
    });
    s += '</g>';
    // 小鼻子（带一点高光，更像毛绒玩具）
    s += ell(100, HY + R * 0.31, R * 0.095, R * 0.072, p.nose);
    s += circ(100 - R * 0.025, HY + R * 0.295, R * 0.026, '#ffffff', 'opacity="0.55"');
    // 微笑
    s += path(`M ${f(100 - R * 0.17)} ${f(my - 2)} Q 100 ${f(my + R * 0.16)} ${f(100 + R * 0.17)} ${f(my - 2)}`,
      'none', `stroke="${p.nose}" stroke-width="${f(R * 0.075)}" stroke-linecap="round"`);
    s += '</g>';
    return s;
  }

  // ---------- 各生肖特征（tail 画在身下，back 画在头后，front 画在脸上） ----------
  const DRAW = {
    rat(H, B, p) {
      const tail = path(`M ${f(100 + B.rx * 0.55)} ${f(B.cy + B.ry * 0.5)} q ${f(B.rx * 0.9)} 8 ${f(B.rx * 0.75)} -18 q -5 -20 -22 -10`,
        'none', `stroke="${p.dark}" stroke-width="9" stroke-linecap="round"`);
      const back = ell(100 - H.r * 0.62, HY(H) - H.r * 0.72, H.r * 0.34, H.r * 0.34, p.main)
        + ell(100 + H.r * 0.62, HY(H) - H.r * 0.72, H.r * 0.34, H.r * 0.34, p.main)
        + ell(100 - H.r * 0.62, HY(H) - H.r * 0.72, H.r * 0.19, H.r * 0.19, p.blush)
        + ell(100 + H.r * 0.62, HY(H) - H.r * 0.72, H.r * 0.19, H.r * 0.19, p.blush);
      const wy = HY(H) + H.r * 0.30;
      const wh = (sx, dy, len, tilt) =>
        `<path d="M ${f(100 + sx)} ${f(wy + dy)} l ${f(len)} ${f(tilt)}" stroke="${p.nose}" stroke-width="${f(H.r * 0.045)}" stroke-linecap="round" opacity="0.6"/>`;
      const front = [
        wh(-H.r * 0.18, -H.r * 0.06, -H.r * 0.5, -H.r * 0.10),
        wh(-H.r * 0.18, 0, -H.r * 0.52, 0),
        wh(-H.r * 0.18, H.r * 0.06, -H.r * 0.5, H.r * 0.10),
        wh(H.r * 0.18, -H.r * 0.06, H.r * 0.5, -H.r * 0.10),
        wh(H.r * 0.18, 0, H.r * 0.52, 0),
        wh(H.r * 0.18, H.r * 0.06, H.r * 0.5, H.r * 0.10),
      ].join('');
      return { tail, back, front };
    },
    ox(H, B, p) {
      const HYv = HY(H);
      const tail = path(`M ${f(100 + B.rx * 0.72)} ${f(B.cy)} q 26 12 20 -14`,
        'none', `stroke="${p.dark}" stroke-width="8" stroke-linecap="round"`)
        + ell(100 + B.rx * 0.72 + 20, B.cy - 14, 7, 9, p.dark);
      const back = path(`M ${f(100 - H.r * 0.5)} ${f(HYv - H.r * 0.72)} q ${f(-H.r * 0.34)} ${f(-H.r * 0.5)} ${f(H.r * 0.02)} ${f(-H.r * 0.62)}`,
        'none', `stroke="${p.horn}" stroke-width="${f(H.r * 0.16)}" stroke-linecap="round"`)
        + path(`M ${f(100 + H.r * 0.5)} ${f(HYv - H.r * 0.72)} q ${f(H.r * 0.34)} ${f(-H.r * 0.5)} ${f(-H.r * 0.02)} ${f(-H.r * 0.62)}`,
          'none', `stroke="${p.horn}" stroke-width="${f(H.r * 0.16)}" stroke-linecap="round"`)
        + ell(100 - H.r * 0.66, HYv - H.r * 0.15, H.r * 0.16, H.r * 0.24, p.main)
        + ell(100 + H.r * 0.66, HYv - H.r * 0.15, H.r * 0.16, H.r * 0.24, p.main);
      const sy = HYv + H.r * 0.34;
      const front = ell(100, sy, H.r * 0.44, H.r * 0.30, p.light)
        + ell(100 - H.r * 0.13, sy - H.r * 0.02, H.r * 0.05, H.r * 0.04, p.nose)
        + ell(100 + H.r * 0.13, sy - H.r * 0.02, H.r * 0.05, H.r * 0.04, p.nose)
        + path(`M ${f(100 - H.r * 0.5)} ${f(HYv - H.r * 0.86)} q ${f(H.r * 0.14)} ${f(-H.r * 0.2)} ${f(H.r * 0.3)} 0`,
          'none', `stroke="${p.dark}" stroke-width="${f(H.r * 0.09)}" stroke-linecap="round"`);
      return { tail, back, front };
    },
    tiger(H, B, p) {
      const HYv = HY(H);
      const tail = path(`M ${f(100 + B.rx * 0.78)} ${f(B.cy + B.ry * 0.2)} q 30 -6 26 -40`,
        'none', `stroke="${p.main}" stroke-width="12" stroke-linecap="round"`)
        + `<path d="M ${f(100 + B.rx * 0.78 + 20)} ${f(B.cy - 8)} l 8 -3 M ${f(100 + B.rx * 0.78 + 24)} ${f(B.cy - 22)} l 8 -3" stroke="${p.stripe}" stroke-width="4" stroke-linecap="round"/>`;
      const back = ell(100 - H.r * 0.66, HYv - H.r * 0.66, H.r * 0.30, H.r * 0.30, p.main)
        + ell(100 + H.r * 0.66, HYv - H.r * 0.66, H.r * 0.30, H.r * 0.30, p.main)
        + ell(100 - H.r * 0.66, HYv - H.r * 0.66, H.r * 0.16, H.r * 0.16, p.light)
        + ell(100 + H.r * 0.66, HYv - H.r * 0.66, H.r * 0.16, H.r * 0.16, p.light);
      const front = `<path d="M ${f(100 - H.r * 0.10)} ${f(HYv - H.r * 0.86)} l 0 ${f(H.r * 0.26)} M ${f(100 + H.r * 0.10)} ${f(HYv - H.r * 0.86)} l 0 ${f(H.r * 0.26)} M ${f(100 - H.r * 0.55)} ${f(HYv + H.r * 0.12)} l ${f(-H.r * 0.18)} 0 M ${f(100 - H.r * 0.55)} ${f(HYv + H.r * 0.32)} l ${f(-H.r * 0.18)} 0 M ${f(100 + H.r * 0.55)} ${f(HYv + H.r * 0.12)} l ${f(H.r * 0.18)} 0 M ${f(100 + H.r * 0.55)} ${f(HYv + H.r * 0.32)} l ${f(H.r * 0.18)} 0" stroke="${p.stripe}" stroke-width="${f(H.r * 0.07)}" stroke-linecap="round"/>`;
      return { tail, back, front };
    },
    rabbit(H, B, p) {
      const HYv = HY(H);
      const tail = circ(100 + B.rx * 0.9, B.cy + B.ry * 0.15, 15, p.light);
      const ear = (cx) => ell(cx, HYv - H.r * 0.95, H.r * 0.20, H.r * 0.62, p.main, `transform="rotate(${cx < 100 ? -8 : 8} ${f(cx)} ${f(HYv - H.r * 0.6)})"`)
        + ell(cx, HYv - H.r * 0.95, H.r * 0.11, H.r * 0.46, p.inner);
      const back = ear(100 - H.r * 0.32) + ear(100 + H.r * 0.32);
      const front = '';
      return { tail, back, front };
    },
    dragon(H, B, p) {
      const HYv = HY(H);
      const tail = path(`M ${f(100 + B.rx * 0.6)} ${f(B.cy + B.ry * 0.4)} q ${f(B.rx * 1.1)} 6 ${f(B.rx * 1.0)} -34 q -4 -16 -18 -8`,
        'none', `stroke="${p.main}" stroke-width="13" stroke-linecap="round"`)
        + `<path d="M ${f(100 + B.rx * 0.95)} ${f(B.cy + B.ry * 0.1)} l 12 -8 l -2 14 z M ${f(100 + B.rx * 1.15)} ${f(B.cy - 10)} l 12 -8 l -2 14 z" fill="${p.mane}"/>`;
      const mane = path(`M ${f(100 - H.r * 0.86)} ${f(HYv - H.r * 0.2)} q ${f(-H.r * 0.2)} ${f(-H.r * 0.3)} ${f(H.r * 0.05)} ${f(-H.r * 0.55)} q ${f(H.r * 0.16)} ${f(H.r * 0.4)} ${f(H.r * 0.1)} ${f(H.r * 0.55)} z`,
        p.mane);
      const mane2 = path(`M ${f(100 + H.r * 0.86)} ${f(HYv - H.r * 0.2)} q ${f(H.r * 0.2)} ${f(-H.r * 0.3)} ${f(-H.r * 0.05)} ${f(-H.r * 0.55)} q ${f(-H.r * 0.16)} ${f(H.r * 0.4)} ${f(-H.r * 0.1)} ${f(H.r * 0.55)} z`,
        p.mane);
      const horn1 = path(`M ${f(100 - H.r * 0.42)} ${f(HYv - H.r * 0.78)} q ${f(-H.r * 0.12)} ${f(-H.r * 0.42)} ${f(H.r * 0.16)} ${f(-H.r * 0.5)} q ${f(-H.r * 0.02)} ${f(H.r * 0.35)} ${f(H.r * 0.06)} ${f(H.r * 0.5)} z`,
        p.horn);
      const horn2 = path(`M ${f(100 + H.r * 0.42)} ${f(HYv - H.r * 0.78)} q ${f(H.r * 0.12)} ${f(-H.r * 0.42)} ${f(-H.r * 0.16)} ${f(-H.r * 0.5)} q ${f(H.r * 0.02)} ${f(H.r * 0.35)} ${f(-H.r * 0.06)} ${f(H.r * 0.5)} z`,
        p.horn);
      const back = mane + mane2 + horn1 + horn2;
      const front = `<path d="M ${f(100 - H.r * 0.24)} ${f(HYv + H.r * 0.26)} l ${f(-H.r * 0.4)} ${f(-H.r * 0.08)} M ${f(100 - H.r * 0.24)} ${f(HYv + H.r * 0.34)} l ${f(-H.r * 0.4)} ${f(H.r * 0.10)} M ${f(100 + H.r * 0.24)} ${f(HYv + H.r * 0.26)} l ${f(H.r * 0.4)} ${f(-H.r * 0.08)} M ${f(100 + H.r * 0.24)} ${f(HYv + H.r * 0.34)} l ${f(H.r * 0.4)} ${f(H.r * 0.10)}" stroke="${p.mane}" stroke-width="${f(H.r * 0.05)}" stroke-linecap="round" opacity="0.8"/>`;
      return { tail, back, front };
    },
    snake(H, B, p) {
      const HYv = HY(H);
      const tail = ell(100, B.cy + B.ry * 0.55, B.rx * 0.92, B.ry * 0.42, p.main)
        + ell(100, B.cy + B.ry * 0.55, B.rx * 0.55, B.ry * 0.24, p.belly)
        + path(`M ${f(100 + B.rx * 0.55)} ${f(B.cy + B.ry * 0.7)} q ${f(B.rx * 0.5)} 10 ${f(B.rx * 0.4)} -18`,
          'none', `stroke="${p.main}" stroke-width="11" stroke-linecap="round"`);
      const back = '';
      const front = `<path d="M 100 ${f(HYv + H.r * 0.52)} l 0 ${f(H.r * 0.14)} m 0 0 l -5 8 m 5 -8 l 5 8" stroke="${p.tongue}" stroke-width="${f(H.r * 0.06)}" stroke-linecap="round" fill="none"/>`
        + ell(100 - H.r * 0.70, HYv + H.r * 0.05, H.r * 0.10, H.r * 0.07, p.blush, 'opacity="0.5"')
        + ell(100 + H.r * 0.70, HYv + H.r * 0.05, H.r * 0.10, H.r * 0.07, p.blush, 'opacity="0.5"');
      return { tail, back, front };
    },
    horse(H, B, p) {
      const HYv = HY(H);
      const tail = path(`M ${f(100 + B.rx * 0.7)} ${f(B.cy - B.ry * 0.1)} q ${f(B.rx * 0.6)} 20 ${f(B.rx * 0.3)} 50`,
        'none', `stroke="${p.mane}" stroke-width="14" stroke-linecap="round" opacity="0.95"`);
      const ear1 = path(`M ${f(100 - H.r * 0.5)} ${f(HYv - H.r * 0.7)} q ${f(-H.r * 0.16)} ${f(-H.r * 0.42)} ${f(H.r * 0.1)} ${f(-H.r * 0.34)} q ${f(H.r * 0.18)} ${f(H.r * 0.22)} ${f(H.r * 0.02)} ${f(H.r * 0.34)} z`, p.main);
      const ear2 = path(`M ${f(100 + H.r * 0.5)} ${f(HYv - H.r * 0.7)} q ${f(H.r * 0.16)} ${f(-H.r * 0.42)} ${f(-H.r * 0.1)} ${f(-H.r * 0.34)} q ${f(-H.r * 0.18)} ${f(H.r * 0.22)} ${f(-H.r * 0.02)} ${f(H.r * 0.34)} z`, p.main);
      const forelock = path(`M ${f(100 - H.r * 0.1)} ${f(HYv - H.r * 0.95)} q ${f(H.r * 0.2)} ${f(H.r * 0.3)} ${f(H.r * 0.28)} ${f(H.r * 0.5)} q ${f(-H.r * 0.2)} ${f(-H.r * 0.1)} ${f(-H.r * 0.3)} 0 q ${f(H.r * 0.06)} ${f(-H.r * 0.2)} ${f(0.02)} ${f(-H.r * 0.5)} z`, p.mane);
      const back = ear1 + ear2 + forelock;
      const front = ell(100, HYv + H.r * 0.36, H.r * 0.30, H.r * 0.22, p.light)
        + ell(100 - H.r * 0.09, HYv + H.r * 0.30, H.r * 0.04, H.r * 0.035, p.nose)
        + ell(100 + H.r * 0.09, HYv + H.r * 0.30, H.r * 0.04, H.r * 0.035, p.nose);
      return { tail, back, front };
    },
    goat(H, B, p) {
      const HYv = HY(H);
      const tail = path(`M ${f(100 + B.rx * 0.72)} ${f(B.cy - B.ry * 0.2)} q 14 -12 6 -22`,
        'none', `stroke="${p.dark}" stroke-width="8" stroke-linecap="round"`);
      const horn = (cx) => path(`M ${f(cx)} ${f(HYv - H.r * 0.78)} q ${f((cx < 100 ? -1 : 1) * H.r * 0.05)} ${f(-H.r * 0.4)} ${f((cx < 100 ? -1 : 1) * H.r * 0.34)} ${f(-H.r * 0.34)} q ${f((cx < 100 ? 1 : -1) * H.r * 0.02)} ${f(H.r * 0.24)} ${f((cx < 100 ? 1 : -1) * H.r * 0.16)} ${f(H.r * 0.4)} z`, p.horn);
      const ear = (cx) => ell(cx, HYv + H.r * 0.02, H.r * 0.18, H.r * 0.28, p.main, `transform="rotate(${cx < 100 ? 24 : -24} ${f(cx)} ${f(HYv)})"`);
      const back = horn(100 - H.r * 0.30) + horn(100 + H.r * 0.30) + ear(100 - H.r * 0.86) + ear(100 + H.r * 0.86);
      const front = path(`M 100 ${f(HYv + H.r * 0.5)} q ${f(-H.r * 0.12)} ${f(H.r * 0.28)} 0 ${f(H.r * 0.34)} q ${f(H.r * 0.12)} ${f(-H.r * 0.06)} 0 ${f(-H.r * 0.34)} z`, p.horn)
        + ell(100, HYv + H.r * 0.30, H.r * 0.11, H.r * 0.09, p.nose);
      return { tail, back, front };
    },
    monkey(H, B, p) {
      const HYv = HY(H);
      const tail = path(`M ${f(100 + B.rx * 0.6)} ${f(B.cy + B.ry * 0.3)} q ${f(B.rx * 0.9)} 4 ${f(B.rx * 0.7)} -30 q -6 -22 -24 -6`,
        'none', `stroke="${p.main}" stroke-width="9" stroke-linecap="round"`);
      const ear = (cx) => circ(cx, HYv - H.r * 0.02, H.r * 0.30, p.main) + circ(cx, HYv - H.r * 0.02, H.r * 0.17, p.face);
      const back = ear(100 - H.r * 0.92) + ear(100 + H.r * 0.92);
      const front = ell(100, HYv + H.r * 0.06, H.r * 0.56, H.r * 0.52, p.face, 'opacity="0.9"')
        + ell(100, HYv + H.r * 0.30, H.r * 0.10, H.r * 0.075, p.nose);
      return { tail, back, front };
    },
    rooster(H, B, p) {
      const HYv = HY(H);
      const tail = path(`M ${f(100 + B.rx * 0.55)} ${f(B.cy + B.ry * 0.2)} q 34 -6 30 -46`,
        'none', `stroke="${p.feather1}" stroke-width="9" stroke-linecap="round"`)
        + path(`M ${f(100 + B.rx * 0.45)} ${f(B.cy + B.ry * 0.2)} q 26 4 20 -40`,
          'none', `stroke="${p.feather2}" stroke-width="9" stroke-linecap="round"`)
        + path(`M ${f(100 + B.rx * 0.65)} ${f(B.cy + B.ry * 0.1)} q 30 8 26 -30`,
          'none', `stroke="${p.dark}" stroke-width="8" stroke-linecap="round"`);
      const comb = `<path d="M ${f(100 - H.r * 0.34)} ${f(HYv - H.r * 0.86)} q ${f(H.r * 0.08)} ${f(-H.r * 0.34)} ${f(H.r * 0.2)} ${f(-H.r * 0.12)} q ${f(H.r * 0.1)} ${f(-H.r * 0.28)} ${f(H.r * 0.2)} ${f(-H.r * 0.02)} q ${f(H.r * 0.1)} ${f(-H.r * 0.24)} ${f(H.r * 0.18)} ${f(0.04)} z" fill="${p.comb}"/>`;
      const back = comb;
      const front = `<path d="M ${f(100 - H.r * 0.10)} ${f(HYv + H.r * 0.34)} l ${f(H.r * 0.20)} 0 l ${f(-H.r * 0.10)} ${f(H.r * 0.22)} z" fill="${p.beak}"/>`
        + circ(100, HYv + H.r * 0.62, H.r * 0.09, p.wattle);
      return { tail, back, front };
    },
    dog(H, B, p) {
      const HYv = HY(H);
      const tail = path(`M ${f(100 + B.rx * 0.7)} ${f(B.cy + B.ry * 0.1)} q 26 -10 18 -34`,
        'none', `stroke="${p.main}" stroke-width="12" stroke-linecap="round"`);
      const ear = (cx) => ell(cx, HYv + H.r * 0.06, H.r * 0.20, H.r * 0.40, p.dark, `transform="rotate(${cx < 100 ? 14 : -14} ${f(cx)} ${f(HYv)})"`);
      const back = ear(100 - H.r * 0.84) + ear(100 + H.r * 0.84);
      const front = ell(100, HYv + H.r * 0.40, H.r * 0.30, H.r * 0.24, p.light)
        + ell(100, HYv + H.r * 0.30, H.r * 0.10, H.r * 0.08, p.nose)
        + `<path d="M 100 ${f(HYv + H.r * 0.40)} q ${f(-H.r * 0.12)} ${f(H.r * 0.22)} ${f(H.r * 0.03)} ${f(H.r * 0.24)} q ${f(H.r * 0.1)} ${f(-H.r * 0.02)} ${f(-H.r * 0.02)} ${f(-H.r * 0.1)} z" fill="${p.tongue}"/>`;
      return { tail, back, front };
    },
    pig(H, B, p) {
      const HYv = HY(H);
      const tail = path(`M ${f(100 + B.rx * 0.72)} ${f(B.cy)} q 12 4 6 14 q -8 8 -14 0`,
        'none', `stroke="${p.dark}" stroke-width="7" stroke-linecap="round" fill="none"`);
      const ear = (cx) => path(`M ${f(cx)} ${f(HYv - H.r * 0.62)} l ${f((cx < 100 ? -1 : 1) * H.r * 0.3)} ${f(-H.r * 0.1)} l ${f((cx < 100 ? 1 : -1) * H.r * 0.02)} ${f(H.r * 0.34)} z`, p.dark);
      const back = ear(100 - H.r * 0.5) + ear(100 + H.r * 0.5);
      const sy = HYv + H.r * 0.32;
      const front = ell(100, sy, H.r * 0.34, H.r * 0.26, p.snout)
        + ell(100 - H.r * 0.11, sy, H.r * 0.045, H.r * 0.075, p.nose)
        + ell(100 + H.r * 0.11, sy, H.r * 0.045, H.r * 0.075, p.nose);
      return { tail, back, front };
    },
    unicorn(H, B, p) {
      const HYv = HY(H);
      // 彩虹尾巴：三束不同颜色
      const tail = path(`M ${f(100 + B.rx * 0.70)} ${f(B.cy - B.ry * 0.08)} q ${f(B.rx * 0.66)} 16 ${f(B.rx * 0.34)} 52`,
        'none', `stroke="${p.mane1}" stroke-width="13" stroke-linecap="round" opacity="0.95"`)
        + path(`M ${f(100 + B.rx * 0.80)} ${f(B.cy + B.ry * 0.06)} q ${f(B.rx * 0.52)} 14 ${f(B.rx * 0.22)} 42`,
          'none', `stroke="${p.mane2}" stroke-width="11" stroke-linecap="round" opacity="0.9"`)
        + path(`M ${f(100 + B.rx * 0.60)} ${f(B.cy + B.ry * 0.24)} q ${f(B.rx * 0.72)} 12 ${f(B.rx * 0.44)} 36`,
          'none', `stroke="${p.mane3}" stroke-width="10" stroke-linecap="round" opacity="0.85"`);
      const ear = (cx) => ell(cx, HYv - H.r * 0.68, H.r * 0.12, H.r * 0.26, p.main,
        `transform="rotate(${cx < 100 ? -18 : 18} ${f(cx)} ${f(HYv - H.r * 0.68)})"`);
      // 金色螺旋角（画在头后，尖端露出）
      const horn = path(`M ${f(100 - H.r * 0.13)} ${f(HYv - H.r * 0.68)} L 100 ${f(HYv - H.r * 1.52)} L ${f(100 + H.r * 0.13)} ${f(HYv - H.r * 0.68)} Z`, p.horn);
      const ridges = `<path d="M ${f(100 - H.r * 0.07)} ${f(HYv - H.r * 0.88)} L ${f(100 + H.r * 0.09)} ${f(HYv - H.r * 0.95)} M ${f(100 - H.r * 0.045)} ${f(HYv - H.r * 1.06)} L ${f(100 + H.r * 0.07)} ${f(HYv - H.r * 1.13)} M ${f(100 - H.r * 0.02)} ${f(HYv - H.r * 1.24)} L ${f(100 + H.r * 0.04)} ${f(HYv - H.r * 1.29)}" stroke="#e6b23c" stroke-width="${f(H.r * 0.035)}" stroke-linecap="round" opacity="0.8"/>`;
      const back = ear(100 - H.r * 0.52) + ear(100 + H.r * 0.52) + horn + ridges;
      // 彩虹额发
      const forelock = path(`M ${f(100 - H.r * 0.24)} ${f(HYv - H.r * 0.70)} q ${f(H.r * 0.20)} ${f(-H.r * 0.20)} ${f(H.r * 0.46)} ${f(-H.r * 0.22)} q ${f(-H.r * 0.08)} ${f(H.r * 0.26)} ${f(-H.r * 0.30)} ${f(H.r * 0.34)} q ${f(-H.r * 0.12)} ${f(-H.r * 0.02)} ${f(-H.r * 0.16)} ${f(-H.r * 0.12)} z`, p.mane1)
        + path(`M ${f(100 - H.r * 0.08)} ${f(HYv - H.r * 0.84)} q ${f(H.r * 0.14)} ${f(-H.r * 0.10)} ${f(H.r * 0.22)} ${f(-H.r * 0.06)} q ${f(-H.r * 0.02)} ${f(H.r * 0.16)} ${f(-H.r * 0.12)} ${f(H.r * 0.22)} z`, p.mane3);
      // 额头星标
      const sy = HYv - H.r * 0.28, sz = H.r * 0.10;
      const star = `<polygon points="${f(100)},${f(sy - sz)} ${f(100 + sz * 0.3)},${f(sy - sz * 0.3)} ${f(100 + sz)},${f(sy)} ${f(100 + sz * 0.3)},${f(sy + sz * 0.3)} ${f(100)},${f(sy + sz)} ${f(100 - sz * 0.3)},${f(sy + sz * 0.3)} ${f(100 - sz)},${f(sy)} ${f(100 - sz * 0.3)},${f(sy - sz * 0.3)}" fill="${p.star}" opacity="0.95"/>`;
      const front = forelock + star;
      return { tail, back, front };
    },
    panda(H, B, p) {
      const HYv = HY(H);
      // 黑色小尾巴
      const tail = circ(100 + B.rx * 0.86, B.cy + B.ry * 0.22, B.rx * 0.15, p.patch);
      // 黑色圆耳（画在头后，露出上半圈）
      const ear = (cx) => circ(cx, HYv - H.r * 0.74, H.r * 0.30, p.patch)
        + circ(cx, HYv - H.r * 0.74, H.r * 0.13, p.inner);
      const back = ear(100 - H.r * 0.60) + ear(100 + H.r * 0.60);
      // 眼圈用粗环状描边：中间镂空，避免盖住已画好的眼睛
      const patch = (cx) => ell(cx, HYv + H.r * 0.06, H.r * 0.33, H.r * 0.40, 'none',
        `stroke="${p.patch}" stroke-width="${f(H.r * 0.19)}" transform="rotate(${cx < 100 ? -14 : 14} ${f(cx)} ${f(HYv + H.r * 0.06)})"`);
      const front = patch(100 - H.r * 0.38) + patch(100 + H.r * 0.38);
      return { tail, back, front };
    },
    moonfox(H, B, p) {
      const HYv = HY(H);
      // 双尾：白色粗描边 + 紫色尾尖
      const tailOne = (sx) => path(`M ${f(100 + B.rx * 0.55 * sx)} ${f(B.cy + B.ry * 0.30)} q ${f(B.rx * 0.78 * sx)} ${f(B.ry * 0.10)} ${f(B.rx * 0.88 * sx)} ${f(-B.ry * 0.95)}`,
        'none', `stroke="${p.main}" stroke-width="${f(B.rx * 0.30)}" stroke-linecap="round"`)
        + circ(100 + B.rx * 1.43 * sx, B.cy - B.ry * 0.65, B.rx * 0.15, p.accent);
      const tail = tailOne(-1) + tailOne(1);
      // 尖耳 + 紫色内耳
      const ear = (cx, rot) => ell(cx, HYv - H.r * 0.72, H.r * 0.17, H.r * 0.36, p.main,
        `transform="rotate(${rot} ${f(cx)} ${f(HYv - H.r * 0.72)})"`)
        + ell(cx, HYv - H.r * 0.72, H.r * 0.09, H.r * 0.22, p.inner,
          `transform="rotate(${rot} ${f(cx)} ${f(HYv - H.r * 0.72)})"`);
      const back = ear(100 - H.r * 0.58, -20) + ear(100 + H.r * 0.58, 20);
      // 额头月牙 + 双颊小月牙
      const crescent = (cx, cy, r) => circ(cx, cy, r, p.accent) + circ(cx + r * 0.38, cy - r * 0.14, r * 0.88, p.main);
      const front = crescent(100, HYv - H.r * 0.08, H.r * 0.16)
        + crescent(100 - H.r * 0.62, HYv + H.r * 0.30, H.r * 0.09)
        + crescent(100 + H.r * 0.62, HYv + H.r * 0.30, H.r * 0.09);
      return { tail, back, front };
    },
    turtle(H, B, p) {
      const HYv = HY(H);
      // 龟壳画在身体下层：外圈深绿 + 内圈浅绿 + 放射纹，身体盖住中心只露出壳边
      const scx = 100, scy = B.cy + B.ry * 0.02;
      const rx = B.rx * 1.34, ry = B.ry * 1.12;
      const spokes = [];
      for (let i = 0; i < 8; i++) {
        const a = (Math.PI * 2 * i) / 8 + 0.2;
        spokes.push(`<line x1="${f(scx + Math.cos(a) * rx * 0.40)}" y1="${f(scy + Math.sin(a) * ry * 0.40)}" x2="${f(scx + Math.cos(a) * rx * 0.95)}" y2="${f(scy + Math.sin(a) * ry * 0.95)}" stroke="${p.shellDark}" stroke-width="${f(B.rx * 0.055)}" stroke-linecap="round" opacity="0.45"/>`);
      }
      const tail = ell(scx, scy, rx, ry, p.shell)
        + ell(scx, scy, rx - 5, ry - 4, p.shellLight)
        + ell(scx, scy, rx * 0.62, ry * 0.60, 'none', `stroke="${p.shellDark}" stroke-width="${f(B.rx * 0.06)}" opacity="0.45"`)
        + spokes.join('')
        + ell(scx, scy, rx, ry, 'none', `stroke="${p.shellDark}" stroke-width="${f(B.rx * 0.075)}" opacity="0.7"`);
      // 额头小鳞片 + 两个鼻孔
      const scales = [-0.30, 0, 0.30].map((k) => ell(100 + H.r * k, HYv - H.r * 0.46,
        H.r * 0.12, H.r * 0.075, p.shell, 'opacity="0.22"')).join('');
      const nostril = ell(100 - H.r * 0.07, HYv + H.r * 0.245, H.r * 0.022, H.r * 0.016, p.nose, 'opacity="0.55"')
        + ell(100 + H.r * 0.07, HYv + H.r * 0.245, H.r * 0.022, H.r * 0.016, p.nose, 'opacity="0.55"');
      return { tail, back: '', front: scales + nostril };
    },
    capybara(H, B, p) {
      const HYv = HY(H);
      // 水豚：几乎没有尾巴；小圆耳偏后；吻部极宽扁，两个鼻孔在上缘
      const ear = (cx) => circ(cx, HYv - H.r * 0.72, H.r * 0.17, p.dark)
        + circ(cx, HYv - H.r * 0.72, H.r * 0.10, p.nose, 'opacity="0.30"');
      const back = ear(100 - H.r * 0.60) + ear(100 + H.r * 0.60);
      const my = HYv + H.r * 0.36;
      const front = ell(100, my, H.r * 0.54, H.r * 0.30, p.belly)
        + ell(100 - H.r * 0.17, my - H.r * 0.06, H.r * 0.052, H.r * 0.036, p.nose)
        + ell(100 + H.r * 0.17, my - H.r * 0.06, H.r * 0.052, H.r * 0.036, p.nose)
        + `<path d="M ${f(100 - H.r * 0.20)} ${f(my + H.r * 0.12)} q ${f(H.r * 0.20)} ${f(H.r * 0.14)} ${f(H.r * 0.40)} 0" fill="none" stroke="${p.nose}" stroke-width="${f(H.r * 0.04)}" stroke-linecap="round" opacity="0.65"/>`;
      return { tail: '', back, front };
    },
    squirrel(H, B, p) {
      const HYv = HY(H);
      // 大尾巴：两团椭圆叠出蓬松感（画在身体后，向右上翘，比身体高一截）
      const tcx = 100 + B.rx * 1.20, tcy = B.cy - B.ry * 0.52;
      const tail = ell(tcx, tcy, B.rx * 0.66, B.ry * 1.16, p.tail, `transform="rotate(16 ${f(tcx)} ${f(tcy)})"`)
        + ell(tcx - B.rx * 0.14, tcy - B.ry * 0.04, B.rx * 0.42, B.ry * 0.84, p.main, `transform="rotate(16 ${f(tcx)} ${f(tcy)})" opacity="0.7"`)
        + path(`M ${f(tcx - B.rx * 0.30)} ${f(tcy - B.ry * 0.72)} q ${f(B.rx * 0.34)} ${f(-B.ry * 0.30)} ${f(B.rx * 0.62)} ${f(-B.ry * 0.04)}`,
          'none', `stroke="${p.light}" stroke-width="5" stroke-linecap="round" opacity="0.5"`);
      // 尖耳 + 耳尖那撮毛
      const ear = (cx) => {
        const s = cx < 100 ? -1 : 1;
        return path(`M ${f(100 + s * H.r * 0.50)} ${f(HYv - H.r * 0.40)} L ${f(100 + s * H.r * 0.74)} ${f(HYv - H.r * 1.08)} L ${f(100 + s * H.r * 1.06)} ${f(HYv - H.r * 0.28)} Z`, p.main)
          + path(`M ${f(100 + s * H.r * 0.66)} ${f(HYv - H.r * 0.50)} L ${f(100 + s * H.r * 0.75)} ${f(HYv - H.r * 0.92)} L ${f(100 + s * H.r * 0.97)} ${f(HYv - H.r * 0.36)} Z`, p.inner)
          + path(`M ${f(100 + s * H.r * 0.74)} ${f(HYv - H.r * 1.06)} l ${f(s * H.r * 0.09)} ${f(-H.r * 0.17)}`,
            'none', `stroke="${p.tail}" stroke-width="4" stroke-linecap="round"`);
      };
      const back = ear(100 - H.r * 0.56) + ear(100 + H.r * 0.56);
      // 两颗小门牙（松鼠的招牌）
      const ty = HYv + H.r * 0.55;
      const front = `<rect x="${f(100 - H.r * 0.075)}" y="${f(ty)}" width="${f(H.r * 0.068)}" height="${f(H.r * 0.10)}" rx="2.5" fill="#ffffff"/>`
        + `<rect x="${f(100 + H.r * 0.007)}" y="${f(ty)}" width="${f(H.r * 0.068)}" height="${f(H.r * 0.10)}" rx="2.5" fill="#ffffff"/>`;
      return { tail, back, front };
    },
    ragdoll(H, B, p) {
      const HYv = HY(H);
      // 蓬松尾巴：深咖粗描边 + 浅色蓬松尾尖
      const tail = path(`M ${f(100 + B.rx * 0.78)} ${f(B.cy + B.ry * 0.16)} q 30 -8 22 -44`,
        'none', `stroke="${p.point}" stroke-width="13" stroke-linecap="round"`)
        + circ(100 + B.rx * 0.78 + 18, B.cy - 28, 8, p.light, 'opacity="0.55"');
      // 三角立耳：深咖外耳 + 浅粉内耳（画在头后，向外上方翘，露得多才像猫）
      const ear = (cx) => {
        const s = cx < 100 ? -1 : 1;
        return path(`M ${f(100 + s * H.r * 0.50)} ${f(HYv - H.r * 0.40)} L ${f(100 + s * H.r * 0.74)} ${f(HYv - H.r * 1.14)} L ${f(100 + s * H.r * 1.12)} ${f(HYv - H.r * 0.26)} Z`, p.point)
          + path(`M ${f(100 + s * H.r * 0.62)} ${f(HYv - H.r * 0.46)} L ${f(100 + s * H.r * 0.75)} ${f(HYv - H.r * 0.96)} L ${f(100 + s * H.r * 1.00)} ${f(HYv - H.r * 0.34)} Z`, p.inner);
      };
      const back = ear(100 - H.r * 0.60) + ear(100 + H.r * 0.60);
      // 重点色面罩：细一圈环状描边（中间镂空，不压眼睛）+ 额头那道深色鼻梁
      const mask = (cx) => ell(cx, HYv + H.r * 0.04, H.r * 0.40, H.r * 0.46, 'none',
        `stroke="${p.point}" stroke-width="${f(H.r * 0.14)}" transform="rotate(${cx < 100 ? -10 : 10} ${f(cx)} ${f(HYv + H.r * 0.04)})"`);
      const front = mask(100 - H.r * 0.38) + mask(100 + H.r * 0.38)
        + `<path d="M 100 ${f(HYv - H.r * 0.66)} q ${f(-H.r * 0.10)} ${f(H.r * 0.22)} 0 ${f(H.r * 0.40)}" fill="none" stroke="${p.point}" stroke-width="${f(H.r * 0.09)}" stroke-linecap="round"/>`;
      return { tail, back, front };
    },
    redpanda(H, B, p) {
      const HYv = HY(H);
      // 环纹大尾巴：红棕底 + 三道浅色环 + 深色尾尖（画在身体后，向右上翘）
      const tcx = 100 + B.rx * 0.98, tcy = B.cy - B.ry * 0.30;
      const rot = `transform="rotate(18 ${f(tcx)} ${f(tcy)})"`;
      let tail = ell(tcx, tcy, B.rx * 0.58, B.ry * 1.06, p.tail, rot);
      [-0.40, -0.10, 0.20].forEach((dy) => {
        tail += ell(tcx + B.rx * 0.02, tcy + B.ry * dy, B.rx * 0.46, B.ry * 0.10, p.mark,
          rot + ' opacity="0.82"');
      });
      tail += ell(tcx + B.rx * 0.14, tcy - B.ry * 0.92, B.rx * 0.26, B.ry * 0.20, p.dark, rot);
      // 圆耳朵 + 白耳缘 + 深色耳心
      const ear = (cx) => circ(cx, HYv - H.r * 0.74, H.r * 0.30, p.main)
        + circ(cx, HYv - H.r * 0.74, H.r * 0.235, p.mark)
        + circ(cx, HYv - H.r * 0.72, H.r * 0.135, p.dark, 'opacity="0.55"');
      const back = ear(100 - H.r * 0.70) + ear(100 + H.r * 0.70);
      // 白眉纹 + 白脸颊纹 + 白吻部（画在五官之下，不挡眼睛/鼻子）
      const pre = ell(100 - H.r * 0.34, HYv - H.r * 0.34, H.r * 0.16, H.r * 0.09, p.mark, 'opacity="0.95"')
        + ell(100 + H.r * 0.34, HYv - H.r * 0.34, H.r * 0.16, H.r * 0.09, p.mark, 'opacity="0.95"')
        + ell(100 - H.r * 0.56, HYv + H.r * 0.30, H.r * 0.26, H.r * 0.18, p.mark, 'opacity="0.9"')
        + ell(100 + H.r * 0.56, HYv + H.r * 0.30, H.r * 0.26, H.r * 0.18, p.mark, 'opacity="0.9"')
        + ell(100, HYv + H.r * 0.36, H.r * 0.36, H.r * 0.24, p.mark, 'opacity="0.94"');
      // 额头小撮红棕毛
      const front = path(`M 100 ${f(HYv - H.r * 0.92)} q ${f(-H.r * 0.10)} ${f(H.r * 0.18)} ${f(-H.r * 0.02)} ${f(H.r * 0.30)}`,
        'none', `stroke="${p.light}" stroke-width="${f(H.r * 0.07)}" stroke-linecap="round" opacity="0.75"`);
      return { tail, back, pre, front };
    },
  };

  // 头部中心 y（供特征函数复用）
  function HY(H) { return H.y; }
  function dy0() { return 0; } // 占位，保持模板整洁

  // ---------- 阶段装饰 ----------
  function stageDeco(stage, HYv, R, p) {
    let back = '', front = '';
    if (stage >= 3) {
      back += circ(100, HYv + R * 0.4, R * 1.55, '#fff3c4', 'opacity="0.35"');
      back += circ(100, HYv + R * 0.4, R * 1.95, '#fff3c4', 'opacity="0.16"');
      // 金色小皇冠
      const cy = HYv - R * 0.92;
      const pts = `${100 - R * 0.34},${cy + R * 0.18} ${100 - R * 0.34},${cy - R * 0.10} ${100 - R * 0.16},${cy + R * 0.02} 100,${cy - R * 0.26} ${100 + R * 0.16},${cy + R * 0.02} ${100 + R * 0.34},${cy - R * 0.10} ${100 + R * 0.34},${cy + R * 0.18}`;
      front += `<polygon points="${pts}" fill="#ffd75e" stroke="#eab63a" stroke-width="3" stroke-linejoin="round"/>`;
      // 星星
      const star = (sx, sy, s) => `<polygon points="${f(sx)},${f(sy - s)} ${f(sx + s * 0.3)},${f(sy - s * 0.3)} ${f(sx + s)},${f(sy)} ${f(sx + s * 0.3)},${f(sy + s * 0.3)} ${f(sx)},${f(sy + s)} ${f(sx - s * 0.3)},${f(sy + s * 0.3)} ${f(sx - s)},${f(sy)} ${f(sx - s * 0.3)},${f(sy - s * 0.3)}" fill="#ffe27a"/>`;
      front += star(100 - R * 1.35, HYv - R * 0.2, 9) + star(100 + R * 1.35, HYv + R * 0.1, 7) + star(100 + R * 1.15, HYv - R * 0.9, 6);
    } else if (stage === 2) {
      // 颈部小蝴蝶结
      const by = HYv + R + 2;
      const bc = '#ff8fab';
      front = `<path d="M 100 ${f(by)} l ${f(-R * 0.28)} ${f(-R * 0.16)} l 0 ${f(R * 0.32)} z" fill="${bc}"/>`
        + `<path d="M 100 ${f(by)} l ${f(R * 0.28)} ${f(-R * 0.16)} l 0 ${f(R * 0.32)} z" fill="${bc}"/>`
        + circ(100, by, R * 0.10, '#ff6f97');
    }
    return { back, front };
  }

  function svg(species, stage, opts) {
    opts = opts || {};
    const key = PAL[species] ? species : 'rat';
    const p = PAL[key];
    const s = (stage >= 1 && stage <= 3) ? stage : 1;
    const sp = SP[s];
    const R = sp.headR, HYv = sp.hcy, BCY = sp.bcy, BRX = sp.brx, BRY = sp.bry;
    const H = { x: 100, y: HYv, r: R };
    const B = { cy: BCY, rx: BRX, ry: BRY };
    const d = DRAW[key](H, B, p);
    const deco = stageDeco(s, HYv, R, p);
    const uid = 'z' + (++UIDC);

    // 柔和径向渐变（模拟毛绒体积光）
    const defs = `<defs>
      <radialGradient id="${uid}b" cx="42%" cy="30%" r="78%">
        <stop offset="0%" stop-color="${p.light}"/><stop offset="58%" stop-color="${p.main}"/><stop offset="100%" stop-color="${p.dark}"/>
      </radialGradient>
      <radialGradient id="${uid}h" cx="40%" cy="26%" r="76%">
        <stop offset="0%" stop-color="${p.light}"/><stop offset="55%" stop-color="${p.main}"/><stop offset="100%" stop-color="${p.dark}"/>
      </radialGradient>
      <radialGradient id="${uid}v" cx="50%" cy="40%" r="66%">
        <stop offset="0%" stop-color="${p.belly}"/><stop offset="100%" stop-color="${p.light}"/>
      </radialGradient>
    </defs>`;

    // 身体（圆润团子）+ 短粗手脚 + 柔光
    const body = ell(100, BCY, BRX, BRY, `url(#${uid}b)`)
      + ell(100, BCY + BRY * 0.18, BRX * 0.62, BRY * 0.62, `url(#${uid}v)`)
      + ell(100 - BRX * 0.40, BCY - BRY * 0.44, BRX * 0.30, BRY * 0.24, '#ffffff', 'opacity="0.20"')
      + ell(100 - BRX * 0.98, BCY + BRY * 0.06, 9, 11, p.main, `transform="rotate(14 ${f(100 - BRX * 0.98)} ${f(BCY)})"`)
      + ell(100 + BRX * 0.98, BCY + BRY * 0.06, 9, 11, p.main, `transform="rotate(-14 ${f(100 + BRX * 0.98)} ${f(BCY)})"`)
      + ell(100 - BRX * 0.42, BCY + BRY * 0.86, 13, 8, p.dark, 'opacity="0.9"')
      + ell(100 + BRX * 0.42, BCY + BRY * 0.86, 13, 8, p.dark, 'opacity="0.9"');

    // 头（圆润团子）+ 顶部柔光
    const head = circ(100, HYv, R, `url(#${uid}h)`)
      + ell(100 - R * 0.32, HYv - R * 0.40, R * 0.30, R * 0.22, '#ffffff', 'opacity="0.26"');

    return `<svg class="zs-svg stage-${s}" viewBox="0 0 200 208" xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="xMidYMid meet" role="img" aria-label="${NAMES[key]}">
      ${defs}
      ${deco.back}
      <ellipse class="z-shadow" cx="100" cy="199" rx="${f(BRX * 0.95)}" ry="9" fill="#2b2f38" opacity="0.10"/>
      <g class="z-tail">${d.tail}</g>
      <g class="z-body-g">${body}</g>
      <g class="z-head-g">${d.back}${head}${d.pre || ''}${face(HYv, R, p)}${d.front}${deco.front}</g>
    </svg>`;
  }

  // 商城缩略：统一用第一形态
  function thumb(species) { return svg(species, 1); }

  function stageLabel(s) { return s === 1 ? '幼年' : s === 2 ? '少年' : '成年'; }

  window.Zodiac = { svg, thumb, stageLabel, names: NAMES, species: Object.keys(PAL) };
})();
