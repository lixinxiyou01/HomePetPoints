/* 家庭积分激励系统 · 前端 H5
 * 原生 HTML/CSS/JS，无构建依赖。调用 /api 接口。
 */
(function () {
  'use strict';
  const API = '/api';
  const LS_KEY = 'hpp_store';

  const AVATARS = [
    { key: 'bear', e: '🐻' }, { key: 'cat', e: '🐱' }, { key: 'dog', e: '🐶' },
    { key: 'rabbit', e: '🐰' }, { key: 'panda', e: '🐼' }, { key: 'fox', e: '🦊' },
    { key: 'tiger', e: '🐯' }, { key: 'frog', e: '🐸' }, { key: 'pig', e: '🐷' },
    { key: 'chick', e: '🐤' }, { key: 'lion', e: '🦁' }, { key: 'monkey', e: '🐵' },
    { key: 'penguin', e: '🐧' }, { key: 'cow', e: '🐮' }, { key: 'horse', e: '🐴' },
  ];
  const avatarEmoji = (k) => (AVATARS.find(a => a.key === k) || { e: '🙂' }).e;
  // 宠物 emoji（用于家长端孩子概况的宠物标识）
  const SPECIES_EMOJI = { rat: '🐭', ox: '🐮', tiger: '🐯', rabbit: '🐰', dragon: '🐲', snake: '🐍', horse: '🐴', goat: '🐐', monkey: '🐵', rooster: '🐔', dog: '🐶', pig: '🐷', unicorn: '🦄', panda: '🐼', moonfox: '🦊', turtle: '🐢', redpanda: '🦝' };
  const speciesEmoji = (k) => SPECIES_EMOJI[k] || '🐾';
  // 统一时间展示：后端返回 ISO(UTC，带 .000Z)，转成本地时间 MM-DD HH:mm
  const fmtTime = (t) => {
    if (!t) return '';
    const s = String(t);
    const d = new Date(s);
    if (isNaN(d.getTime())) return s.replace('T', ' ').slice(5, 16);
    const p = (n) => String(n).padStart(2, '0');
    return p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };
  // 导航图标：统一 24×24 线性 SVG，stroke 用 currentColor 继承文字色（激活/置灰自动跟随），
  // 替代 emoji —— emoji 在各平台字形不一致、无法跟着主题变色，且视觉重量偏重。
  const ni = (body) => `<svg class="ni" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  const ICONS = {
    home: ni('<path d="M4 10.6L12 3.8L20 10.6V20a1 1 0 0 1-1 1H15v-6H9v6H5a1 1 0 0 1-1-1Z"/>'),
    star: ni('<path d="M12 3.2l2.6 5.3 5.8.85-4.2 4.1 1 5.75L12 16.5l-5.2 2.7 1-5.75-4.2-4.1 5.8-.85Z"/>'),
    paw: ni('<ellipse cx="6.6" cy="10.3" rx="2" ry="2.6"/><ellipse cx="10.3" cy="7.4" rx="2.1" ry="2.9"/><ellipse cx="13.7" cy="7.4" rx="2.1" ry="2.9"/><ellipse cx="17.4" cy="10.3" rx="2" ry="2.6"/><ellipse cx="12" cy="15.9" rx="3.5" ry="3.1"/>'),
    swap: ni('<path d="M3.5 8.5h13"/><path d="M13.5 5.5l3 3-3 3"/><path d="M20.5 15.5h-13"/><path d="M10.5 12.5l-3 3 3 3"/>'),
    sliders: ni('<path d="M3 7h9.8"/><circle cx="15.5" cy="7" r="2.3"/><path d="M17.8 7H21"/><path d="M3 17h4.2"/><circle cx="10" cy="17" r="2.3"/><path d="M12.3 17H21"/>'),
    edit: ni('<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/>'),
    bag: ni('<path d="M5.5 8h13l-1.1 11.4a2 2 0 0 1-2 1.8H8.6a2 2 0 0 1-2-1.8Z"/><path d="M9 8V6.5a3 3 0 0 1 6 0V8"/>'),
    user: ni('<circle cx="12" cy="8" r="3.8"/><path d="M4.8 20.4c1.1-3.6 3.9-5.5 7.2-5.5s6.1 1.9 7.2 5.5"/>'),
    logout: ni('<path d="M9 5H6a2 2 0 0 0-2 2v10a2 2 0 0 0 2 2h3"/><path d="M9 12h10"/><path d="M14 7l5 5-5 5"/>'),
    book: ni('<path d="M4.5 5.2A2.2 2.2 0 0 1 6.7 3H19v14.6H6.7a2.2 2.2 0 0 0-2.2 2.2Z"/><path d="M4.5 19.8A2.2 2.2 0 0 1 6.7 17.6H19V21H6.7a2.2 2.2 0 0 1-2.2-1.2Z"/><path d="M8.6 7.6h6.2"/><path d="M8.6 11h4.2"/>'),
  };

  // 宠物配色（与 server/services/petColor.js 同一份表）：用 hue-rotate/saturate 给 3D 立绘上色
  // original 永远免费，其余配色首次使用消耗 1 个染色剂，解锁后自由切换
  const PET_COLORS = [
    { key: 'original', name: '原色',   hue: 0,   sat: 1,    chip: '#ffb27a' },
    { key: 'sakura',   name: '樱花粉', hue: -45, sat: 1.1,  chip: '#ff8fb0' },
    { key: 'lemon',    name: '柠檬黄', hue: 30,  sat: 1.25, chip: '#ffd76a' },
    { key: 'mint',     name: '薄荷绿', hue: 110, sat: 1.05, chip: '#7fe0b0' },
    { key: 'sky',      name: '天空蓝', hue: 185, sat: 1.05, chip: '#7fb8ff' },
    { key: 'grape',    name: '葡萄紫', hue: 255, sat: 1,    chip: '#b48cff' },
    { key: 'ember',    name: '烈焰红', hue: -75, sat: 1.2,  chip: '#ff6b5a' },
    { key: 'mist',     name: '星空灰', hue: 0,   sat: 0.15, chip: '#c3c8d4' },
  ];
  const petColorOf = (k) => PET_COLORS.find(c => c.key === (k || 'original')) || PET_COLORS[0];
  // 只给立绘上色，配饰层保持本色（红围巾不该跟着宠物一起变绿）
  // 用 CSS 变量而不是直接写 filter，这样不会覆盖掉 .pet-3d 上的投影（见 style.css）
  function petColorStyle(k) {
    const c = petColorOf(k);
    if (c.key === 'original') return '';
    return `--ph:${c.hue}deg;--ps:${c.sat}`;
  }

  // ---------------- 存储 ----------------
  const store = {
    token: null, user: null, family: null,
    load() { try { const s = JSON.parse(localStorage.getItem(LS_KEY) || '{}'); this.token = s.token; this.user = s.user; this.family = s.family; } catch (e) {} },
    save() { localStorage.setItem(LS_KEY, JSON.stringify({ token: this.token, user: this.user, family: this.family })); },
    clear() { this.token = this.user = this.family = null; localStorage.removeItem(LS_KEY); },
  };
  store.load();

  // ---------------- API ----------------
  async function api(path, method, body) {
    const opt = { method: method || 'GET', headers: {}, cache: 'no-store' };
    if (body !== undefined) { opt.headers['Content-Type'] = 'application/json'; opt.body = JSON.stringify(body); }
    if (store.token) opt.headers['Authorization'] = 'Bearer ' + store.token;
    // 超时保护：避免网络异常时页面永久停在「加载中」
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    let timer = null;
    if (ctrl) {
      opt.signal = ctrl.signal;
      timer = setTimeout(() => ctrl.abort(), 12000);
    }
    let res;
    try {
      res = await fetch(API + path, opt);
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('请求超时，请检查网络后重试');
      throw new Error('无法连接服务器，请确认服务已启动');
    } finally {
      if (timer) clearTimeout(timer);
    }
    let data; try { data = await res.json(); } catch (e) { data = {}; }
    if (res.status === 401) {
      store.clear(); clearUiState();
      if (location.hash === '#/login') render(); else location.hash = '#/login';
      throw new Error('登录已失效，请重新登录');
    }
    if (data.code !== 0 && data.code !== undefined) {
      const err = new Error(data.msg || '请求失败'); err.code = data.code; throw err;
    }
    return data.data;
  }
  const idem = () => 'ui_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

  // ---------------- UI 助手 ----------------
  function esc(s) {
    if (s === null || s === undefined) return '';
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }
  // ---------------- 音效（WebAudio 合成，不依赖音频文件） ----------------
  // 学生端：点击按钮 / 提示提醒 / 答题对错 / 升级徽章都有声音；家长端不响。
  // 单个 AudioContext 复用；不支持的环境（如 jsdom、老内核）静默降级，不影响任何功能。
  // 开关存 localStorage（hpp_sfx='0' 关闭），入口在孩子端「我的」页。
  const SFX = (() => {
    const KEY = 'hpp_sfx';
    let ctx = null;
    let master = null;
    function enabled() {
      try { return localStorage.getItem(KEY) !== '0'; } catch (e) { return true; }
    }
    function setEnabled(v) {
      try { localStorage.setItem(KEY, v ? '1' : '0'); } catch (e) {}
    }
    function isChild() {
      try {
        if (store.user && store.user.role) return store.user.role === 'child';
        // 未登录时：停在孩子登录页（家庭码 + 数字键盘）也算学生端，家长登录页不响
        const tab = document.querySelector('.auth-tabs .tab.active');
        return !!(tab && tab.getAttribute('data-m') === 'child');
      } catch (e) { return false; }
    }
    function ensure() {
      if (ctx) return ctx;
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
        master = ctx.createGain();
        master.gain.value = 0.82;            // 总音量：0.45 → 0.68（+50%）→ 0.82（再 +20%，0.68×1.2≈0.816）
        master.connect(ctx.destination);
      } catch (e) { ctx = null; master = null; }
      return ctx;
    }
    // 音效库（玩具 / 卡通质感）
    // f=频率(Hz)、t=起始(秒)、d=时长、v=音量、type=波形、to=滑音终点
    // h2=高八度泛音强度(0~1，木琴/小铃的「玩具琴」味)、vib={rate,depth}=频率颤音(卡通弹跳)
    // lp=低通截止(Hz，柔化方波)、atk=起音秒(默认 0.008)
    const BANK = {
      // 卡通气泡「咕嘟/啵」：正弦上冲 + 快速气泡颤音（小气泡咕噜）
      tap:     [{ f: 420, to: 1180, d: 0.085, v: 0.055, type: 'sine', vib: { rate: 34, depth: 22 } },
                { f: 860, to: 1420, t: 0.04, d: 0.065, v: 0.03, type: 'sine' }],
      // 泡泡「啵」：正弦上滑
      select:  [{ f: 880, to: 1320, d: 0.085, v: 0.07, type: 'sine', h2: 0.12 }],
      // 小铃「叮咚」
      toast:   [{ f: 988, d: 0.07, v: 0.06, type: 'triangle', h2: 0.28 },
                { f: 1318, t: 0.07, d: 0.14, v: 0.06, type: 'triangle', h2: 0.3 }],
      // 小喇叭「嘀嘀—嘟」：尾音带卡通颤音
      prompt:  [{ f: 523, to: 587, d: 0.075, v: 0.065, type: 'triangle', h2: 0.2 },
                { f: 784, t: 0.09, d: 0.17, v: 0.07, type: 'triangle', h2: 0.25, vib: { rate: 16, depth: 12 } }],
      // 小闹钟三连铃
      remind:  [{ f: 1175, d: 0.09, v: 0.07, type: 'triangle', h2: 0.35 },
                { f: 1175, t: 0.15, d: 0.09, v: 0.07, type: 'triangle', h2: 0.35 },
                { f: 1175, t: 0.30, d: 0.14, v: 0.065, type: 'triangle', h2: 0.35 }],
      // 卡通警报「呜—哇」：方波过低通，像玩具小喇叭
      error:   [{ f: 330, to: 262, d: 0.12, v: 0.05, type: 'square', lp: 1400 },
                { f: 247, to: 196, t: 0.13, d: 0.2, v: 0.045, type: 'square', lp: 1200 }],
      // 木琴上行「叮铃铃」
      correct: [{ f: 784, d: 0.09, v: 0.08, type: 'triangle', h2: 0.3 },
                { f: 1046, t: 0.085, d: 0.11, v: 0.08, type: 'triangle', h2: 0.32 },
                { f: 1318, t: 0.17, d: 0.24, v: 0.075, type: 'triangle', h2: 0.34, vib: { rate: 15, depth: 14 } }],
      // 卡通「boing」：下滑 + 弹跳颤音
      wrong:   [{ f: 392, to: 311, d: 0.13, v: 0.075, type: 'triangle', vib: { rate: 20, depth: 14 } },
                { f: 262, to: 185, t: 0.14, d: 0.28, v: 0.07, type: 'triangle', vib: { rate: 11, depth: 16 } }],
      // 游戏金币式双音
      coin:    [{ f: 988, d: 0.06, v: 0.06, type: 'square', lp: 2600 },
                { f: 1318, t: 0.055, d: 0.16, v: 0.055, type: 'square', lp: 2600 }],
      // 玩具钢琴爬升
      levelup: [{ f: 523, d: 0.11, v: 0.08, type: 'triangle', h2: 0.25 },
                { f: 659, t: 0.1, d: 0.11, v: 0.08, type: 'triangle', h2: 0.27 },
                { f: 784, t: 0.2, d: 0.12, v: 0.085, type: 'triangle', h2: 0.3 },
                { f: 1046, t: 0.31, d: 0.32, v: 0.085, type: 'triangle', h2: 0.3, vib: { rate: 13, depth: 16 } }],
      // 华丽琶音 + 高音闪铃
      achieve: [{ f: 523, d: 0.12, v: 0.07, type: 'triangle', h2: 0.25 },
                { f: 659, t: 0.1, d: 0.12, v: 0.07, type: 'triangle', h2: 0.27 },
                { f: 784, t: 0.2, d: 0.12, v: 0.075, type: 'triangle', h2: 0.3 },
                { f: 1046, t: 0.3, d: 0.34, v: 0.085, type: 'triangle', h2: 0.3, vib: { rate: 12, depth: 14 } },
                { f: 1568, t: 0.3, d: 0.3, v: 0.05, type: 'sine' },
                { f: 2093, t: 0.42, d: 0.26, v: 0.035, type: 'sine', vib: { rate: 18, depth: 24 } }],
      // 交卷达标：上行大调 + 颤音尾音
      win:     [{ f: 523, d: 0.1, v: 0.075, type: 'triangle', h2: 0.25 },
                { f: 659, t: 0.09, d: 0.1, v: 0.075, type: 'triangle', h2: 0.27 },
                { f: 784, t: 0.18, d: 0.1, v: 0.08, type: 'triangle', h2: 0.3 },
                { f: 1046, t: 0.27, d: 0.16, v: 0.085, type: 'triangle', h2: 0.32 },
                { f: 1318, t: 0.4, d: 0.32, v: 0.08, type: 'triangle', h2: 0.32, vib: { rate: 12, depth: 16 } }],
      // 未达标：柔和下行
      fail:    [{ f: 523, to: 466, d: 0.16, v: 0.065, type: 'triangle', h2: 0.2 },
                { f: 392, to: 349, t: 0.14, d: 0.26, v: 0.065, type: 'triangle', h2: 0.2 }],
    };
    function play(name) {
      if (!isChild() || !enabled()) return;
      const c = ensure();
      if (!c) return;
      try { if (c.state === 'suspended') c.resume(); } catch (e) {}
      const seq = BANK[name];
      if (!seq) return;
      const t0 = (c.currentTime || 0) + 0.01;
      seq.forEach((n) => {
        try {
          const dur = n.d || 0.1;
          const st = t0 + (n.t || 0);
          const atk = Math.min(n.atk || 0.008, dur * 0.5);
          const vol = n.v || 0.05;
          // 低通（柔化方波，去掉刺耳的高次谐波），环境不支持就直连
          let dest = master;
          if (n.lp && typeof c.createBiquadFilter === 'function') {
            try {
              const flt = c.createBiquadFilter();
              flt.type = 'lowpass'; flt.frequency.value = n.lp;
              flt.connect(master);
              dest = flt;
            } catch (e) { dest = master; }
          }
          const osc = c.createOscillator();
          const g = c.createGain();
          osc.type = n.type || 'sine';
          osc.frequency.setValueAtTime(n.f, st);
          if (n.to) osc.frequency.exponentialRampToValueAtTime(Math.max(1, n.to), st + dur);
          g.gain.setValueAtTime(0.0001, st);
          g.gain.exponentialRampToValueAtTime(vol, st + atk);
          g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
          osc.connect(g); g.connect(dest);
          // 高八度泛音：给木琴/小铃的玩具琴质感（与主音同起，衰减略快）
          if (n.h2) {
            try {
              const o2 = c.createOscillator();
              const g2 = c.createGain();
              o2.type = n.type || 'sine';
              o2.frequency.setValueAtTime(n.f * 2, st);
              g2.gain.setValueAtTime(0.0001, st);
              g2.gain.exponentialRampToValueAtTime(vol * n.h2, st + atk);
              g2.gain.exponentialRampToValueAtTime(0.0001, st + dur * 0.78);
              o2.connect(g2); g2.connect(dest);
              o2.start(st); o2.stop(st + dur + 0.03);
            } catch (e) { /* 泛音失败不影响主音 */ }
          }
          // 频率颤音：卡通弹跳感（boing / 甩尾）
          if (n.vib) {
            try {
              const lfo = c.createOscillator();
              const lg = c.createGain();
              lfo.frequency.setValueAtTime(n.vib.rate, st);
              lg.gain.setValueAtTime(n.vib.depth, st);
              lfo.connect(lg); lg.connect(osc.frequency);
              lfo.start(st); lfo.stop(st + dur + 0.03);
            } catch (e) { /* 颤音失败不影响主音 */ }
          }
          osc.start(st); osc.stop(st + dur + 0.03);
        } catch (e) { /* 单个音符失败不影响其它 */ }
      });
    }
    return { play, enabled, setEnabled, toggle() { const v = !enabled(); setEnabled(v); return v; } };
  })();

  // 统一错误出口：凡是「背包里没有 XX，请先去商城购买」类错误，升级为带「关闭 / 去购买」的弹窗；
  // 弹窗内发生的错误就地提示（不覆盖当前弹窗），其余走弹窗提醒
  function showError(msg) {
    if (/请先去商城购买|先去商城买|商城购买/.test(String(msg || ''))) {
      SFX.play('error');
      modal({
        title: '缺少道具',
        body: '<div class="modal-body">' + esc(msg) + '</div>',
        actions: [
          { label: '关闭', cls: 'btn-ghost' },
          { label: '去购买', cls: 'btn-primary', onClick: () => navTo('#/c/shop') },
        ],
      });
      return;
    }
    // 正在弹窗里提交（改名 / 添加成员 / 规则编辑 …）→ 直接把错误显示在弹窗内
    if (document.querySelector('#modal:not(.hidden)')) { formError(msg); return; }
    popup(msg, 'error');
  }
  // 轻提示：底部胶囊，自动消失。只用于纯状态反馈（切换宠物 / 已保存 / 已脱下 …）
  function toast(msg, ms) {
    const t = document.getElementById('toast');
    if (!t) return;
    SFX.play('toast');
    clearTimeout(toast._t);
    t.classList.remove('popup');
    t.textContent = msg;
    t.classList.remove('show');
    void t.offsetWidth;                 // 重置动画，连续提示也能看出变化
    t.classList.add('show');
    toast._t = setTimeout(() => t.classList.remove('show'), ms || 2200);
  }
  // 弹窗提醒：有后续操作 / 需要用户知晓时用；居中卡片，点击任意处关闭
  // sfx 可选：默认提醒音 'prompt'，错误类传 'error'
  function popup(msg, sfx) {
    const t = document.getElementById('toast');
    if (!t) return;
    SFX.play(sfx || 'prompt');
    clearTimeout(toast._t);
    t.classList.add('popup');
    t.textContent = msg;
    t.classList.remove('show');
    void t.offsetWidth;
    t.classList.add('show');
    if (!popup._bound) {
      popup._bound = true;
      // 捕获阶段：点任意处关闭，但不阻断原按钮的 click —— 同一次点击能继续生效
      document.addEventListener('pointerdown', () => {
        const el = document.getElementById('toast');
        if (el && el.classList.contains('popup') && el.classList.contains('show')) el.classList.remove('show');
      }, true);
      document.addEventListener('keydown', (e) => {
        const el = document.getElementById('toast');
        if (!el || !el.classList.contains('show') || !el.classList.contains('popup')) return;
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') el.classList.remove('show');
      }, true);
    }
  }
  // 表单校验提示：就地显示，不弹新窗口。
  // 宿主优先级：当前打开的弹窗 > 登录/注册表单；都没有才降级为弹窗提醒。
  // focusSel 传入出错字段的选择器，会高亮并聚焦；用户一输入提示就自动消失。
  function formError(msg, focusSel) {
    const mBody = document.querySelector('#modal:not(.hidden) #modal-body');
    const host = mBody || document.getElementById('auth-form');
    if (!host) { popup(msg); return; }
    let el = host.querySelector('.form-err');
    if (!el) {
      el = document.createElement('div');
      el.className = 'form-err';
      el.innerHTML = '<span class="fe-ic">⚠️</span><span class="fe-tx"></span>';
      const anchor = host.querySelector('.btn-block');   // 登录页：显示在提交按钮上方
      if (anchor) host.insertBefore(el, anchor); else host.insertBefore(el, host.firstChild);
    }
    el.querySelector('.fe-tx').textContent = msg;
    SFX.play('error');
    el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake');
    host.scrollTop = 0;
    if (focusSel) {
      const f = host.querySelector(focusSel);
      if (f) { f.classList.add('invalid'); try { f.focus(); } catch (e) {} }
    }
    if (!host._errBound) {
      host._errBound = true;
      const clear = () => {
        host.querySelectorAll('.form-err').forEach(x => x.remove());
        host.querySelectorAll('.invalid').forEach(x => x.classList.remove('invalid'));
      };
      host.addEventListener('input', clear, true);
      host.addEventListener('change', clear, true);
    }
  }
  // 弹窗按钮倒计时：解析类弹窗要等孩子读一遍（默认 10s）才允许关闭/进下一题
  let modalTimers = [];
  function clearModalTimers() { modalTimers.forEach((t) => clearInterval(t)); modalTimers = []; }
  const qzExplainLockMs = () => {
    const v = Number(window.HPP_UI && window.HPP_UI.qzExplainLockMs);
    return Number.isFinite(v) && v >= 0 ? v : 10000;
  };
  function modal({ title, body, actions }) {
    clearModalTimers();
    const mask = document.getElementById('modal');
    document.getElementById('modal-title').innerHTML = title || '';
    document.getElementById('modal-body').innerHTML = body || '';
    const act = document.getElementById('modal-actions'); act.innerHTML = '';
    (actions || []).forEach(a => {
      const b = document.createElement('button');
      b.className = 'btn ' + (a.cls || 'btn-ghost');
      const label = a.label;
      b.textContent = label;
      b.onclick = () => { if (b.disabled) return; if (a.onClick) a.onClick(); if (a.close !== false) closeModal(); };
      const wait = Math.max(0, Number(a.delay) || 0);
      if (wait > 0) {
        let left = Math.ceil(wait / 1000);
        b.disabled = true; b.classList.add('is-wait'); b.setAttribute('aria-disabled', 'true');
        b.textContent = `${label}（${left}s）`;
        const t = setInterval(() => {
          left -= 1;
          if (left <= 0) {
            clearInterval(t);
            b.disabled = false; b.classList.remove('is-wait'); b.removeAttribute('aria-disabled');
            b.textContent = label;
          } else {
            b.textContent = `${label}（${left}s）`;
          }
        }, 1000);
        modalTimers.push(t);
      }
      act.appendChild(b);
    });
    mask.classList.remove('hidden');
    syncScrollLock();
  }
  function closeModal() { clearModalTimers(); document.getElementById('modal').classList.add('hidden'); syncScrollLock(); }

  // ---------------- 弹窗滚动锁（防止弹窗打开时滑动穿透到底层页面） ----------------
  // 弹窗/全屏浮层打开时给 <html> 加 hpp-scroll-lock（CSS 置 overflow hidden 锁住文档滚动），
  // 并在非可滚区域拦截 touchmove（兜底 iOS 等 overflow hidden 挡不住触摸滚动的环境）。
  const SCROLL_LOCK_SEL = '#modal:not(.hidden), .qn-overlay, .prz-ov, .box-ov, .ach-overlay, .lvup-ov, .evo-overlay';
  function syncScrollLock() {
    const html = document.documentElement;
    if (!html) return;
    const want = !!document.querySelector(SCROLL_LOCK_SEL);
    if (want !== html.classList.contains('hpp-scroll-lock')) html.classList.toggle('hpp-scroll-lock', want);
  }
  // 触摸点是否落在弹窗内可滚动区域（能纵/横向滚就放行，让弹窗自己的内容照常滚动）
  function inScrollableArea(el) {
    while (el && el !== document.body && el !== document.documentElement) {
      if (el.nodeType === 1) {
        const cs = getComputedStyle(el);
        const canY = (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1;
        const canX = (cs.overflowX === 'auto' || cs.overflowX === 'scroll') && el.scrollWidth > el.clientWidth + 1;
        if (canY || canX) return true;
      }
      el = el.parentElement;
    }
    return false;
  }
  document.addEventListener('touchmove', (e) => {
    if (!document.documentElement.classList.contains('hpp-scroll-lock')) return;
    if (e.touches && e.touches.length > 1) return;   // 多指手势不拦
    if (inScrollableArea(e.target)) return;
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  // 浮层都是动态插入/移除的，用观察器自动同步锁定状态（不依赖各弹窗逐个改开关代码）
  (function watchScrollLock() {
    if (window.MutationObserver) {
      const mo = new MutationObserver(syncScrollLock);
      mo.observe(document.body, { childList: true, subtree: true });
      const m = document.getElementById('modal');
      if (m) mo.observe(m, { attributes: true, attributeFilter: ['class', 'hidden'] });
    }
    syncScrollLock();
  })();

  async function confirmDialog(title, text) {
    return new Promise(res => {
      SFX.play('prompt');
      modal({ title, body: '<div class="modal-body">' + esc(text) + '</div>', actions: [
        { label: '取消', cls: 'btn-ghost', onClick: () => res(false) },
        { label: '确定', cls: 'btn-primary', onClick: () => res(true) },
      ] });
    });
  }
  // ---------------- 退出登录 ----------------
  // 统一出口：确认 → 清本地会话 → 回登录页（不依赖 hashchange，避免移动端 WebView 不触发导致"点了没反应"）
  function clearUiState() {
    const m = document.getElementById('modal');
    if (m) { m.classList.add('hidden'); syncScrollLock(); }
    const mb = document.getElementById('modal-body'); if (mb) mb.innerHTML = '';
    const ma = document.getElementById('modal-actions'); if (ma) ma.innerHTML = '';
    const t = document.getElementById('toast'); if (t) t.classList.remove('show');
  }
  let loggingOut = false;
  async function doLogout() {
    if (loggingOut) return;          // 防连点 / 防双绑定导致弹两次
    loggingOut = true;
    let yes = false;
    try {
      yes = await confirmDialog('退出登录', '退出后需要重新输入家庭码登录，确定退出吗？');
    } catch (e) {
      yes = true;                    // 弹窗自身异常不阻塞退出
    }
    if (!yes) { loggingOut = false; return; }

    const token = store.token;
    try {
      store.clear();                 // 清空 token / user / family 并移除 localStorage
    } catch (e) {}
    clearUiState();
    authMode = 'parent';             // 回到登录页默认「家长登录」标签

    // 用 replaceState 改写地址并主动重绘：不产生可回退的已登录历史，也不依赖 hashchange
    try {
      history.replaceState(null, '', location.pathname + location.search + '#/login');
    } catch (e) {
      try { location.hash = '#/login'; } catch (_) {}
    }
    render();                        // 显式重绘，保证一定回到登录页

    // 无状态 JWT 后端只需记审计，通知失败不影响本地退出
    if (token) {
      try {
        fetch(API + '/auth/logout', { method: 'POST', headers: { 'Authorization': 'Bearer ' + token } }).catch(() => {});
      } catch (e) {}
    }
    setTimeout(() => { loggingOut = false; }, 600);
    setTimeout(() => toast('已退出登录'), 80);
  }
  // 学生端通用点击音：所有按钮 / 可点卡片 / 底部导航点击都有一声轻响。
  // 答题选项走 select/correct/wrong 专属音效，带 data-sfx="off" 的元素也跳过，避免叠音；
  // 禁用元素点了本来没反应，不响。SFX.play 内部已按「孩子端 + 开关」过滤。
  document.addEventListener('click', (e) => {
    const t = e.target;
    if (!t || !t.closest) return;
    const el = t.closest('button, .btn, a, [data-h], .tb, .nav-item, .ps-item, .tpl-card, .inv-tab, .item-row, .scene-switch, .scene-suit, .scene-color, .shop-tab, .qz-psg-h, .qz-replay, [role="button"]');
    if (!el) return;
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') return;
    if (el.closest('.qz-opt')) return;
    if (el.dataset && el.dataset.sfx === 'off') return;
    SFX.play('tap');
  }, true);
  // 事件委托：任何带 data-logout 的元素都能退出（不依赖各页面单独绑定，接口失败也不会丢按钮）
  document.addEventListener('click', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('[data-logout]') : null;
    if (!el) return;
    e.preventDefault();
    doLogout();
  });
  // 事件委托：点击徽章（墙 / 弹窗内皆可）→ 弹出说明详情
  document.addEventListener('click', (e) => {
    const el = e.target && e.target.closest ? e.target.closest('.badge-item[data-badge]') : null;
    if (!el) return;
    e.preventDefault();
    openBadgeDetail(el);
  });
  // 键盘可达性：聚焦徽章后回车 / 空格也能打开
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const el = e.target && e.target.closest ? e.target.closest('.badge-item[data-badge]') : null;
    if (!el) return;
    e.preventDefault();
    openBadgeDetail(el);
  });

  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.from((root || document).querySelectorAll(sel)); }
  function money(n) { return (n == null ? 0 : Number(n)); }
  function effExp(i) { try { const e = typeof i.effect_json === 'string' ? JSON.parse(i.effect_json) : i.effect_json; return e && e.exp ? e.exp : 0; } catch (e) { return 0; } }
  // 道具效果属性标签：仅「食品 / 用品」在商城卡片上展示属性（装扮/外观不展示）
  function itemEffectAttrs(i) {
    if (!i || !['food', 'clean', 'toy'].includes(i.category)) return '';
    let e; try { e = typeof i.effect_json === 'string' ? JSON.parse(i.effect_json) : (i.effect_json || {}); } catch (_) { e = {}; }
    const map = [
      ['satiety', 'it-attr-satiety', '🍚', '饱食'],
      ['clean', 'it-attr-clean', '🫧', '清洁'],
      ['mood', 'it-attr-mood', '💗', '心情'],
      ['exp', 'it-attr-exp', '⭐', '经验'],
    ];
    const tags = map.filter(([k]) => Number(e[k]) > 0)
      .map(([k, cls, ic, nm]) => `<span class="it-attr ${cls}">${ic} ${nm}+${Number(e[k])}</span>`);
    if (!tags.length) return '';
    return `<div class="it-attrs">${tags.join('')}</div>`;
  }

  // ---------------- 路由 ----------------
  const app = document.getElementById('app');
  // 注意：给 location.hash 赋相同值不会触发 hashchange。
  // 刷新时 hash 往往已等于目标路由，若只赋值就会永远停在「加载中」，故同值时手动渲染。
  // topbar 是 fixed，实测其高度写回 --tb-h，避免写死值与真实高度不符留出空隙
  function syncTopbarVar() {
    const tb = document.querySelector('.topbar');
    if (!tb) return;
    const h = Math.round(tb.getBoundingClientRect().height);
    if (h) document.documentElement.style.setProperty('--tb-h', h + 'px');
  }

  // 一级菜单页（与 PARENT_NAV / CHILD_NAV 保持一致）：切换时不累积历史栈
  const TOP_LEVEL_HASHES = new Set([
    '#/p/overview', '#/p/score', '#/p/pets', '#/p/rules', '#/p/rewards', '#/p/shop', '#/p/exchange', '#/p/ledger',
    '#/c/pet', '#/c/quiz', '#/c/apply', '#/c/shop', '#/c/me',
  ]);
  function navTo(hash) {
    if (location.hash === hash) { render(); return; }
    if (TOP_LEVEL_HASHES.has(hash)) {
      // 一级页用 replace：不压栈。二级页返回能回到一级，一级页再返回直接退出
      try { location.replace(hash); return; } catch (e) { /* 退化到普通跳转 */ }
    }
    location.hash = hash;
  }
  function currentHash() { return location.hash || '#/login'; }

  // 跨天检测：记录上次渲染的日期，回到前台/切回标签页时若已跨天就重渲染，
  // 避免「昨天用完的规则今天仍显示已达上限」（页面从昨天开着未重新拉数据）。
  let appDay = '';
  function todayKey() { const d = new Date(); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }

  function render() {
    appDay = todayKey();
    const hash = currentHash();
    if (!store.token || !store.user || !store.user.role) { renderAuth(hash); return; }
    // 已登录但 family 缺名称（老 session / 旧登录接口只回 id）：补拉一次，免重登
    if (!store.family || !store.family.name) ensureFamily();
    if (hash.startsWith('#/p/') && store.user.role !== 'child') return renderParent(hash);
    if (hash.startsWith('#/c/') && store.user.role === 'child') return renderChild(hash);
    // 角色不匹配或未知 hash → 跳首页
    navTo(store.user.role === 'child' ? '#/c/pet' : '#/p/overview');
  }
  // 老 session：登录时后端只回了 family.id，没有 name，topbar 无法显示家庭名。
  // 这里 fire-and-forget 补拉一次 /families/current，拉到后刷新 store 并就地改 topbar 标题。
  let familyEnsuring = false;
  async function ensureFamily() {
    if (familyEnsuring) return;
    familyEnsuring = true;
    try {
      const fam = await api('/families/current');
      store.family = Object.assign({}, store.family, fam);
      store.save();
      const h = currentHash();
      if (h.startsWith('#/p/overview')) {
        const t = document.querySelector('.topbar-title');
        if (t) t.textContent = pageTitle(h);
      }
    } catch (e) { /* 静默，下次渲染再试 */ }
    finally { familyEnsuring = false; }
  }
  window.addEventListener('hashchange', render);

  // 回到前台 / 标签页可见 / bfcache 恢复 / 窗口聚焦：重拉当前页数据。
  // iOS(Safari/PWA) 从后台切回时常保留旧快照，只有杀掉进程才会刷新，
  // 这里在恢复可见时主动重渲染，避免「计分次数/上限/余额」不更新。
  let lastHiddenAt = 0;
  let lastAutoRefresh = 0;
  // 用户最近一次指针/触摸按下时间。Android WebView 冷启动后首次点击会先给窗口一个 focus，
  // 若此时触发自动刷新重渲染，这次点击就落在被替换掉的旧节点上 —— 表现就是「第一下没反应，
  // 页面闪一下刷新，第二下才进得去」。所以刚按下/刚点过的 1.2 秒内一律不做自动刷新。
  let lastPointerAt = 0;
  ['pointerdown', 'touchstart', 'mousedown'].forEach((ev) => {
    document.addEventListener(ev, () => { lastPointerAt = Date.now(); }, true);
  });
  function softRefresh() {
    if (!store.token || !store.user || !store.user.role) return;
    if (Date.now() - lastPointerAt < 1200) return;                  // 正在点/刚点完，别换 DOM
    if (document.querySelector('#modal:not(.hidden)')) return;      // 弹窗编辑中不打断
    const ae = document.activeElement;
    if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return; // 正在输入不打断
    const now = Date.now();
    if (now - lastAutoRefresh < 1500) return;                        // 去抖，避免 focus/visibility 连触
    lastAutoRefresh = now;
    render();
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { lastHiddenAt = Date.now(); return; }
    softRefresh();                                                   // 恢复可见即刷新
  });
  window.addEventListener('pageshow', (e) => { if (e.persisted) softRefresh(); }); // bfcache 恢复
  window.addEventListener('focus', () => {
    // 从没进过后台（冷启动 / WebView 刚拿到焦点）不算「回来」，刷新只会打断用户第一下点击
    if (!lastHiddenAt) return;
    if (Date.now() - lastHiddenAt > 1500) softRefresh();
  });

  // ---------------- 下拉刷新 ----------------
  // 原生式：下拉时把 .layout 整体下推，在标题栏下方露出的空隙里显示刷新圈；松手回弹后再刷新。
  // 不用浮层盖在内容上（旧版白色胶囊会压住分段控件）。
  (function initPullToRefresh() {
    const el = document.getElementById('ptr');
    if (!el) return;
    const txt = el.querySelector('.ptr-txt');
    let startY = 0, tracking = false, pulling = false, dist = 0, loading = false;
    const TH = 64, MAX = 100, DAMP = 0.5, H = 20;
    const atTop = () => (window.pageYOffset || document.documentElement.scrollTop || 0) <= 0;
    const layoutEl = () => document.querySelector('.layout');
    const setLayout = (d, animate) => {
      const lay = layoutEl(); if (!lay) return;
      lay.style.transition = animate ? 'transform .22s ease' : 'none';
      lay.style.transform = `translateY(${d}px)`;
    };
    const setPtr = (d, animate) => {
      el.style.transition = animate ? 'transform .2s ease, opacity .2s ease' : 'none';
      el.style.transform = `translate(-50%, ${Math.max(0, d / 2 - H / 2)}px)`;
      el.style.opacity = String(Math.max(0, Math.min(1, d / TH)));
    };
    const collapse = () => {
      el.classList.remove('ready', 'loading');
      setLayout(0, true); setPtr(0, true);
      setTimeout(() => {
        const lay = layoutEl();
        if (lay) { lay.style.transition = ''; lay.style.transform = ''; }
      }, 240);
    };
    document.addEventListener('touchstart', (e) => {
      if (loading) return;
      if (!store.token || !store.user) return;
      if (document.querySelector('#modal:not(.hidden)')) return;
      if (e.touches.length !== 1 || !atTop()) return;
      const ae = document.activeElement;
      if (ae && /^(INPUT|TEXTAREA|SELECT)$/.test(ae.tagName)) return;
      tracking = true; pulling = false; dist = 0; startY = e.touches[0].clientY;
    }, { passive: true });
    document.addEventListener('touchmove', (e) => {
      if (!tracking) return;
      const dy = e.touches[0].clientY - startY;
      if (dy <= 0) { if (pulling) { pulling = false; collapse(); } return; }
      if (!atTop()) { tracking = false; pulling = false; collapse(); return; }
      pulling = true;
      if (e.cancelable) e.preventDefault();
      dist = Math.min(MAX, dy * DAMP);
      setLayout(dist, false); setPtr(dist, false);
      const ready = dist >= TH;
      el.classList.toggle('ready', ready);
      txt.textContent = ready ? '松开刷新' : '下拉刷新';
    }, { passive: false });
    const done = () => {
      if (!tracking) return;
      tracking = false;
      if (!pulling) return;
      pulling = false;
      if (dist < TH) { collapse(); return; }
      // 达标：先保持展开 380ms 作为「刷新中」反馈，再回弹；回弹结束才真正刷新
      loading = true;
      el.classList.add('loading'); el.classList.remove('ready');
      txt.textContent = '刷新中…';
      setLayout(TH, true); setPtr(TH, true);
      setTimeout(() => {
        collapse();
        setTimeout(() => {
          try { render(); } catch (e) { /* 忽略渲染异常 */ }
          loading = false;
          txt.textContent = '下拉刷新';
        }, 240);
      }, 380);
    };
    document.addEventListener('touchend', done);
    document.addEventListener('touchcancel', done);
  })();

  // ---------------- 登录 / 注册 ----------------
  let authMode = 'parent'; // parent | child | register

  // 记住上次的家庭码 / 孩子 / 家长昵称：回到登录页时预填，省掉重复输入与「每次都要选头像」
  const LAST_KEY = 'hpp_last';
  function lastGet() { try { return JSON.parse(localStorage.getItem(LAST_KEY) || '{}') || {}; } catch (e) { return {}; } }
  function lastSet(patch) { try { localStorage.setItem(LAST_KEY, JSON.stringify(Object.assign(lastGet(), patch))); } catch (e) {} }

  // 家庭码只允许 6 位大写字母数字（生成规则已排除易混字符）
  // 家庭码统一按「大写字母/数字、最长 12 位」处理（自定义码 4~12 位，自动生成的是 6 位）
  const CODE_MAX = 12;
  function normCode(el) {
    el.addEventListener('input', () => {
      const v = el.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODE_MAX);
      if (el.value !== v) el.value = v;
    });
  }
  const CODE_HTML = (id, val) =>
    `<input id="${id}" class="code-input" maxlength="${CODE_MAX}" autocapitalize="characters" autocomplete="off"
       spellcheck="false" placeholder="家庭码（4~12 位）" value="${esc(val || '')}" />`;

  function renderAuth() {
    app.className = '';
    const registering = authMode === 'register';
    app.innerHTML = `
      <div class="auth-wrap">
        <div class="auth-hero">
          <div class="auth-mark">
            <svg viewBox="0 0 64 64" role="img" aria-label="神兽成长积分">
              <defs>
                <linearGradient id="hppLogoBg" x1="6" y1="4" x2="58" y2="60" gradientUnits="userSpaceOnUse">
                  <stop offset="0" stop-color="#ffc48a" />
                  <stop offset=".52" stop-color="#ff8f63" />
                  <stop offset="1" stop-color="#ff6f91" />
                </linearGradient>
              </defs>
              <rect x="2" y="2" width="60" height="60" rx="20" fill="url(#hppLogoBg)" />
              <circle cx="21.5" cy="23" r="6.2" fill="#fff" />
              <circle cx="42.5" cy="23" r="6.2" fill="#fff" />
              <circle cx="32" cy="35.5" r="15.5" fill="#fff" />
              <circle cx="26.2" cy="33.6" r="2.7" fill="#4b3428" />
              <circle cx="37.8" cy="33.6" r="2.7" fill="#4b3428" />
              <circle cx="27.1" cy="32.6" r=".95" fill="#fff" />
              <circle cx="38.7" cy="32.6" r=".95" fill="#fff" />
              <ellipse cx="21.6" cy="39.4" rx="2.9" ry="2.2" fill="#ffc2d1" opacity=".95" />
              <ellipse cx="42.4" cy="39.4" rx="2.9" ry="2.2" fill="#ffc2d1" opacity=".95" />
              <path d="M28.6 40.4c1.7 2.2 5.1 2.2 6.8 0" stroke="#4b3428" stroke-width="1.9" stroke-linecap="round" fill="none" />
              <path d="M49.4 11.2l1.55 3.2 3.5.48-2.55 2.44.63 3.46-3.13-1.7-3.13 1.7.63-3.46-2.55-2.44 3.5-.48z" fill="#ffdf7a" stroke="#fff" stroke-width=".7" />
            </svg>
          </div>
          <div class="auth-logo">神兽成长积分</div>
          <div class="auth-sub">用积分点亮孩子的成长</div>
        </div>
        <div class="auth-card">
          ${registering
            ? `<div class="auth-back" id="back_login">← 返回登录</div>
               <div class="auth-card-t">创建新家庭</div>
               <div class="hint" style="margin:-4px 0 6px">创建后你会成为主家长，并得到一个家庭码。</div>`
            : `<div class="auth-tabs">
                 <div class="tab ${authMode === 'parent' ? 'active' : ''}" data-m="parent">家长登录</div>
                 <div class="tab ${authMode === 'child' ? 'active' : ''}" data-m="child">孩子登录</div>
               </div>`}
          <div id="auth-form"></div>
        </div>
        ${registering ? '' : `<div class="auth-foot">还没有家庭？<button type="button" class="link-btn" id="to_register">立即创建家庭</button></div>`}
        <div class="build-tag">前端版本 ${esc(window.HPP_BUILD || 'dev')}</div>
      </div>`;

    $all('.auth-tabs .tab').forEach(t => t.onclick = () => { authMode = t.dataset.m; renderAuth(); });
    const tr = $('#to_register'); if (tr) tr.onclick = () => { authMode = 'register'; renderAuth(); };
    const bk = $('#back_login'); if (bk) bk.onclick = () => { authMode = 'parent'; renderAuth(); };

    if (authMode === 'parent') renderParentLogin();
    else if (authMode === 'register') renderRegister();
    else renderChildLogin();
  }

  function renderParentLogin() {
    const last = lastGet();
    $('#auth-form').innerHTML = `
      <label class="field">家庭码</label>${CODE_HTML('f_code', last.code)}
      <label class="field">家长昵称</label><input id="f_nick" placeholder="家长昵称" autocomplete="username" value="${esc(last.parentNick || '')}" />
      <label class="field">密码</label><input id="f_pwd" type="password" placeholder="登录密码" autocomplete="current-password" />
      <button class="btn btn-primary btn-block" id="b_login">登录</button>`;
    normCode($('#f_code'));

    const go = async () => {
      const code = $('#f_code').value.trim(), nick = $('#f_nick').value.trim();
      if (!code || !nick || !$('#f_pwd').value) {
        formError('家庭码、昵称、密码都要填', !code ? '#f_code' : (!nick ? '#f_nick' : '#f_pwd'));
        return;
      }
      const b = $('#b_login'); b.disabled = true;
      try {
        const d = await api('/auth/login', 'POST', { inviteCode: code, nickname: nick, password: $('#f_pwd').value });
        store.token = d.token; store.user = d.user; store.family = d.family; store.save();
        lastSet({ code, parentNick: nick });
        navTo('#/p/overview');
      } catch (e) { showError(e.message); b.disabled = false; }
    };
    $('#b_login').onclick = go;
    ['#f_nick', '#f_pwd'].forEach(s => $(s).addEventListener('keydown', e => { if (e.key === 'Enter') go(); }));
  }

  function renderRegister() {
    $('#auth-form').innerHTML = `
      <label class="field">你的昵称</label><input id="r_nick" placeholder="如：爸爸 / 妈妈" autocomplete="nickname" />
      <label class="field">登录密码</label><input id="r_pwd" type="password" placeholder="至少 6 位" autocomplete="new-password" />
      <label class="field">家庭名称</label><input id="r_fam" placeholder="如：幸福之家" autocomplete="off" />
      <label class="field">家庭码（可选）</label>
      <input id="r_code" class="code-input" maxlength="${CODE_MAX}" autocapitalize="characters" autocomplete="off"
             spellcheck="false" placeholder="留空自动生成" />
      <div class="hint" style="margin-top:5px">4~12 位字母或数字，家长和孩子都用它登录；留空则自动生成 6 位</div>
      <button class="btn btn-primary btn-block" id="b_reg">创建家庭</button>`;
    normCode($('#r_code'));

    const go = async () => {
      const nick = $('#r_nick').value.trim(), pwd = $('#r_pwd').value, fam = $('#r_fam').value.trim();
      const code = $('#r_code').value.trim();
      if (!nick || !pwd) { formError('昵称和密码不能为空', !nick ? '#r_nick' : '#r_pwd'); return; }
      if (!fam) { formError('家庭名称不能为空', '#r_fam'); return; }
      if (code && code.length < 4) { formError('家庭码至少 4 位', '#r_code'); return; }
      const b = $('#b_reg'); b.disabled = true;
      try {
        const body = { nickname: nick, password: pwd, familyName: fam };
        if (code) body.inviteCode = code;
        const d = await api('/auth/register', 'POST', body);
        store.token = d.token; store.user = d.user; store.family = d.family; store.save();
        lastSet({ code: d.family.inviteCode, parentNick: nick });
        popup('家庭已创建，家庭码：' + d.family.inviteCode);
        navTo('#/p/overview');
      } catch (e) { showError(e.message); b.disabled = false; }
    };
    $('#b_reg').onclick = go;
    ['#r_nick', '#r_pwd', '#r_fam', '#r_code'].forEach(s => $(s).addEventListener('keydown', e => { if (e.key === 'Enter') go(); }));
  }

  // 孩子登录：输入家庭码 → 只列出这个家庭真实的孩子 → 只有一个则自动选中（不用每次选头像）
  function renderChildLogin() {
    const last = lastGet();
    $('#auth-form').innerHTML = `
      <label class="field">家庭码</label>${CODE_HTML('c_code', last.code)}
      <div id="c_kids"></div>
      <div id="c_pin_wrap" class="hidden">
        <label class="field">密码</label>
        <input id="c_pin" type="password" inputmode="numeric" maxlength="4" placeholder="请输入 4 位数字密码" />
      </div>
      <button class="btn btn-primary btn-block" id="b_clogin" disabled>进入</button>`;

    const codeEl = $('#c_code'), kidsEl = $('#c_kids'), pinWrap = $('#c_pin_wrap'), btn = $('#b_clogin');
    let kids = [], sel = null;

    function paint() {
      if (!kids.length) { kidsEl.innerHTML = ''; btn.disabled = true; btn.textContent = '进入'; return; }
      kidsEl.innerHTML = `
        <label class="field">是谁在登录</label>
        <div class="kid-list">
          ${kids.map(k => `<div class="kid ${String(k.id) === String(sel) ? 'sel' : ''}" data-kid="${k.id}">
              <span class="kid-av">${avatarEmoji(k.avatar_key)}</span>
              <span class="kid-name">${esc(k.nickname)}</span>
            </div>`).join('')}
        </div>
        ${kids.length === 1 ? '<div class="hint" style="margin-top:7px">已自动选中，直接点下面的按钮进入</div>' : ''}`;

      const cur = kids.find(k => String(k.id) === String(sel));
      const needPin = !!(cur && cur.has_pin);
      pinWrap.classList.toggle('hidden', !needPin);
      const pinEl = $('#c_pin');
      if (!needPin && pinEl) pinEl.value = '';
      btn.disabled = !cur;
      btn.textContent = cur ? `以「${cur.nickname}」进入` : '进入';

      $all('.kid', kidsEl).forEach(el => el.onclick = () => {
        sel = Number(el.dataset.kid);
        paint();
        const p = $('#c_pin');
        const k = kids.find(x => x.id === sel);
        if (p && k && k.has_pin) p.focus();
      });
    }

    async function load() {
      const code = codeEl.value.trim();
      // 家庭码 4~12 位（自动生成的是 6 位），不足 4 位不查，免得边输边报「家庭不存在」
      if (code.length < 4) { kids = []; sel = null; kidsEl.innerHTML = ''; btn.disabled = true; return; }
      kidsEl.innerHTML = '<div class="hint" style="margin-top:10px">正在查找孩子…</div>';
      try {
        const list = await api('/auth/child-profiles?inviteCode=' + encodeURIComponent(code));
        kids = list || [];
        if (!kids.length) {
          kidsEl.innerHTML = '<div class="hint" style="margin-top:10px">这个家庭还没有孩子，请家长先在设置里添加</div>';
          sel = null; btn.disabled = true; return;
        }
        const rem = lastGet();
        const sameFam = rem.code && rem.code === code;
        const hit = kids.find(k => sameFam && String(k.id) === String(rem.childId)) || (kids.length === 1 ? kids[0] : null);
        sel = hit ? hit.id : null;
        paint();
      } catch (e) {
        kids = []; sel = null; btn.disabled = true;
        kidsEl.innerHTML = '<div class="hint" style="margin-top:10px;color:var(--danger)">' + esc(e.message) + '</div>';
      }
    }

    const submit = async () => {
      if (!sel) { formError(kids.length ? '请选择是谁' : '请输入家庭码', kids.length ? null : '#c_code'); return; }
      const cur = kids.find(k => String(k.id) === String(sel));
      const pin = ($('#c_pin') && $('#c_pin').value.trim()) || undefined;
      if (cur && cur.has_pin && !pin) { formError('请输入密码', '#c_pin'); return; }
      btn.disabled = true;
      try {
        const code = codeEl.value.trim();
        const d = await api('/auth/child-login', 'POST', { inviteCode: code, childId: sel, pin });
        store.token = d.token; store.user = d.user; store.family = d.family; store.save();
        lastSet({ code, childId: sel });
        navTo('#/c/pet');
      } catch (e) { showError(e.message); btn.disabled = false; }
    };

    normCode(codeEl);
    let timer = null;
    codeEl.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(load, 300); });
    codeEl.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      clearTimeout(timer);
      if (sel) submit(); else load();
    });
    const pinEl = $('#c_pin');
    if (pinEl) pinEl.addEventListener('keydown', e => { if (e.key === 'Enter') submit(); });
    btn.onclick = submit;

    if (codeEl.value.trim().length >= 4) load();
  }

  // ---------------- 家长端骨架 ----------------
  const PARENT_NAV = [
    { id: 'overview', icon: ICONS.home, label: '概览', hash: '#/p/overview', mobile: true },
    { id: 'score', icon: ICONS.star, label: '记分', hash: '#/p/score', mobile: true },
    { id: 'pets', icon: ICONS.paw, label: '孩子宠物', hash: '#/p/pets', mobile: true },
    { id: 'rules', icon: ICONS.sliders, label: '规则', hash: '#/p/rules' },
    { id: 'rewards', icon: ICONS.bag, label: '奖励', hash: '#/p/rewards' },
    { id: 'shop', icon: ICONS.bag, label: '商城管理', hash: '#/p/shop' },
    { id: 'exchange', icon: ICONS.swap, label: '兑换审批', hash: '#/p/exchange', mobile: true },
    { id: 'ledger', icon: ICONS.edit, label: '账本', hash: '#/p/ledger' },
    { id: 'settings', icon: ICONS.sliders, label: '设置', hash: '#/p/settings', mobile: true },
  ];
  // 家长端导航气泡：待审批总数（兑换待审 + 加分待审），0 时不显示
  let pendingBadgeN = 0;
  function navBadgeHTML() {
    return pendingBadgeN > 0 ? `<span class="nav-badge">${pendingBadgeN > 99 ? '99+' : pendingBadgeN}</span>` : '';
  }
  function setPendingBadge(n) {
    const v = Number(n) || 0;
    if (v === pendingBadgeN) return;
    pendingBadgeN = v;
    const html = navBadgeHTML();
    $all('[data-pending-badge]').forEach(el => { el.innerHTML = html; });
  }
  // 顶部栏标题：从导航配置取当前路由的中文名，取不到时回落品牌名
  const ALL_NAV = () => PARENT_NAV.concat(CHILD_NAV);
  function pageTitle(hash) {
    if (hash.startsWith('#/c/ledger')) return '积分记录';
    // 家长端概览头部展示家庭名称（而非"概览"二字）
    if (hash.startsWith('#/p/overview')) return store.family && store.family.name ? store.family.name : '概览';
    const n = ALL_NAV().find(x => hash.startsWith(x.hash));
    return n ? n.label : '神兽成长积分';
  }

  function renderParent(hash) {
    app.className = '';
    const active = (h) => (hash.startsWith(h) ? 'active' : '');
    const nb = navBadgeHTML();
    app.innerHTML = `
      <header class="topbar">${hash.startsWith('#/p/ledger') ? "<div class=\"topbar-back\" onclick=\"location.hash='#/p/score'\">←</div>" : ''}<div class="topbar-title">${pageTitle(hash)}</div>${hash.startsWith('#/p/score') ? "<div class=\"topbar-action\" onclick=\"location.hash='#/p/ledger'\">账本</div>" : ''}</header>
      <div class="layout">
      <div class="sidebar">
        <div class="brand">${ICONS.home}<span>家庭积分</span></div>
        ${PARENT_NAV.map(n => `<div class="nav-item ${active(n.hash)}" data-h="${n.hash}"><span class="ni-w">${n.icon}</span><span>${n.label}</span>${n.id === 'exchange' ? `<span class="nb-slot" data-pending-badge>${nb}</span>` : ''}</div>`).join('')}
        <div class="spacer"></div>
        <div class="nav-item" data-h="#/p/settings"><span class="ni-w">${ICONS.user}</span><span>${esc(store.user.nickname)}（${roleText(store.user.role)}）</span></div>
        <div class="nav-item" id="logout" data-logout><span class="ni-w">${ICONS.logout}</span><span>退出登录</span></div>
      </div>
      <div class="main">
        <div class="content" id="screen"></div>
      </div>
      </div>
      <div class="tabbar">
        ${PARENT_NAV.filter(n => n.mobile).map(n => `<div class="tb ${active(n.hash)}" data-h="${n.hash}"><span class="ic">${n.icon}</span><span class="tb-l">${n.label}${n.id === 'exchange' ? `<span class="nb-slot" data-pending-badge>${nb}</span>` : ''}</span></div>`).join('')}
      </div>`;
    syncTopbarVar();
    $all('.nav-item[data-h], .tabbar .tb[data-h]').forEach(x => x.onclick = () => navTo(x.dataset.h));
    // topbar 上的跳转按钮（inline onclick 拿不到闭包里的 navTo，必须在这里绑）
    $all('[data-nav]').forEach(b => b.onclick = () => navTo(b.dataset.nav));
    const screen = $('#screen');
    if (hash.startsWith('#/p/overview')) parentOverview(screen);
    else if (hash.startsWith('#/p/score')) parentScore(screen);
    else if (hash.startsWith('#/p/rules')) parentRules(screen);
    else if (hash.startsWith('#/p/rewards')) parentRewards(screen);
    else if (hash.startsWith('#/p/shop')) parentShop(screen);
    else if (hash.startsWith('#/p/pets')) parentPets(screen);
    else if (hash.startsWith('#/p/exchange')) parentExchange(screen);
    else if (hash.startsWith('#/p/ledger')) parentLedger(screen);
    else if (hash.startsWith('#/p/settings')) parentSettings(screen);
    else parentOverview(screen);
  }

  function roleText(r) { return r === 'owner' ? '主家长' : r === 'guardian' ? '共同家长' : '孩子'; }

  // ---------------- 家长：概览 ----------------
  // 从概览统计格跳账本时带过去的预设筛选（周期 + 收入/支出），进页面后消费一次即清空
  let ledgerPreset = null;
  // 概览收支周期：周 / 月 / 全部（默认周）
  let ovRange = 'week';

  // 按收支项做环形图（扇形图）：items=[{name,value}]，kind=earn|spend 决定配色
  function statDonut(items, kind) {
    const list = (items || []).filter(x => Number(x.value) > 0)
      .sort((a, b) => Number(b.value) - Number(a.value));
    const total = list.reduce((s, x) => s + Number(x.value), 0);
    const palette = kind === 'earn'
      ? ['#2bb673', '#3aa0ff', '#ffb020', '#9b6dff', '#27c2c2', '#e35d9a', '#7c8aff', '#5fb85f', '#6cc24a', '#f0a500', '#19b3a6', '#c084fc']
      : ['#ff5a5f', '#ff8c42', '#ff6fae', '#e0556b', '#d96b6b', '#ff9f68', '#e86a92', '#c75d5d', '#ff7a7a', '#e07a5f', '#d65a8a', '#b56576'];
    if (!total) return `<div class="empty" style="padding:18px 0">本期暂无${kind === 'earn' ? '收入' : '支出'}记录</div>`;
    const C = 2 * Math.PI * 50;
    let off = 0;
    const segs = list.map((x, i) => {
      const frac = Number(x.value) / total;
      const len = frac * C;
      const color = palette[i % palette.length];
      const seg = `<circle cx="60" cy="60" r="50" fill="none" stroke="${color}" stroke-width="16" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 60 60)" />`;
      off += len;
      return seg;
    }).join('');
    const legend = list.map((x, i) => {
      const frac = Number(x.value) / total;
      return `<div class="dn-lg"><span class="dn-dot" style="background:${palette[i % palette.length]}"></span><span class="dn-name">${esc(x.name)}</span><span class="dn-val">${money(x.value)} · ${Math.round(frac * 100)}%</span></div>`;
    }).join('');
    return `<div class="dn">
      <svg viewBox="0 0 120 120" class="dn-svg" width="120" height="120" role="img" aria-label="${kind === 'earn' ? '收入构成' : '支出构成'}">
        <circle cx="60" cy="60" r="50" fill="none" stroke="#eef0f3" stroke-width="16"></circle>
        ${segs}
        <text x="60" y="57" text-anchor="middle" class="dn-total">${money(total)}</text>
        <text x="60" y="73" text-anchor="middle" class="dn-sub">${kind === 'earn' ? '收入' : '支出'}</text>
      </svg>
      <div class="dn-legend">${legend}</div>
    </div>`;
  }

  // 家长：查看某个孩子今天的答题明细（按口算 / 古诗接句 / 成语填字 / 英语单词分类，逐题展开）
  async function openQuizDetail(childId, name) {
    // 先把弹窗打开再拉数据：点击立刻有反馈，也不会因为中途页面重渲染而「点了没反应」
    modal({
      title: `${esc(name)} · 今日答题明细`,
      body: '<div class="center-loading">加载中…</div>',
      actions: [{ label: '关闭', cls: 'btn-ghost' }],
    });
    let d;
    try { d = await api('/quiz/detail?childId=' + childId); }
    catch (e) { closeModal(); showError(e.message); return; }
    const list = Array.isArray(d.list) ? d.list : [];
    const ORDER = ['math', 'poem', 'idiom', 'word', 'wordcraft'];
    const META = {
      math: { ic: '🧮', n: '口算题' },
      poem: { ic: '📖', n: '古诗接句' },
      idiom: { ic: '🀄', n: '成语填字' },
      word: { ic: '🔤', n: '英语单词' },
      wordcraft: { ic: '📝', n: '识字组词' },
    };
    const byType = { math: [], poem: [], idiom: [], word: [], wordcraft: [] };
    list.forEach(a => { (byType[a.type] = byType[a.type] || []).push(a); });
    const sum = {};
    (Array.isArray(d.types) ? d.types : []).forEach(t => { sum[t.type] = t; });
    // 展开状态：默认展开每种题型最近的一次，其余收起（记录多时也看得清结构）
    const openIds = new Set();
    ORDER.forEach(k => { const arr = byType[k] || []; if (arr.length) openIds.add(arr[0].id); });
    let cur = ORDER.find(k => (byType[k] || []).length) || 'math';

    const clock = (t) => {
      const dt = new Date(String(t || ''));
      if (isNaN(dt.getTime())) return String(t || '').slice(11, 16);
      return String(dt.getHours()).padStart(2, '0') + ':' + String(dt.getMinutes()).padStart(2, '0');
    };

    modal({
      title: `${esc(name)} · 今日答题明细`,
      body: '<div class="qd-wrap" id="qd-host"></div>',
      actions: [{ label: '关闭', cls: 'btn-ghost' }],
    });
    const host = document.getElementById('qd-host');
    if (!host) return;

    function paint() {
      const s = sum[cur] || { tries: 0, best: 0, total: 0, awarded: 0 };
      const arr = byType[cur] || [];
      const tabs = ORDER.map(k => {
        const n = (sum[k] || {}).tries || 0;
        return `<button type="button" class="qd-tab ${k === cur ? 'on' : ''}${n ? '' : ' dim'}" data-qd-tab="${k}">
          <span class="qd-tab-ic">${META[k].ic}</span>${META[k].n}<i>${n}</i></button>`;
      }).join('');

      const sumLine = arr.length
        ? `<div class="qd-sum">
             <span>练习 <b>${s.tries}</b> 次</span>
             <span>最佳 <b>${s.best}/${s.total || 0}</b></span>
             ${s.awarded > 0 ? `<span class="qd-got">已得 +${s.awarded} 分</span>` : '<span class="qd-none">未达标</span>'}
           </div>`
        : '';

      const body = arr.length ? arr.map((a, i) => {
        const details = Array.isArray(a.details) ? a.details : [];
        const wrong = details.filter(x => !x.ok).length;
        const isOpen = openIds.has(a.id);
        const qs = details.map((x, j) => {
          const helped = !x.ok && String(x.got) === '__HELP__';
          const got = helped ? '点了「不会」' : (String(x.got).trim() === '' ? '（空）' : x.got);
          return `<div class="qd-q ${x.ok ? 'ok' : 'no'}">
            <div class="qd-q-l">
              <span class="qd-q-ic">${x.ok ? '✓' : '✗'}</span>
              <span class="qd-q-n">第 ${j + 1} 题</span>
            </div>
            <div class="qd-q-t">${qzBlank(x.prompt || '') || '（题干缺失）'}</div>
            <div class="qd-q-a">${x.ok
              ? `答对：<b>${esc(x.answer)}</b>`
              : `孩子填：<b class="q-wrong">${esc(got)}</b> · 正确：<b>${esc(x.answer)}</b>`}</div>
          </div>`;
        }).join('');
        return `<div class="qd-att${isOpen ? ' open' : ''}">
          <button type="button" class="qd-att-h" data-qd-att="${a.id}">
            <span class="qd-att-t">第 ${arr.length - i} 次 · ${clock(a.createdAt)}</span>
            <span class="qd-att-r">
              <b class="${a.passed ? 'qd-ok' : 'qd-no'}">${a.correct}/${a.total}</b>
              ${a.awarded > 0 ? `<span class="qd-tag">+${a.awarded}</span>` : (wrong > 0 ? `<span class="qd-tag warn">错 ${wrong}</span>` : '')}
              <span class="qd-caret">${isOpen ? '▾' : '▸'}</span>
            </span>
          </button>
          ${isOpen ? `<div class="qd-qs">${qs || '<div class="empty">没有逐题记录</div>'}</div>` : ''}
        </div>`;
      }).join('') : `<div class="empty">今天还没有练习「${META[cur].n}」</div>`;

      host.innerHTML = `<div class="qd-tabs">${tabs}</div>${sumLine}<div class="qd-list">${body}</div>
        ${d.truncated ? `<div class="qd-foot">记录较多，仅显示最近 ${list.length} 次（共 ${d.attemptsTotal} 次）</div>` : ''}`;

      host.querySelectorAll('[data-qd-tab]').forEach(b => {
        b.onclick = () => { cur = b.dataset.qdTab; paint(); };
      });
      host.querySelectorAll('[data-qd-att]').forEach(b => {
        b.onclick = () => {
          const id = Number(b.dataset.qdAtt);
          if (openIds.has(id)) openIds.delete(id); else openIds.add(id);
          paint();
        };
      });
    }
    paint();
  }

  async function parentOverview(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const [s, todos, members] = await Promise.all([api('/stats/summary?range=' + ovRange), api('/todos'), api('/members')]);
      const qzFam = await api('/quiz/family').catch(() => null);
      const c = todos.counts || {};
      setPendingBadge((c.pendingRedeem || 0) + (c.pendingApply || 0));
      const children = (members || []).filter(m => m.role === 'child');
      // 每个孩子：积分 + 培养宠物
      const kids = await Promise.all(children.map(async (ch) => {
        let sum = null, pet = null;
        try { sum = await api('/points/summary?childId=' + ch.id); } catch (e) {}
        try {
          const ps = (await api('/pets/mine?childId=' + ch.id)) || [];
          pet = ps.find(p => p.is_active === 1) || ps[0] || null;
        } catch (e) {}
        return { ch, sum, pet };
      }));
      // 待办明细（兑换待审 + 加分待审 + 待履约发放）
      const todoRows = [];
      (todos.pendingRedeems || []).forEach(r => todoRows.push({ ic: '🎁', t: '兑换待审', name: r.name, who: r.child_name, tag: r.cost + ' 分', tone: 'accent' }));
      (todos.pendingApplies || []).forEach(a => todoRows.push({ ic: '📝', t: '加分申请', name: a.rule_name, who: a.child_name, tag: '+' + a.score, tone: 'ok' }));
      (todos.pendingFulfils || []).forEach(f => todoRows.push({ ic: '📦', t: '待履约发放', name: f.name, who: f.child_name, tag: f.cost + ' 分', tone: 'warn' }));
      const rangeLabel = { week: '本周', month: '本月', all: '累计' }[ovRange] || '本期';
      box.innerHTML = `
        <div class="seg ov-seg" id="ov_seg">
          <button type="button" class="seg-b ${ovRange === 'week' ? 'on' : ''}" data-r="week">本周</button>
          <button type="button" class="seg-b ${ovRange === 'month' ? 'on' : ''}" data-r="month">本月</button>
          <button type="button" class="seg-b ${ovRange === 'all' ? 'on' : ''}" data-r="all">全部</button>
        </div>

        <div class="ov-hero">
          <div class="stat-grid stat-grid-2">
            <div class="stat-box stat-link ov-kpi earn" data-ledger="earn">
              <div class="ov-kpi-ic">💰</div>
              <div class="v earn">+${money(s.earn)}</div>
              <div class="l">${rangeLabel}收入</div>
              <div class="sub">今日 +${money(s.todayEar)}</div>
            </div>
            <div class="stat-box stat-link ov-kpi spend" data-ledger="spend">
              <div class="ov-kpi-ic">🛍️</div>
              <div class="v spend">-${money(s.spend)}</div>
              <div class="l">${rangeLabel}支出</div>
              <div class="sub">今日 -${money(s.todaySpend)}</div>
            </div>
          </div>
        </div>

        ${todoRows.length ? `
        <div class="card ov-todo-card">
          <div class="row-between" style="margin-bottom:8px"><b>⚠️ 需要你处理</b><span class="hint">${todoRows.length} 项</span></div>
          ${todoRows.slice(0, 6).map(t => `
            <div class="item-row">
              <span class="ir-name"><span style="font-size:19px">${t.ic}</span><span>${esc(t.name)} <span class="tag tag-${t.tone}">${t.tag}</span></span></span>
              <span class="hint">${esc(t.who)} · ${t.t}</span>
            </div>`).join('')}
          ${todoRows.length > 6 ? `<div class="hint" style="text-align:center;padding:4px 0 2px">还有 ${todoRows.length - 6} 项…</div>` : ''}
          <button class="btn btn-primary btn-sm" style="margin-top:8px" onclick="location.hash='#/p/exchange'">去处理 →</button>
        </div>` : ''}

        ${kids.length ? `
        <div class="card">
          <div class="row-between" style="margin-bottom:2px"><b>孩子概况</b><span class="hint">共 ${kids.length} 个孩子</span></div>
          ${kids.map(k => kidRow(k)).join('')}
        </div>` : ''}

        ${qzFam && (qzFam.children || []).length ? `
        <div class="card">
          <div class="row-between" style="margin-bottom:8px"><b>📚 今日答题</b><span class="hint">${esc((qzFam.date || '').slice(5))} · 每项达标 +5 分</span></div>
          ${qzFam.children.map(ch => `
            <div class="qf-row">
              <div class="qf-head">
                <span class="qf-who">${avatarEmoji(ch.avatarKey)} ${esc(ch.nickname)}${ch.grade ? `<span class="tag">${ch.grade} 年级</span>` : ''}</span>
                <span class="qf-btns">
                  <button class="btn btn-ghost btn-sm" data-qw-open="${ch.userId}" data-qw-name="${esc(ch.nickname)}">错题本${ch.wrong && ch.wrong.pending ? ' ' + ch.wrong.pending : ''}</button>
                  <button class="btn btn-ghost btn-sm" data-qz-detail="${ch.userId}" data-qz-name="${esc(ch.nickname)}">明细</button>
                </span>
              </div>
              <div class="qf-items">
                ${(ch.items || []).map(i => {
                  const done = i.awarded > 0;
                  const tried = i.tries > 0;
                  const cls = done ? 'ok' : (tried ? 'warn' : 'none');
                  const val = done ? `+${i.awarded} 分` : (tried ? `${i.best}/${i.total || i.target} 题` : '未开始');
                  return `<div class="qf-item ${cls}">
                    <span class="qf-ic">${(QZ_META[i.type] || {}).icon || '✏️'}</span>
                    <span class="qf-n">${esc(i.name)}</span>
                    <span class="qf-v">${val}</span>
                  </div>`;
                }).join('')}
              </div>
              <div class="qf-foot">今天完成 <b>${ch.doneCount}/3</b> 项 · 共得 <b>+${ch.earned}</b> 分${ch.wrong && ch.wrong.pending ? ` · 错题本待复测 <b>${ch.wrong.pending}</b> 题` : ''}</div>
            </div>`).join('')}
        </div>` : ''}

        <div class="card">
          <div class="row-between" style="margin-bottom:10px"><b>📊 积分统计（按收支项）</b><span class="hint">${rangeLabel}</span></div>
          <div class="dn-grid">
            <div class="dn-card"><div class="dn-card-t">收入构成</div>${statDonut(s.earnItems, 'earn')}</div>
            <div class="dn-card"><div class="dn-card-t">支出构成</div>${statDonut(s.spendItems, 'spend')}</div>
          </div>
        </div>`;
      $all('#ov_seg .seg-b').forEach(b => b.onclick = () => { ovRange = b.dataset.r; parentOverview(box); });
      $all('[data-ledger]').forEach(b => b.onclick = () => {
        ledgerPreset = { range: ovRange === 'all' ? '' : ovRange, type: b.dataset.ledger };
        navTo('#/p/ledger');
      });
      // 孩子概况里的「徽章」按钮 → 打开该孩子的徽章墙
      $all('[data-ov-badge]').forEach(b => b.onclick = () => {
        const k = kids.find(x => String(x.ch.id) === String(b.dataset.ovBadge));
        if (k) openChildBadges(k.ch);
      });
      // 家长表扬卡：写一句表扬，孩子下次打开应用会放烟花收到
      $all('[data-ov-praise]').forEach(b => {
        b.onclick = () => openPraiseModal(b.dataset.ovPraise, b.dataset.name || '孩子');
      });
      // 今日答题明细
      $all('[data-qz-detail]').forEach(b => b.onclick = () => openQuizDetail(b.dataset.qzDetail, b.dataset.qzName));
      $all('[data-qw-open]').forEach(b => b.onclick = () => openWrongBook(b.dataset.qwOpen, b.dataset.qwName));
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }
  // 概览·孩子行：头像 + 昵称 + 培养宠物 + 积分 + 快捷入口
  function kidRow({ ch, sum, pet }) {
    const stage = pet && pet.stage ? pet.stage.stage : 1;
    const stageName = pet && window.Zodiac ? window.Zodiac.stageLabel(stage) : '';
    const sp = pet && pet.template ? pet.template.species : '';
    const petTxt = pet
      ? `<div class="kid-pet">${speciesEmoji(sp)} ${esc(pet.pet_name)}
           <span class="tag">Lv.${pet.level}</span>
           <span class="stage-badge stage-${stage}">${stageName}</span>
           ${pet.is_active === 1 ? '<span class="tag tag-ok">正在培养</span>' : ''}
         </div>`
      : '<div class="kid-pet hint">还没有领养宠物</div>';
    return `
      <div class="kid-row">
        <div class="kid-main">
          <div class="kid-name">${esc(ch.nickname)}<span class="hint">${ch.grade ? ' · ' + esc(ch.grade) + '年级' : ''}</span></div>
          ${petTxt}
        </div>
        <div class="kid-side">
          <div class="kid-bal">${money(sum ? sum.balance : 0)}<span class="kid-bal-l">积分</span></div>
          <div class="kid-acts">
            <button class="btn btn-ghost btn-sm" onclick="location.hash='#/p/score'">记分</button>
            <button class="btn btn-ghost btn-sm" onclick="location.hash='#/p/pets'">宠物</button>
            <button class="btn btn-ghost btn-sm" data-ov-badge="${ch.id}">徽章</button>
            <button class="btn btn-ghost btn-sm" data-ov-praise="${ch.id}" data-name="${esc(ch.nickname)}">表扬</button>
          </div>
        </div>
      </div>`;
  }

  // 家长表扬卡：选个图标 + 写一句话，孩子下次打开应用能看到烟花和表扬
  function openPraiseModal(childId, name) {
    const ICONS = ['🌟', '👏', '💪', '❤️', '🎉', '🏆'];
    const PRESETS = ['你真棒！', '今天很自觉，继续保持～', '看到你的进步啦，加油！', '辛苦了，抱抱你～'];
    let icon = ICONS[0];
    modal({
      title: `给「${esc(name)}」送一张表扬卡`,
      body: `<div class="prs-box">
        <div class="prs-icons">${ICONS.map((ic, i) => `<button type="button" class="prs-ic${i === 0 ? ' on' : ''}" data-prs-ic="${ic}" aria-label="表扬图标">${ic}</button>`).join('')}</div>
        <input id="prs_msg" maxlength="120" placeholder="写一句表扬的话…" value="${esc(PRESETS[0])}" />
        <div class="prs-presets">${PRESETS.map(p => `<button type="button" class="prs-ps" data-prs-ps="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        <div class="hint">孩子下次打开应用会看到烟花和你的表扬～</div>
      </div>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        {
          label: '送出表扬', cls: 'btn-primary', close: false,
          onClick: async () => {
            const inp = document.getElementById('prs_msg');
            const msg = ((inp && inp.value) || '').trim();
            if (!msg) { popup('写一句表扬的话吧'); return; }
            try {
              await api('/fun/praise', 'POST', { childId: Number(childId), message: msg, icon });
              closeModal();
              toast('表扬卡已送出，孩子打开应用就能看到啦');
            } catch (e) { showError(e.message); }
          },
        },
      ],
    });
    $all('[data-prs-ic]').forEach(b => {
      b.onclick = () => {
        icon = b.dataset.prsIc;
        $all('[data-prs-ic]').forEach(x => x.classList.toggle('on', x === b));
      };
    });
    $all('[data-prs-ps]').forEach(b => {
      b.onclick = () => { const inp = document.getElementById('prs_msg'); if (inp) inp.value = b.dataset.prsPs; };
    });
  }

  // ---------------- 家长：记分（含规则/奖励/成员） ----------------
  // 记分页当前方向页签（add 加分 / deduct 减分），切换孩子时保持不变
  let scoreDir = 'add';
  // 当前家庭的孩子们（记分页用）；孩子唯一时选择器隐藏，直接用这唯一一个
  let scoreChildren = [];
  let scoreChildId = null;
  let scoreCat = 'all';   // 记分页当前分类筛选

  async function parentScore(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const [members, rules] = await Promise.all([api('/members'), api('/rules')]);
      const children = members.filter(m => m.role === 'child');
      if (!children.length) {
        box.innerHTML = `<div class="h2">记分</div><div class="card"><div class="empty">还没有孩子账号。<br>请在「设置 → 家庭成员」中添加。</div></div>`;
        return;
      }
      scoreChildren = children;
      // 保留当前选择的孩子（自动刷新重渲染时不会被重置回第一个）
      const keepId = scoreChildId;
      scoreChildId = children.some(c => String(c.id) === String(keepId)) ? keepId : children[0].id;
      const onlyOne = children.length === 1;    // 只有一个孩子 → 不展示选择控件
      const childSelRow = onlyOne ? '' :
        `<label class="field">选择孩子</label>
         <select id="sc_child">${children.map(c => `<option value="${c.id}" ${String(c.id) === String(scoreChildId) ? 'selected' : ''}>${esc(c.nickname)}</option>`).join('')}</select>`;
      box.innerHTML = `
        <div class="h2">记分</div>
        ${childSelRow ? `<div class="card" style="padding:10px 12px">${childSelRow}</div>` : ''}
        <div class="score-tools">
          <div class="st-scroll">
            <button class="btn btn-ghost btn-sm" data-go="#/p/rules">管理规则</button>
            <button class="btn btn-ghost btn-sm" data-go="#/p/rewards">管理奖励</button>
            <button class="btn btn-ghost btn-sm" data-go="#/p/shop">商城管理</button>
          </div>
          <button class="btn btn-primary btn-sm" id="btn_bonus">🎁 临时奖励</button>
        </div>
        <div class="x-tabs" id="score_tabs">
          <button type="button" class="x-tab ${scoreDir === 'add' ? 'on' : ''}" data-score-tab="add">加分</button>
          <button type="button" class="x-tab ${scoreDir === 'deduct' ? 'on' : ''}" data-score-tab="deduct">减分</button>
        </div>
        <div class="undo-bar hidden" id="undo_bar"></div>
        <div class="score-cats" id="score_cats"></div>
        <div id="rule_list" class="score-grid"></div>`;
      $all('[data-go]').forEach(b => b.onclick = () => navTo(b.dataset.go));
      const bonusBtn = $('#btn_bonus');
      if (bonusBtn) bonusBtn.onclick = () => openBonusModal(scoreChildren, scoreChildId);
      $all('#score_tabs .x-tab').forEach(t => t.onclick = () => {
        scoreDir = t.dataset.scoreTab;
        scoreCat = 'all';
        $all('#score_tabs .x-tab').forEach(x => x.classList.toggle('on', x === t));
        drawRuleScoreList(scoreChildId);
      });
      await drawRuleScoreList(scoreChildId);
      const sc = $('#sc_child');
      if (sc) sc.onchange = () => { scoreChildId = sc.value; drawRuleScoreList(scoreChildId); };
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }
  async function drawRuleScoreList(childId) {
    const host = $('#rule_list'); if (!host) return;
    host.innerHTML = '<div class="center-loading">加载规则…</div>';
    const rules = await api('/rules');
    const mine = rules.filter(r => r.direction === scoreDir);   // 只显示当前页签方向
    const cats = [...new Set(mine.map(r => r.category))];
    if (scoreCat !== 'all' && !cats.includes(scoreCat)) scoreCat = 'all';
    const shown = scoreCat === 'all' ? mine : mine.filter(r => r.category === scoreCat);
    // 分类筛选：只列当前方向下真实存在的分类，并带条数（规则多时可快速缩小范围）
    const chipsHost = $('#score_cats');
    if (chipsHost) {
      chipsHost.innerHTML = mine.length
        ? `<button type="button" class="sc-chip ${scoreCat === 'all' ? 'on' : ''}" data-score-cat="all">全部 ${mine.length}</button>` +
          cats.map(c => `<button type="button" class="sc-chip ${scoreCat === c ? 'on' : ''}" data-score-cat="${c}">${catText(c)} ${mine.filter(r => r.category === c).length}</button>`).join('')
        : '';
      $all('[data-score-cat]').forEach(b => b.onclick = () => { scoreCat = b.dataset.scoreCat; drawRuleScoreList(childId); });
    }
    // 卡片网格：手机上 2 列，一屏能看到更多规则；点按钮直接加分/扣分
    host.innerHTML = shown.length ? shown.map(r => {
      const used = Number(r.todayUsed) || 0;
      const limit = Number(r.daily_limit) || 0;
      const cycleWord = r.limit_cycle === 'week' ? '本周' : '今日';
      const full = limit > 0 && used >= limit;
      const btn = full
        ? `<button class="btn btn-sm" disabled title="${cycleWord}已达上限">已用完</button>`
        : (r.direction === 'add'
          ? `<button class="btn btn-primary btn-sm" data-grant="${r.id}">加 ${r.score} 分</button>`
          : `<button class="btn btn-danger btn-sm" data-deduct="${r.id}">扣 ${r.score} 分</button>`);
      return `<div class="score-card ${full ? 'full' : ''}">
        <div class="sc-top"><span class="sc-cat">${catText(r.category)}</span><span class="sc-val ${r.direction === 'add' ? 'ok' : 'bad'}">${r.direction === 'add' ? '+' : '-'}${r.score}</span></div>
        <div class="sc-name" title="${esc(r.name)}">${esc(r.name)}</div>
        <div class="sc-bottom">
          <span class="sc-meta">${cycleWord} ${used}${limit ? ' / ' + limit : ' / 不限'}${full ? ' · <b>已满</b>' : ''}</span>
          ${btn}
        </div>
      </div>`;
    }).join('') : `<div class="empty">${mine.length ? '这个分类下没有规则' : '还没有' + (scoreDir === 'add' ? '加分' : '减分') + '规则，去「管理规则」里添加'}</div>`;
    $all('[data-grant]').forEach(b => b.onclick = () => {
      const r = mine.find(x => String(x.id) === String(b.dataset.grant));
      if (r) doGrant(childId, r);
    });
    $all('[data-deduct]').forEach(b => b.onclick = () => {
      const r = mine.find(x => String(x.id) === String(b.dataset.deduct));
      if (r) doDeduct(childId, r);
    });
  }
  // 当前选中的孩子昵称（确认文案用）
  function currentChildName() {
    const c = scoreChildren.find(x => String(x.id) === String(scoreChildId));
    return (c && c.nickname) || '孩子';
  }
  async function doGrant(childId, rule) {
    const name = currentChildName();
    const ok = await confirmDialog('确认加分', `给「${name}」加 ${rule.score} 分？（${rule.name}）`);
    if (!ok) return;
    try {
      const d = await api('/points/grant', 'POST', { ruleId: rule.id, childId, idempotencyKey: idem() });
      toast('已加 ' + d.delta + ' 分，余额 ' + d.balance);
      showUndoBar(d.txId, `已给「${name}」加 ${d.delta} 分`, childId);
      await drawRuleScoreList(childId);
    } catch (e) { showError(e.message); }
  }
  async function doDeduct(childId, rule) {
    const name = currentChildName();
    const ok = await confirmDialog('确认扣分', `给「${name}」扣 ${rule.score} 分？（${rule.name}）`);
    if (!ok) return;
    try {
      const d = await api('/points/deduct', 'POST', { ruleId: rule.id, childId, idempotencyKey: idem() });
      toast('已扣 ' + (-d.delta) + ' 分，余额 ' + d.balance);
      showUndoBar(d.txId, `已给「${name}」扣 ${Math.abs(d.delta)} 分`, childId);
      await drawRuleScoreList(childId);
    } catch (e) { showError(e.message); }
  }
  // 撤回条：5 分钟内可撤销刚做的那笔（后端限制 owner 任意 / guardian 仅本人 / 孩子禁止）
  let undoState = null;
  function showUndoBar(txId, text, childId) {
    const bar = $('#undo_bar'); if (!bar) return;
    if (undoState && undoState.timer) clearTimeout(undoState.timer);
    bar.innerHTML = `<span class="undo-txt">${esc(text)} · 5 分钟内可撤回</span><button class="btn btn-ghost btn-sm" id="undo_btn">撤回</button>`;
    bar.classList.remove('hidden');
    undoState = { txId, childId, timer: setTimeout(hideUndoBar, 5 * 60 * 1000) };
    $('#undo_btn').onclick = async (ev) => {
      const st = undoState; if (!st) return;
      const btn = ev.currentTarget; btn.disabled = true;
      try {
        await api('/points/' + st.txId + '/reverse', 'POST');
        toast('已撤回');
        hideUndoBar();
        await drawRuleScoreList(st.childId);
      } catch (e) { showError(e.message); btn.disabled = false; }
    };
  }
  function hideUndoBar() {
    const bar = $('#undo_bar');
    if (bar) { bar.classList.add('hidden'); bar.innerHTML = ''; }
    if (undoState && undoState.timer) clearTimeout(undoState.timer);
    undoState = null;
  }
  // 临时奖励/扣分弹窗：一次性、自定义名称与分值，不挂规则
  function openBonusModal(children, curId) {
    const onlyOne = children.length === 1;   // 只有一个孩子 → 不展示选择控件
    const opts = children.map(c => `<option value="${c.id}"${String(c.id) === String(curId) ? ' selected' : ''}>${esc(c.nickname)}</option>`).join('');
    const childSelRow = onlyOne ? '' :
      `<label class="field">选择孩子</label>
       <select id="b_child">${opts}</select>`;
    let dir = 'add';
    modal({
      title: '🎁 临时奖励',
      body: `${childSelRow}
        <label class="field">类型</label>
        <div class="seg" id="b_seg">
          <button type="button" class="seg-b on" data-dir="add">🏆 奖励</button>
          <button type="button" class="seg-b" data-dir="sub">⚠️ 扣分</button>
        </div>
        <label class="field">事项名称（≤20字）</label>
        <input id="b_name" maxlength="20" placeholder="例如：主动帮忙做家务" />
        <label class="field">分值（1~100）</label>
        <input id="b_score" type="number" value="10" min="1" max="100" />
        <div class="hint" id="b_hint">将奖励 10 分</div>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        // close:false —— 校验失败要留在弹窗里就地提示，成功后由 onClick 自己关
        { label: '确定', cls: 'btn-primary', close: false, onClick: async () => {
          const name = $('#b_name').value.trim();
          const score = Number($('#b_score').value);
          if (!name) { formError('请填写事项名称', '#b_name'); return; }
          if (!Number.isInteger(score) || score < 1 || score > 100) { formError('分值需为 1~100 的整数', '#b_score'); return; }
          const delta = dir === 'add' ? score : -score;
          // 唯一孩子时取 children[0].id；多选时取下拉框当前值
          const childId = onlyOne ? Number(children[0].id) : Number($('#b_child').value);
          try {
            const d = await api('/points/bonus', 'POST', { childId, name, delta, idempotencyKey: idem() });
            toast((delta > 0 ? '已奖励 ' : '已扣 ') + Math.abs(d.delta) + ' 分，余额 ' + d.balance);
            closeModal();
            const cur = $('#sc_child');
            if (cur) await drawRuleScoreList(cur.value);
            else await drawRuleScoreList(scoreChildId);
          } catch (e) { showError(e.message); }
        } },
      ],
    });
    const syncHint = () => {
      const s = Number($('#b_score').value) || 0;
      const h = $('#b_hint'); if (!h) return;
      h.textContent = dir === 'add'
        ? `将奖励 ${s} 分`
        : `将扣 ${s} 分（余额不足则扣至 0）`;
    };
    $all('#b_seg .seg-b').forEach(b => b.onclick = () => {
      dir = b.dataset.dir;
      $all('#b_seg .seg-b').forEach(x => x.classList.toggle('on', x === b));
      syncHint();
    });
    const scoreEl = $('#b_score');
    if (scoreEl) scoreEl.oninput = syncHint;
  }
  function catText(c) { return ({ study: '学习', life: '生活', sport: '运动', moral: '品德', chore: '家务', other: '其他' })[c] || c; }

  // ---------------- 家长：规则管理 ----------------
  // 规则页当前方向页签（add 加分 / deduct 减分）
  let ruleDir = 'add';

  async function parentRules(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const rules = await api('/rules');
      box.innerHTML = `
        <div class="row-between page-head"><div class="h2" style="margin:0">积分规则</div>
          <button class="btn btn-primary btn-sm" id="add_rule">+ 新增</button></div>
        <div class="x-tabs" id="rule_tabs">
          <button type="button" class="x-tab ${ruleDir === 'add' ? 'on' : ''}" data-rule-tab="add">加分</button>
          <button type="button" class="x-tab ${ruleDir === 'deduct' ? 'on' : ''}" data-rule-tab="deduct">减分</button>
        </div>
        <div class="card" id="rl"></div>`;
      $('#add_rule').onclick = () => openRuleEditor(null);
      $all('#rule_tabs .x-tab').forEach(t => t.onclick = () => {
        ruleDir = t.dataset.ruleTab;
        $all('#rule_tabs .x-tab').forEach(x => x.classList.toggle('on', x === t));
        drawRules(rules);
      });
      drawRules(rules);
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }
  function drawRules(rules) {
    const rl = $('#rl'); if (!rl) return;
    const mine = rules.filter(r => r.direction === ruleDir);   // 只显示当前页签方向
    rl.innerHTML = mine.length ? mine.map(r => `
      <div class="item-row" data-rule-id="${r.id}">
        <span class="drag-handle" title="按住拖动排序">⋮⋮</span>
        <div class="rule-main"><div class="ttl">${esc(r.name)} ${r.direction === 'add' ? '<span class="tag tag-ok">+'+r.score+'</span>' : '<span class="tag tag-danger">-'+r.score+'</span>'}</div>
        <div class="meta">${catText(r.category)} · ${r.limit_cycle === 'week' ? '每周上限' : '每日上限'} ${r.daily_limit || '不限'} · ${r.allow_apply ? '可申请' : '不可申请'}</div></div>
        <div class="row">
          <button class="btn btn-ghost btn-sm" data-edit="${r.id}">编辑</button>
          <button class="btn btn-ghost btn-sm" data-del="${r.id}">删除</button>
        </div>
      </div>`).join('') : `<div class="empty">还没有${ruleDir === 'add' ? '加分' : '减分'}规则</div>`;
    $all('[data-edit]').forEach(b => b.onclick = async () => { const r = rules.find(x => x.id == b.dataset.edit); openRuleEditor(r); });
    $all('[data-del]').forEach(b => b.onclick = async () => { if (await confirmDialog('删除规则', '确定删除该规则？')) { try { await api('/rules/' + b.dataset.del, 'DELETE'); toast('已删除'); parentRules($('#screen')); } catch (e) { showError(e.message); } } });
    initRuleDrag(mine.length);
  }
  // 拖拽排序（SortableJS）：松手后把当前页签的顺序整批写回 sort
  function initRuleDrag(count) {
    const rl = $('#rl');
    if (!rl || !window.Sortable || !count) return;
    if (rl._sortable) { rl._sortable.destroy(); rl._sortable = null; }
    rl._sortable = new Sortable(rl, {
      animation: 160,
      handle: '.drag-handle',
      delay: 120,               // 触摸端按住 120ms 才起拖，避免误触滚动
      delayOnTouchOnly: true,
      ghostClass: 'sortable-ghost',
      chosenClass: 'dragging',
      onEnd: async () => {
        const ids = Array.prototype.map.call(rl.querySelectorAll('[data-rule-id]'), el => Number(el.dataset.ruleId));
        const orders = ids.map((id, i) => ({ id, sort: i }));
        try { await api('/rules/sort', 'POST', { orders }); toast('顺序已保存'); }
        catch (e) { showError(e.message); }
      },
    });
  }
  async function openRuleEditor(rule) {
    const isEdit = !!rule;
    modal({
      title: isEdit ? '编辑规则' : '新增规则',
      body: `<label class="field">名称</label><input id="m_name" value="${isEdit ? esc(rule.name) : ''}" maxlength="12" />
        <label class="field">分类</label><select id="m_cat">${['study','life','sport','moral','chore','other'].map(c => `<option value="${c}" ${isEdit && rule.category === c ? 'selected' : ''}>${catText(c)}</option>`).join('')}</select>
        <label class="field">方向</label><select id="m_dir"><option value="add" ${(isEdit ? rule.direction === 'add' : ruleDir === 'add') ? 'selected' : ''}>加分</option><option value="deduct" ${(isEdit ? rule.direction === 'deduct' : ruleDir === 'deduct') ? 'selected' : ''}>扣分</option></select>
        <label class="field">分值（1~100）</label><input id="m_score" type="number" value="${isEdit ? rule.score : 5}" min="1" max="100" />
        <label class="field">上限周期</label><select id="m_cycle"><option value="day" ${!isEdit || rule.limit_cycle !== 'week' ? 'selected' : ''}>每日</option><option value="week" ${isEdit && rule.limit_cycle === 'week' ? 'selected' : ''}>每周</option></select>
        <label class="field">次数上限（0=不限）</label><input id="m_dl" type="number" value="${isEdit ? rule.daily_limit : 0}" min="0" />
        <label class="field"><input type="checkbox" id="m_apply" style="width:auto;margin-right:6px" ${!isEdit || rule.allow_apply ? 'checked' : ''}/>允许孩子申请加分</label>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        { label: isEdit ? '保存' : '创建', cls: 'btn-primary', close: false, onClick: async () => {
          const body = { name: $('#m_name').value.trim(), category: $('#m_cat').value, direction: $('#m_dir').value, score: Number($('#m_score').value), daily_limit: Number($('#m_dl').value), limit_cycle: $('#m_cycle').value, allow_apply: $('#m_apply').checked };
          if (!body.name) { formError('请填写名称', '#m_name'); return; }
          try { if (isEdit) await api('/rules/' + rule.id, 'PATCH', body); else await api('/rules', 'POST', body); closeModal(); toast('已保存'); parentRules($('#screen')); }
          catch (e) { showError(e.message); }
        } },
      ],
    });
  }

  // ---------------- 家长：奖励管理 ----------------
  async function parentRewards(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const rewards = await api('/rewards');
      box.innerHTML = `
        <div class="row-between page-head"><div class="h2" style="margin:0">奖励兑换</div>
          <button class="btn btn-primary btn-sm" id="add_rw">+ 新增</button></div>
        <div class="card" id="rwl"></div>`;
      $('#add_rw').onclick = () => openRewardEditor(null);
      drawRewards(rewards);
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }
  function drawRewards(rewards) {
    const rwl = $('#rwl'); if (!rwl) return;
    rwl.innerHTML = rewards.length ? rewards.map(r => `
      <div class="item-row">
        <div><div class="ttl">${esc(r.name)} <span class="tag tag-accent">${r.cost} 分</span> ${r.enabled ? '' : '<span class="tag">已下架</span>'}</div>
        <div class="meta">库存 ${r.stock < 0 ? '不限' : r.stock} · 每周上限 ${r.weekly_limit || '不限'} · ${r.need_fulfil ? '需履约' : '无需履约'}</div></div>
        <div class="row">
          <button class="btn btn-ghost btn-sm" data-e="${r.id}">编辑</button>
          ${r.enabled ? `<button class="btn btn-ghost btn-sm" data-off="${r.id}">下架</button>` : `<button class="btn btn-ghost btn-sm" data-on="${r.id}">上架</button>`}
          <button class="btn btn-ghost btn-sm" data-del="${r.id}">删除</button>
        </div>
      </div>`).join('') : '<div class="empty">暂无奖励</div>';
    $all('[data-e]').forEach(b => b.onclick = async () => { const r = rewards.find(x => x.id == b.dataset.e); openRewardEditor(r); });
    $all('[data-off]').forEach(b => b.onclick = async () => { try { await api('/rewards/' + b.dataset.off, 'PATCH', { enabled: false }); toast('已下架'); parentRewards($('#screen')); } catch (e) { showError(e.message); } });
    $all('[data-on]').forEach(b => b.onclick = async () => { try { await api('/rewards/' + b.dataset.on, 'PATCH', { enabled: true }); toast('已上架'); parentRewards($('#screen')); } catch (e) { showError(e.message); } });
    $all('[data-del]').forEach(b => b.onclick = async () => { if (await confirmDialog('删除奖励', '确定删除？')) { try { await api('/rewards/' + b.dataset.del, 'DELETE'); toast('已删除'); parentRewards($('#screen')); } catch (e) { showError(e.message); } } });
  }
  async function openRewardEditor(rw) {
    const isEdit = !!rw;
    modal({
      title: isEdit ? '编辑奖励' : '新增奖励',
      body: `<label class="field">名称（≤15字）</label><input id="w_name" value="${isEdit ? esc(rw.name) : ''}" maxlength="15" />
        <label class="field">所需积分</label><input id="w_cost" type="number" value="${isEdit ? rw.cost : 50}" min="0" />
        <label class="field">库存（-1=不限）</label><input id="w_stock" type="number" value="${isEdit ? rw.stock : 5}" />
        <label class="field">每周上限（0=不限）</label><input id="w_wl" type="number" value="${isEdit ? rw.weekly_limit : 0}" min="0" />
        <label class="field"><input type="checkbox" id="w_fulfil" style="width:auto;margin-right:6px" ${!isEdit || rw.need_fulfil ? 'checked' : ''}/>需家长履约发放</label>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        { label: isEdit ? '保存' : '创建', cls: 'btn-primary', close: false, onClick: async () => {
          const body = { name: $('#w_name').value.trim(), cost: Number($('#w_cost').value), stock: Number($('#w_stock').value), weekly_limit: Number($('#w_wl').value), need_fulfil: $('#w_fulfil').checked };
          if (!body.name) { formError('请填写名称', '#w_name'); return; }
          try { if (isEdit) await api('/rewards/' + rw.id, 'PATCH', body); else await api('/rewards', 'POST', body); closeModal(); toast('已保存'); parentRewards($('#screen')); }
          catch (e) { showError(e.message); }
        } },
      ],
    });
  }

  // ---------------- 家长：商城管理 ----------------
  // 全局 item_template 是默认值，这里改的是本家庭覆盖值（family_item_setting）
  const SHOP_CATS = [
    { key: 'all', label: '全部' }, { key: 'food', label: '🍚 食品' },
    { key: 'clean', label: '🫧 清洁' }, { key: 'toy', label: '🧸 玩具' },
    { key: 'wear', label: '👗 装扮' }, { key: 'appearance', label: '✨ 外观' },
    { key: 'pet', label: '🐾 宠物' },
  ];
  const SHOP_EFF = [
    { key: 'satiety', label: '🍚 饱食' }, { key: 'clean', label: '🫧 清洁' },
    { key: 'mood', label: '💗 心情' }, { key: 'exp', label: '⭐ 经验' },
  ];
  let shopAdminCat = 'all';

  async function parentShop(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const [items, pets] = await Promise.all([api('/items/admin'), api('/pets/admin')]);
      const on = items.filter(i => i.enabled === 1).length;
      const sellable = pets.filter(p => p.base_price > 0);
      box.innerHTML = `
        <div class="row-between page-head"><div class="h2" style="margin:0">🛍️ 商城管理</div>
          <span class="hint">${items.length} 件道具 · 已上架 ${on} · ${sellable.length} 只宠物</span></div>
        <div class="card sa-note">这里改的是<strong>本家庭</strong>的商城配置，不影响其他家庭，也不会改动系统默认模板。下架后孩子端不再显示、也无法购买或领养；<strong>已经买到的道具、已领养的宠物不受影响</strong>。调整消耗属性时，商城说明会自动同步。宠物页可调整领养价与上下架；十二生肖首只由孩子首次登录免费自选。</div>
        <div class="sa-tabs" id="sa_tabs">
          ${SHOP_CATS.map(c => `<button type="button" class="sa-tab ${c.key === shopAdminCat ? 'on' : ''}" data-sa-cat="${c.key}">${c.label}</button>`).join('')}
        </div>
        <div id="sa_list"></div>`;
      $all('[data-sa-cat]').forEach(b => b.onclick = () => { shopAdminCat = b.dataset.saCat; $all('[data-sa-cat]').forEach(x => x.classList.toggle('on', x === b)); drawShopAdmin(items, pets); });
      drawShopAdmin(items, pets);
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }

  function shopEffText(i) {
    const e = i.effect_json || {};
    return SHOP_EFF.filter(x => Number(e[x.key]) > 0).map(x => x.label + '+' + Number(e[x.key])).join(' · ') || '无属性';
  }

  function drawShopAdmin(items, pets) {
    if (shopAdminCat === 'pet') return drawShopPetAdmin(pets || []);
    const host = $('#sa_list'); if (!host) return;
    const list = items.filter(i => shopAdminCat === 'all' || i.category === shopAdminCat);
    if (!list.length) { host.innerHTML = '<div class="card"><div class="empty">该分类暂无道具</div></div>'; return; }
    const groups = {};
    list.forEach(i => { (groups[i.category] = groups[i.category] || []).push(i); });
    host.innerHTML = Object.keys(groups).map(cat => {
      const c = SHOP_CATS.find(x => x.key === cat) || { label: cat };
      return `<div class="card sa-card">
        <div class="row-between sa-card-h"><b>${c.label}</b><span class="hint">${groups[cat].length} 件</span></div>
        ${groups[cat].map(i => `
          <div class="sa-row">
            <div class="sa-art">${itemIcon(i)}</div>
            <div class="sa-info">
              <div class="sa-ttl">${esc(i.name)}
                <span class="tag ${i.enabled ? 'tag-ok' : 'tag-danger'}">${i.enabled ? '已上架' : '已下架'}</span>
                ${i.customized ? '<span class="tag tag-accent">已自定义</span>' : ''}</div>
              <div class="sa-meta"><b class="sa-price">${i.price} 分</b>${i.price !== i.base_price ? ` <span class="hint">默认 ${i.base_price} 分</span>` : ''}
                ${SHOP_EFF.filter(x => Number((i.effect_json || {})[x.key]) > 0).length ? '<br>' + esc(shopEffText(i)) : ''}</div>
            </div>
            <div class="sa-acts">
              <button class="btn btn-ghost btn-sm" data-sa-edit="${i.id}">编辑</button>
              <button class="btn btn-ghost btn-sm" data-sa-toggle="${i.id}">${i.enabled ? '下架' : '上架'}</button>
              ${i.customized ? `<button class="btn btn-ghost btn-sm" data-sa-reset="${i.id}">恢复默认</button>` : ''}
            </div>
          </div>`).join('')}
      </div>`;
    }).join('');
    $all('[data-sa-edit]').forEach(b => b.onclick = () => openShopItemEditor(items.find(x => String(x.id) === b.dataset.saEdit)));
    const reload = async (id, body, msg) => {
      try { await api('/items/admin/' + id, 'PATCH', body); toast(msg); parentShop($('#screen')); }
      catch (e) { showError(e.message); }
    };
    $all('[data-sa-toggle]').forEach(b => b.onclick = () => {
      const i = items.find(x => String(x.id) === b.dataset.saToggle);
      reload(i.id, { enabled: i.enabled ? 0 : 1 }, i.enabled ? '已下架' : '已上架');
    });
    $all('[data-sa-reset]').forEach(b => b.onclick = async () => {
      if (!(await confirmDialog('恢复默认', '将清除本家庭对该道具的全部自定义（价格 / 上下架 / 属性 / 说明），确定吗？'))) return;
      try { await api('/items/admin/' + b.dataset.saReset, 'DELETE'); toast('已恢复默认'); parentShop($('#screen')); }
      catch (e) { showError(e.message); }
    });
  }

  function openShopItemEditor(it) {
    if (!it) return;
    const consumable = ['food', 'clean', 'toy'].includes(it.category);
    const e = it.effect_json || {};
    const autoDesc = SHOP_EFF.filter(x => Number(e[x.key]) > 0)
      .map(x => x.label.split(' ').slice(1).join(' ') + '+' + Number(e[x.key])).join('，') || '无额外效果';
    modal({
      title: `编辑「${esc(it.name)}」`,
      body: `<div class="sa-edit-head">${itemIcon(it)}<div><b>${esc(it.name)}</b>
          <div class="hint">系统默认：${it.base_price} 分 · ${esc(shopEffText({ effect_json: it.base_effect_json }))}</div></div></div>
        <label class="field">售价（1~9999 分）</label>
        <input id="sa_price" type="number" min="1" max="9999" step="1" value="${it.price}" />
        ${consumable ? `
          <label class="field">消耗属性（填 0 表示无该项，范围 0~999）</label>
          <div class="sa-eff-grid">
            ${SHOP_EFF.map(x => `<label class="sa-eff"><span>${x.label}</span><input id="sa_${x.key}" type="number" min="0" max="999" step="1" value="${Number(e[x.key]) || 0}" /></label>`).join('')}
          </div>
          <label class="field">说明（留空则按属性自动生成）</label>
          <input id="sa_desc" maxlength="120" data-init="${esc(it.customized ? it.description : '')}" value="${esc(it.customized ? it.description : '')}" placeholder="${esc(autoDesc)}" />
          <div class="hint">留空按属性自动生成；改动属性后说明会自动同步，也可以自定义。</div>`
        : '<div class="hint" style="margin-top:10px">该分类没有消耗属性，可调整售价与上下架。</div>'}`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        ...(it.customized ? [{ label: '恢复默认', cls: 'btn-ghost', onClick: async () => {
          try { await api('/items/admin/' + it.id, 'DELETE'); toast('已恢复默认'); parentShop($('#screen')); }
          catch (e) { showError(e.message); }
        } }] : []),
        { label: '保存', cls: 'btn-primary', close: false, onClick: async () => {
          const price = Number($('#sa_price').value);
          if (!Number.isInteger(price) || price < 1 || price > 9999) { formError('价格须为 1~9999 的整数', '#sa_price'); return; }
          const body = { price };
          if (consumable) {
            const effect = {};
            for (const x of SHOP_EFF) {
              const v = Number($('#sa_' + x.key).value);
              if (!Number.isInteger(v) || v < 0 || v > 999) { formError(x.label + '须为 0~999 的整数', '#sa_' + x.key); return; }
              effect[x.key] = v;
            }
            body.effect = effect;
            // 只在用户手动改过说明时才提交；否则交给后端按属性自动同步
            const de = $('#sa_desc');
            const d = de.value.trim();
            if (d !== (de.dataset.init || '')) body.description = d;
          }
          try { await api('/items/admin/' + it.id, 'PATCH', body); closeModal(); toast('已保存'); parentShop($('#screen')); }
          catch (e) { showError(e.message); }
        } },
      ],
    });
  }

  // 宠物领养价管理（列出全部宠物；首只免费自选走 /pets/first-pick，不占售卖配置）
  function drawShopPetAdmin(pets) {
    const host = $('#sa_list'); if (!host) return;
    const list = pets.filter(p => p.base_price > 0);
    if (!list.length) { host.innerHTML = '<div class="card"><div class="empty">暂无可管理的宠物</div></div>'; return; }
    host.innerHTML = `<div class="card sa-card">
        <div class="row-between sa-card-h"><b>🐾 宠物领养</b><span class="hint">${list.length} 只 · 可调价 / 上下架</span></div>
        ${list.map(p => `
          <div class="sa-row">
            <div class="sa-art"><img class="pet-thumb" src="${petArt(p.species, 1)}@256.png" alt="${esc(p.name)}" draggable="false" /></div>
            <div class="sa-info">
              <div class="sa-ttl">${esc(p.name)}
                <span class="tag ${p.enabled ? 'tag-ok' : 'tag-danger'}">${p.enabled ? '已上架' : '已下架'}</span>
                ${p.customized ? '<span class="tag tag-accent">已自定义</span>' : ''}</div>
              <div class="sa-meta"><b class="sa-price">${p.price} 分</b>${p.price !== p.base_price ? ` <span class="hint">默认 ${p.base_price} 分</span>` : ''}
                <br><span class="hint">${esc(p.description || '')}</span></div>
            </div>
            <div class="sa-acts">
              <button class="btn btn-ghost btn-sm" data-sa-pet-edit="${p.id}">编辑</button>
              <button class="btn btn-ghost btn-sm" data-sa-pet-toggle="${p.id}">${p.enabled ? '下架' : '上架'}</button>
              ${p.customized ? `<button class="btn btn-ghost btn-sm" data-sa-pet-reset="${p.id}">恢复默认</button>` : ''}
            </div>
          </div>`).join('')}
      </div>`;
    $all('[data-sa-pet-edit]').forEach(b => b.onclick = () => openShopPetEditor(pets.find(x => String(x.id) === b.dataset.saPetEdit)));
    const reload = async (id, body, msg) => {
      try { await api('/pets/admin/' + id, 'PATCH', body); toast(msg); parentShop($('#screen')); }
      catch (e) { showError(e.message); }
    };
    $all('[data-sa-pet-toggle]').forEach(b => b.onclick = () => {
      const p = pets.find(x => String(x.id) === b.dataset.saPetToggle);
      reload(p.id, { enabled: p.enabled ? 0 : 1 }, p.enabled ? '已下架' : '已上架');
    });
    $all('[data-sa-pet-reset]').forEach(b => b.onclick = async () => {
      if (!(await confirmDialog('恢复默认', '将清除本家庭对该宠物的全部自定义（领养价 / 上下架），确定吗？'))) return;
      try { await api('/pets/admin/' + b.dataset.saPetReset, 'DELETE'); toast('已恢复默认'); parentShop($('#screen')); }
      catch (e) { showError(e.message); }
    });
  }

  function openShopPetEditor(p) {
    if (!p) return;
    modal({
      title: `编辑「${esc(p.name)}」`,
      body: `<div class="sa-edit-head">
          <img src="${petArt(p.species, 1)}@256.png" alt="" draggable="false" />
          <div><b>${esc(p.name)}</b>
          <div class="hint">系统默认：${p.base_price} 分 · ${esc(p.description || '暂无介绍')}</div></div></div>
        <label class="field">领养价（1~9999 分）</label>
        <input id="sa_pet_price" type="number" min="1" max="9999" step="1" value="${p.price}" />
        <div class="hint" style="margin-top:10px">只影响本家庭的领养价；已领养的宠物不会重新扣分，也不会改变其他家庭的售价。</div>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        ...(p.customized ? [{ label: '恢复默认', cls: 'btn-ghost', onClick: async () => {
          try { await api('/pets/admin/' + p.id, 'DELETE'); toast('已恢复默认'); parentShop($('#screen')); }
          catch (e) { showError(e.message); }
        } }] : []),
        { label: '保存', cls: 'btn-primary', close: false, onClick: async () => {
          const price = Number($('#sa_pet_price').value);
          if (!Number.isInteger(price) || price < 1 || price > 9999) { formError('价格须为 1~9999 的整数', '#sa_pet_price'); return; }
          try { await api('/pets/admin/' + p.id, 'PATCH', { price }); closeModal(); toast('已保存'); parentShop($('#screen')); }
          catch (e) { showError(e.message); }
        } },
      ],
    });
  }

  // ---------------- 家长：查看孩子宠物（只读） ----------------
  async function parentPets(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const members = (await api('/members')) || [];
      const children = members.filter(m => m.role === 'child');
      if (!children.length) {
        box.innerHTML = `<div class="h2">🐾 孩子宠物</div><div class="card"><div class="empty">还没有孩子账号。<br>请在「设置 → 家庭成员」中添加。</div></div>`;
        return;
      }
      // /pets/mine 支持 ?childId=，家长可查任意家庭内孩子；并发拉取
      const perChild = await Promise.all(children.map(async (c) => {
        try { return { child: c, pets: (await api('/pets/mine?childId=' + c.id)) || [], err: '' }; }
        catch (e) { return { child: c, pets: [], err: e.message || '加载失败' }; }
      }));
      box.innerHTML = `
        <div class="h2">🐾 孩子宠物</div>
        <div class="hint" style="margin:-6px 0 14px">只读查看 · 互动 / 换装 / 喂食请让孩子在自己账号里操作</div>
        ${perChild.map(({ child, pets, err }) => `
          <div class="card pp-card">
            <div class="row-between" style="margin-bottom:${pets.length ? '12px' : '0'}">
              <b>🧒 ${esc(child.nickname)}</b>
              <span class="hint">${err ? '加载失败' : (pets.length ? pets.length + ' 只宠物' : '未选宠物')}</span>
            </div>
            ${err ? `<div class="empty">${esc(err)}</div>`
                  : (pets.length ? pets.map(parentPetCard).join('') : '<div class="empty">还没选宠物，孩子首次登录时可免费自选一只</div>')}
          </div>`).join('')}`;
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }
  // 家长端宠物卡：立绘 + 等级/形态/经验 + 三维状态 + 着装（与孩子端信息一致，仅去掉操作按钮）
  function parentPetCard(pet) {
    const stage = pet.stage ? pet.stage.stage : 1;
    const stageName = window.Zodiac ? window.Zodiac.stageLabel(stage) : '';
    const species = (pet.template && pet.template.species) || 'rat';
    const showStage = petDisplayStage(pet);   // 家长端也按孩子选的展示形象显示
    const suited = suitKeyOf(pet.equipment);
    const active = pet.is_active === 1;
    const maxLv = Number(pet.level) >= 10;
    const nextHint = maxLv ? '已满级 · 不用再培养' : (stage < 2 ? 'Lv.5 进化' : stage < 3 ? 'Lv.10 终极进化' : '已是最强形态');
    return `
      <div class="pp-row${active ? ' on' : ''}">
        <div class="pp-art">${petFigure(species, showStage, pet.equipment, pet.color_key)}</div>
        <div class="pp-info">
          <div class="pp-name">${esc(pet.pet_name)}${active ? '<span class="tag tag-ok">正在培养</span>' : ''}</div>
          <div class="pp-tags">
            <span class="pet-level">Lv.${pet.level}</span>
            <span class="stage-badge stage-${stage}">${stageName}</span>
            <span class="hint">${nextHint}</span>
          </div>
          <div class="pp-exp">${expText(pet)}</div>
          <div class="exp-bar"><span style="width:${expPct(pet)}%"></span></div>
          <div class="stat-line"><span>🍚 饱食</span><div class="bar satiety"><span style="width:${pet.satiety}%"></span></div><span>${pet.satiety}</span></div>
          <div class="stat-line"><span>💗 心情</span><div class="bar mood"><span style="width:${pet.mood}%"></span></div><span>${pet.mood}</span></div>
          <div class="stat-line"><span>🫧 清洁</span><div class="bar clean"><span style="width:${pet.clean}%"></span></div><span>${pet.clean}</span></div>
          <div class="pp-wear">${suited ? `👕 ${esc(suited.suit.name)}` : '👕 未穿套装'} · 🎨 ${suited ? '套装中禁用' : esc(petColorOf(pet.color_key).name)}</div>
        </div>
      </div>`;
  }

  // ---------------- 家长：兑换审批（页签：兑换申请 / 加分申请） ----------------
  let xActiveTab = 'ap';   // 默认选中「加分申请」（与页签顺序一致）；记住当前页签，审批后重渲染不跳回
  async function parentExchange(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const [redemptions, applies] = await Promise.all([api('/redemptions'), api('/applies')]);
      const rdPending = redemptions.filter(r => r.status === 'pending').length;
      const apPending = applies.filter(a => a.status === 'pending').length;
      setPendingBadge(rdPending + apPending);
      const badge = (n) => n > 0 ? `<span class="x-badge">${n > 99 ? '99+' : n}</span>` : '';
      const tab = xActiveTab === 'ap' ? 'ap' : 'rd';
      box.innerHTML = `
        <div class="h2">兑换审批</div>
        <div class="x-tabs" id="x_tabs">
          <button type="button" class="x-tab ${tab === 'ap' ? 'on' : ''}" data-tab="ap"><span class="xt-ic">📝</span>加分申请${badge(apPending)}</button>
          <button type="button" class="x-tab ${tab === 'rd' ? 'on' : ''}" data-tab="rd"><span class="xt-ic">🎁</span>兑换申请${badge(rdPending)}</button>
        </div>
        <div class="x-pane ${tab === 'rd' ? 'on' : ''}" id="pane_rd"><div id="rd_list"></div></div>
        <div class="x-pane ${tab === 'ap' ? 'on' : ''}" id="pane_ap"><div id="ap_list"></div></div>`;
      drawRedemptions(redemptions);
      drawApplies(applies);
      $all('#x_tabs .x-tab').forEach(t => t.onclick = () => {
        xActiveTab = t.dataset.tab;
        $all('#x_tabs .x-tab').forEach(x => x.classList.toggle('on', x === t));
        $all('.x-pane').forEach(p => p.classList.toggle('on', p.id === 'pane_' + xActiveTab));
      });
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }
  function statusTag(s) {
    return ({ pending: '<span class="tag tag-warn">待审</span>', approved: '<span class="tag tag-accent">待发放</span>', completed: '<span class="tag tag-ok">已完成</span>', rejected: '<span class="tag">已拒绝</span>', cancelled: '<span class="tag">已取消</span>' })[s] || s;
  }
  // 加分申请的状态语义与兑换不同：兑换的 approved = 已通过、等家长线下发放；
  // 加分申请的 approved = 已通过且积分当场入账，没有二次发放环节，不能复用「待发放」。
  function applyStatusTag(s) {
    return ({ pending: '<span class="tag tag-warn">待审</span>', approved: '<span class="tag tag-ok">已入账</span>', rejected: '<span class="tag">已拒绝</span>' })[s] || s;
  }
  function drawRedemptions(list) {
    const el = $('#rd_list'); if (!el) return;
    el.innerHTML = list.length ? list.map(r => `
      <div class="item-row">
        <div><div class="ttl">${esc(r.reward_name_snapshot)} <span class="tag tag-accent">${r.cost} 分</span></div>
        <div class="meta">${esc(r.child_name)} · ${fmtTime(r.created_at)}${r.status === 'approved' ? ' · 待履约发放' : ''}</div></div>
        <div class="row">${statusTag(r.status)}
          ${r.status === 'pending' ? `<button class="btn btn-primary btn-sm" data-ra="${r.id}">通过</button><button class="btn btn-ghost btn-sm" data-rj="${r.id}">拒绝</button>` : ''}
          ${r.status === 'approved' ? `<button class="btn btn-accent btn-sm" data-rc="${r.id}">已发放</button>` : ''}
        </div>
      </div>`).join('') : '<div class="empty">暂无兑换</div>';
    $all('[data-ra]').forEach(b => b.onclick = async () => { try { await api('/redemptions/' + b.dataset.ra + '/approve', 'POST'); toast('已通过'); parentExchange($('#screen')); } catch (e) { showError(e.message); } });
    $all('[data-rj]').forEach(b => b.onclick = async () => { try { await api('/redemptions/' + b.dataset.rj + '/reject', 'POST'); toast('已拒绝（已退分）'); parentExchange($('#screen')); } catch (e) { showError(e.message); } });
    $all('[data-rc]').forEach(b => b.onclick = async () => { try { await api('/redemptions/' + b.dataset.rc + '/complete', 'POST'); toast('已发放'); parentExchange($('#screen')); } catch (e) { showError(e.message); } });
  }
  function drawApplies(list) {
    const el = $('#ap_list'); if (!el) return;
    el.innerHTML = list.length ? list.map(a => `
      <div class="item-row">
        <div><div class="ttl">${esc(a.rule_name)} <span class="tag tag-ok">+${a.score}</span></div>
        <div class="meta">${esc(a.child_name)} · ${fmtTime(a.created_at)}</div></div>
        <div class="row">${applyStatusTag(a.status)}
          ${a.status === 'pending' ? `<button class="btn btn-primary btn-sm" data-aa="${a.id}">通过</button><button class="btn btn-ghost btn-sm" data-aj="${a.id}">拒绝</button>` : ''}
        </div>
      </div>`).join('') : '<div class="empty">暂无申请</div>';
    $all('[data-aa]').forEach(b => b.onclick = async () => { try { await api('/applies/' + b.dataset.aa + '/approve', 'POST'); toast('已通过并入账'); parentExchange($('#screen')); } catch (e) { showError(e.message); } });
    $all('[data-aj]').forEach(b => b.onclick = async () => { try { await api('/applies/' + b.dataset.aj + '/reject', 'POST'); toast('已拒绝'); parentExchange($('#screen')); } catch (e) { showError(e.message); } });
  }

  // ---------------- 家长：账本 ----------------
  async function parentLedger(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const [members, tx] = await Promise.all([api('/members'), api('/points/transactions?page=1')]);
      const children = members.filter(m => m.role === 'child');
      const onlyOne = children.length === 1;   // 只有一个孩子 → 不展示孩子筛选，默认只看这唯一一个
      const opts = children.map(c => `<option value="${c.id}">${esc(c.nickname)}</option>`).join('');
      const childFilter = onlyOne ? '' :
        `<div><label class="field">查看孩子</label><select id="lg_child"><option value="">全部</option>${opts}</select></div>`;
      box.innerHTML = `
        <div class="h2">积分账本</div>
        <div class="card">
          <div class="lg-filters">
            ${childFilter}
            <div><label class="field">时间范围</label><select id="lg_range"><option value="">全部</option><option value="today">今天</option><option value="week">本周</option><option value="month">本月</option></select></div>
            <div><label class="field">收支类型</label><select id="lg_type"><option value="">全部</option><option value="earn">收入</option><option value="spend">支出</option></select></div>
          </div>
        </div>
        <div class="card" id="lg_list"></div>`;
      // 概览「本周收入 / 本周支出」带过来的预设：本周 + 对应收支，消费一次即清空
      if (ledgerPreset) {
        if (ledgerPreset.range) $('#lg_range').value = ledgerPreset.range;
        if (ledgerPreset.type) $('#lg_type').value = ledgerPreset.type;
        ledgerPreset = null;
      }
      const load = async () => {
        const lc = $('#lg_child');
        const cid = lc ? lc.value : (onlyOne && children[0] ? children[0].id : '');
        const range = $('#lg_range').value, ty = $('#lg_type').value;
        const q = '?page=1' + (cid ? '&childId=' + cid : '') + (range ? '&timeRange=' + range : '') + (ty ? '&type=' + ty : '');
        const d = await api('/points/transactions' + q);
        const list = $('#lg_list');
        list.innerHTML = `<div class="row-between"><b>流水</b><span class="hint">合计 ${d.sumDelta >= 0 ? '+' : ''}${d.sumDelta}</span></div>` +
          (d.list.length ? d.list.map(t => `
            <div class="item-row"><div><div class="ttl">${esc(t.remark || t.type)} ${t.delta > 0 ? '<span class="tag tag-ok">+'+t.delta+'</span>' : '<span class="tag tag-danger">'+t.delta+'</span>'}</div>
            <div class="meta">${esc(t.child_name)} · ${fmtTime(t.occurred_at || t.created_at)}</div></div><span class="tag">余 ${t.balance_after}</span></div>`).join('') : '<div class="empty">暂无流水</div>');
      };
      const lc = $('#lg_child'); if (lc) lc.onchange = load;
      $('#lg_range').onchange = load; $('#lg_type').onchange = load;
      await load();
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }

  // ---------------- 家长：设置 ----------------
  async function parentSettings(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const [fam, members] = await Promise.all([api('/families/current'), api('/members')]);
      const badgeDefs = await api('/badges/settings').catch(() => []);
      const children = members.filter(m => m.role === 'child');
      const guardians = members.filter(m => m.role !== 'child');
      const badgeOn = badgeDefs.filter(d => d.enabled).length;
      const badgeCard = `
        <div class="card">
          <div class="row-between"><b>徽章墙</b><button class="btn btn-ghost btn-sm" id="btn_badge_mgr">管理</button></div>
          <div class="hint">共 ${badgeDefs.length} 枚，已开启 ${badgeOn} 枚；可逐枚设置铜/银/金的目标值。</div>
        </div>`;
      box.innerHTML = `
        <div class="h2">家庭设置</div>
        <div class="card">
          <div class="row-between"><b>⚙️ 家庭信息</b></div>
          <label class="field">家庭名称（支持 emoji）</label>
          <input id="s_famname" maxlength="60" value="${esc(fam.name)}" placeholder="如：🌟 幸福之家" autocomplete="off" />
          <div class="item-row"><span>家庭码</span><span class="tag">${esc(fam.invite_code || '')}</span></div>
          <div class="item-row"><span>孩子自主兑换</span><span>${fam.allow_child_redeem ? '已开启' : '未开启'}</span></div>
          <div class="card-sep"></div>
          <div class="row-between"><b>家庭成员</b>
            <div class="row">
              ${store.user.role === 'owner' ? '<button class="btn btn-ghost btn-sm" id="add_parent">+ 添加家长</button>' : ''}
              ${store.user.role === 'owner' ? '<button class="btn btn-ghost btn-sm" id="add_child">+ 添加孩子</button>' : ''}
            </div>
          </div>
          ${children.map(c => `<div class="item-row"><span>${avatarEmoji(c.avatar_key)} ${esc(c.nickname)} <span class="tag">${esc(c.grade ? c.grade + '年级' : '孩子')}</span></span><span class="row"><button class="btn btn-ghost btn-sm" data-view-badge="${c.id}">徽章</button><button class="btn btn-ghost btn-sm" data-edit-child="${c.id}">编辑</button>${c.status === 1 ? `<button class="btn btn-ghost btn-sm" data-dis="${c.id}">停用</button>` : '<span class="tag tag-danger">已停用</span>'}</span></div>`).join('')}
          ${guardians.map(g => `<div class="item-row"><span>${esc(g.nickname)} <span class="tag tag-accent">${roleText(g.role)}</span></span></div>`).join('')}
        </div>
        <div class="card">
          <div class="row-between"><b>家庭参数</b></div>
          <label class="field"><input type="checkbox" id="s_redeem" style="width:auto;margin-right:6px" ${fam.allow_child_redeem ? 'checked' : ''}/>允许孩子自主兑换</label>
          <label class="field">免审批额度（≤该金额的兑换自动通过）</label><input id="s_auto" type="number" value="${fam.auto_approve_cost}" min="0" />
          <label class="field"><input type="checkbox" id="s_decay" style="width:auto;margin-right:6px" ${fam.pet_decay_enabled ? 'checked' : ''}/>开启宠物状态随时间衰减（只有正在培养的宠物会掉状态）</label>
          <label class="field">假期宠物是否衰减</label>
          <label class="field"><input type="checkbox" id="s_vac" style="width:auto;margin-right:6px" ${fam.vacation_mode ? 'checked' : ''}/>勾选后，法定节假日和周末宠物都不衰减（调休补班日仍衰减）</label>
          <div class="hint">按国务院放假调休安排自动判断；普通周末与调休补班日照常衰减。</div>
          <button class="btn btn-primary btn-sm" id="s_save" style="margin-top:8px">保存设置</button>
        </div>
        ${badgeCard}
        <div class="card">
          <div class="row-between"><b>🛍️ 商城管理</b><button class="btn btn-ghost btn-sm" data-go="#/p/shop">去管理 →</button></div>
          <div class="hint">调整本家庭道具的上下架、价格与消耗属性。</div>
        </div>
        <div class="card">
          <div class="row-between"><b>账号</b><span class="tag">${roleText(store.user.role)}</span></div>
          <div class="item-row"><span>昵称</span><span class="hint">${esc(store.user.nickname)}</span></div>
          <div class="item-row"><span>家庭码</span><span class="hint">${esc(fam.invite_code || '')}</span></div>
          <button class="btn btn-danger btn-block" id="s_logout" data-logout style="margin-top:10px">${ICONS.logout}<span>退出登录</span></button>
        </div>`;
      $('#s_save').onclick = async () => { try {
        const famName = ($('#s_famname').value || '').trim();
        if (!famName) { popup('家庭名称不能为空'); $('#s_famname').focus(); return; }
        await api('/families/current', 'PATCH', { name: famName, allow_child_redeem: $('#s_redeem').checked, auto_approve_cost: Number($('#s_auto').value), pet_decay_enabled: $('#s_decay').checked, vacation_mode: $('#s_vac').checked });
        if (store.family) store.family.name = famName;
        toast('已保存'); parentSettings($('#screen'));
      } catch (e) { showError(e.message); } };
      const acBtn = $('#add_child');
      if (acBtn) acBtn.onclick = () => openAddChild();
      const apBtn = $('#add_parent');
      if (apBtn) apBtn.onclick = () => openAddParent();
      $all('[data-go]').forEach(b => b.onclick = () => navTo(b.dataset.go));
      $all('[data-edit-child]').forEach(b => b.onclick = () => {
        const c = children.find(x => String(x.id) === String(b.dataset.editChild));
        if (c) openEditChild(c);
      });
      $all('[data-dis]').forEach(b => b.onclick = async () => { if (await confirmDialog('停用孩子', '停用后该孩子无法登录，确定？')) { try { await api('/members/' + b.dataset.dis + '/disable', 'POST'); toast('已停用'); parentSettings($('#screen')); } catch (e) { showError(e.message); } } });
      const bmBtn = $('#btn_badge_mgr');
      if (bmBtn) bmBtn.onclick = () => openBadgeManager(badgeDefs);
      $all('[data-view-badge]').forEach(b => b.onclick = () => {
        const c = children.find(x => String(x.id) === String(b.dataset.viewBadge));
        if (c) openChildBadges(c);
      });
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }
  // 添加共同家长：新家长用「家庭码 + 昵称 + 密码」走家长登录
  function openAddParent() {
    modal({
      title: '添加家长',
      body: `
        <label class="field">家长昵称</label>
        <input id="p_nick" maxlength="20" placeholder="如：妈妈" autocomplete="off" />
        <label class="field">登录密码</label>
        <input id="p_pwd" type="password" placeholder="至少 6 位" autocomplete="new-password" />
        <div class="hint" style="margin-top:8px">创建后请把「家庭码」告诉 TA：登录页选「家长登录」，填家庭码、昵称、密码即可进入，权限与主家长基本一致。</div>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        {
          label: '创建家长', cls: 'btn-primary', close: false,
          onClick: async () => {
            const nick = ($('#p_nick').value || '').trim();
            const pwd = $('#p_pwd').value || '';
            if (!nick) { formError('请填写家长昵称', '#p_nick'); return; }
            if (pwd.length < 6) { formError('密码至少 6 位', '#p_pwd'); return; }
            try {
              await api('/members/parent', 'POST', { nickname: nick, password: pwd });
              closeModal();
              toast('已添加家长「' + nick + '」');
              parentSettings($('#screen'));
            } catch (e) { showError(e.message); }
          },
        },
      ],
    });
  }
  function openAddChild() {
    let sel = AVATARS[0].key;
    modal({
      title: '添加孩子',
      body: `<label class="field">昵称</label><input id="k_nick" maxlength="20" />
        <label class="field">年级（1~12，可选）</label><input id="k_grade" type="number" min="1" max="12" />
        <label class="field">密码（4 位数字，可选）</label><input id="k_pin" type="password" maxlength="4" />
        <label class="field">选择头像</label><div class="avatar-pick" id="k_avs"></div>
        <label class="field"><input type="checkbox" id="k_consent" style="width:auto;margin-right:6px"/>我已征得孩子同意（监护人确认）</label>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        { label: '创建', cls: 'btn-primary', close: false, onClick: async () => {
          const avs = $('#k_avs'); $all('.av', avs).forEach(x => x.onclick = () => { sel = x.title; $all('.av', avs).forEach(y => y.classList.remove('sel')); x.classList.add('sel'); });
          $('#k_avs').children[0].classList.add('sel');
          const body = { nickname: $('#k_nick').value.trim(), grade: $('#k_grade').value ? Number($('#k_grade').value) : null, avatarKey: sel, pin: $('#k_pin').value.trim() || undefined, guardianConsent: $('#k_consent').checked };
          if (!body.nickname) { formError('请填写昵称', '#k_nick'); return; }
          if (!body.guardianConsent) { formError('请勾选监护人同意', '#k_consent'); return; }
          try { await api('/members/child', 'POST', body); closeModal(); toast('孩子已创建（孩子首次登录可免费自选宠物）'); parentSettings($('#screen')); } catch (e) { showError(e.message); }
        } },
      ],
    });
    // 初始化头像选择
    const avs = $('#k_avs'); AVATARS.forEach(a => { const d = document.createElement('div'); d.className = 'av'; d.textContent = a.e; d.title = a.key; d.onclick = () => { sel = a.key; $all('.av', avs).forEach(y => y.classList.remove('sel')); d.classList.add('sel'); }; avs.appendChild(d); });
  }

  // 编辑孩子：昵称 / 年级 / 头像 / 密码（密码留空不改，填 4 位则重置）
  function openEditChild(child) {
    let sel = child.avatar_key || AVATARS[0].key;
    modal({
      title: '编辑孩子',
      body: `<label class="field">昵称</label><input id="e_nick" maxlength="20" value="${esc(child.nickname)}" />
        <label class="field">年级（1~12，可选）</label><input id="e_grade" type="number" min="1" max="12" value="${child.grade || ''}" />
        <label class="field">密码（4 位数字，留空则不修改）</label><input id="e_pin" type="password" maxlength="4" placeholder="留空则不修改" />
        <label class="field">选择头像</label><div class="avatar-pick" id="e_avs"></div>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        { label: '保存', cls: 'btn-primary', close: false, onClick: async () => {
          const nick = ($('#e_nick').value || '').trim();
          if (!nick) { formError('请填写昵称', '#e_nick'); return; }
          const pin = ($('#e_pin').value || '').trim();
          if (pin && !/^\d{4}$/.test(pin)) { formError('密码须为 4 位数字', '#e_pin'); return; }
          const gv = $('#e_grade').value;
          const body = { nickname: nick, grade: gv ? Number(gv) : null, avatarKey: sel };
          if (pin) body.pin = pin;
          try {
            await api('/members/' + child.id, 'PATCH', body);
            closeModal();
            toast('已保存');
            parentSettings($('#screen'));
          } catch (e) { showError(e.message); }
        } },
      ],
    });
    // 头像选择（预选当前头像）
    const avs = $('#e_avs');
    AVATARS.forEach(a => {
      const d = document.createElement('div');
      d.className = 'av' + (a.key === sel ? ' sel' : '');
      d.textContent = a.e; d.title = a.key;
      d.onclick = () => { sel = a.key; $all('.av', avs).forEach(y => y.classList.remove('sel')); d.classList.add('sel'); };
      avs.appendChild(d);
    });
  }

  // ---------------- 孩子端骨架 ----------------
  const CHILD_NAV = [
    { icon: ICONS.paw, label: '宠物', hash: '#/c/pet' },
    { icon: ICONS.book, label: '答题', hash: '#/c/quiz' },
    { icon: ICONS.edit, label: '申请', hash: '#/c/apply' },
    { icon: ICONS.bag, label: '商城', hash: '#/c/shop' },
    { icon: ICONS.user, label: '我的', hash: '#/c/mine' },
  ];
  function renderChild(hash) {
    app.className = '';
    const active = (h) => (hash.startsWith(h) ? 'active' : '');
    const av = avatarEmoji(store.user && store.user.avatar_key);
    const nick = esc((store.user && store.user.nickname) || '小主人');
    // 宽屏（≥768px）显示侧边导航，窄屏显示底部 Tab —— 两端都必须有导航和退出入口
    app.innerHTML = `
      <header class="topbar">${hash.startsWith('#/c/ledger') ? `<div class="topbar-back" data-nav="#/c/apply">←</div>` : ''}<div class="topbar-title">${pageTitle(hash)}</div>${hash.startsWith('#/c/apply') ? `<div class="topbar-action" data-nav="#/c/ledger">账本</div>` : ''}</header>
      <div class="layout">
      <div class="sidebar">
        <div class="brand">${ICONS.paw}<span>我的小窝</span></div>
        ${CHILD_NAV.map(n => `<div class="nav-item ${active(n.hash)}" data-h="${n.hash}"><span class="ni-w">${n.icon}</span><span>${n.label}</span></div>`).join('')}
        <div class="spacer"></div>
        <div class="nav-item" data-h="#/c/mine"><span class="ni-w av-w">${av}</span><span>${nick}</span></div>
        <div class="nav-item" id="clogout" data-logout><span class="ni-w">${ICONS.logout}</span><span>退出登录</span></div>
      </div>
      <div class="main">
        <div class="content" id="screen"></div>
      </div>
      </div>
      <div class="tabbar" style="grid-template-columns:repeat(${CHILD_NAV.length},1fr)">
        ${CHILD_NAV.map(n => `<div class="tb ${active(n.hash)}" data-h="${n.hash}"><span class="ic">${n.icon}</span><span class="tb-l">${n.label}</span></div>`).join('')}
      </div>`;
    syncTopbarVar();
    $all('.nav-item[data-h], .tabbar .tb[data-h]').forEach(x => x.onclick = () => navTo(x.dataset.h));
    // topbar 上的跳转按钮（inline onclick 拿不到闭包里的 navTo，必须在这里绑）
    $all('[data-nav]').forEach(b => b.onclick = () => navTo(b.dataset.nav));
    const screen = $('#screen');
    if (hash.startsWith('#/c/pet')) childPet(screen);
    else if (hash.startsWith('#/c/quiz')) childQuiz(screen);
    else if (hash.startsWith('#/c/apply')) childApply(screen);
    else if (hash.startsWith('#/c/shop')) childShop(screen);
    else if (hash.startsWith('#/c/ledger')) childLedger(screen);
    else if (hash.startsWith('#/c/mine')) childMine(screen);
    else childPet(screen);
    maybeQuizNudge();   // 每次打开应用检查一次今日任务，没做完就弹提醒
    maybeDailyBox();    // 每天第一次进入系统弹一次每日登录盲盒
    setTimeout(checkPraise, 1400);   // 有家长表扬卡时放烟花 + 展示（不抢答题提醒）
  }

  // ---------------- 孩子：每日答题 ----------------
  // 五类任务：口算（按年级出题、填答案）、古诗接句（随机诗 · 随机句 · 四选一）、
  // 成语（填字、四选一）、英语单词（按年级词库挖空、填完整单词）、
  // 识字组词（词语挖空、四选一，干扰项是同音/形近字）
  // 出题、判分、发分全在服务端；同一天每类只入账一次，但可以无限次练习。
  // 阅读理解：原文块默认展开，收起后跨题保持（孩子自己决定要不要一直看着原文）
  let QZ_PASSAGE_FOLD = false;
  const QZ_META = {
    math: { icon: '🧮', tag: '口算', sub: '口算题，直接在框里填答案' },
    poem: { icon: '📖', tag: '古诗', sub: '从必背古诗里随机抽句，选出缺的那一句' },
    idiom: { icon: '🀄', tag: '成语', sub: '成语填字，或看释义选出正确的成语' },
    word: { icon: '🔤', tag: '单词', sub: '看英语单词选中文意思，或看中文意思选英语单词' },
    wordcraft: { icon: '📝', tag: '识字', sub: '看词语，选出空缺的那个字' },
    read: { icon: '📚', tag: '阅读', sub: '读一篇小短文，回答 5 个问题（一天 2 篇）' },
  };
  // ---------------- 答题语音 ----------------
  // 音频由服务端预生成（/audio/quiz/*.mp3），Android WebView 不支持系统 TTS，只能走文件。
  // 进入题目自动播一次，「🔊 再听一遍」可重播，顶部喇叭开关存 localStorage。
  const QZ_VOICE = { el: null };
  function voiceMuted() {
    try { return localStorage.getItem('hpp_quiz_voice') === '0'; } catch (e) { return false; }
  }
  function setVoiceMuted(v) {
    try { localStorage.setItem('hpp_quiz_voice', v ? '0' : '1'); } catch (e) {}
  }
  function qzAudioEl() {
    if (!QZ_VOICE.el) { QZ_VOICE.el = new Audio(); QZ_VOICE.el.preload = 'auto'; }
    return QZ_VOICE.el;
  }
  // 浏览器的自动播放策略：页面还没被用户点过时 play() 会被拒（APK 里已放开该限制）。
  // 被拒时不报错打扰孩子，记下这段语音，等下一次真实点击再补播一次。
  function armAudioRetry() {
    if (QZ_VOICE.retryArmed) return;
    QZ_VOICE.retryArmed = true;
    const evs = ['pointerdown', 'touchstart', 'keydown'];
    const h = () => {
      evs.forEach((e) => document.removeEventListener(e, h, true));
      QZ_VOICE.retryArmed = false;
      const f = QZ_VOICE.pending;
      QZ_VOICE.pending = null;
      if (f) setTimeout(() => playQuizAudio(f), 0);
    };
    evs.forEach((e) => document.addEventListener(e, h, true));
  }
  function playQuizAudio(file) {
    if (!file || voiceMuted()) return;
    try {
      const el = qzAudioEl();
      el.pause();
      el.src = '/audio/quiz/' + file;
      try { el.currentTime = 0; } catch (e) {}
      const p = el.play();
      if (p && p.catch) p.catch(() => { QZ_VOICE.pending = file; armAudioRetry(); });
    } catch (e) {
      QZ_VOICE.pending = file;
      armAudioRetry();
    }
  }
  function stopQuizAudio() {
    QZ_VOICE.pending = null;               // 换题/静音后别把旧题的语音补播出来
    try { if (QZ_VOICE.el) QZ_VOICE.el.pause(); } catch (e) { /* ignore */ }
  }

  let qzRun = null;

  function qzBlank(prompt) {
    return esc(prompt).replace(/_{2,}/g, '<span class="qz-blank"></span>');
  }

  // ---------------- 打开应用时的「今日任务」提醒 ----------------
  // 每次打开应用只检查一次：内存标记在新的 JS 环境（重新打开 App）里才会重置，
  // 所以切路由 / 回到前台重渲染都不会再骚扰孩子；
  // 另外加一层冷却：同一个孩子 5 分钟内最多弹一次（localStorage 记时间戳，
  // 杀掉 App 重进也不会马上再弹，避免孩子翻几个页面就被拦一次）。
  let quizNudgeShown = false;
  const NUDGE_GAP = 5 * 60 * 1000;
  function nudgeStoreKey() { return 'hpp_quiz_nudge_' + ((store.user && store.user.id) || 0); }
  function nudgeCooling() {
    try { const t = Number(localStorage.getItem(nudgeStoreKey()) || 0) || 0; return Date.now() - t < NUDGE_GAP; } catch (e) { return false; }
  }
  function nudgeMarkShown() { try { localStorage.setItem(nudgeStoreKey(), String(Date.now())); } catch (e) {} }

  function maybeQuizNudge() {
    if (quizNudgeShown) return;
    if (!store.token || !store.user || store.user.role !== 'child') return;
    quizNudgeShown = true;
    if (nudgeCooling()) return;          // 刚提醒过，这次打开就不打扰了
    setTimeout(async () => {
      // 已经在答题页 / 已在答题中 / 有别的弹窗 / 正在放成就动画 → 都不打断
      if (currentHash().startsWith('#/c/quiz')) return;
      if (document.querySelector('.qn-overlay, .ach-overlay')) return;
      if (document.querySelector('#modal:not(.hidden)')) return;
      if (nudgeCooling()) return;
      // 还没有宠物的孩子优先去「免费自选」，别拿弹窗挡着他挑宠物；
      // 不消耗这一次的提示机会，选好宠物后下一次渲染仍会提醒。
      let pet = null;
      try { const mine = await api('/pets/mine'); pet = (mine && mine[0]) || null; } catch (e) { pet = null; }
      if (!pet) { quizNudgeShown = false; return; }
      let st;
      try { st = await api('/quiz/status'); } catch (e) { return; }
      const types = (st && st.types) || [];
      const todo = types.filter(t => !(t.today && Number(t.today.awarded) > 0));
      if (!todo.length) return;
      if (document.querySelector('.qn-overlay, .ach-overlay')) return;
      nudgeMarkShown();
      showQuizNudge(todo, types, pet);
    }, 700);
  }

  function showQuizNudge(todo, types, pet) {
    const total = types.length || 3;
    const doneN = total - todo.length;
    const canGet = todo.reduce((s, t) => s + Number(t.score || 0), 0);
    const species = (pet && pet.template && pet.template.species) || 'rat';
    const stage = (pet && pet.stage && pet.stage.stage) || 2;
    const showStage = pet ? petDisplayStage(pet) : stage;
    const title = doneN > 0 ? `还差 <b>${todo.length}</b> 个任务` : `今天有 <b>${todo.length}</b> 个任务`;
    const CHIP = {
      math: { icon: '🧮', tag: '口算' },
      poem: { icon: '📖', tag: '古诗接句' },
      idiom: { icon: '🀄', tag: '成语' },
      word: { icon: '🔤', tag: '英语单词' },
      wordcraft: { icon: '📝', tag: '识字组词' },
      read: { icon: '📚', tag: '阅读理解' },
    };
    const ov = document.createElement('div');
    ov.className = 'qn-overlay';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', '今日答题提醒');
    SFX.play('remind');
    ov.innerHTML = `
      <div class="qn-card">
        <div class="qn-rays" aria-hidden="true"></div>
        <div class="qn-stars" aria-hidden="true"></div>
        <button type="button" class="qn-x" aria-label="关闭">✕</button>
        <div class="qn-hero">
          <span class="qn-glow" aria-hidden="true"></span>
          <img class="qn-pet" src="${petArt(species, showStage)}.png" alt="" draggable="false" />
          <span class="qn-badge" aria-hidden="true">!</span>
        </div>
        <div class="qn-title">${title}没完成哦</div>
        <div class="qn-sub">全部做完能拿 <b>+${canGet}</b> 分，小宠物正等着呢～</div>
        <div class="qn-rows">
          ${types.map((t, i) => {
            const td = t.today || {};
            const ok = Number(td.awarded) > 0;
            const chip = CHIP[t.type] || { icon: '✏️', tag: t.name };
            return `<div class="qn-row ${ok ? 'ok' : ''}" style="animation-delay:${0.34 + i * 0.1}s">
              <span class="qn-ic">${chip.icon}</span>
              <span class="qn-rn">${esc(t.name || chip.tag)}</span>
              <span class="qn-rv">${ok ? `已完成 +${td.awarded}` : `${t.total} 题 · +${t.score} 分`}</span>
              <span class="qn-tick">${ok ? '✓' : ''}</span>
            </div>`;
          }).join('')}
        </div>
        <button type="button" class="btn btn-primary qn-go">去答题<span>→</span></button>
        <button type="button" class="qn-later">等一会儿再做</button>
      </div>`;

    // 飘浮小星星：随机起点/延时，纯装饰
    const stars = ov.querySelector('.qn-stars');
    const GLYPH = ['✦', '★', '✧', '•'];
    for (let i = 0; i < 14; i++) {
      const sp = document.createElement('span');
      sp.className = 'qn-spark';
      sp.textContent = GLYPH[i % GLYPH.length];
      sp.style.left = (4 + Math.random() * 92).toFixed(1) + '%';
      sp.style.animationDelay = (Math.random() * 3.4).toFixed(2) + 's';
      sp.style.animationDuration = (2.8 + Math.random() * 2.2).toFixed(2) + 's';
      sp.style.fontSize = (9 + Math.round(Math.random() * 9)) + 'px';
      stars.appendChild(sp);
    }
    // 立绘加载失败（新库还没这只宠物图）就退化成一个爪印，不留破图
    const img = ov.querySelector('.qn-pet');
    img.onerror = () => {
      const fb = document.createElement('div');
      fb.className = 'qn-pet qn-pet-fb';
      fb.textContent = '🐾';
      img.replaceWith(fb);
    };

    let closed = false;
    function close(go) {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      ov.classList.add('out');
      setTimeout(() => {
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        if (go) navTo('#/c/quiz');
        setTimeout(checkPraise, 500);
      }, 240);
    }
    function onKey(e) { if (e.key === 'Escape') close(false); }
    document.addEventListener('keydown', onKey);
    ov.addEventListener('click', (e) => { if (e.target === ov) close(false); });
    ov.querySelector('.qn-x').onclick = () => close(false);
    ov.querySelector('.qn-later').onclick = () => close(false);
    ov.querySelector('.qn-go').onclick = () => close(true);
    document.body.appendChild(ov);
  }

  async function childQuiz(box) {
    stopQuizAudio();
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    let st;
    try { st = await api('/quiz/status'); }
    catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; return; }
    const earned = Number(st.earnedToday) || 0;
    const types = st.types || [];
    const doneN = types.filter(t => (t.today && Number(t.today.awarded) > 0)).length;
    const allDone = types.every(t => (t.today && t.today.awarded) > 0);
    box.innerHTML = `
      <div class="qz-hero ${allDone ? 'all' : ''}">
        <div class="qz-hero-l">
          <div class="qz-hero-t">${allDone ? '今天的任务全部完成' : '今天的学习任务'}</div>
          <div class="qz-hero-s">${allDone ? '明天再来挑战，继续攒积分' : '每项做对就有积分，一天每项一次'}</div>
        </div>
        <div class="qz-hero-r"><b>+${earned}</b><span>今日已得</span></div>
      </div>
      <div class="qz-board ${allDone ? 'all' : ''}" id="qz_board">
        <div class="qz-board-h"><span>📅 今日打卡盘</span><span>${allDone ? '🎉 全部点亮啦！' : `已点亮 ${doneN}/${types.length}`}</span></div>
        <div class="qz-board-grid">
          ${types.map(t => {
            const ok = !!(t.today && Number(t.today.awarded) > 0);
            const meta = QZ_META[t.type] || { icon: '✏️', tag: '' };
            return `<div class="qzb-cell ${ok ? 'done' : ''}" title="${esc(t.name || '')}">
              <span class="qzb-ic">${meta.icon}</span>
              <span class="qzb-t">${esc(meta.tag || (t.name || '').slice(0, 2))}</span>
              ${ok ? '<i class="qzb-tick">✓</i>' : ''}
            </div>`;
          }).join('')}
        </div>
      </div>
      ${st.gradeSet ? '' : `<div class="qz-note">还没设置年级，暂时按 ${st.grade} 年级出题；家长可在「家庭设置 · 编辑孩子」里修改</div>`}
      <div class="qz-list">
        ${(st.types || []).map(t => {
          const td = t.today || {};
          const done = Number(td.awarded) > 0;
          const tried = Number(td.tries) > 0;
          const draft = (st.drafts || {})[t.type] || null;
          const bestTotal = Number(td.total) || t.total;
          const pct = done ? 100
            : draft ? Math.round(Number(draft.answered) / Math.max(1, Number(draft.total) || t.total) * 100)
              : (tried ? Math.round(Number(td.best) / Math.max(1, bestTotal) * 100) : 0);
          const meta = QZ_META[t.type] || { icon: '✏️', sub: '' };
          const btnLabel = done ? '再练'
            : draft ? `继续 ${Number(draft.answered) || 0}/${Number(draft.total) || t.total}`
              : tried ? '继续' : '开始';
          return `<div class="qz-card ${done ? 'done' : ''}">
            <div class="qz-ic">${meta.icon}</div>
            <div class="qz-main">
              <div class="qz-name">${esc(t.name)}<span class="tag">${t.total} 题</span>${done ? `<span class="tag tag-ok">已得 ${td.awarded} 分</span>` : ''}</div>
              <div class="qz-desc">${esc(meta.sub)} · 答对 ${t.pass} 题得 ${t.score} 分</div>
              <div class="qz-prog"><span style="width:${pct}%"></span></div>
              ${tried ? `<div class="qz-last">今天练了 ${td.tries} 次，最好 ${td.best}/${bestTotal}</div>` : ''}
              ${draft ? `<div class="qz-last qz-last-draft">上次答到 ${Number(draft.answered) || 0}/${Number(draft.total) || t.total}，还没交卷</div>` : ''}
            </div>
            <button class="btn ${done ? 'btn-ghost' : 'btn-primary'} btn-sm qz-go" data-qz="${t.type}">${btnLabel}</button>
          </div>`;
        }).join('')}
      </div>
      <div class="qz-tip">💡 做错了可以反复练，但同一天每项只加一次分</div>`;
    // 错题小怪兽：待复测的错题变成小怪兽，点一只就能去打败它（复测答对即打败）
    const monsters = st.monsters || [];
    if (monsters.length) {
      const mcard = document.createElement('div');
      mcard.className = 'monster-bar';
      mcard.innerHTML = `
        <div class="monster-h"><span>👾 错题小怪兽</span><span class="hint">答对一次打败一只</span></div>
        <div class="monster-list">${monsters.map(m => `
          <button type="button" class="monster-chip" data-monster="${esc(m.type)}" title="点我去打败它">
            <span class="mc-ic">${m.icon}</span>
            <span class="mc-n">${esc(m.name)}</span>
            <span class="mc-hp">错过 ${Number(m.wrongCount) || 1} 次</span>
          </button>`).join('')}</div>`;
      box.appendChild(mcard);
      mcard.querySelectorAll('[data-monster]').forEach(b => { b.onclick = () => startQuiz(box, b.dataset.monster); });
    }
    const wrong = st.wrong || { pending: 0, fixed: 0, total: 0 };
    if (wrong.total) {
      const card = document.createElement('div');
      card.className = 'qwc' + (wrong.pending ? '' : ' done');
      card.innerHTML = `
        <span class="qwc-ic">📕</span>
        <div class="qwc-main">
          <div class="qwc-t">错题本${wrong.pending ? `<span class="tag tag-warn">${wrong.pending} 题待复测</span>` : '<span class="tag tag-ok">已全部复测</span>'}</div>
          <div class="qwc-s">${wrong.pending
            ? '出题会优先安排这些题，答对一次就标记「已复测」，不再优先出'
            : `一共 ${wrong.fixed} 题都复测通过了，错过的题不再优先出`}</div>
        </div>
        <button class="btn btn-ghost btn-sm" id="qz_wrong_open">查看</button>`;
      box.appendChild(card);
      card.querySelector('#qz_wrong_open').onclick = () => openWrongBook(null, '我');
    }
    $all('.qz-go').forEach(b => b.onclick = () => startQuiz(box, b.dataset.qz));
    celebrateAllDone(box, allDone);
  }

  // 今日打卡盘全部点亮：撒一次纸花（同一孩子同一天只庆祝一次）
  function celebrateAllDone(box, allDone) {
    if (!allDone) return;
    const key = 'hpp_alldone_' + ((store.user && store.user.id) || 0) + '_' + todayKey();
    let done = false;
    try { done = !!localStorage.getItem(key); } catch (e) {}
    if (done) return;
    try { localStorage.setItem(key, '1'); } catch (e) {}
    const board = box.querySelector('#qz_board');
    if (!board) return;
    SFX.play('win');
    const COLORS = ['#ffd166', '#ff8fab', '#8ecae6', '#b5e48c', '#c8b6ff'];
    for (let i = 0; i < 18; i++) {
      const sp = document.createElement('span');
      sp.className = 'qzb-conf';
      sp.style.left = (4 + Math.random() * 92).toFixed(1) + '%';
      sp.style.background = COLORS[i % COLORS.length];
      sp.style.animationDelay = (Math.random() * 0.6).toFixed(2) + 's';
      sp.style.animationDuration = (1.1 + Math.random() * 0.8).toFixed(2) + 's';
      board.appendChild(sp);
      setTimeout(() => sp.remove(), 2400);
    }
  }

  // 错题本弹窗（孩子看自己 / 家长看孩子）：待复测与已复测分两页
  async function openWrongBook(childId, name) {
    const url = (s) => '/quiz/wrong?' + (childId ? 'childId=' + childId + '&' : '') + 'status=' + s;
    modal({
      title: `📕 ${esc(name)}的错题本`,
      body: '<div class="center-loading">加载中…</div>',
      actions: [{ label: '关闭', cls: 'btn-ghost' }],
    });
    let d;
    try { d = await api(url('new')); }
    catch (e) { closeModal(); showError(e.message); return; }
    const counts = d.counts || { pending: 0, fixed: 0 };
    modal({
      title: `📕 ${esc(name)}的错题本`,
      body: '<div class="qw-wrap" id="qw-host"></div>',
      actions: [{ label: '关闭', cls: 'btn-ghost' }],
    });
    const host = document.getElementById('qw-host');
    if (!host) return;
    const cache = { new: d, fixed: null };
    let st = (d.list || []).length ? 'new' : (counts.fixed ? 'fixed' : 'new');

    function render(data) {
      const list = data.list || [];
      if (data.counts) Object.assign(counts, data.counts);
      const tabs = [['new', '待复测', counts.pending], ['fixed', '已复测', counts.fixed]].map(([k, label, n]) =>
        `<button type="button" class="qw-tab ${k === st ? 'on' : ''}" data-qw-st="${k}">${label}<i>${n}</i></button>`).join('');
      const items = list.length ? list.map(x => {
        const meta = QZ_META[x.type] || { icon: '✏️' };
        return `<div class="qw-item ${x.status === 'fixed' ? 'fixed' : ''}">
          <div class="qw-h">
            <span class="qw-tag">${meta.icon} ${esc(x.name)}</span>
            <span class="qw-c">${x.wrongCount > 1 ? `错过 ${x.wrongCount} 次` : '错过 1 次'}${x.status === 'fixed' ? ' · 已复测' : ''}</span>
          </div>
          <div class="qw-q">${qzBlank(x.prompt)}</div>
          <div class="qw-a">正确答案 <b>${esc(x.answer)}</b>${x.hint ? ` <span class="qw-hint">${esc(x.hint)}</span>` : ''}</div>
          ${x.note ? `<div class="qw-note">${esc(x.note)}</div>` : ''}
        </div>`;
      }).join('') : `<div class="empty">${st === 'new'
        ? (counts.fixed ? '待复测的错题都清空了，真不错' : '还没有错题。孩子答错的题会自动收进这里，之后优先复测')
        : '还没有复测通过的题'}</div>`;
      host.innerHTML = `<div class="qw-tabs">${tabs}</div>
        <div class="qw-tip">${st === 'new' ? '这些题会优先出现在下次练习里，答对一次就标记「已复测」' : '复测答对过的题，不再优先出题'}</div>
        <div class="qw-list">${items}</div>`;
      host.querySelectorAll('[data-qw-st]').forEach(b => {
        b.onclick = () => showTab(b.dataset.qwSt);
      });
    }

    // 切页签：先按需拉数据再渲染。注意默认页签可能是「已复测」
    //（待复测为空时），那这一页的数据还没请求过，不能直接拿 «new» 的响应渲染，
    // 否则会出现「页签高亮在已复测、列表却是空的，得切一下才有」。
    async function showTab(k) {
      st = k;
      if (!cache[k]) {
        try { cache[k] = await api(url(k)); }
        catch (e) { showError(e.message); return; }
      }
      render(cache[k]);
    }
    if (st === 'new') render(cache.new);
    else showTab(st);
  }

  async function startQuiz(box, type, opts) {
    box.innerHTML = '<div class="center-loading">出题中…</div>';
    let d;
    try { d = await api('/quiz/start', 'POST', { type, fresh: !!(opts && opts.fresh) }); }
    catch (e) { showError(e.message); childQuiz(box); return; }
    const qs = d.questions || [];
    // 续答：服务端把上次的题面、已填答案、逐题判定一起带回来
    const restored = Array.isArray(d.answers) && d.answers.length === qs.length;
    const answers = restored ? d.answers.map(a => (a == null ? '' : String(a))) : new Array(qs.length).fill('');
    const helped = new Set();
    const helpInfo = {};
    const checked = {};
    if (restored) {
      Object.keys(d.checked || {}).forEach((k) => {
        const c = d.checked[k] || {};
        checked[k] = { ok: !!c.ok, answer: c.answer, helped: !!c.helped };
        if (c.helped) {
          helped.add(Number(k));
          helpInfo[k] = { answer: c.answer };
        }
      });
    }
    qzRun = {
      type: d.type,
      name: d.name || (QZ_META[type] || {}).name || '',
      token: d.token,
      grade: d.grade,
      total: d.total,
      passLine: d.passLine,
      score: d.score,
      questions: qs,
      answers,
      retestCount: Number(d.retestCount) || 0,
      helped,                   // 按过「不会」的题号
      helpInfo,                 // 题号 -> 讲解数据（重绘时显示正确答案）
      checked,                  // 题号 -> {ok, answer}：本题已判分（锁住，避免反复改答案）
      audioPlayed: new Set(),   // 已经自动播过语音的题号（同一题不重复播）
      cur: d.resumed ? Math.min(Number(d.cur) || 0, Math.max(0, qs.length - 1)) : 0,
      resumed: !!d.resumed,
      submitting: false,
      lockNext: false,          // 答错/「不会」的解析弹窗开着：禁止翻到下一题
      result: null,
    };
    if (!qzRun.total) { showError('题库暂时没有题目'); childQuiz(box); return; }
    if (qzRun.resumed && answers.some(a => (a || '').trim())) {
      toast(`接着上次的进度，从第 ${qzRun.cur + 1} 题继续`);
    }
    drawQuizPlay(box);
  }

  // 保存答题进度：每答一题、翻页、退出时各存一次。
  // 失败静默（网络抖动时最多丢最后一步，不影响已经答的题）。
  function saveQuizProgress() {
    const r = qzRun;
    if (!r || r.submitting || r.result || !r.token) return;
    api('/quiz/progress', 'POST', { token: r.token, answers: r.answers, cur: r.cur })
      .then((d) => { if (d && d.token) r.token = d.token; })
      .catch(() => {});
  }

  function drawQuizPlay(box) {
    const r = qzRun;
    if (!r) { childQuiz(box); return; }
    stopQuizAudio();                       // 换题先把上一题的语音停掉
    const q = r.questions[r.cur];
    const curAns = r.answers[r.cur] || '';
    const pct = Math.round((r.cur / r.total) * 100);
    const isInput = q.kind === 'input';
    const helped = r.helped.has(r.cur);
    const hinfo = r.helpInfo[r.cur] || {};
    const ck = (r.checked || {})[r.cur] || null;
    const head = q.hint ? esc(q.hint)
      : (r.type === 'math' ? `${r.grade} 年级口算`
        : r.type === 'word' ? `${r.grade} 年级英语单词`
          : r.type === 'wordcraft' ? `${r.grade} 年级识字组词`
            : r.type === 'read'
              ? `${r.grade} 年级阅读${q.passage && q.passage.title ? ' · 《' + q.passage.title + '》' : ''}`
              : '');
    // 阅读理解：短文正文放在题干上方，可收起；折叠状态跨题保持（同一篇 5 题来回翻不会老弹开）
    const psg = q.passage && q.passage.body ? q.passage : null;
    const psgHTML = psg ? `<div class="qz-psg${QZ_PASSAGE_FOLD ? ' closed' : ''}" id="qz_psg">
        <button type="button" class="qz-psg-h" id="qz_psg_t">📖「${esc(psg.title || '')}」<i>${QZ_PASSAGE_FOLD ? '展开原文' : '收起原文'}</i></button>
        <div class="qz-psg-b">${esc(psg.body).replace(/\n/g, '<br>')}</div>
      </div>` : '';
    box.innerHTML = `
      <div class="qz-play">
        <div class="qz-top">
          <button class="qz-x" id="qz_exit" aria-label="退出">✕</button>
          <div class="qz-bar"><span style="width:${pct}%"></span></div>
          <button class="qz-voice" id="qz_voice" aria-label="题目语音" title="题目语音开关">${voiceMuted() ? '🔇' : '🔊'}</button>
          <div class="qz-count"><b>${r.cur + 1}</b>/${r.total}</div>
        </div>
        <div class="qz-body">
          <div class="qz-src">${q.retest ? '<span class="qz-retest">错题复测</span>' : ''}${head}${q.audio ? '<button class="qz-replay" id="qz_audio">🔊 再听一遍</button>' : ''}</div>
          ${psgHTML}
          <div class="qz-q${q.iq === 'meaning' ? ' qz-q-sent' : ''}${psg ? ' qz-q-read' : ''}">${isInput ? esc(q.prompt) : qzBlank(q.prompt)}</div>
          ${!isInput && q.note ? `<div class="qz-note"><span class="qz-note-k">释义</span>${esc(q.note)}</div>` : ''}
          ${r.type === 'word'
            ? (isInput
              ? '<div class="qz-note"><span class="qz-note-k">提示</span>把括号里空缺的字母补全，写出完整单词</div>'
              : '<div class="qz-note"><span class="qz-note-k">提示</span>看英语单词选中文意思，或看中文意思选英语单词</div>')
            : ''}
          ${isInput
            ? `<div class="qz-input-wrap"><input id="qz_in" class="qz-input" inputmode="${r.type === 'word' ? 'text' : 'decimal'}"
                 autocomplete="off" autocapitalize="off" spellcheck="false"
                 placeholder="${r.type === 'word' ? '输入完整单词' : '?'}" value="${esc(curAns)}"${ck ? ' readonly' : ''} /><span class="qz-unit">${/=$/.test(q.prompt) ? '' : ''}</span></div>`
            : helped
              ? `<div class="qz-helped">
                   <div class="qz-helped-t">这题你按了「不会」</div>
                   <div class="qz-helped-a">正确答案：<b>${esc(hinfo.answer || '')}</b></div>
                 </div>`
              : `<div class="qz-opts${psg ? ' one' : ''}">${(q.options || []).map(o =>
                  `<button class="qz-opt ${curAns === o ? 'on' : ''}${ck && curAns === o ? (ck.ok ? ' good' : ' bad') : ''}"
                    data-opt="${esc(o)}"${ck ? ' disabled' : ''}>${esc(o)}</button>`).join('')}</div>`}
          ${ck && !helped ? `<div class="qz-verdict ${ck.ok ? 'ok' : 'no'}">${ck.ok
            ? '✓ 答对了'
            : `✗ 答错了 · 正确答案 <b>${esc(ck.answer || '')}</b>`}</div>` : ''}
        </div>
        <div class="qz-foot">
          <button class="btn btn-ghost" id="qz_prev"${r.cur === 0 ? ' disabled' : ''}>上一题</button>
          ${!isInput && !helped && !ck ? '<button class="btn btn-ghost qz-help-btn" id="qz_help">不会</button>' : ''}
          <button class="btn btn-primary" id="qz_next"${ck ? '' : ''}>${r.cur === r.total - 1 ? '交卷' : '下一题'}</button>
        </div>
      </div>`;

    const input = document.getElementById('qz_in');
    if (input) {
      input.oninput = () => { r.answers[r.cur] = input.value.trim(); };
      input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); nextStep(); } };
      if (!ck) setTimeout(() => { try { input.focus({ preventScroll: true }); } catch (e) {} }, 60);
    }
    $all('.qz-opt').forEach(b => b.onclick = () => {
      if (ck) return;                 // 已判分的题锁住，不能再改
      SFX.play('select');             // 选中音（判分后的对/错音在 nextStep 里）
      r.answers[r.cur] = b.dataset.opt;
      $all('.qz-opt').forEach(x => x.classList.toggle('on', x === b));
      nextStep();
    });
    const prev = document.getElementById('qz_prev');
    if (prev) prev.onclick = () => { if (r.cur > 0) { r.cur--; saveQuizProgress(); drawQuizPlay(box); } };
    const next = document.getElementById('qz_next');
    if (next) next.onclick = () => nextStep();
    const hb = document.getElementById('qz_help');
    if (hb) hb.onclick = () => qzAskHelp(box);
    // 阅读理解：点标题展开/收起原文（同一篇的 5 题共用这个折叠状态）
    const psgT = document.getElementById('qz_psg_t');
    if (psgT) psgT.onclick = () => {
      QZ_PASSAGE_FOLD = !QZ_PASSAGE_FOLD;
      const wrap = document.getElementById('qz_psg');
      if (wrap) wrap.classList.toggle('closed', QZ_PASSAGE_FOLD);
      const tag = psgT.querySelector('i');
      if (tag) tag.textContent = QZ_PASSAGE_FOLD ? '展开原文' : '收起原文';
    };
    const vbtn = document.getElementById('qz_voice');
    if (vbtn) vbtn.onclick = () => {
      setVoiceMuted(!voiceMuted());
      if (voiceMuted()) stopQuizAudio();
      vbtn.textContent = voiceMuted() ? '🔇' : '🔊';
      toast(voiceMuted() ? '已关闭题目语音' : '已开启题目语音');
    };
    const abtn = document.getElementById('qz_audio');
    if (abtn) abtn.onclick = () => playQuizAudio(q.audio);
    // 进入题目自动播一次（延迟到入场动画之后；切走了就不再播）
    if (q.audio && !r.audioPlayed.has(r.cur)) {
      r.audioPlayed.add(r.cur);
      const at = r.cur;
      setTimeout(() => {
        if (qzRun !== r || r.cur !== at) return;
        playQuizAudio(q.audio);
      }, 420);
    }
    const exit = document.getElementById('qz_exit');
    if (exit) exit.onclick = () => {
      saveQuizProgress();                 // 退出前再存一次，答到哪儿都记得住
      modal({
        title: '退出答题',
        body: `<div class="modal-body">进度已经保存，下次进来可以接着答（第 <b>${r.cur + 1}</b> 题）。</div>`,
        actions: [
          { label: '换一批题', cls: 'btn-ghost', onClick: () => startQuiz(box, r.type, { fresh: true }) },
          { label: '继续答', cls: 'btn-ghost' },
          { label: '保存退出', cls: 'btn-primary', onClick: () => childQuiz(box) },
        ],
      });
    };

    function advance() {
      if (r.lockNext) return;          // 解析弹窗还开着（或没读够），不许往后翻
      if (r.cur < r.total - 1) { r.cur++; saveQuizProgress(); drawQuizPlay(box); }
      else submitQuiz(box);
    }

    // 逐题判分：答对给动画、播完自动下一题；答错弹「正确答案 + 记住了」
    async function nextStep() {
      if (r.submitting || r.checking || r.fx) return;
      const idx = r.cur;
      const ans = (r.answers[idx] || '').trim();
      if (!ans) { toast('先答这一题'); return; }
      if (r.checked[idx]) { advance(); return; }      // 这题已经判过，直接走
      r.checking = true;
      let res;
      try { res = await api('/quiz/check', 'POST', { token: r.token, idx, answer: ans }); }
      catch (e) { r.checking = false; showError(e.message); return; }
      r.checking = false;
      r.checked[idx] = res;
      drawQuizPlay(box);                               // 先落锁定态，再做反馈
      saveQuizProgress();                              // 答一题存一次，退出也能接着答
      if (res.ok) {
        SFX.play('correct');
        r.fx = true;
        const finish = () => { r.fx = false; advance(); };
        // 古诗 / 成语 / 英语：答对后把正确答案再读一遍，读完（或静音时）再进下一题
        if (res.answerAudio && !voiceMuted() && ['poem', 'idiom', 'word'].includes(r.type)) {
          const ms = Math.max(700, Math.min(8000, Number(res.answerAudioMs) || 1800));
          const total = Math.max(1080, 420 + ms + 240);
          playCorrectFx(box, null);
          const at = idx;
          setTimeout(() => {
            if (qzRun === r && r.cur === at && r.checked[idx]) playQuizAudio(res.answerAudio);
          }, 420);
          setTimeout(() => { if (qzRun === r && r.cur === idx) finish(); }, total);
        } else {
          playCorrectFx(box, finish);
        }
      } else {
        SFX.play('wrong');
        showWrongModal(res, () => advance());
      }
    }
  }

  // 答对了：打勾 + 星星的短动画（约 1s），播完再走下一步
  function playCorrectFx(box, done) {
    const fx = document.createElement('div');
    fx.className = 'qzfx-ok';
    fx.innerHTML = `<div class="qzfx-in">
      <div class="qzfx-ring"></div>
      <svg class="qzfx-tick" viewBox="0 0 52 52" aria-hidden="true">
        <circle class="qzfx-c" cx="26" cy="26" r="23"></circle>
        <path class="qzfx-p" d="M14 27l8.5 8.5L38 18"></path>
      </svg>
      <div class="qzfx-t">答对了！</div>
      <div class="qzfx-stars">${'<span>✦</span>'.repeat(6)}</div>
    </div>`;
    const host = box.querySelector('.qz-play') || box;
    host.appendChild(fx);
    setTimeout(() => fx.classList.add('out'), 820);
    setTimeout(() => { if (fx.parentNode) fx.parentNode.removeChild(fx); if (done) done(); }, 1080);
  }

  // 答错了：弹窗给正确答案，读够 10s 才能点「记住了」进下一题
  function showWrongModal(res, done) {
    const r = qzRun;
    if (r) r.lockNext = true;          // 期间按 Enter / 点选项都不许跳到下一题
    modal({
      title: ' ',
      body: `<div class="qzfx-bad">
        <div class="qzfx-x">✗</div>
        <div class="qzfx-bad-t">答错了</div>
        <div class="qzfx-bad-a">正确答案：<b>${esc(res.answer || '')}</b></div>
        ${res.hint ? `<div class="qzfx-bad-h">${esc(res.hint)}</div>` : ''}
        ${res.note ? `<div class="qzfx-bad-n">${esc(res.note)}</div>` : ''}
        <div class="qzfx-bad-tip">这道题已经记进错题本，之后会优先再考你一次</div>
      </div>`,
      actions: [{
        label: '记住了',
        cls: 'btn-primary',
        close: false,
        delay: qzExplainLockMs(),
        onClick: () => { if (r) r.lockNext = false; closeModal(); done(); },
      }],
    });
  }

  // 点「不会」：拉本题讲解（诗词给全诗、成语给释义+出处），该题按答错处理
  async function qzAskHelp(box) {
    const r = qzRun;
    if (!r) return;
    const idx = r.cur;
    if (r.helped.has(idx)) return;
    let d;
    try { d = await api('/quiz/help', 'POST', { token: r.token, idx }); }
    catch (e) { showError(e.message); return; }
    r.helped.add(idx);
    SFX.play('wrong');               // 「不会」按答错处理，音效一致
    r.answers[idx] = '__HELP__';     // 服务端会判为错，等于「这题不会」
    r.helpInfo[idx] = d;
    r.checked[idx] = { ok: false, answer: d.answer, helped: true };
    r.lockNext = true;               // 解析没读完不许跳下一题（按 Enter 也不行）
    saveQuizProgress();
    const head = d.type === 'poem'
      ? `《${d.title || ''}》${d.author || ''}`
      : (d.title || '');
    const body = String(d.explain || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])).replace(/\n/g, '<br>');
    modal({
      title: '这道题的讲解',
      body: `<div class="qz-explain">
        ${head ? `<div class="qz-ex-h">${esc(head)}</div>` : ''}
        <div class="qz-ex-body">${body || '暂时没有这道题的讲解'}</div>
        <div class="qz-ex-ans">正确答案：<b>${esc(d.answer)}</b></div>
        <div class="qz-ex-tip">这题按「不会」算，下次遇到记住它就好</div>
      </div>`,
      actions: [{
        label: idx === r.total - 1 ? '交卷' : '下一题',
        cls: 'btn-primary',
        close: false,
        delay: qzExplainLockMs(),
        onClick: () => {
          r.lockNext = false;
          closeModal();
          if (r.cur < r.total - 1) { r.cur++; drawQuizPlay(box); }
          else submitQuiz(box);
        },
      }],
    });
  }

  async function submitQuiz(box) {
    const r = qzRun;
    if (!r || r.submitting) return;
    const blank = r.answers.filter(a => !(a || '').trim()).length;
    if (blank > 0) {
      const yes = await confirmDialog('还有 ' + blank + ' 题没答', '没答的题按错算，确定交卷吗？');
      if (!yes) return;
    }
    r.submitting = true;
    box.innerHTML = '<div class="center-loading">批改中…</div>';
    let res;
    try { res = await api('/quiz/submit', 'POST', { token: r.token, answers: r.answers }); }
    catch (e) {
      r.submitting = false;
      showError(e.message);
      childQuiz(box);
      return;
    }
    r.result = res;
    r.submitting = false;
    drawQuizResult(box, res);
    if (res.awarded > 0) setTimeout(checkNewBadges, 900);
  }

  function drawQuizResult(box, res) {
    const r = qzRun;
    const pct = res.total ? Math.round(res.correct / res.total * 100) : 0;
    const perfect = res.correct === res.total;
    const title = res.awarded > 0 ? (perfect ? '全对！太厉害了' : '达标啦，真棒')
      : res.alreadyAwarded ? '今天的分已经拿过啦'
        : res.passed ? '达标了' : '再来一次会更好';
    SFX.play(res.passed ? 'win' : 'fail');   // 交卷结果：达标上扬、未达标柔和下行
    // 记一笔交卷结果：回到宠物页时宠物会说一句「刚才的题我都看到啦」
    try {
      sessionStorage.setItem('hpp_quiz_done', JSON.stringify({
        type: (r && r.type) || res.type || '', name: res.name || '',
        passed: !!res.passed, perfect: res.total > 0 && res.correct === res.total,
      }));
    } catch (e) {}
    const sub = `答对 ${res.correct} / ${res.total} 题 · 达标线 ${res.passLine} 题`;
    const details = (res.details || []).slice().sort((a, b) => a.idx - b.idx);
    box.innerHTML = `
      <div class="qz-res">
        <div class="qz-ring" style="--p:${pct};--c:${res.passed ? '#2fbf71' : '#f0a23a'}">
          <div class="qz-ring-in">
            <b>${pct}<i>%</i></b>
            <span>正确率</span>
          </div>
        </div>
        <div class="qz-res-t ${res.passed ? 'ok' : ''}">${esc(title)}</div>
        <div class="qz-res-s">${esc(sub)}</div>
        ${res.awarded > 0
          ? `<div class="qz-gain">🎉 积分 +${res.awarded}</div>`
          : res.alreadyAwarded ? '<div class="qz-gain flat">今天的这项积分已经领过了</div>'
            : `<div class="qz-gain flat">答对 ${res.passLine} 题才能拿 ${res.score} 分，再试一次吧</div>`}
        ${res.monsterReward > 0 ? `<div class="qz-gain">👾 小怪兽全部打败！积分 +${res.monsterReward}</div>` : ''}
        ${res.fixedNow > 0 ? `<div class="qz-fixed">📕 错题本又划掉 ${res.fixedNow} 题</div><div class="qz-fixed qz-monster-line">👾 打败了 ${res.fixedNow} 只小怪兽！</div>` : ''}
        <div class="qz-review">
          <div class="qz-review-h">${details.some(d => !d.ok) ? '错题回顾' : '答题回顾'}</div>
          ${details.some(d => !d.ok)
            ? details.filter(d => !d.ok).map((d) => {
              const q = (r && r.questions[d.idx]) || {};
              const prompt = q.prompt || '';
              return `<div class="qz-rv no">
                <div class="qz-rv-q">${q.kind === 'input' ? esc(prompt) : qzBlank(prompt)}</div>
                <div class="qz-rv-a">
                  <span class="qz-rv-yours">✗ 你的答案：${esc(d.got || '（空）')}</span>
                  <span class="qz-rv-right">正确答案：${esc(d.answer)}</span>
                </div>
              </div>`;
            }).join('')
            : `<div class="qz-allok">✓ ${res.total} 题全部答对，真棒！</div>`}
        </div>
        <div class="qz-foot">
          <button class="btn btn-ghost" id="qz_back">回到任务</button>
          <button class="btn btn-primary" id="qz_again">再来一次</button>
        </div>
      </div>`;
    document.getElementById('qz_back').onclick = () => { qzRun = null; childQuiz(box); };
    document.getElementById('qz_again').onclick = () => { const t = qzRun ? qzRun.type : 'math'; qzRun = null; startQuiz(box, t); };
  }

  // ---------------- 孩子：宠物 ----------------
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));
  // 升级所需经验以服务端 level_config 为准（接口下发 exp_need）；
  // 老接口/缓存没有该字段时，退回早先的线性公式 40+20*(level-1) 兜底
  function expNeed(level, pet) {
    if (pet && pet.exp_need !== undefined && pet.exp_need !== null) {
      const n = Number(pet.exp_need);
      if (Number.isFinite(n) && n >= 0) return n;
    }
    return 40 + 20 * ((Number(level) || 1) - 1);
  }
  function expPct(pet) { const n = expNeed(pet.level, pet); return n <= 0 ? 100 : Math.min(100, Math.round(pet.exp / n * 100)); }
  // 满级（exp_need=0）不显示 x/0
  function expText(pet) { const n = expNeed(pet.level, pet); return n > 0 ? `EXP ${pet.exp}/${n}` : 'EXP 已满级'; }
  // 3D 立绘：优先位图，加载失败自动回退到 SVG 绘制
  const PET_3D = '/assets/pets/3d/';
  // 三阶段各自的立绘：幼年 <-1| 少年 <原图> | 成年 -3（体型/头身比/装扮都不同）
  const STAGE_SUF = { 1: '-1', 2: '', 3: '-3' };
  function petArt(species, stage) {
    const s = stage || 1;
    return PET_3D + esc(species) + (STAGE_SUF[s] !== undefined ? STAGE_SUF[s] : '');
  }
  // 道具图标：/assets/items/<avatar_key>@128.png；未配置 avatar_key 或图缺失时回退 emoji
  // 只用 avatar_key、不用 code 兜底——否则未配图的道具仍会发 404 请求，回退逻辑形同虚设
  const ITEM_FALLBACK = { food: '🍖', clean: '🫧', toy: '🧸', wear: '🎀', appearance: '✨' };
  function itemIcon(it, cls) {
    const key = it.avatar_key || '';
    const fb = ITEM_FALLBACK[it.category] || '🎁';
    if (!key) return `<span class="it-fb ${cls || ''}">${fb}</span>`;
    return `<img class="item-img ${cls || ''}" src="/assets/items/${esc(key)}@128.png"
      data-item-icon="${esc(key)}" data-fb="${fb}" alt="${esc(it.name || '')}" draggable="false" />`;
  }
  // 套装立绘：每只生肖 × 每套套装是一张独立生成的完整图（衣服+配饰画在身上），
  // 前端只负责换 <img> 的 src，不做任何叠加——叠加方案因无法感知真实轮廓已废弃。
  // 套装图命名：<species><STAGE_SUF>-<suitKey>.png（suitKey = 道具 code 去掉 suit_ 前缀）
  function suitKeyOf(equipment) {
    const suit = (equipment || []).find(e => e && e.category === 'wear' && e.code);
    return suit ? { suit, key: String(suit.code).replace(/^suit_/, '') } : null;
  }
  function suitArt(species, stage, key) {
    const s = stage || 1;
    return PET_3D + esc(species) + (STAGE_SUF[s] !== undefined ? STAGE_SUF[s] : '') + '-' + esc(key);
  }
  // 展示形象：等级解锁过的往期形态可以自选展示（后端返回 display_stage 已是合法值）；
  // 老数据/无该字段时回退到当前等级形态，纯外观，不影响等级/衰减/穿戴校验
  function petDisplayStage(pet) {
    const actual = pet && pet.stage ? Number(pet.stage.stage) || 1 : 1;
    const ds = pet ? Number(pet.display_stage) : 0;
    return ds >= 1 && ds <= actual ? ds : actual;
  }
  function petFigure(species, stage, equipment, colorKey) {
    const s = stage || 1;
    // 幼年期没有套装立绘：展示幼年形象时忽略已穿套装，直接显示裸宠（套装仍在身上，切回少年/成年照常显示）
    const sk = s >= 2 ? suitKeyOf(equipment) : null;
    const src = sk ? suitArt(species, s, sk.key) + '.png' : petArt(species, s) + '.png';
    // 染色滤镜只作用于裸宠立绘；套装颜色烤在图里，滤镜会把衣服一起染花
    const tint = sk ? '' : petColorStyle(colorKey);
    return `<div class="pet-3d-wrap stage-${s}" data-color="${esc(colorKey || 'original')}"${sk ? ` data-suit="${esc(sk.key)}"` : ''}>
        <span class="pet-aura"></span>
        <img class="pet-3d" src="${src}" data-species="${esc(species)}" data-stage="${s}"
             data-suit="${esc(sk ? sk.key : '')}" data-color="${esc(colorKey || 'original')}" alt="" draggable="false"${tint ? ` style="${tint}"` : ''} />
      </div>`;
  }
  // error 不冒泡，用捕获阶段统一兜底（套装图缺失时回退裸宠立绘，保留真实感）
  document.addEventListener('error', (e) => {
    const img = e.target;
    if (!img || !img.classList) return;
    if (img.classList.contains('pet-3d') && window.Zodiac) {
      if (img.dataset.suit) {
        // 套装图还没生成/加载失败 → 退回裸宠立绘，避免变成 2D 剪影
        img.src = petArt(img.dataset.species, Number(img.dataset.stage) || 1) + '.png';
        img.dataset.suit = '';
        return;
      }
      img.outerHTML = window.Zodiac.svg(img.dataset.species, Number(img.dataset.stage) || 1);
    } else if (img.classList.contains('tpl-3d') && window.Zodiac) {
      img.outerHTML = window.Zodiac.thumb(img.dataset.species);
    } else if (img.classList.contains('item-img')) {
      img.outerHTML = `<span class="it-fb ${img.classList.contains('sm') ? 'sm' : ''}">${img.dataset.fb || '🎁'}</span>`;
    }
  }, true);

  // 当前「查看」的宠物 id（默认看 pets[0]）。
  // 满级宠物退出培养位后不能再设为 is_active，但它还得能点开看、换装、改名，
  // 所以单独记一个查看态，只影响渲染，不碰培养位（is_active 仍只由未满级宠物占用）。
  let petViewId = 0;

  // 切换宠物弹窗：九宫格缩略卡
  //  · 点未满级的 → 切到培养位并查看它
  //  · 点满级的   → 只切换「查看」，不调 /active（不占培养位，但能给它换装）
  function openPetSwitchModal(pets, box, curPetId) {
    modal({
      title: '切换宠物',
      body: `<div class="ps-grid">${pets.map(p => {
        const sp = (p.template && p.template.species) || 'rat';
        const stg = petDisplayStage(p);
        const psk = stg >= 2 ? suitKeyOf(p.equipment) : null;
        const on = p.is_active === 1;
        const max = Number(p.level) >= 10;
        const viewing = p.id === curPetId;
        return `<button type="button" class="ps-item${on ? ' on' : ''}${max ? ' maxed' : ''}${viewing ? ' viewing' : ''}" data-switch="${p.id}"${(on || viewing) ? ' aria-current="true"' : ''}${max ? ' title="已满级，可点开查看和换装（不占用培养位）"' : ''}>
          <span class="ps-thumb"><img class="ps-img tpl-3d" src="${psk ? suitArt(sp, stg, psk.key) + '.png' : petArt(sp, stg) + '@256.png'}" data-species="${esc(sp)}" data-stage="${stg}" alt="" draggable="false" /></span>
          <span class="ps-name">${esc(p.pet_name)}</span>
          <span class="ps-lv">Lv.${p.level}</span>
          ${max ? '<span class="ps-rest ps-rest-max">已满级</span>' : (on ? '<span class="ps-rest ps-rest-on">培养中</span>' : '<span class="ps-rest">休息中</span>')}
        </button>`;
      }).join('')}</div>
      <div class="hint" style="margin-top:10px">点没满级的宠物开始培养（同时只有一只在培养，休息中的状态不会下降）；点满级宠物只是「查看」，可以给它换装、改名字，不占用培养位。</div>`,
      actions: [{ label: '关闭', cls: 'btn-ghost' }],
    });
    $all('[data-switch]').forEach(el => el.onclick = async () => {
      const id = Number(el.dataset.switch);
      const p = pets.find(x => x.id === id);
      if (!p || el.classList.contains('busy')) return;
      // 满级：只切「查看」，不调 /active —— 它不能占培养位
      if (Number(p.level) >= 10) {
        petViewId = id;
        closeModal();
        childPet(box);
        return;
      }
      // 已经在培养中的那只：直接查看它，不需要再切
      if (Number(p.is_active) === 1) {
        petViewId = id;
        closeModal();
        childPet(box);
        return;
      }
      el.classList.add('busy');
      try {
        await api('/pets/' + id + '/active', 'PATCH');
        petViewId = id;
        closeModal();
        toast('已切换到 ' + p.pet_name);
        childPet(box);
      } catch (e) {
        el.classList.remove('busy');
        showError(e.message);
      }
    });
  }

  // 给宠物改名：弹窗输入，≤8 字，保存后局部刷新
  function openRenameModal(pet, box) {
    modal({
      title: '给宠物改名',
      body: `<div style="text-align:center">
          <div style="font-size:26px;margin-bottom:6px">🐾</div>
          <input id="rn_input" maxlength="8" placeholder="最多 8 个字" value="${esc(pet.pet_name)}"
            style="width:100%;text-align:center;font-weight:800;font-size:17px;padding:10px 12px" />
          <div class="hint" style="margin-top:6px">给 TA 起个你喜欢的新名字吧（≤8 字）</div>
        </div>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        {
          label: '保存', cls: 'btn-primary', close: false,
          onClick: async () => {
            const input = document.getElementById('rn_input');
            const name = (input.value || '').trim();
            if (!name) { formError('名字不能为空', '#rn_input'); return; }
            if (name.length > 8) { formError('名字最多 8 个字', '#rn_input'); return; }
            try {
              await api('/pets/' + pet.id + '/name', 'PATCH', { name });
              closeModal();
              toast('改名成功：' + name);
              childPet(box);
            } catch (e) { showError(e.message); }
          },
        },
      ],
    });
    const input = document.getElementById('rn_input');
    if (input) { input.focus(); input.select(); }
  }

  // 更换套装：已穿 → 询问脱下退回背包；未穿 → 从背包挑一套穿上
  async function openSuitModal(pet, box) {
    const worn = suitKeyOf(pet.equipment);
    if (worn) {
      const yes = await confirmDialog('脱下套装', `把「${worn.suit.name}」脱下来放回背包？`);
      if (!yes) return;
      try {
        await api('/pets/' + pet.id + '/equip/body', 'DELETE');
        toast('已脱下「' + worn.suit.name + '」');
        childPet(box);
      } catch (e) { showError(e.message); }
      return;
    }
    let inv = [];
    try { inv = await api('/items/inventory'); } catch (e) { showError(e.message); return; }
    const list = inv.filter(i => i.category === 'wear' && i.qty > 0);
    if (!list.length) {
      const yes = await confirmDialog('背包里没有套装', '商城「装扮」里有七套套装（冬日毛线装 / 学院学生装 / 星辉英雄装 / 圣诞节日装 / 宇航服 / 梦幻公主裙 / 古风汉服），去挑一套？');
      if (yes) navTo('#/c/shop');
      return;
    }
    // 卡片只展示套装自身的图标（不渲染宠物穿上后的立绘）
    modal({
      title: '选择套装',
      body: `<div class="suit-pick-grid">` + list.map(i => {
        const ic = String(i.avatar_key || i.code || '');
        const art = ic ? `/assets/items/${ic}.png` : '';
        return `<div class="suit-pick">
          <div class="sp-img">
            <span class="sp-fb">${itemIcon(i)}</span>
            ${art ? `<img class="sp-art" src="${art}" alt="${esc(i.name)}" draggable="false" onerror="this.remove()" />` : ''}
          </div>
          <div class="sp-name">${esc(i.name)} <span class="tag">×${i.qty}</span></div>
          <button class="btn btn-primary btn-sm" data-wearit="${i.item_id}">穿上</button>
        </div>`;
      }).join('') + `</div>`,
      actions: [{ label: '取消', cls: 'btn-ghost' }],
    });
    $all('[data-wearit]').forEach(b => b.onclick = async () => {
      try {
        await api('/pets/' + pet.id + '/equip', 'POST', { itemId: Number(b.dataset.wearit) });
        closeModal();
        toast('换装成功');
        childPet(box);
      } catch (e) { showError(e.message); }
    });
  }

  // 首次登录：在十二生肖里免费自选一只（选定后其他宠物需积分领养）
  async function renderFirstPick(box) {
    let data;
    try { data = await api('/pets/first-pick'); }
    catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; return; }
    if (!data.available) { box.innerHTML = '<div class="empty">还没有宠物，去商城领养一只吧！</div>'; return; }
    const opts = data.options || [];
    box.innerHTML = `
      <div class="first-pick">
        <div class="fp-title">选一只属于你的宠物</div>
        <div class="fp-sub">第一次登录可以<strong>免费自选</strong>一只十二生肖，选好后其他宠物要用积分领养</div>
        <div class="tpl-grid">${opts.map(t => {
          const rar = rarityOf(t.rarity);
          return `<div class="tpl-card rar-${t.rarity || 'common'}">
            <div class="tpl-thumb"><img class="tpl-3d" src="${petArt(t.species, 1)}@256.png" alt="" draggable="false" /></div>
            <div class="tpl-name">${esc(t.name)}</div>
            <div class="tpl-rar"><span class="tag ${rar.cls}">${rar.text}</span></div>
            <button class="btn btn-primary btn-sm" data-first-pick="${t.id}" data-name="${esc(t.name)}">选它</button>
          </div>`;
        }).join('')}</div>
        <div class="fp-tip">只能选一次，确定后就是你的第一只宠物</div>
      </div>`;
    $all('[data-first-pick]').forEach(b => b.onclick = async () => {
      const name = b.dataset.name || '这只宠物';
      if (!await confirmDialog('确认选择', `就选「${name}」作为你的第一只宠物？选定后不能更换。`)) return;
      try {
        await api('/pets/first-pick', 'POST', { petTemplateId: Number(b.dataset.firstPick) });
        toast('宠物已到你家！');
        await childPet(box);
      } catch (e) { showError(e.message); }
    });
  }

  // ---------------- 趣味玩法：宠物气泡 / 点击动作 / 场景 / 翻牌 / 心愿 ----------------
  let petSayTimer = null;
  function petTalkLine(pet) {
    const active = Number(pet.is_active) === 1;
    if (!active) {
      if (Number(pet.level) >= 10) return '🏆 我已经满级啦，随时可以换装给我看！';
      return ['💤 我在休息，等你来接我～', '😴 休息中也能换装哦～', '🌙 叫我起来一起玩吧！'][Math.floor(Math.random() * 3)];
    }
    if (Number(pet.level) >= 10) return '🏆 我已经满级啦，超厉害的！';
    const s = Number(pet.satiety) || 0;
    const m = Number(pet.mood) || 0;
    const c = Number(pet.clean) || 0;
    if (s < 30) return '🍚 肚子饿得咕咕叫，想吃好吃的…';
    if (c < 30) return '🫧 身上脏脏的，想洗个香喷喷的澡～';
    if (m < 30) return '💤 有点没精神，陪我玩一会儿吧…';
    if (s < 60) return '🍎 有点饿了，还有好吃的吗？';
    if (m < 60) return '🎾 好想出去玩一会儿呀！';
    const h = new Date().getHours();
    if (h < 6) return '🌙 这么晚还没睡呀，早点休息哦～';
    if (h < 11) return '☀️ 早上好呀，今天也要加油！';
    if (h < 14) return '🍚 中午啦，记得好好吃饭～';
    if (h < 18) return '🌈 下午好！写完作业来陪我玩吧～';
    return '🌙 晚上好呀，今天过得开心吗？';
  }
  const PET_QUIPS = ['嘿嘿～ 再摸一下嘛！', '今天也要加油哦！', '我最喜欢和你在一起啦～', '转个圈给你看！', '要抱抱！', '我们一起变厉害吧！', '刚才在想你哦～'];
  function sayPet(box, text, opts) {
    const el = box.querySelector('#pet_say');
    if (!el) return;
    el.classList.toggle('ev', !!(opts && opts.event));
    el.textContent = text;
    el.classList.add('on');
    clearTimeout(petSayTimer);
    petSayTimer = setTimeout(() => el.classList.remove('on'), (opts && opts.ms) || 4500);
  }
  function bindPetTap(box) {
    const canvas = box.querySelector('#pet-stage .pet-canvas');
    if (!canvas) return;
    const acts = ['tap-hop', 'tap-spin', 'tap-wiggle'];
    let i = 0;
    canvas.onclick = () => {
      const cls = acts[i++ % acts.length];
      canvas.classList.remove('tap-hop', 'tap-spin', 'tap-wiggle');
      void canvas.offsetWidth;
      canvas.classList.add(cls);
      setTimeout(() => canvas.classList.remove(cls), 700);
      SFX.play('tap');
      sayPet(box, '💬 ' + PET_QUIPS[Math.floor(Math.random() * PET_QUIPS.length)], { ms: 2800 });
    };
  }
  function initPetTalk(box, pet, eventR) {
    const key = 'hpp_event_' + ((store.user && store.user.id) || 0) + '_' + todayKey();
    let seen = false;
    try { seen = !!localStorage.getItem(key); } catch (e) {}
    let quizDone = null;
    try {
      quizDone = JSON.parse(sessionStorage.getItem('hpp_quiz_done') || 'null');
      sessionStorage.removeItem('hpp_quiz_done');
    } catch (e) {}
    setTimeout(() => {
      if (eventR && eventR.text && !seen) {
        try { localStorage.setItem(key, '1'); } catch (e) {}
        const extra = eventR.rewardText ? `（${eventR.rewardText}）` : '';
        sayPet(box, `${eventR.icon || '✨'} ${eventR.text}${extra}`, { event: true, ms: 7000 });
        SFX.play('prompt');
      } else if (quizDone && quizDone.name) {
        sayPet(box, quizDone.perfect ? `🎉 刚才「${quizDone.name}」全对！太厉害啦！`
          : quizDone.passed ? `👏 刚才「${quizDone.name}」达标啦，真棒！`
            : `💪 刚才「${quizDone.name}」差一点点，下次一定行！`, { ms: 5200 });
      } else {
        sayPet(box, petTalkLine(pet), { ms: 4200 });
      }
    }, 500);
  }
  function sceneNameOf(data) {
    if (!data) return '云朵草地';
    const s = (data.scenes || []).find(x => x.key === data.active);
    return s ? s.name : '云朵草地';
  }
  function openSceneModal(data, box) {
    const scenes = (data && data.scenes) || [];
    if (!scenes.length) { popup('场景还没加载出来，稍后再试'); return; }
    modal({
      title: '🖼️ 场景装扮',
      body: `<div class="scn-grid">${scenes.map(s => `
        <button type="button" class="scn-card ${s.active ? 'on' : ''} ${s.unlocked ? '' : 'locked'}" data-scene="${esc(s.key)}">
          <span class="scn-sw sbg-${esc(s.key)}"></span>
          <span class="scn-n">${s.icon || '🖼️'} ${esc(s.name)}</span>
          <span class="scn-d">${esc(s.desc || '')}</span>
          <span class="scn-p">${s.active ? '使用中' : (s.unlocked ? '点击切换' : `${s.price} 分 · 点击解锁`)}</span>
        </button>`).join('')}</div>
        <div class="hint" style="text-align:center;margin-top:10px">解锁后的场景随时可以免费切换，换场景不影响宠物和状态</div>`,
      actions: [{ label: '关闭', cls: 'btn-ghost' }],
    });
    $all('[data-scene]').forEach(el => {
      el.onclick = async () => {
        const key = el.dataset.scene;
        const s = scenes.find(x => x.key === key);
        if (!s || s.active || el.classList.contains('busy')) return;
        if (s.unlocked) {
          el.classList.add('busy');
          try {
            await api('/fun/scenes/' + key + '/active', 'POST');
            closeModal();
            SFX.play('select');
            toast(`已切换到「${s.name}」`);
            childPet(box);
          } catch (e) { el.classList.remove('busy'); showError(e.message); }
          return;
        }
        const yes = await confirmDialog('解锁场景', `花 ${s.price} 分解锁「${s.name}」并马上换上？`);
        if (!yes) return;
        try {
          await api('/fun/scenes/' + key + '/unlock', 'POST');
          closeModal();
          SFX.play('win');
          toast(`解锁成功！已切换到「${s.name}」`);
          childPet(box);
        } catch (e) { showError(e.message); }
      };
    });
  }
  // 贴纸收集册：按套组分组展示（进度 / 集齐奖励 / 已领奖励）
  function openFlipInfo(data, hlSet) {
    const r = (data && data.reward) || {};
    const st = (data && data.stickers) || { all: [], owned: [] };
    const sets = (data && data.sets) || [];
    const stIcon = (key) => `<img src="/assets/stickers/${key}@128.png" alt="" loading="lazy">`;
    const rSt = r.kind === 'sticker' ? (st.all || []).find(s => s.idx === Number(r.value)) : null;
    const ownedTotal = (st.owned || []).length;
    const allTotal = (st.all || []).length;
    const doneSets = sets.filter(s => s.done).length;
    const claimedSets = sets.filter(s => s.claimed).length;
    const setHtml = sets.map(s => {
      const list = (st.all || []).filter(x => x.set === s.key);
      const pct = s.total ? Math.round(s.owned / s.total * 100) : 0;
      const cls = s.claimed ? 'claimed' : (s.done ? 'ready' : '');
      const badge = s.claimed
        ? `<span class="flip-set-rw done">已集齐 · 已领 +${s.reward} 分</span>`
        : (s.done
          ? `<span class="flip-set-rw done">已集齐 · +${s.reward} 分</span>`
          : `<span class="flip-set-rw">集齐得 +${s.reward} 分</span>`);
      return `<section class="flip-set ${cls}${hlSet === s.key ? ' hl' : ''}" data-set="${esc(s.key)}">
        <div class="flip-set-h">
          <span class="flip-set-n">${s.icon || '🏷️'} ${esc(s.name)}</span>
          <span class="flip-set-p">${s.owned}/${s.total}</span>
          ${badge}
        </div>
        <div class="flip-set-bar"><i style="width:${pct}%"></i></div>
        <div class="flip-set-d">${esc(s.desc || '')}</div>
        <div class="flip-set-g">${list.map(x => `<span class="flip-st ${x.owned ? 'on' : ''}" title="${esc(x.name)}">${stIcon(x.key)}${esc(x.name)}</span>`).join('')}</div>
      </section>`;
    }).join('');
    modal({
      title: '🎴 我的贴纸收集册',
      body: `<div class="flip-m">
        <div class="flip-res">
          <span class="flip-res-ic">${rSt ? stIcon(rSt.key) : (r.icon || '🎴')}</span>
          <div><b>${esc(r.text || '今天还没翻牌')}</b>
          <div class="hint">累计翻牌 ${Number(data.totalDays) || 0} 天 · 再翻 ${Number(data.nextChestIn) || 7} 天开宝箱（+5 分）</div></div>
        </div>
        <div class="flip-st-h"><span>已集 ${ownedTotal}/${allTotal} 张</span><span>${sets.length} 个套组 · 已集齐 ${doneSets} 套${claimedSets ? ` · 已领奖 ${claimedSets} 套` : ''}</span></div>
        <div class="flip-sets">${setHtml}</div>
        <div class="hint" style="text-align:center;margin-top:4px">每天翻牌必得一张贴纸，集齐一整套还能领积分奖励～</div>
      </div>`,
      actions: [{ label: '知道啦', cls: 'btn-primary' }],
    });
  }
  // 翻牌揭晓弹窗：牌背先晃两下，再 3D 翻面亮出贴纸；集齐套组时追加奖励提示
  function openFlipReveal(getData) {
    modal({
      title: '🎴 每日翻牌小惊喜',
      body: `<div class="flip-reveal">
        <div class="flip-card-stage" id="flipStage">
          <span class="flip-rays"></span>
          <span class="flip-spark s1"></span><span class="flip-spark s2"></span><span class="flip-spark s3"></span>
          <span class="flip-spark s4"></span><span class="flip-spark s5"></span><span class="flip-spark s6"></span>
          <div class="flip-card" id="flipCard">
            <div class="flip-face flip-back">
              <span class="flip-back-ic">🎴</span>
              <span class="flip-back-tx">翻 开 惊 喜</span>
            </div>
            <div class="flip-face flip-front">
              <span class="flip-front-ic" id="flipFrontIc">🎁</span>
              <span class="flip-front-name" id="flipFrontName"></span>
            </div>
          </div>
        </div>
        <div class="flip-reveal-res" id="flipRevealRes">
          <b id="flipRewardText"></b>
          <div class="hint" id="flipRewardHint"></div>
          <div class="flip-set-bonus" id="flipSetBonus" hidden></div>
        </div>
      </div>`,
      actions: [
        { label: '我的贴纸册', cls: 'btn-light', close: false, onClick: () => { const d = getData(); if (d) { closeModal(); openFlipInfo(d); } } },
        { label: '知道啦', cls: 'btn-primary' },
      ],
    });
    return {
      stage: document.getElementById('flipStage'),
      card: document.getElementById('flipCard'),
      ic: document.getElementById('flipFrontIc'),
      name: document.getElementById('flipFrontName'),
      res: document.getElementById('flipRevealRes'),
      text: document.getElementById('flipRewardText'),
      hint: document.getElementById('flipRewardHint'),
      bonus: document.getElementById('flipSetBonus'),
    };
  }
  async function doFlip(box, btn) {
    if (!btn || btn.classList.contains('busy')) return;
    btn.classList.add('busy', 'flipping');
    let got = null;
    const rv = openFlipReveal(() => got);
    try {
      const d = await api('/fun/flip', 'POST');
      got = d;
      btn.classList.remove('flipping', 'hot');
      btn.classList.add('done');
      const r = (d && d.reward) || {};
      const text = r.text || '小惊喜';
      btn.innerHTML = `<span class="fc-ic">🎴</span>${esc('今日翻牌：' + text)}`;
      const bonuses = (d && d.setBonuses) || [];
      const bonusPts = bonuses.reduce((s, b) => s + (Number(b.reward) || 0), 0);
      if (rv) {
        const st = (d && d.stickers) || { all: [], owned: [] };
        const rSt = r.kind === 'sticker' ? (st.all || []).find(s => s.idx === Number(r.value)) : null;
        rv.ic.innerHTML = rSt ? `<img src="/assets/stickers/${rSt.key}@128.png" alt="">` : (r.icon || '🎁');
        rv.name.textContent = rSt ? rSt.name : '';
        rv.text.textContent = `贴纸「${rSt ? rSt.name : (r.text || '')}」` + (d.chest ? ` · 宝箱 +${d.chest.value} 分` : '');
        rv.hint.textContent = `已集 ${(st.owned || []).length}/${(st.all || []).length} 张 · 累计翻牌 ${Number(d.totalDays) || 0} 天 · 再翻 ${Number(d.nextChestIn) || 7} 天开宝箱（+5 分）`;
        if (rv.bonus) {
          rv.bonus.hidden = !bonuses.length;
          // 一次集齐很多套（补发历史）时压成一行，避免把弹窗撑得老高
          rv.bonus.innerHTML = bonuses.length > 3
            ? `<span>🎉 集齐 ${bonuses.length} 个贴纸套组 <b>+${bonusPts} 分</b></span>`
            : bonuses.map(b => `<span>🎉 集齐「${esc(b.name)}」套组 <b>+${Number(b.reward) || 0} 分</b></span>`).join('');
        }
        const wait = (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) ? 0 : 520;
        setTimeout(() => {
          rv.card.classList.add('is-open');
          rv.stage.classList.add('is-open');
          rv.res.classList.add('on');
          SFX.play((d.chest || bonuses.length) ? 'achieve' : 'win');
        }, wait);
      }
      if (bonuses.length) toast(bonuses.length > 1
        ? `🎉 集齐 ${bonuses.length} 个贴纸套组，奖励 +${bonusPts} 分！`
        : `🎉 集齐「${bonuses[0].name}」套组，奖励 +${bonusPts} 分！`);
      else if (d.chest) toast(`🎁 累计翻牌 ${d.totalDays} 天宝箱：+${d.chest.value} 分！`);
      else toast(`翻到啦：${text}`);
      btn.onclick = () => openFlipInfo(d, bonuses.length ? bonuses[0].key : null);
    } catch (e) { if (rv) closeModal(); showError(e.message); }
    finally { btn.classList.remove('busy'); }
  }

  async function childPet(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const pets = await api('/pets/mine');
      if (!pets.length) { await renderFirstPick(box); return; }
      const pet = pets.find(p => p.id === petViewId) || pets[0];
      const petActive = pet.is_active === 1;
      const petMax = Number(pet.level) >= 10;
      let inv = [];
      try { inv = await api('/items/inventory'); } catch (e) { inv = []; }
      // 趣味数据：场景 / 今日小事件 / 今日心愿 / 心愿单 / 翻牌（任何一个失败都不影响宠物页）
      const [scenesR, eventR, wishR, wishlistR, flipR] = await Promise.all([
        api('/fun/scenes').catch(() => null),
        api('/fun/event').catch(() => null),
        api('/fun/wish?petId=' + pet.id).catch(() => null),
        api('/fun/wishlist').catch(() => null),
        api('/fun/flip').catch(() => null),
      ]);
      const sceneKey = (scenesR && scenesR.active) || 'meadow';
      const sceneName = sceneNameOf(scenesR);
      const species = (pet.template && pet.template.species) || 'rat';
      const actualStage = pet.stage ? pet.stage.stage : 1;
      const stage = petDisplayStage(pet);   // 舞台展示用的形象（可能是自选的往期形态）
      const suited = suitKeyOf(pet.equipment);
      const stageName = window.Zodiac ? window.Zodiac.stageLabel(actualStage) : '';
      const nextHint = actualStage < 2 ? 'Lv.5 进化' : actualStage < 3 ? 'Lv.10 终极进化' : '已是最强形态';
      const flipChip = flipR
        ? `<button type="button" class="fun-chip ${flipR.flipped ? 'done' : 'hot'}" id="btn_flip"><span class="fc-ic">🎴</span>${flipR.flipped ? esc('今日翻牌：' + ((flipR.reward && flipR.reward.text) || '已翻')) : '今日翻牌'}</button>`
        : '';
      const wishChip = wishR
        ? `<button type="button" class="fun-chip ${wishR.fulfilled ? 'done' : 'hot'}" id="btn_wish"><span class="fc-ic">💝</span>${wishR.fulfilled ? '心愿已实现' : '心愿：' + esc(wishR.name)}</button>`
        : '';
      const wlList = (wishlistR && wishlistR.list) || [];
      const wlBal = Number((wishlistR && wishlistR.balance) || 0);
      const wlFirst = wlList.find(w => Number(w.price) > wlBal) || wlList[0];
      const wlChip = wlFirst
        ? `<button type="button" class="fun-chip" id="btn_wish_go"><span class="fc-ic">⭐</span>${Number(wlFirst.price) > wlBal ? esc('心愿：' + wlFirst.name + ' 还差 ' + (Number(wlFirst.price) - wlBal) + ' 分') : esc('心愿：' + wlFirst.name + ' 攒够啦')}</button>`
        : '';
      box.innerHTML = `
        <div class="pet-scene sbg-${esc(sceneKey)}">
          <div class="pet-scene-bg"></div>
          ${petStatusHTML(pet)}
          <div class="scene-tools">
          <button type="button" class="scene-suit ${suited ? 'on' : ''}" id="btn_suit"><span>👕</span>${suited ? esc(suited.suit.name) : '换装'}</button>
          ${actualStage >= 2 ? `<button type="button" class="scene-color" id="btn_stage" title="展示形象（可换用已解锁的往期形态）">${stageBtnHTML(pet)}</button>` : ''}
          <button type="button" class="scene-color${suited ? ' disabled' : ''}" id="btn_color" title="配色"><span>🎨</span>${suited ? '套装中禁用' : esc(petColorOf(pet.color_key).name)}</button>
        </div>
          <div class="pet-stage" id="pet-stage" data-species="${species}" data-stage="${stage}">
            <div class="pet-canvas">${petFigure(species, stage, pet.equipment, pet.color_key)}</div>
            <div class="fx-layer" id="fx-layer"></div>
          </div>
          <div class="pet-bubble" id="pet_say" role="status" aria-live="polite"></div>
          ${pets.length > 1 ? `<button type="button" class="scene-switch" id="btn_switch_pet"><span>🔄</span>切换宠物<b class="ss-n">${pets.length}</b></button>` : ''}
          <div class="scene-acts${petActive ? '' : ' scene-acts-rest'}">
            ${petActive ? `
            <button class="act-btn act-pat" data-act="pat"><span>🤚</span><b>抚摸</b></button>
            <button class="act-btn act-feed" data-act="feed"><span>🍖</span><b>喂食</b></button>
            <button class="act-btn act-clean" data-act="clean"><span>🫧</span><b>清洁</b></button>
            <button class="act-btn act-play" data-act="play"><span>🎾</span><b>玩耍</b></button>`
              : `<button type="button" class="btn btn-primary scene-start" id="btn_start_cultivate">${petMax ? '换一只宠物培养' : '开始培养这只'}</button>`}
          </div>
        </div>
        ${`<div class="fun-bar"><button type="button" class="fun-chip" id="btn_scene" title="场景装扮"><span class="fc-ic">🖼️</span>${esc(sceneName)}</button>${flipChip}${wishChip}${wlChip}</div>`}
        <div class="hint" style="text-align:center;margin:-4px 0 14px">${petActive
          ? '每天最多抚摸 6 次（每次 +5 心情）· 喂食/清洁/玩耍消耗道具，对应状态已满时用不了'
          : (petMax ? '这只宠物已经满级，不用再培养了，状态也不会再下降；可以继续给它换装、改名字，想养别的就换一只' : '这只宠物在休息，状态不会下降；先开始培养，才能抚摸、喂食、清洁、玩耍')}</div>
        <div class="pet-card">
          ${petCardHTML(pet)}
        </div>
        <div class="gear-bar pet-bag">
          <div class="gear-head"><b>🎒 我的背包</b><span>${inv.length ? inv.reduce((s, i) => s + i.qty, 0) + ' 件' : '空空如也'}</span></div>
          <div id="inv_list"></div>
        </div>`;
      $all('[data-act]').forEach(b => b.onclick = () => childInteract(box, pet, b.dataset.act));
      // 休息中的宠物先「开始培养」才能互动；满级的不能培养，只能换一只
      const startBtn = document.getElementById('btn_start_cultivate');
      if (startBtn) startBtn.onclick = async () => {
        if (petMax) {
          if (pets.length > 1) openPetSwitchModal(pets, box, pet.id);
          else toast('这只已经满级啦，去商城再领养一只继续培养吧');
          return;
        }
        try {
          await api('/pets/' + pet.id + '/active', 'PATCH');
          toast('开始培养「' + pet.pet_name + '」');
          childPet(box);
        } catch (e) { showError(e.message); }
      };
      // 切换培养宠物：场景右上角按钮 → 弹窗九宫格（同一时间只有一只 is_active）
      const swBtn = document.getElementById('btn_switch_pet');
      if (swBtn) swBtn.onclick = () => openPetSwitchModal(pets, box, pet.id);
      // 展示形象：和换装并排的按钮，弹窗里选已解锁的往期形态
      const stageBtn = document.getElementById('btn_stage');
      if (stageBtn) stageBtn.onclick = () => openStageModal(pet, box);
      // 更换套装：场景左上角按钮 → 已穿则询问脱下，未穿则从背包挑选
      const suitBtn = document.getElementById('btn_suit');
      if (suitBtn) suitBtn.onclick = () => openSuitModal(pet, box);
      // 场景装扮：弹窗里解锁/切换
      const sceneBtn = document.getElementById('btn_scene');
      if (sceneBtn) sceneBtn.onclick = () => openSceneModal(scenesR, box);
      // 每日翻牌
      const flipBtn = document.getElementById('btn_flip');
      if (flipBtn && flipR) {
        flipBtn.onclick = () => { if (flipR.flipped) openFlipInfo(flipR); else doFlip(box, flipBtn); };
      }
      // 宠物今日心愿
      const wishBtn = document.getElementById('btn_wish');
      if (wishBtn && wishR) {
        wishBtn.onclick = async () => {
          if (wishR.fulfilled) { popup('今天的心愿已经实现啦～'); return; }
          if (!petActive) { popup('先开始培养这只宠物，才能帮它实现心愿'); return; }
          const action = wishR.category === 'food' ? 'feed' : wishR.category === 'clean' ? 'clean' : 'play';
          const owned = inv.find(i => Number(i.item_id) === Number(wishR.itemId) && Number(i.qty) > 0);
          if (!owned) {
            const yes = await confirmDialog('还没有' + (wishR.name || '这个道具'), `「${pet.pet_name}」今天的心愿是「${wishR.name}」，背包里暂时没有，去商城看看？`);
            if (yes) navTo('#/c/shop');
            return;
          }
          const yes = await confirmDialog('实现心愿', `用 1 个「${wishR.name}」帮「${pet.pet_name}」实现今天的心愿？实现后奖励 +${wishR.reward || 2} 分`);
          if (!yes) return;
          handleInteract(box, pet, action, wishR.itemId);
        };
      }
      const wishGo = document.getElementById('btn_wish_go');
      if (wishGo) wishGo.onclick = () => navTo('#/c/shop');
      // 拍一拍宠物 + 说话气泡
      bindPetTap(box);
      initPetTalk(box, pet, eventR);
      // 宠物卡内事件：改名
      bindPetCard(box, pet);
      // 背包（已转移到宠物页）
      drawInventory(inv, box, pet);
      // 配色：折叠进按钮，点开弹窗选色（穿套装时禁用；未解锁先耗染色剂）
      const colorBtn = document.getElementById('btn_color');
      if (colorBtn) colorBtn.onclick = () => openColorModal(pet, box);
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }

  // 三状态徽标：>70 好、30~70 中、<30 差
  const PET_STAT_LEVEL = { good: '好', mid: '中', bad: '差' };
  const PET_STATS = [
    { key: 'satiety', label: '饱食' },
    { key: 'mood', label: '心情' },
    { key: 'clean', label: '清洁' },
  ];
  function petStatLevel(v) {
    const n = Number(v) || 0;
    return n > 70 ? 'good' : n >= 30 ? 'mid' : 'bad';
  }
  // 每个状态一套图形，按好/中/差换细节（颜色由 CSS 等级类控制）
  function statIcon(kind, level) {
    const head = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">';
    if (kind === 'satiety') {
      const food = level === 'good'
        ? '<path d="M6.6 13c.5-2.6 2.7-4.2 5.4-4.2s4.9 1.6 5.4 4.2Z" fill="currentColor" stroke="none" opacity=".9"/>'
        : level === 'mid'
          ? '<path d="M7.6 13c.7-1.7 2.3-2.7 4.4-2.7s3.7 1 4.4 2.7Z" fill="currentColor" stroke="none" opacity=".8"/>'
          : '<path d="M8.2 11.4h7.6" stroke-dasharray="2 2.6" opacity=".65"/>';
      const steam = level === 'good'
        ? '<path d="M9.6 6.4c-.7-.7-.7-1.4 0-2.1M14 6.4c-.7-.7-.7-1.4 0-2.1" opacity=".85"/>'
        : '';
      return head + '<path d="M4.4 13h15.2a7.6 7.6 0 0 1-15.2 0Z"/>' + food + steam + '<path d="M9.4 20.6h5.2"/>' + '</svg>';
    }
    if (kind === 'mood') {
      const mouth = level === 'good'
        ? '<path d="M8.3 14c.9 1.5 2.2 2.2 3.7 2.2s2.8-.7 3.7-2.2"/>'
        : level === 'mid'
          ? '<path d="M8.6 14.8h6.8"/>'
          : '<path d="M8.3 16.2c.9-1.5 2.2-2.2 3.7-2.2s2.8.7 3.7 2.2"/>';
      return head + '<circle cx="12" cy="12" r="8.6"/>'
        + '<circle cx="9.2" cy="10" r="1.05" fill="currentColor" stroke="none"/><circle cx="14.8" cy="10" r="1.05" fill="currentColor" stroke="none"/>'
        + mouth + '</svg>';
    }
    const extra = level === 'good'
      ? '<path d="M17.6 5.2l.5 1.2 1.2.5-1.2.5-.5 1.2-.5-1.2-1.2-.5 1.2-.5Z" fill="currentColor" stroke="none"/>'
        + '<path d="M9.4 12.2a2.6 2.6 0 0 0 2 2.5" opacity=".8"/>'
      : level === 'mid'
        ? '<circle cx="18.4" cy="8.2" r="1.5"/><circle cx="20" cy="11.4" r=".9"/>'
        : '<circle cx="14.6" cy="17.2" r="1" fill="#7c8590" stroke="none" opacity=".8"/>'
          + '<circle cx="10.6" cy="18.3" r=".8" fill="#7c8590" stroke="none" opacity=".8"/>'
          + '<path d="M9.6 11.6a2.4 2.4 0 0 0 1.6 2" opacity=".6"/>';
    return head + '<path d="M12 3.4c3.2 4 5.5 6.9 5.5 9.4a5.5 5.5 0 0 1-11 0c0-2.5 2.3-5.4 5.5-9.4Z"/>' + extra + '</svg>';
  }
  // 宠物立绘旁的三状态列
  function petStatusHTML(pet) {
    const items = PET_STATS.map((s) => {
      const v = Math.max(0, Math.min(100, Number(pet[s.key]) || 0));
      const lv = petStatLevel(v);
      return `<div class="pst-item pst-${s.key} ${lv}" title="${s.label} ${v} · ${PET_STAT_LEVEL[lv]}">
        <span class="pst-ico">${statIcon(s.key, lv)}<i class="pst-val">${v}</i></span>
        <span class="pst-txt">${s.label}</span>
      </div>`;
    }).join('');
    return `<div class="pet-stat-strip" aria-label="宠物状态">${items}</div>`;
  }

  // 展示形象按钮（场景左上角，和「换装」「配色」并排）：只解锁 1 个形态时不出现；
  // 解锁多形态后按钮文案 = 当前展示的形象（幼年/少年/成年），点开弹窗自选
  function stageBtnHTML(pet) {
    const actual = pet.stage ? Number(pet.stage.stage) || 1 : 1;
    if (actual < 2) return '';
    const cn = window.Zodiac ? window.Zodiac.stageLabel(petDisplayStage(pet)) : '';
    return `<span>✨</span>${cn}`;
  }

  // 展示形象弹窗：三个形态大图卡，已解锁可点、未解锁锁定，点已解锁的立即切换
  function openStageModal(pet, box) {
    const actual = pet.stage ? Number(pet.stage.stage) || 1 : 1;
    if (actual < 2) return;
    const species = (pet.template && pet.template.species) || 'rat';
    const show = petDisplayStage(pet);
    const body = `<div class="stg-grid">${[1, 2, 3].map((s) => {
      const locked = s > actual;
      const on = !locked && s === show;
      const cn = window.Zodiac ? window.Zodiac.stageLabel(s) : '';
      const sub = locked ? (s === 2 ? 'Lv.5 解锁' : 'Lv.10 解锁') : (on ? '展示中' : (s === actual ? '当前形态' : '点我展示'));
      return `<button type="button" class="stg-opt${on ? ' on' : ''}${locked ? ' locked' : ''}" data-stage-opt="${s}"
          ${locked ? 'disabled' : ''} aria-pressed="${on}">
          <span class="stg-img"><img src="${petArt(species, s)}@256.png" alt="" draggable="false" /></span>
          <b>${cn}${locked ? ' 🔒' : ''}</b>
          <i>${sub}</i>
        </button>`;
    }).join('')}</div>
    <div class="hint" style="text-align:center;margin-top:10px">升级解锁的形象可以换着展示，不影响等级、状态和套装</div>`;
    modal({ title: '✨ 展示形象', body, actions: [{ label: '关闭', cls: 'btn-ghost' }] });
    $all('[data-stage-opt]').forEach(b => {
      b.onclick = async () => {
        if (b.disabled || b.classList.contains('on')) return;
        const s = Number(b.dataset.stageOpt);
        if (!(s >= 1) || s > actual) return;
        const payload = s >= actual ? null : s;   // 选当前形态 = 跟随等级自动展示
        try {
          const d = await api('/pets/' + pet.id + '/display-stage', 'PATCH', { stage: payload });
          pet.display_stage = (d && d.display_stage) ? d.display_stage : (payload || actual);
          closeModal();
          SFX.play('select');
          const cn = window.Zodiac ? window.Zodiac.stageLabel(pet.display_stage) : '';
          toast(payload ? `已换成「${cn}」形象展示` : `展示形象跟随等级（${cn}）`);
          await refreshPetAfterInteract(box, pet);
          const sb = document.getElementById('btn_stage');
          if (sb) sb.innerHTML = stageBtnHTML(pet);
        } catch (e) { showError(e.message); }
      };
    });
  }

  // 宠物卡里的事件绑定（首次渲染 & 互动后刷新共用）
  function bindPetCard(box, pet) {
    const card = box.querySelector('.pet-card');
    if (!card) return;
    const rn = card.querySelector('#btn_rename');
    if (rn) rn.onclick = () => openRenameModal(pet, box);
  }

  // 宠物信息卡（等级 / 经验 / 三维），整页渲染与互动后局部刷新共用
  function petCardHTML(pet) {
    const stage = pet.stage ? pet.stage.stage : 1;
    const stageName = window.Zodiac ? window.Zodiac.stageLabel(stage) : '';
    const maxLv = Number(pet.level) >= 10;
    const nextHint = maxLv ? '已满级 · 不再消耗状态，也不用再培养' : (stage < 2 ? 'Lv.5 进化' : stage < 3 ? 'Lv.10 终极进化' : '已是最强形态');
    return `
      <div class="row-between" style="align-items:flex-start">
        <div>
          <div class="pet-name">${esc(pet.pet_name)}<button type="button" class="name-edit" id="btn_rename" title="给宠物改名" aria-label="给宠物改名">✏️</button></div>
          <div class="pet-tags">
            <span class="pet-level">Lv.${pet.level}</span>
            <span class="stage-badge stage-${stage}">${stageName}</span>
          </div>
        </div>
        <div class="pet-exp-num">${expText(pet)}</div>
      </div>
      <div class="exp-bar"><span style="width:${expPct(pet)}%"></span></div>
      <div class="hint" style="text-align:right;margin-top:2px">${nextHint}</div>
      <div class="stat-line"><span>🍚 饱食</span><div class="bar satiety"><span style="width:${pet.satiety}%"></span></div><span>${pet.satiety}</span></div>
      <div class="stat-line"><span>💗 心情</span><div class="bar mood"><span style="width:${pet.mood}%"></span></div><span>${pet.mood}</span></div>
      <div class="stat-line"><span>🫧 清洁</span><div class="bar clean"><span style="width:${pet.clean}%"></span></div><span>${pet.clean}</span></div>`;
  }

  // 配色弹窗：展示全部色块，点选切换 / 解锁
  function openColorModal(pet, box) {
    if (suitKeyOf(pet.equipment)) { popup('穿套装时染色失效，先脱下套装'); return; }
    const cur = pet.color_key || 'original';
    const unlocked = pet.unlocked_colors || [];
    modal({
      title: '🎨 配色',
      body: `<div class="color-dots modal">${PET_COLORS.map(c => {
        const on = cur === c.key;
        const isUnlocked = c.key === 'original' || unlocked.includes(c.key);
        return `<button type="button" class="color-dot ${on ? 'on' : ''}${isUnlocked ? '' : ' locked'}"
                  data-color="${c.key}" data-unlocked="${isUnlocked ? 1 : 0}"
                  title="${esc(c.name)}${isUnlocked ? '' : ' · 需 1 个染色剂'}">
            <span class="cd-chip" style="background:${c.chip}">${isUnlocked ? '' : '🔒'}</span>
            <span class="cd-name">${esc(c.name)}</span>
          </button>`;
      }).join('')}</div>`,
      actions: [{ label: '关闭', cls: 'btn-ghost' }],
    });
    $all('#modal-body [data-color]').forEach(el => el.onclick = async () => {
      const key = el.dataset.color;
      if ((pet.color_key || 'original') === key) { closeModal(); return; }
      const c = petColorOf(key);
      if (el.dataset.unlocked !== '1') {
        const yes = await confirmDialog('用染色剂解锁', `「${c.name}」还没解锁，消耗 1 个染色剂解锁吗？解锁后可随时切换。`);
        if (!yes) return;
      }
      try {
        const d = await api('/pets/' + pet.id + '/color', 'POST', { colorKey: key });
        closeModal();
        toast(d && d.consumed ? `已解锁「${c.name}」` : `已换成「${c.name}」`);
        childPet(box);
      } catch (e) { showError(e.message); }
    });
  }

  // 动作分镜 + 粒子反馈
  function playPetAnim(action, d) {
    const stage = $('#pet-stage'); if (!stage) return;
    // 清掉上一次残留的动画类，避免连点叠加
    stage.classList.remove('anim-pat', 'anim-feed', 'anim-clean', 'anim-play', 'anim-on');
    stage.classList.add('anim-' + action, 'anim-on');
    clearTimeout(stage._animT);
    stage._animT = setTimeout(() => stage.classList.remove('anim-' + action, 'anim-on'), 1700);
    const fx = $('#fx-layer'); if (!fx) return;
    // 扩散光环（增强特效层次）
    const ring = document.createElement('span');
    ring.className = 'fx-ring fx-ring-' + action;
    fx.appendChild(ring);
    setTimeout(() => ring.remove(), 1300);
    const emo = { pat: '💗', feed: '🍖', clean: '🫧', play: '🎾' }[action] || '✨';
    const n = action === 'clean' ? 14 : 11;
    for (let i = 0; i < n; i++) {
      const p = document.createElement('span');
      p.className = 'fx-particle fx-' + action;
      p.textContent = emo;
      p.style.left = (28 + Math.random() * 44) + '%';
      p.style.animationDelay = (Math.random() * 0.4) + 's';
      p.style.fontSize = (16 + Math.random() * 14) + 'px';
      fx.appendChild(p);
      setTimeout(() => p.remove(), 2000);
    }
    if (d && d.expDelta > 0) {
      const t = document.createElement('div');
      t.className = 'exp-float';
      t.textContent = '+' + d.expDelta + ' EXP';
      fx.appendChild(t);
      setTimeout(() => t.remove(), 1800);
    }
    // 抚摸加的 3 点心情：单独飘一行，心情已满时不飘
    if (d && d.effect && Number(d.effect.mood) > 0) {
      const m = document.createElement('div');
      m.className = 'exp-float mood-float';
      m.textContent = '+' + Number(d.effect.mood) + ' 心情';
      fx.appendChild(m);
      setTimeout(() => m.remove(), 1900);
    }
  }

  function showEvolution(stage) {
    const stageName = window.Zodiac ? window.Zodiac.stageLabel(stage) : '新形态';
    SFX.play('levelup');
    const ov = document.createElement('div');
    ov.className = 'evo-overlay';
    ov.innerHTML = `<div class="evo-card"><div class="evo-title">进化啦！</div><div class="evo-sub">${stageName}形态解锁 ✨</div></div>`;
    document.body.appendChild(ov);
    for (let i = 0; i < 18; i++) {
      const s = document.createElement('span');
      s.className = 'evo-star'; s.textContent = ['✨', '⭐', '💫'][i % 3];
      s.style.left = (8 + Math.random() * 84) + 'vw';
      s.style.animationDelay = (Math.random() * 0.8) + 's';
      ov.appendChild(s);
    }
    setTimeout(() => ov.remove(), 2400);
  }

  // 宠物升级演出：全屏动画弹窗（立绘弹入 + 光环扩散 + 星屑飞散 + 彩带落下 + 等级数字弹出）
  // 满级换金色主题、进化换紫粉主题；跨多级额外标「连升 N 级」
  function openPetLevelUp(pet, d, beforeStage, afterStage) {
    const name = pet.pet_name || '宠物';
    const sp = (pet.template && pet.template.species) || 'rat';
    const from = Number(d.fromLevel) || 1;
    const to = Number(d.toLevel) || from;
    const stage = afterStage || (pet.stage ? pet.stage.stage : 1);
    const isMax = to >= 10;
    const evoUp = stage > (Number(beforeStage) || 1);
    const jumped = to - from > 1;

    // 同一时刻只留一个演出层，避免连点/连续互动叠出多层
    document.querySelectorAll('.lvup-ov').forEach(el => el.remove());
    SFX.play(isMax ? 'achieve' : 'levelup');   // 满级用更华丽的琶音

    const ov = document.createElement('div');
    ov.className = 'lvup-ov' + (isMax ? ' is-max' : '') + (evoUp ? ' is-evo' : '');
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', '宠物升级');

    // 彩带：位置/延迟/时长/颜色都随机，尾段才落地，视觉上是一阵"撒纸花"
    const CONF = ['#ffd166', '#ff8fab', '#8ecae6', '#b5e48c', '#f9c74f', '#c8b6ff'];
    let confetti = '';
    for (let i = 0; i < 22; i++) {
      const x = Math.round(Math.random() * 98);
      const delay = (0.15 + Math.random() * 0.9).toFixed(2);
      const dur = (1.2 + Math.random() * 0.9).toFixed(2);
      const rot = Math.round(Math.random() * 360);
      confetti += `<i class="lvup-conf" style="--x:${x}%;--d:${delay}s;--t:${dur}s;--c:${CONF[i % 6]};--r:${rot}deg"></i>`;
    }
    // 星屑：从立绘中心向四周飞散
    let dots = '';
    for (let i = 0; i < 10; i++) {
      dots += `<i class="lvup-dot" style="--a:${i * 36}deg;--d:${(0.3 + (i % 5) * 0.05).toFixed(2)}s"></i>`;
    }

    const tags = [];
    if (evoUp) tags.push(`<span class="lvup-tag evo">✨ 进化 · ${window.Zodiac ? window.Zodiac.stageLabel(stage) : '新形态'}</span>`);
    if (jumped) tags.push(`<span class="lvup-tag up">🔥 连升 ${to - from} 级</span>`);
    if (isMax) tags.push(`<span class="lvup-tag max">🏆 满级 · 不再掉状态</span>`);

    ov.innerHTML = `
      <div class="lvup-card">
        <div class="lvup-rays"></div>
        <div class="lvup-top">LEVEL UP</div>
        <div class="lvup-art-wrap">
          <div class="lvup-burst">${dots}</div>
          <span class="lvup-ring" style="--d:.30s"></span>
          <span class="lvup-ring" style="--d:.62s"></span>
          <span class="lvup-ring" style="--d:.94s"></span>
          <div class="lvup-art">${petFigure(sp, stage, pet.equipment, pet.color_key)}</div>
        </div>
        <div class="lvup-name">${esc(name)}</div>
        <div class="lvup-levels">
          <span class="lvup-lv from">Lv.${from}</span>
          <span class="lvup-arrow">➜</span>
          <span class="lvup-lv to">Lv.${to}</span>
        </div>
        ${tags.length ? `<div class="lvup-tags">${tags.join('')}</div>` : ''}
        <button type="button" class="btn btn-primary lvup-ok">太棒了</button>
      </div>${confetti}`;

    document.body.appendChild(ov);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      ov.classList.add('out');
      setTimeout(() => ov.remove(), 240);
    };
    const onKey = (e) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') close(); };
    ov.querySelector('.lvup-ok').onclick = close;
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
    document.addEventListener('keydown', onKey);
    // 焦点落到按钮：键盘/遥控设备也能直接确认（不抢页面滚动）
    try { ov.querySelector('.lvup-ok').focus({ preventScroll: true }); } catch (e) {}
    // 兜底：12 秒后自动收起，避免家长不在时挡住界面
    setTimeout(close, 12000);
  }

  async function handleInteract(box, pet, action, itemId) {
    const beforeStage = pet.stage ? pet.stage.stage : 1;
    try {
      const d = await api('/pets/' + pet.id + '/interact', 'POST', itemId ? { action, itemId } : { action });
      playPetAnim(action, d);
      // 互动时宠物说一句；顺便实现今日心愿
      const actLine = { pat: '💗 好舒服呀～', feed: '🍚 啊呜啊呜，真好吃！', clean: '🫧 香喷喷的～', play: '🎾 耶！再来一次！' }[action] || '✨';
      sayPet(box, d.wishFulfilled ? `💝 心愿实现啦！积分 +${d.wishReward || 0}` : actLine, { ms: 3400 });
      if (d.wishFulfilled) {
        const wb = box.querySelector('#btn_wish');
        if (wb) {
          wb.classList.remove('hot');
          wb.classList.add('done');
          wb.innerHTML = '<span class="fc-ic">💝</span>心愿已实现';
        }
        if (d.wishReward > 0) setTimeout(() => toast(`💝 心愿达成！积分 +${d.wishReward}`), 220);
      }
      const pets = await api('/pets/mine');
      // 满级会自动结束培养，此后列表里可能没有 is_active 的宠物，按 id 找回同一只，别跳到别的宠物
      const np = pets.find(p => p.id === pet.id) || pets[0];
      if (!np) return;
      const afterStage = np.stage ? np.stage.stage : 1;
      // 局部刷新：只更新数值/背包/形象，不重建整个场景 → 消除互动后的闪屏
      await refreshPetAfterInteract(box, np);
      setTimeout(checkNewBadges, 900);
      // 升级弹窗里已经带「进化」标记，进化时不再单独弹一次小卡片，避免两层演出叠在一起
      if (d.leveledUp) openPetLevelUp(np, d, beforeStage, afterStage);
      else if (afterStage > beforeStage) showEvolution(afterStage);
      if (d.autoRest) toast('🎉 养到满级啦！已自动结束培养，换一只继续吧');
    } catch (e) { showError(e.message); }
  }

  // 互动后只更新变化的部分，避免整页重渲染造成的闪屏
  async function refreshPetAfterInteract(box, pet) {
    const card = box.querySelector('.pet-card');
    if (card) {
      card.innerHTML = petCardHTML(pet);
      bindPetCard(box, pet);
    }
    // 立绘旁的三状态徽标同步刷新（等级/数值会随互动变化）
    const stBox = box.querySelector('.pet-stat-strip');
    if (stBox) stBox.outerHTML = petStatusHTML(pet);
    // 背包：喂食/清洁/玩耍会消耗道具，刷新数量
    try {
      const inv = await api('/items/inventory');
      drawInventory(inv, box, pet);
    } catch (e) {}
    // 进化/切换展示形象：替换立绘（保留 #pet-stage 元素，动画继续播放）
    const stageEl = box.querySelector('#pet-stage');
    const oldStage = stageEl ? Number(stageEl.dataset.stage) || 1 : 1;
    const newStage = petDisplayStage(pet);
    if (newStage !== oldStage) {
      const canvas = box.querySelector('.pet-canvas');
      const species = (pet.template && pet.template.species) || 'rat';
      if (canvas) canvas.innerHTML = petFigure(species, newStage, pet.equipment, pet.color_key);
      if (stageEl) stageEl.dataset.stage = newStage;
    }
  }

  async function childInteract(box, pet, action) {
    if (action === 'pat') { await handleInteract(box, pet, action); return; }
    const cat = action === 'feed' ? 'food' : action === 'clean' ? 'clean' : 'toy';
    let inv;
    try { inv = await api('/items/inventory'); } catch (e) { showError(e.message); return; }
    const catText = cat === 'food' ? '食品' : cat === 'clean' ? '清洁用品' : '玩具';
    const usable = inv.filter(i => i.category === cat);
    if (!usable.length) {
      modal({
        title: '没有可用的' + catText,
        body: '<div class="modal-body">背包里还没有' + catText + '，去商城挑一个吧。</div>',
        actions: [
          { label: '关闭', cls: 'btn-ghost' },
          { label: '去购买', cls: 'btn-primary', onClick: () => navTo('#/c/shop') },
        ],
      });
      return;
    }
    modal({
      title: action === 'feed' ? '选择食品' : action === 'clean' ? '选择清洁用品' : '选择玩具',
      body: usable.map(i => `<div class="item-row"><span class="ir-name">${itemIcon(i, 'sm')}<span><b class="ir-title">${esc(i.name)}</b> <span class="tag">×${i.qty}</span>${effExp(i) ? ' <span class="tag tag-ok">+' + effExp(i) + 'EXP</span>' : ''}<span class="ir-desc">${esc(i.description || '')}</span></span></span><button class="btn btn-primary btn-sm" data-use="${i.item_id}">使用</button></div>`).join(''),
      actions: [{ label: '关闭', cls: 'btn-ghost' }],
    });
    $all('[data-use]').forEach(b => b.onclick = () => { closeModal(); handleInteract(box, pet, action, Number(b.dataset.use)); });
  }

  // ---------------- 孩子：申请加分 ----------------
  async function childApply(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const rules = await api('/rules');
      const applyRules = rules.filter(r => r.direction === 'add' && r.allow_apply);
      // 卡片反显：可申请 / 审批中 / 已加满（与家长记分页同一套卡片风格）
      const cards = applyRules.map(r => {
        const used = Number(r.todayUsed) || 0;
        const limit = Number(r.daily_limit) || 0;
        const cycleWord = r.limit_cycle === 'week' ? '本周' : '今日';
        const pending = !!r.pendingApply;
        const full = limit > 0 && used >= limit;
        const btn = pending
          ? '<button class="btn btn-sm" disabled title="已提交，等待家长审批">审批中</button>'
          : full
            ? `<button class="btn btn-sm" disabled title="${cycleWord}已达上限">已加满</button>`
            : `<button class="btn btn-primary btn-sm" data-apply="${r.id}">申请</button>`;
        const stateText = pending
          ? '已申请'
          : full
            ? '已达上限'
            : (limit ? `${cycleWord} ${used} / ${limit}` : `${cycleWord} ${used} · 不限`);
        return `<div class="score-card ${pending ? 'pending' : full ? 'full' : ''}">
          <div class="sc-top"><span class="sc-cat">${catText(r.category)}</span><span class="sc-val ok">+${r.score}</span></div>
          <div class="sc-name" title="${esc(r.name)}">${esc(r.name)}</div>
          <div class="sc-bottom">
            <span class="sc-meta">${stateText}</span>
            ${btn}
          </div>
        </div>`;
      }).join('');
      box.innerHTML = `
        <div class="h2">申请加分</div>
        <div class="apply-hint">做到了就来申请，家长审批后积分到账</div>
        ${applyRules.length ? `<div class="score-grid">${cards}</div>` : '<div class="card"><div class="empty">家长未开启可申请的规则</div></div>'}`;
      $all('[data-apply]').forEach(b => b.onclick = async () => {
        const r = applyRules.find(x => String(x.id) === String(b.dataset.apply));
        const ok = await confirmDialog('确认申请', `申请「${r ? r.name : ''}」加 ${r ? r.score : ''} 分？提交后需家长审批。`);
        if (!ok) return;
        try {
          await api('/applies', 'POST', { ruleId: Number(b.dataset.apply), idempotencyKey: idem() });
          toast('已提交，等待家长审批');
        } catch (e) { showError(e.message); }
        // 重新拉一次状态，让刚申请的项立即变成「审批中」
        await childApply(box);
      });
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }

  // ---------------- 孩子：积分记录（账本，仅本人流水） ----------------
  async function childLedger(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const d = await api('/points/transactions?page=1');
      const list = (d && d.list) || [];
      const sum = d && d.sumDelta != null && !isNaN(Number(d.sumDelta)) ? Number(d.sumDelta) : null;
      box.innerHTML = `
        <div class="h2">积分记录</div>
        <div class="card">
          <div class="row-between"><b>我的流水</b><span class="hint">${list.length ? list.length + ' 条' + (sum === null ? '' : ' · 合计 ' + (sum >= 0 ? '+' : '') + sum) : ''}</span></div>
          ${list.length ? list.map(t => `
            <div class="item-row">
              <div>
                <div class="ttl">${esc(t.remark || '积分变动')} ${t.delta > 0 ? '<span class="tag tag-ok">+' + t.delta + '</span>' : '<span class="tag tag-danger">' + t.delta + '</span>'}</div>
                <div class="meta">${fmtTime(t.occurred_at || t.created_at)}</div>
              </div>
              <span class="tag">余 ${t.balance_after}</span>
            </div>`).join('') : '<div class="empty">还没有积分记录，完成第一个任务就会出现在这里</div>'}
        </div>`;
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }

  // ---------------- 孩子：商城 ----------------
  // 心愿单：商城卡片右上角 ☆，加入后显示「还差 X 分」进度条；买到/领养后服务端自动移除
  let shopWishSet = new Set();
  function wishKey(kind, id) { return kind + ':' + id; }
  function wishHintHTML(price, balance) {
    const pct = price > 0 ? Math.min(100, Math.round(balance / price * 100)) : 100;
    return `<span class="wish-bar"><i style="width:${pct}%"></i></span>${balance >= price ? '积分够啦，可以带回家啦！' : '还差 ' + (price - balance) + ' 分'}`;
  }
  function currentShopBalance() {
    const b = document.getElementById('shop_balance');
    return b ? Number(b.dataset.balance) || 0 : 0;
  }
  function applyWishUI(kind, id, wished, balance) {
    const key = wishKey(kind, id);
    if (wished) shopWishSet.add(key); else shopWishSet.delete(key);
    $all(`.wish-btn[data-wish-kind="${kind}"][data-wish-id="${id}"]`).forEach(b => {
      b.classList.toggle('on', wished);
      b.textContent = wished ? '★' : '☆';
      b.title = wished ? '移除心愿单' : '加入心愿单';
      b.setAttribute('aria-label', wished ? '移除心愿单' : '加入心愿单');
    });
    $all(`[data-wish-hint="${key}"]`).forEach(h => {
      const price = Number(h.dataset.wishPrice) || 0;
      const bal = balance == null ? currentShopBalance() : balance;
      if (!wished) { h.style.display = 'none'; h.innerHTML = ''; return; }
      h.style.display = '';
      h.innerHTML = wishHintHTML(price, bal);
    });
  }
  async function toggleWish(kind, id, btn) {
    if (!btn || btn.classList.contains('busy')) return;
    const key = wishKey(kind, id);
    const wished = shopWishSet.has(key);
    btn.classList.add('busy');
    try {
      if (wished) {
        await api('/fun/wishlist/' + kind + '/' + id, 'DELETE');
        applyWishUI(kind, id, false);
        SFX.play('select');
        toast('已从心愿单移除');
      } else {
        await api('/fun/wishlist', 'POST', { kind, refId: id });
        applyWishUI(kind, id, true);
        SFX.play('select');
        toast('已加入心愿单，攒够积分就能带回家啦');
      }
    } catch (e) { showError(e.message); }
    finally { btn.classList.remove('busy'); }
  }
  function bindWishButtons(root) {
    $all('.wish-btn', root || document).forEach(b => {
      b.onclick = (e) => {
        e.stopPropagation();
        toggleWish(b.dataset.wishKind, Number(b.dataset.wishId), b);
      };
    });
  }

  async function childShop(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    try {
      const [items, pets, summary, rewards, wish] = await Promise.all([
        api('/items'), api('/pets/mine'), api('/points/summary'), api('/rewards'),
        api('/fun/wishlist').catch(() => ({ list: [] })),
      ]);
      shopWishSet = new Set(((wish && wish.list) || []).map(w => wishKey(w.kind, w.refId)));
      box.innerHTML = `
        <div class="shop-top">
          <div class="h2" style="margin:0">商城</div>
          <span class="shop-bal tag tag-accent" id="shop_balance" data-balance="${summary.balance}">${money(summary.balance)} 分</span>
        </div>
        <div class="shop-tabs" id="shop_tabs">
          <div class="shop-tab on" data-shop="items"><span class="st-ic">🛍️</span>道具商店</div>
          <div class="shop-tab" data-shop="pets"><span class="st-ic">🐾</span>宠物领养</div>
          <div class="shop-tab" data-shop="rewards"><span class="st-ic">🎁</span>奖励兑换</div>
        </div>
        <section class="shop-sec" data-shop-panel="items">
          <div class="shop-sec-h"><span class="ssh-ic">🛍️</span><div><div class="ssh-t">道具商店</div><div class="ssh-s">食品 / 清洁用品 / 玩具 / 装扮 / 外观</div></div></div>
          <div id="item_list"></div>
        </section>
        <section class="shop-sec" data-shop-panel="pets" style="display:none">
          <div class="shop-sec-h"><span class="ssh-ic">🐾</span><div><div class="ssh-t">宠物领养</div><div class="ssh-s">消耗积分领养新宠物，点图片看介绍</div></div></div>
          <div id="tpl_list"></div>
        </section>
        <section class="shop-sec" data-shop-panel="rewards" style="display:none">
          <div class="shop-sec-h"><span class="ssh-ic">🎁</span><div><div class="ssh-t">奖励兑换</div><div class="ssh-s">用积分换家长准备的礼物</div></div></div>
          <div id="rw_list"></div>
        </section>`;
      // 顶层页签：只在当前面板渲染内容，避免三块堆一页太长
      $all('#shop_tabs .shop-tab').forEach(t => t.onclick = () => {
        $all('#shop_tabs .shop-tab').forEach(x => x.classList.remove('on'));
        t.classList.add('on');
        $all('[data-shop-panel]').forEach(p => { p.style.display = p.dataset.shopPanel === t.dataset.shop ? '' : 'none'; });
        try { box.scrollTo(0, 0); } catch (e) {}
      });
      drawRewardsChild(rewards, summary.balance);
      drawTemplates(pets, summary.balance);
      drawShopItems(items, summary.balance);
    } catch (e) { box.innerHTML = '<div class="empty">' + esc(e.message) + '</div>'; }
  }
  // 孩子端奖励兑换：提交即扣分，免审批额度内自动通过
  function drawRewardsChild(rewards, balance) {
    const el = $('#rw_list'); if (!el) return;
    const list = (rewards || []).filter(r => r.enabled);
    el.innerHTML = list.length ? '<div class="rw-grid">' + list.map(r => `
      <div class="rw-card">
        <div class="rw-emoji">🎁</div>
        <div class="rw-name">${esc(r.name)}</div>
        <div class="rw-cost"><span class="tag tag-accent">${r.cost} 分</span>${r.stock === 0 ? ' <span class="tag">已兑完</span>' : ''}</div>
        <button class="btn btn-primary btn-sm" data-redeem="${r.id}" data-cost="${r.cost}" ${balance < r.cost || r.stock === 0 ? 'disabled' : ''}>兑换</button>
      </div>`).join('') + '</div>' : '<div class="rw-empty">家长还没发布奖励，去提醒一下吧</div>';
    $all('[data-redeem]').forEach(b => b.onclick = async () => {
      try {
        const d = await api('/redemptions', 'POST', { rewardId: Number(b.dataset.redeem), idempotencyKey: idem() });
        toast(d.status === 'completed' ? '兑换成功，坐等发放！' : d.status === 'approved' ? '兑换成功，等待家长发放' : '已提交，等待家长审批');
        // 局部更新：余额 + 可兑换/可购买状态，不整页重渲染
        const balEl = $('#shop_balance');
        if (balEl) { balEl.textContent = money(d.balance) + ' 分'; balEl.dataset.balance = d.balance; }
        b.disabled = true;
        $all('[data-redeem]').forEach(x => { if (d.balance < Number(x.dataset.cost)) x.disabled = true; });
        $all('#item_list [data-buy]').forEach(x => { x.disabled = d.balance < Number(x.dataset.price); });
      } catch (e) { showError(e.message); }
    });
  }
  // 品级（与卡片描边 rar-* 对应）
  const RARITY = {
    common: { text: '普通', cls: 'tag-rar-common' },
    rare:   { text: '稀有', cls: 'tag-rar-rare' },
    legend: { text: '传说', cls: 'tag-rar-legend' },
  };
  const rarityOf = (r) => RARITY[r] || RARITY.common;
  // 道具品级（common/rare/epic）与宠物同一套配色：蓝 → 紫 → 金
  const ITEM_RARITY = {
    common: { text: '普通', cls: 'tag-rar-common' },
    rare:   { text: '稀有', cls: 'tag-rar-rare' },
    epic:   { text: '史诗', cls: 'tag-rar-epic' },
  };
  // 领养确认（列表「领养」按钮与详情弹窗共用）
  function openAdoptConfirm(tplId, nm, price) {
    const balBox = document.getElementById('shop_balance');
    const bal = balBox ? Number(balBox.dataset.balance) || 0 : 0;
    if (bal < price) { formError('余额不足，攒够 ' + (price - bal) + ' 分再来吧'); return; }
    modal({
      title: '领养确认',
      body: `<div class="modal-body">确定${price > 0 ? `花 <b>${price} 分</b>` : '免费'}领养「${esc(nm)}」吗？<br>当前余额 ${money(bal)} 分${price > 0 ? `，领养后剩余 ${money(bal - price)} 分` : ''}。</div>`,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        { label: '确认领养', cls: 'btn-primary', close: false, onClick: () => doAdopt(tplId) },
      ],
    });
  }
  function drawTemplates(pets, balance) {
    const owned = new Set(pets.map(p => p.pet_template_id));
    const el = $('#tpl_list'); if (!el) return;
    api('/pets/templates').then(tpls => {
      el.innerHTML = '<div class="tpl-grid">' + tpls.map(t => {
        const rar = rarityOf(t.rarity);
        const thumb = `<img class="tpl-3d" src="${petArt(t.species, 1)}@256.png" data-species="${esc(t.species)}" data-stage="1" data-info="${t.id}" alt="" draggable="false" />`;
        const own = owned.has(t.id);
        const rareCls = 'rar-' + (t.rarity || 'common');
        const wished = shopWishSet.has(wishKey('pet', t.id));
        const priceTxt = t.price === 0 ? '免费' : t.price + ' 分';
        const wishBtn = own ? '' : `<button type="button" class="wish-btn ${wished ? 'on' : ''}" data-wish-kind="pet" data-wish-id="${t.id}" title="${wished ? '移除心愿单' : '加入心愿单'}" aria-label="${wished ? '移除心愿单' : '加入心愿单'}">${wished ? '★' : '☆'}</button>`;
        const wishHint = own ? '' : `<div class="wish-hint" data-wish-hint="pet:${t.id}" data-wish-price="${t.price}" style="${wished ? '' : 'display:none'}">${wished ? wishHintHTML(t.price, balance) : ''}</div>`;
        return `<div class="tpl-card ${rareCls} ${own ? 'owned' : ''}">
          ${wishBtn}
          <div class="tpl-thumb">${thumb}</div>
          <div class="tpl-name">${esc(t.name)}</div>
          <div class="tpl-rar"><span class="tag ${rar.cls}">${rar.text}</span></div>
          <div class="tpl-price">${priceTxt}</div>
          ${own ? '<div class="tpl-own">已拥有</div>' : `<button class="btn btn-primary btn-sm" data-adopt="${t.id}" data-price="${t.price}" data-name="${esc(t.name)}" ${balance < t.price ? 'disabled' : ''}>领养</button>`}
          ${wishHint}
        </div>`;
      }).join('') + '</div>';
      bindWishButtons(el);
      // 列表「领养」按钮：先确认再扣分
      $all('[data-adopt]').forEach(b => b.onclick = () => {
        openAdoptConfirm(Number(b.dataset.adopt), b.dataset.name || '宠物', Number(b.dataset.price || 0));
      });
      // 点宠物图片 → 详情（含三阶段外观预览）；未拥有的可直接领养
      $all('#tpl_list [data-info]').forEach(img => img.onclick = () => {
        const t = tpls.find(x => x.id === Number(img.dataset.info));
        if (!t) return;
        const rar = rarityOf(t.rarity);
        const own = owned.has(t.id);
        const priceText = t.price === 0 ? '免费' : t.price + ' 分';
        const canAfford = balance >= t.price;
        // 三阶段预览：接口给了等级区间就用真实值，否则退回通用文案
        const stg = (t.stages && t.stages.length ? t.stages : [
          { stage: 1, levelMin: 1, levelMax: 4 },
          { stage: 2, levelMin: 5, levelMax: 9 },
          { stage: 3, levelMin: 10, levelMax: 10 },
        ]);
        const STAGE_CN = { 1: '幼年', 2: '少年', 3: '成年' };
        const levelText = (s) => (Number(s.levelMin) === Number(s.levelMax) ? `Lv.${s.levelMin}` : `Lv.${s.levelMin}-${s.levelMax}`);
        const stageHtml = `
            <div class="tpl-stage">
              <div class="tpl-stage-main">
                <img class="tpl-stage-img" src="${petArt(t.species, 1)}.png" alt="${esc(t.name)} 幼年" draggable="false" />
              </div>
              <div class="tpl-stage-tabs">
                ${stg.map((s, i) => `
                  <button type="button" class="tpl-stage-tab${i === 0 ? ' on' : ''}" data-stage="${s.stage}" data-species="${esc(t.species)}" data-name="${esc(t.name)}">
                    <img src="${petArt(t.species, s.stage)}@256.png" alt="" draggable="false" />
                    <b>${STAGE_CN[s.stage] || ('阶段' + s.stage)}</b>
                    <span>${levelText(s)}</span>
                  </button>`).join('')}
              </div>
            </div>`;
        modal({
          title: esc(t.name),
          body: `
            <div class="tpl-detail">
              ${stageHtml}
              <div class="tpl-detail-desc">${esc(t.description || '这只小可爱还没有介绍～')}</div>
              <div class="tpl-detail-meta">
                <span class="tag ${rar.cls}">${rar.text}</span>
                <span class="tag tag-accent">${priceText}</span>
                ${own ? '<span class="tag tag-ok">已拥有</span>' : ''}
              </div>
            </div>`,
          actions: own
            ? [{ label: '关闭', cls: 'btn-ghost' }]
            : [
                { label: '关闭', cls: 'btn-ghost' },
                {
                  label: canAfford ? '领养 · ' + priceText : '余额不足',
                  cls: 'btn-primary',
                  // close:false —— 要接着打开领养确认窗，不能让本弹窗的关闭动作把新弹窗一起关掉
                  close: false,
                  onClick: () => { if (canAfford) openAdoptConfirm(t.id, t.name, t.price); else formError('余额不足，攒够 ' + (t.price - balance) + ' 分再来吧'); },
                },
              ],
        });
        // 切换阶段：只换大图，不重建弹窗
        const bigImg = document.querySelector('.tpl-stage-img');
        $all('.tpl-stage-tab').forEach(tab => {
          tab.onclick = () => {
            $all('.tpl-stage-tab').forEach(x => x.classList.remove('on'));
            tab.classList.add('on');
            const s = Number(tab.dataset.stage);
            if (bigImg) {
              bigImg.src = petArt(tab.dataset.species, s) + '.png';
              bigImg.alt = (tab.dataset.name || '') + ' ' + (STAGE_CN[s] || '');
            }
          };
        });
      });
    }).catch(() => {});
  }
  function drawShopItems(items, balance) {
    const el = $('#item_list'); if (!el) return;
    const catName = { food: '🍚 食品', clean: '🫧 清洁用品', toy: '🧸 玩具', wear: '👗 装扮', appearance: '✨ 外观' };
    const groups = {};
    items.forEach(i => { (groups[i.category] = groups[i.category] || []).push(i); });
    const cats = Object.keys(groups);
    if (!cats.length) { el.innerHTML = '<div class="empty">暂无可购买道具</div>'; return; }
    const liveBalance = () => { const b = $('#shop_balance'); return b ? Number(b.dataset.balance) || 0 : 0; };
    const cardHtml = (i) => {
      const wished = shopWishSet.has(wishKey('item', i.id));
      return `
      <div class="item-card rar-${i.rarity || 'common'}">
        <button type="button" class="wish-btn ${wished ? 'on' : ''}" data-wish-kind="item" data-wish-id="${i.id}" title="${wished ? '移除心愿单' : '加入心愿单'}" aria-label="${wished ? '移除心愿单' : '加入心愿单'}">${wished ? '★' : '☆'}</button>
        <div class="it-thumb" data-item-info="${i.id}">${itemIcon(i)}</div>
        <div class="it-name">${esc(i.name)}</div>
        <div class="it-desc">${esc(i.description || '')}</div>
        ${itemEffectAttrs(i)}
        <div class="it-foot">
          <span class="it-price">${i.price} 分</span>
          <button class="btn btn-primary btn-sm" data-buy="${i.id}" data-price="${i.price}" data-cat="${i.category}" data-name="${esc(i.name)}" ${liveBalance() < i.price ? 'disabled' : ''}>购买</button>
        </div>
        <div class="wish-hint" data-wish-hint="item:${i.id}" data-wish-price="${i.price}" style="${wished ? '' : 'display:none'}">${wished ? wishHintHTML(i.price, liveBalance()) : ''}</div>
      </div>`;
    };
    // 每个分类一个面板，全部渲染进 DOM（仅显隐切换）；用品面板内带批量购买提示
    const panelHtml = (c) => `
      <div class="shop-cat-panel" data-panel="${c}" ${c === cats[0] ? '' : 'style="display:none"'}>
        ${['clean', 'toy'].includes(c) ? '<div class="shop-cat-hint">清洁用品 / 玩具支持批量购买，可一次购买多件</div>' : ''}
        <div class="item-grid">${groups[c].map(cardHtml).join('')}</div>
      </div>`;
    el.innerHTML = `
      <div class="inv-tabs" id="shop_cat_tabs">
        ${cats.map(c => `<button type="button" class="inv-tab${c === cats[0] ? ' on' : ''}" data-cat="${c}">${catName[c] || c}<i class="inv-n">${groups[c].length}</i></button>`).join('')}
      </div>
      <div id="shop_cat_panels">${cats.map(panelHtml).join('')}</div>`;
    // 页签切换：仅切面板显隐，不重建 #item_list（保持不跳顶）
    $all('#shop_cat_tabs .inv-tab').forEach(t => t.onclick = () => {
      $all('#shop_cat_tabs .inv-tab').forEach(x => x.classList.remove('on'));
      t.classList.add('on');
      $all('#shop_cat_panels .shop-cat-panel').forEach(p => { p.style.display = p.dataset.panel === t.dataset.cat ? '' : 'none'; });
    });
    // 统一购买入口（卡片「购买」按钮与详情弹窗「去购买」共用）
    const startBuy = (it) => {
      const bal = liveBalance();
      if (bal < it.price) { formError('余额不足，攒够 ' + (it.price - bal) + ' 分再来吧'); return; }
      // 消耗品（食品 / 清洁用品 / 玩具）走批量购买弹窗，本身带数量与确认
      if (['food', 'clean', 'toy'].includes(it.category)) { openBuyModal({ id: it.id, name: it.name, price: it.price }, bal); return; }
      // 装扮 / 外观是单件，二次确认后直接买
      modal({
        title: '购买确认',
        body: `<div class="modal-body">确定花 <b>${it.price} 分</b>购买「${esc(it.name)}」吗？<br>当前余额 ${money(bal)} 分，购买后剩余 ${money(bal - it.price)} 分。</div>`,
        actions: [
          { label: '取消', cls: 'btn-ghost' },
          { label: '确认购买', cls: 'btn-primary', close: false, onClick: () => doBuy(it.id, 1) },
        ],
      });
    };
    $all('#item_list [data-buy]').forEach(b => b.onclick = () => {
      const it = items.find(x => x.id === Number(b.dataset.buy));
      if (it) startBuy(it);
    });
    // 点道具图片 → 详情；背包里没有该道具时给「去购买」
    $all('#item_list [data-item-info]').forEach(th => th.onclick = async () => {
      const it = items.find(x => x.id === Number(th.dataset.itemInfo));
      if (!it) return;
      let qty = 0;
      try {
        const iv = await api('/items/inventory');
        const hit = iv.find(x => x.item_id === it.id);
        qty = hit ? hit.qty : 0;
      } catch (e) {}
      const rar = ITEM_RARITY[it.rarity] || ITEM_RARITY.common;
      const key = String(it.avatar_key || '').trim();
      const img = key ? `<img class="tpl-detail-img" src="/assets/items/${key}.png" alt="${esc(it.name)}" draggable="false" onerror="this.remove()" />` : '';
      modal({
        title: esc(it.name),
        body: `
          <div class="tpl-detail">
            ${img}
            <div class="tpl-detail-desc">${esc(it.description || '')}</div>
            <div class="tpl-detail-meta">
              <span class="tag ${rar.cls}">${rar.text}</span>
              <span class="tag tag-accent">${it.price} 分</span>
              ${qty > 0 ? `<span class="tag tag-ok">已有 ×${qty}</span>` : ''}
            </div>
            ${itemEffectAttrs(it)}
          </div>`,
        actions: qty > 0
          ? [{ label: '关闭', cls: 'btn-ghost' }]
          : [
              { label: '关闭', cls: 'btn-ghost' },
              { label: '去购买 · ' + it.price + ' 分', cls: 'btn-primary', close: false, onClick: () => startBuy(it) },
            ],
      });
    });
    bindWishButtons(el);
  }
  // 购买成功后只做局部更新：余额、按钮禁用态、背包列表。
  // 绝不整页重渲染——innerHTML 替换会让页面坍塌回顶（用户反馈「购买后跳到页面顶部」）。
  async function refreshShopAfterBuy(balance) {
    const bal = document.getElementById('shop_balance');
    if (bal) { bal.textContent = money(balance) + ' 分'; bal.dataset.balance = balance; }
    $all('#item_list [data-buy]').forEach(b => { b.disabled = balance < Number(b.dataset.price); });
    // 心愿单进度条跟着余额刷新
    $all('.wish-hint[data-wish-hint]').forEach(h => {
      if (h.style.display === 'none') return;
      const price = Number(h.dataset.wishPrice) || 0;
      h.innerHTML = wishHintHTML(price, balance);
    });
  }
  // 领养（确认窗点「确认领养」后执行）
  async function doAdopt(tplId) {
    try {
      const d = await api('/pets/adopt', 'POST', { petTemplateId: tplId });
      closeModal();
      childShop($('#screen'));
      const yes = await confirmDialog('领养成功', `余额 ${d.balance} 分。要让新宠物立刻开始培养吗？原宠物会留在「我的宠物」里，随时可以换回来。`);
      if (yes) {
        await api('/pets/' + d.petId + '/active', 'PATCH');
        navTo('#/c/pet');
        toast('已切换到新宠物');
      } else {
        toast('已领养，可在宠物页切换培养');
      }
    } catch (e) { showError(e.message); }
  }
  async function doBuy(itemId, qty) {
    try {
      const d = await api('/items/' + itemId + '/buy', 'POST', { idempotencyKey: idem(), qty });
      toast(qty > 1 ? `购买成功 ×${qty}！余额 ${d.balance}` : `购买成功！余额 ${d.balance}`);
      closeModal();
      refreshShopAfterBuy(d.balance);
      // 买到了 → 自动从心愿单移除（服务端已删，这里同步页面）
      applyWishUI('item', itemId, false, d.balance);
    } catch (e) { showError(e.message); }
  }
  // 用品批量购买弹窗：数量步进器 + 实时合计 + 最多可买提示
  function openBuyModal(item, balance) {
    // 与后端一致：单次购买上限 99（server/routes/items.js 校验 qty 为 1~99）
    const maxAfford = Math.min(Math.floor(balance / item.price), 99);
    let qty = 1;
    const clamp = v => Math.max(1, Math.min(maxAfford, v));
    const body = `
      <div class="buyq">
        <div class="buyq-row"><span>单价</span><b>${item.price} 分</b></div>
        <div class="buyq-row"><span>数量</span>
          <span class="stepper">
            <button type="button" class="stp" data-step="-1" aria-label="减少">−</button>
            <input id="buyq_n" class="stp-n" type="text" inputmode="numeric" autocomplete="off" value="1" />
            <button type="button" class="stp" data-step="1" aria-label="增加">＋</button>
          </span>
        </div>
        <div class="buyq-row buyq-total"><span>合计</span><b id="buyq_total">${item.price} 分</b></div>
        <div class="buyq-row"><span>当前余额</span><span>${money(balance)} 分</span></div>
        <div class="hint" id="buyq_max">最多可买 ${maxAfford} 个</div>
      </div>`;
    modal({
      title: '购买 ' + esc(item.name),
      body,
      actions: [
        { label: '取消', cls: 'btn-ghost' },
        // close:false —— 购买失败时保留弹窗让用户改数量，成功后在 doBuy 里关
        { label: '确认购买', cls: 'btn-primary', close: false, onClick: () => doBuy(item.id, qty) },
      ],
    });
    const input = document.getElementById('buyq_n');
    const total = document.getElementById('buyq_total');
    const maxHint = document.getElementById('buyq_max');
    const sync = () => {
      total.textContent = (item.price * qty) + ' 分';
      input.value = qty;
      $all('.buyq .stp[data-step="-1"]').forEach(b => { b.disabled = qty <= 1; });
    };
    $all('.buyq .stp').forEach(b => b.onclick = () => { qty = clamp(qty + Number(b.dataset.step)); sync(); });
    input.oninput = () => {
      const v = parseInt(String(input.value).replace(/\D/g, ''), 10);
      qty = Number.isNaN(v) ? 1 : clamp(v);
      sync();
    };
    sync();
  }
  // 背包（已转移到宠物页）：装扮可穿戴、外观类给使用入口
  function drawInventory(inv, box, pet) {
    const el = $('#inv_list'); if (!el) return;
    const catName = { food: '食品', clean: '清洁用品', toy: '玩具', wear: '装扮', appearance: '外观' };
    const tabs = [['all', '全部'], ['food', '食品'], ['clean', '清洁用品'], ['toy', '玩具'], ['wear', '装扮'], ['appearance', '外观']];
    const bindInvActions = (root) => {
      // 外观类（染色剂 / 槽扩展）本就在宠物页生效，直接给提示
      root.querySelectorAll('[data-gouse]').forEach(b => b.onclick = () => {
        popup(b.dataset.gouse === 'dye' ? '点「🎨 配色」里的颜色即可使用染色剂' : '点「扩展槽」即可使用');
      });
      // 消耗品（食品/清洁/玩具）：背包里点一下直接用掉（先确认，防误触）
      root.querySelectorAll('[data-consume]').forEach(b => b.onclick = async () => {
        if (!pet) return;
        const item = inv.find(x => String(x.item_id) === String(b.dataset.consume));
        const name = item ? item.name : '这个道具';
        const yes = await confirmDialog('确认使用', `给「${pet.pet_name}」使用「${name}」？使用后会消耗 1 个。`);
        if (!yes) return;
        const action = b.dataset.cat === 'food' ? 'feed' : b.dataset.cat === 'clean' ? 'clean' : 'play';
        handleInteract(box, pet, action, Number(b.dataset.consume));
      });
      // 装扮类可直接给当前场景里的这只宠物穿上（满级宠物也能换装，不受培养位限制）
      root.querySelectorAll('[data-wear]').forEach(b => b.onclick = async () => {
        if (!pet) { popup('先领养一只宠物'); return; }
        try {
          await api('/pets/' + pet.id + '/equip', 'POST', { itemId: Number(b.dataset.wear) });
          toast('已穿在「' + pet.pet_name + '」身上');
          childPet(box);
        } catch (e) { showError(e.message); }
      });
    };
    const renderList = (cat) => {
      const list = cat === 'all' ? inv : inv.filter(i => i.category === cat);
      const body = list.length
        ? list.map(i => {
          const act = i.category === 'wear'
            ? `<button class="btn btn-primary btn-sm" data-wear="${i.item_id}">穿戴</button>`
            : i.category === 'appearance'
              ? `<button class="btn btn-ghost btn-sm" data-gouse="${i.code}">去使用</button>`
              : `<button class="btn btn-primary btn-sm" data-consume="${i.item_id}" data-cat="${i.category}">使用</button>`;
          return `<div class="item-row"><span class="ir-name">${itemIcon(i, 'sm')}<span><b class="ir-title">${esc(i.name)}</b> <span class="tag">×${i.qty}</span> <span class="tag">${catName[i.category] || i.category}</span><span class="ir-desc">${esc(i.description || '')}</span></span></span>${act}</div>`;
        }).join('')
        : '<div class="empty">背包空空，去逛逛商城吧</div>';
      const box2 = el.querySelector('#inv_items'); if (!box2) return; box2.innerHTML = body; bindInvActions(box2);
    };
    el.innerHTML = `<div class="inv-tabs">${tabs.map(([k, n]) => {
      const c = k === 'all' ? inv.length : inv.filter(i => i.category === k).length;
      return `<button type="button" class="inv-tab${k === 'all' ? ' on' : ''}" data-cat="${k}">${n}<i class="inv-n">${c}</i></button>`;
    }).join('')}</div><div id="inv_items"></div>`;
    el.querySelectorAll('.inv-tab').forEach(t => t.onclick = () => {
      el.querySelectorAll('.inv-tab').forEach(x => x.classList.remove('on'));
      t.classList.add('on');
      renderList(t.dataset.cat);
    });
    renderList('all');
  }

  // ---------------- 家长表扬卡（孩子端烟花展示） ----------------
  let praiseBusy = false;
  async function checkPraise() {
    if (praiseBusy) return;
    if (!store.token || !store.user || store.user.role !== 'child') return;
    if (currentHash().startsWith('#/c/quiz')) return;      // 答题时不打断
    if (document.querySelector('.qn-overlay, .ach-overlay, .prz-ov, .lvup-ov, .evo-overlay')) return;
    if (document.querySelector('#modal:not(.hidden)')) return;
    let res;
    try { res = await api('/fun/praise/pending'); } catch (e) { return; }
    const list = (res && res.list) || [];
    if (!list.length) return;
    if (document.querySelector('.qn-overlay, .ach-overlay, .prz-ov, .lvup-ov, .evo-overlay')) return;
    praiseBusy = true;
    showPraise(list[0], () => { praiseBusy = false; setTimeout(checkPraise, 700); });
  }
  function showPraise(p, next) {
    const ov = document.createElement('div');
    ov.className = 'prz-ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', '家长表扬');
    ov.innerHTML = `
      <div class="prz-card">
        <div class="prz-rays" aria-hidden="true"></div>
        <div class="prz-icon">${esc(p.icon || '🌟')}</div>
        <div class="prz-kicker">${esc(p.parentName || '家长')} 的表扬</div>
        <div class="prz-msg">${esc(p.message || '')}</div>
        <div class="prz-pet" id="prz_pet"></div>
        <button type="button" class="btn btn-primary prz-ok">收到啦！</button>
      </div>`;
    const COLORS = ['#ffd166', '#ff8fab', '#8ecae6', '#b5e48c', '#c8b6ff'];
    for (let i = 0; i < 12; i++) {
      const f = document.createElement('span');
      f.className = 'prz-fw';
      f.style.left = (6 + Math.random() * 88).toFixed(1) + '%';
      f.style.top = (6 + Math.random() * 56).toFixed(1) + '%';
      f.style.animationDelay = (Math.random() * 0.9).toFixed(2) + 's';
      f.style.setProperty('--c', COLORS[i % COLORS.length]);
      ov.appendChild(f);
    }
    document.body.appendChild(ov);
    SFX.play('achieve');
    // 宠物在表扬卡里转圈圈
    api('/pets/mine').then((pets) => {
      const pet = pets && pets[0];
      const el = ov.querySelector('#prz_pet');
      if (!pet || !el) return;
      const sp = (pet.template && pet.template.species) || 'rat';
      el.innerHTML = `<img src="${petArt(sp, petDisplayStage(pet))}.png" alt="" draggable="false" />`;
    }).catch(() => {});
    let closed = false;
    const close = async () => {
      if (closed) return;
      closed = true;
      ov.classList.add('out');
      try { await api('/fun/praise/' + p.id + '/ack', 'POST'); } catch (e) {}
      setTimeout(() => { ov.remove(); if (next) next(); }, 260);
    };
    ov.querySelector('.prz-ok').onclick = close;
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  }

  // ---------------- 每日登录盲盒 ----------------
  // 每个孩子每天第一次进入系统弹一次：点一下盲盒，播开启动画，随机获得一个商城道具（越贵越难得）
  let dailyBoxFor = null;        // 本次打开已检查过的孩子 id（切路由不重复弹）
  function maybeDailyBox() {
    if (!store.token || !store.user || store.user.role !== 'child') return;
    const uid = store.user.id;
    if (dailyBoxFor === uid) return;
    dailyBoxFor = uid;
    let tries = 0;
    const attempt = async () => {
      tries++;
      // 有别的全屏弹层/弹窗开着就先等等，别叠在一起抢焦点
      if (document.querySelector('.box-ov, .ach-overlay, .lvup-ov, .evo-overlay')) return;
      if (document.querySelector('#modal:not(.hidden), .qn-overlay, .prz-ov')) {
        if (tries < 12) setTimeout(attempt, 1500);
        return;
      }
      let st;
      try { st = await api('/fun/box'); } catch (e) { return; }
      if (!st || st.opened) return;
      if (document.querySelector('.box-ov, .ach-overlay, .lvup-ov, .evo-overlay')) return;
      showDailyBox(st);
    };
    setTimeout(attempt, 380);
  }

  function showDailyBox(st) {
    const dayNo = Number((st && st.totalDays) || 0) + 1;
    const ov = document.createElement('div');
    ov.className = 'box-ov';
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.setAttribute('aria-label', '每日登录盲盒');
    ov.innerHTML = `
      <div class="box-card">
        <div class="box-rays" aria-hidden="true"></div>
        <div class="box-kicker">每日登录盲盒</div>
        <div class="box-title" id="box_title">今天的惊喜到啦</div>
        <div class="box-sub" id="box_sub">累计第 ${dayNo} 天 · 点一下盲盒，看看今天会得到什么</div>
        <div class="box-stage">
          <button type="button" class="box-gift" id="box_gift" aria-label="打开每日盲盒">
            <span class="box-glow" aria-hidden="true"></span>
            <span class="box-lid"><span class="box-bow">🎀</span></span>
            <span class="box-body"><span class="box-ribbon"></span></span>
            <span class="box-spark bs1" aria-hidden="true">✦</span>
            <span class="box-spark bs2" aria-hidden="true">✦</span>
            <span class="box-spark bs3" aria-hidden="true">★</span>
          </button>
        </div>
        <div class="box-result" id="box_result" hidden></div>
        <button type="button" class="btn btn-primary box-ok" id="box_ok" hidden>收下啦！</button>
        <button type="button" class="box-close" id="box_close" aria-label="稍后再拆">✕</button>
      </div>`;
    document.body.appendChild(ov);
    SFX.play('prompt');
    const gift = ov.querySelector('#box_gift');
    const resEl = ov.querySelector('#box_result');
    const okBtn = ov.querySelector('#box_ok');
    const titleEl = ov.querySelector('#box_title');
    const subEl = ov.querySelector('#box_sub');
    let opened = false;
    let busy = false;
    const close = () => {
      if (ov.classList.contains('out')) return;
      ov.classList.add('out');
      SFX.play('select');
      setTimeout(() => {
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        // 拆到道具后背包变了，宠物页上的「我的背包」刷一下
        if (opened && currentHash().startsWith('#/c/pet')) {
          const scr = document.getElementById('screen');
          if (scr) childPet(scr);
        }
      }, 240);
    };
    const reveal = (d) => {
      opened = true;
      busy = false;
      const r = (d && d.reward) || {};
      const rar = ITEM_RARITY[r.rarity] || ITEM_RARITY.common;
      ov.classList.add('opened');
      titleEl.textContent = '恭喜！拆到啦';
      subEl.textContent = `第 ${Number(d && d.totalDays) || dayNo} 天拆盲盒`;
      resEl.hidden = false;
      resEl.innerHTML = `
        <div class="box-win-ic">${itemIcon({ avatar_key: r.avatarKey, category: r.category, name: r.name }, 'box-item-img')}</div>
        <div class="box-win-name">${esc(r.name || '神秘道具')}</div>
        <div class="box-win-tags">
          <span class="tag ${rar.cls}">${rar.text}</span>
          <span class="tag">价值 ${Number(r.price) || 0} 分</span>
        </div>
        <div class="box-win-tip">已经放进你的背包啦，明天记得再来拆～</div>`;
      okBtn.hidden = false;
      okBtn.classList.add('pop');
      spawnBoxConfetti(ov);
      SFX.play('achieve');
    };
    gift.onclick = async () => {
      if (opened || busy) return;
      busy = true;
      gift.classList.add('opening');
      SFX.play('tap');
      const t0 = Date.now();
      let d;
      try {
        d = await api('/fun/box/open', 'POST');
      } catch (e) {
        busy = false;
        gift.classList.remove('opening');
        toast(e.message || '盲盒打开失败，再试一次吧');
        return;
      }
      // 先把摇一摇、掀盖、迸出星星的动画播完，再展示结果
      const wait = Math.max(0, 820 - (Date.now() - t0));
      setTimeout(() => reveal(d), wait);
    };
    okBtn.onclick = close;
    ov.querySelector('#box_close').onclick = close;
  }

  function spawnBoxConfetti(ov) {
    const COLORS = ['#ffd166', '#ff8fab', '#8ecae6', '#b5e48c', '#c8b6ff', '#ffb066'];
    for (let i = 0; i < 16; i++) {
      const f = document.createElement('span');
      f.className = 'box-fw';
      f.style.left = (8 + Math.random() * 84).toFixed(1) + '%';
      f.style.top = (24 + Math.random() * 46).toFixed(1) + '%';
      f.style.animationDelay = (Math.random() * 0.5).toFixed(2) + 's';
      f.style.setProperty('--c', COLORS[i % COLORS.length]);
      ov.appendChild(f);
    }
  }

  // ---------------- 孩子：我的 ----------------
  // ---------------- 徽章 ----------------
  const TIER = { 0: '未解锁', 1: '铜', 2: '银', 3: '金' };
  const TIER_FULL = { 0: '未解锁', 1: '铜牌', 2: '银牌', 3: '金牌' };
  // 把徽章详情所需字段序列化到 data-*，点击时直接读，避免跨上下文（我的 / 查看孩子）拿不到源数据
  function badgeDataAttrs(b) {
    const lv = Number(b.level) || 0;
    return [
      `data-badge="${esc(b.code)}"`,
      `data-bname="${esc(b.name)}"`,
      `data-bdesc="${esc(b.description || '')}"`,
      `data-blevel="${lv}"`,
      `data-btiers="${esc((b.tiers || []).join(','))}"`,
      `data-bcur="${Number(b.cur) || 0}"`,
      `data-bnext="${b.next == null ? '' : b.next}"`,
      `data-bremain="${b.remain == null ? '' : b.remain}"`,
      `data-bprogress="${b.progress == null ? '' : b.progress}"`,
    ].join(' ');
  }
  function badgeItemHTML(b) {
    const lv = Number(b.level) || 0;
    const sub = TIER_FULL[lv] || '未解锁';
    const bar = b.next
      ? `<div class="badge-bar"><i style="width:${lv >= 3 ? 100 : b.progress}%"></i></div>`
      : '';
    const tier = lv === 3 ? '金' : lv === 2 ? '银' : lv === 1 ? '铜' : '';
    return `<div class="badge-item lv${lv} ${lv ? 'has-lv' : ''} ${b.is_new ? 'is-new' : ''}" ${badgeDataAttrs(b)} role="button" tabindex="0" title="${esc(b.description || '')}">
      <div class="badge-emblem">
        <span class="badge-halo" aria-hidden="true"></span>
        <img src="/assets/badges/${esc(b.code)}.png" alt="${esc(b.name)}" loading="lazy"/>
        ${tier ? `<span class="badge-tier">${tier}</span>` : ''}
      </div>
      <div class="badge-name">${esc(b.name)}</div>
      <div class="badge-sub ${lv ? 'tier' + lv : ''}">${sub}</div>
      ${bar}
    </div>`;
  }

  // 成就达成 / 徽章升级：全屏弹窗（逐个展示，可点击关闭）
  function showAchievementQueue(items, badges, onDone) {
    const queue = (items || []).slice();
    const step = () => {
      const it = queue.shift();
      if (!it) { if (onDone) onDone(); return; }
      const b = (badges || []).find(x => x.code === it.code) || {};
      showAchievementCard({
        code: it.code,
        name: b.name || it.code,
        desc: b.description || '',
        level: Number(it.level) || Number(b.level) || 0,
        from: Number(it.from) || 0,
        type: it.type === 'upgrade' ? 'upgrade' : 'unlock',
      }, step);
    };
    step();
  }

  function showAchievementCard(data, next) {
    const lv = Math.max(1, Math.min(3, data.level || 1));
    const tierName = TIER[lv] || '';
    const lvLabel = lv === 3 ? '金' : lv === 2 ? '银' : '铜';
    const isUp = data.type === 'upgrade' && data.from > 0;
    const ov = document.createElement('div');
    ov.className = 'ach-overlay lv' + lv;
    ov.setAttribute('role', 'dialog');
    ov.setAttribute('aria-modal', 'true');
    ov.innerHTML = `
      <div class="ach-stars" aria-hidden="true"></div>
      <div class="ach-card">
        <div class="ach-rays" aria-hidden="true"></div>
        <div class="ach-kicker">${isUp ? '徽章升级' : '成就达成'}</div>
        <div class="ach-medal">
          <span class="ach-halo" aria-hidden="true"></span>
          <img src="/assets/badges/${esc(data.code)}.png" alt="${esc(data.name)}" draggable="false" />
          <span class="ach-tier">${lvLabel}</span>
        </div>
        <div class="ach-name">${esc(data.name)}</div>
        <div class="ach-sub">${isUp ? `从「${TIER[data.from] || ''}牌」升到「${tierName}牌」` : `获得「${tierName}牌」徽章`}</div>
        <div class="ach-desc">${esc(data.desc || '继续加油，还有更多徽章等你点亮！')}</div>
        <button type="button" class="btn btn-primary ach-btn">太棒了</button>
      </div>`;
    // 星光粒子
    const stars = ov.querySelector('.ach-stars');
    for (let i = 0; i < 22; i++) {
      const sp = document.createElement('span');
      sp.className = 'ach-star';
      const a = Math.random() * Math.PI * 2;
      const d = 90 + Math.random() * 130;
      sp.style.setProperty('--dx', Math.cos(a) * d + 'px');
      sp.style.setProperty('--dy', Math.sin(a) * d + 'px');
      sp.style.animationDelay = (0.12 + Math.random() * 0.5) + 's';
      sp.textContent = i % 4 === 0 ? '✦' : '★';
      stars.appendChild(sp);
    }
    document.body.appendChild(ov);
    SFX.play('achieve');
    const close = () => {
      if (ov.classList.contains('out')) return;
      ov.classList.add('out');
      setTimeout(() => { ov.remove(); if (next) next(); }, 280);
    };
    ov.querySelector('.ach-btn').onclick = close;
    ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
  }

  let achBusy = false;
  // 拉一次未读徽章：优先用本次评估的 events，其次用 is_new 标记兜底
  async function checkNewBadges() {
    if (achBusy) return;
    let res;
    try { res = await api('/badges/mine'); } catch (e) { return; }
    const badges = (res && res.badges) || [];
    const events = (res && res.events) || [];
    const fresh = badges.filter(b => Number(b.is_new) === 1);
    if (!events.length && !fresh.length) return;
    const items = events.length
      ? events.map(e => ({ code: e.code, type: e.type, level: e.type === 'upgrade' ? (e.to || 0) : (e.level || 0), from: e.from || 0 }))
      : fresh.map(b => ({ code: b.code, type: 'unlock', level: Number(b.level) || 0, from: 0 }));
    achBusy = true;
    showAchievementQueue(items, badges, () => {
      achBusy = false;
      api('/badges/ack', 'POST').catch(() => {});
    });
  }

  // 点击徽章 → 弹出详情（名称 / 说明 / 当前等级 / 进度 / 三级阈值）
  function openBadgeDetail(el) {
    const code = el.dataset.badge;
    const name = el.dataset.bname || '';
    const desc = el.dataset.bdesc || '';
    const lv = Number(el.dataset.blevel) || 0;
    const tiers = (el.dataset.btiers || '').split(',').filter(s => s !== '').map(Number);
    const cur = Number(el.dataset.bcur) || 0;
    const next = el.dataset.bnext === '' ? null : Number(el.dataset.bnext);
    const remain = el.dataset.bremain === '' ? null : Number(el.dataset.bremain);
    const progress = el.dataset.bprogress === '' ? 0 : Number(el.dataset.bprogress);
    const tierRows = tiers.length
      ? tiers.map((t, i) => {
          const reached = lv > i;
          return `<div class="bd-tier ${reached ? 'on tier' + (i + 1) : ''}">
            <span class="bd-dot">${reached ? '●' : '○'}</span>
            <span class="bd-tl">${TIER[i + 1]}牌</span>
            <span class="bd-tv">${t}</span>
            ${reached ? '<span class="bd-tag">已达成</span>' : ''}
          </div>`;
        }).join('')
      : '';
    const progressHTML = lv >= 3
      ? `<div class="bd-progress-full">🏆 已达成最高等级（金牌）</div>`
      : next != null
        ? `<div class="bd-progress">
             <div class="bd-progress-row"><span>当前进度 <b>${cur}</b> / ${next}</span><span>${progress}%</span></div>
             <div class="badge-bar" style="max-width:none;margin:6px 0 0"><i style="width:${progress}%"></i></div>
             <div class="bd-remain">再得 <b>${remain}</b> 即可升级到${TIER[lv + 1] || ''}牌</div>
           </div>`
        : '';
    modal({
      title: '徽章详情',
      body: `<div class="modal-body bd-detail">
        <div class="bd-emblem lv${lv}"><img src="/assets/badges/${esc(code)}.png" alt="${esc(name)}"/></div>
        <div class="bd-name">${esc(name)}</div>
        <div class="bd-tier-cur ${lv ? 'tier' + lv : ''}">${TIER_FULL[lv]} ${[1, 2, 3].includes(lv) ? '· 已点亮' : ''}</div>
        <div class="bd-desc">${esc(desc || '完成对应目标即可解锁与升级该徽章。')}</div>
        ${progressHTML}
        ${tierRows ? `<div class="bd-tier-head">等级目标</div><div class="bd-tiers">${tierRows}</div>` : ''}
      </div>`,
      actions: [{ label: '知道了', cls: 'btn-primary' }],
    });
  }
  function badgeWallHTML(badges) {
    const unlocked = badges.filter(b => Number(b.level) > 0).length;
    return `<div class="card">
      <div class="badge-wall-head"><b>我的徽章</b><span class="hint">已解锁 ${unlocked}/${badges.length}</span></div>
      ${badges.length ? `<div class="badge-grid">${badges.map(badgeItemHTML).join('')}</div>` : '<div class="badge-empty">暂无徽章</div>'}
    </div>`;
  }
  // 徽章墙管理弹窗（家长端）：开关 + 自定义铜/银/金阶段目标
  async function openBadgeManager(defs) {
    const list = Array.isArray(defs) ? defs : await api('/badges/settings').catch(() => []);
    modal({
      title: '徽章墙管理',
      body: `<div class="modal-body">
        <div class="hint" style="margin-bottom:8px">关闭后孩子看不到该徽章，已获得的记录仍保留。点「阶段」可改这枚徽章铜/银/金的目标值。</div>
        ${list.length ? list.map(d => `
          <div class="badge-switch-row">
            <img src="/assets/badges/${esc(d.code)}.png" alt="" />
            <div class="bsr-txt">
              <div class="t">${esc(d.name)}${d.custom ? '<span class="bsr-tag">自定义</span>' : ''}</div>
              <div class="d">${esc(d.description || '')}</div>
              <div class="bsr-tiers">${['铜','银','金'].map((n, i) => `<span class="bt bt${i+1}">${n} ${Number((d.tiers||[])[i]) || 0}</span>`).join('')}<span class="bt-u">${esc(d.unit || '')}</span></div>
            </div>
            <button type="button" class="btn btn-ghost btn-sm btn-tier" data-tier-edit="${esc(d.code)}">阶段</button>
            <input type="checkbox" data-badge-toggle="${esc(d.code)}" ${d.enabled ? 'checked' : ''}/>
          </div>`).join('') : '<div class="badge-empty">暂无徽章</div>'}
      </div>`,
      actions: [
        { label: '完成', cls: 'btn-primary', onClick: () => parentSettings($('#screen')) },
      ],
    });
    $all('#modal-body [data-badge-toggle]').forEach(cb => cb.onchange = async () => {
      try {
        await api('/badges/settings', 'PATCH', { code: cb.dataset.badgeToggle, enabled: cb.checked });
        toast(cb.checked ? '已开启' : '已关闭');
      } catch (e) { cb.checked = !cb.checked; showError(e.message); }
    });
    $all('#modal-body [data-tier-edit]').forEach(b => b.onclick = () => {
      const d = list.find(x => x.code === b.dataset.tierEdit);
      if (d) openBadgeTierEditor(d);
    });
  }

  // 自定义某枚徽章的铜/银/金阶段目标
  function openBadgeTierEditor(d) {
    const tiers = (d.tiers || []).slice(0, 3);
    const base = (d.base_tiers || []).slice(0, 3);
    const unit = d.unit || '';
    const rows = [0, 1, 2].map(i => `
      <div class="bte-row">
        <span class="bte-lv tier${i + 1}">${['铜', '银', '金'][i]}</span>
        <input type="number" id="bte_${i}" min="1" step="1" inputmode="numeric" value="${Number(tiers[i]) || 1}" />
        <span class="bte-unit">${esc(unit)}</span>
      </div>`).join('');
    modal({
      title: '阶段目标',
      body: `<div class="modal-body bte">
        <div class="bte-head">
          <img src="/assets/badges/${esc(d.code)}.png" alt=""/>
          <div class="bte-info"><div class="bte-name">${esc(d.name)}</div><div class="bte-desc">${esc(d.description || '')}</div></div>
        </div>
        ${rows}
        <div class="hint">系统默认：${base.map((v, i) => ['铜', '银', '金'][i] + ' ' + v).join(' / ')} ${esc(unit)}</div>
        <div class="bte-warn">降低目标后，孩子下次打开徽章页会按新标准重新判定；提高目标不会把已获得的等级降回去。</div>
      </div>`,
      actions: [
        { label: '恢复默认', cls: 'btn-ghost', close: false, onClick: () => saveBadgeTiers(d, null) },
        { label: '取消', cls: 'btn-ghost' },
        { label: '保存', cls: 'btn-primary', close: false, onClick: () => {
          const vals = [0, 1, 2].map(i => Number($('#bte_' + i).value));
          if (vals.some(v => !Number.isInteger(v) || v < 1)) { popup('三个阶段都要填大于 0 的整数'); return; }
          if (!(vals[0] < vals[1] && vals[1] < vals[2])) { popup('目标要从小到大：铜 < 银 < 金'); return; }
          saveBadgeTiers(d, vals);
        } },
      ],
    });
  }

  async function saveBadgeTiers(d, tiers) {
    try {
      await api('/badges/settings', 'PATCH', { code: d.code, tiers });
      toast(tiers ? '阶段目标已保存' : '已恢复系统默认');
      const defs = await api('/badges/settings');
      await openBadgeManager(defs);
    } catch (e) { showError(e.message); }
  }

  async function openChildBadges(child) {
    let res;
    try { res = await api('/badges/mine?childId=' + child.id); } catch (e) { showError(e.message); return; }
    const badges = (res && res.badges) || [];
    const unlocked = badges.filter(b => Number(b.level) > 0).length;
    modal({
      title: (child.nickname || '孩子') + ' 的徽章',
      body: `<div class="modal-body"><div class="hint" style="margin-bottom:10px">已解锁 ${unlocked}/${badges.length}</div>${badges.length ? `<div class="badge-grid">${badges.map(badgeItemHTML).join('')}</div>` : '<div class="badge-empty">暂无徽章</div>'}</div>`,
      actions: [{ label: '关闭', cls: 'btn-ghost' }],
    });
  }

  // 成长回忆册：把领养 / 升级 / 满分 / 套装 / 徽章…自动记成一条条小回忆
  function milestoneHTML(m) {
    const t = m && m.time ? String(fmtTime(m.time)).slice(0, 5) : '';
    return `<div class="mb-item">
      <span class="mb-ic">${esc((m && m.icon) || '✨')}</span>
      <span class="mb-main"><b>${esc((m && m.title) || '')}</b>${m && m.detail ? `<i>${esc(m.detail)}</i>` : ''}</span>
      <span class="mb-time">${esc(t)}</span>
    </div>`;
  }
  function openMilestonesModal(list) {
    const items = (list || []).slice();
    modal({
      title: '📖 成长回忆册',
      body: `<div class="mb-list">${items.length
        ? items.map(milestoneHTML).join('')
        : '<div class="empty">故事刚刚开始，去做一件新鲜事吧～</div>'}</div>`,
      actions: [{ label: '合上回忆册', cls: 'btn-primary' }],
    });
  }

  async function childMine(box) {
    box.innerHTML = '<div class="center-loading">加载中…</div>';
    // 退出按钮独立于数据加载：即使接口失败也必须能退出
    const logoutCard = '<div class="card"><button class="btn btn-danger btn-block" data-logout>' + ICONS.logout + '<span>退出登录</span></button></div>';
    let body;
    let badges = [];
    let badgeEvents = [];
    let memories = [];
    try {
      const [summary, redemptions, ms] = await Promise.all([
        api('/points/summary'), api('/redemptions'),
        api('/fun/milestones').catch(() => ({ list: [] })),
      ]);
      memories = (ms && ms.list) || [];
      const badgeRes = await api('/badges/mine').catch(() => null);
      badges = (badgeRes && badgeRes.badges) || [];
      badgeEvents = (badgeRes && badgeRes.events) || [];
      body = `
        <div class="h2">我的</div>
        <div class="pet-card mine-head">
          <div class="mh-avatar">${avatarEmoji(store.user && store.user.avatar_key)}</div>
          <div class="mh-info">
            <div class="mh-name">${esc(store.user && store.user.nickname)}</div>
            <span class="pet-level">${esc(store.user && store.user.grade ? store.user.grade + '年级' : '小主人')}</span>
          </div>
        </div>
        <div class="stat-grid">
          <div class="stat-box"><div class="v accent" style="color:var(--accent)">${money(summary.balance)}</div><div class="l">当前积分</div></div>
          <div class="stat-box"><div class="v earn">+${money(summary.totalEarn)}</div><div class="l">累计获得</div></div>
          <div class="stat-box"><div class="v spend">-${money(summary.totalSpend)}</div><div class="l">累计支出</div></div>
          <div class="stat-box"><div class="v">${summary.redeemCount}</div><div class="l">兑换次数</div></div>
        </div>
        <div class="card mb-card">
          <div class="row-between"><b>📖 成长回忆册</b><span class="hint">${memories.length ? `已记录 ${memories.length} 件小事` : '故事刚刚开始'}</span></div>
          ${memories.length
            ? `<div class="mb-list mb-mini">${memories.slice(0, 3).map(milestoneHTML).join('')}</div>
               ${memories.length > 3 ? `<button type="button" class="btn btn-ghost btn-sm mb-open" id="mb_open">翻开全部 ${memories.length} 条回忆</button>` : ''}`
            : '<div class="hint" style="margin-top:6px">领养宠物、升级、答题满分……每一件都会被悄悄记下来</div>'}
        </div>
        ${badgeWallHTML(badges)}
        <div class="card">
          <div class="row-between">
            <div><b>🔊 音效</b><div class="hint">点击按钮、答题对错、提醒提示的声音</div></div>
            <button type="button" class="btn btn-ghost btn-sm" id="sfx_toggle">${SFX.enabled() ? '已开启' : '已关闭'}</button>
          </div>
        </div>
        <div class="card">
          <div class="row-between"><b>我的兑换</b><span class="hint">商城「🎁 奖励兑换」里花积分</span></div>
          ${redemptions.length ? redemptions.map(r => `
            <div class="item-row">
              <div><div class="ttl">${esc(r.reward_name_snapshot)} <span class="tag tag-accent">${r.cost} 分</span></div>
              <div class="meta">${fmtTime(r.created_at)}</div></div>
              ${statusTag(r.status)}
            </div>`).join('') : '<div class="empty">还没有兑换记录，去商城逛逛吧</div>'}
        </div>`;
    } catch (e) {
      body = '<div class="h2">我的</div><div class="empty">' + esc(e.message) + '</div>';
    }
    box.innerHTML = body + logoutCard;
    // 音效开关（孩子端）：关掉后所有点击/答题/提醒音都静音，偏好存 localStorage
    const sfxBtn = document.getElementById('sfx_toggle');
    if (sfxBtn) sfxBtn.onclick = () => {
      const on = SFX.toggle();
      sfxBtn.textContent = on ? '已开启' : '已关闭';
      toast(on ? '音效已开启' : '音效已关闭');
    };
    // 成长回忆册：翻开全部
    const mbOpen = document.getElementById('mb_open');
    if (mbOpen) mbOpen.onclick = () => openMilestonesModal(memories);
    // 新徽章/升级：全屏成就弹窗（优先 events，其次未读标记兜底）
    const newOnes = badges.filter(b => Number(b.is_new) === 1);
    if (badgeEvents.length || newOnes.length) {
      const items = badgeEvents.length
        ? badgeEvents.map(e => ({ code: e.code, type: e.type, level: e.type === 'upgrade' ? (e.to || 0) : (e.level || 0), from: e.from || 0 }))
        : newOnes.map(b => ({ code: b.code, type: 'unlock', level: Number(b.level) || 0, from: 0 }));
      setTimeout(() => showAchievementQueue(items, badges, () => api('/badges/ack', 'POST').catch(() => {})), 350);
    }
  }

  // ---------------- 启动 ----------------
  function boot() {
    if (store.token && store.user && store.user.role) {
      const home = store.user.role === 'child' ? '#/c/pet' : '#/p/overview';
      // 无 hash（直接访问根路径）或停在登录页时，先定位到首页，避免闪一下登录页。
      // replaceState 改 hash 不触发 hashchange，所以随后显式 render()。
      if (!location.hash || location.hash === '#/login') {
        try { history.replaceState(null, '', home); } catch (e) { location.hash = home; }
      }
      // 先按本地会话立即渲染（刷新时保留原页面），再异步校验 token 是否仍有效
      render();
      api('/members').then(() => {
        // 校验通过即可，render() 已按当前 hash 渲染
      }).catch(() => {
        // token 失效或网络异常：清会话回登录页
        store.clear();
        clearUiState();
        authMode = 'parent';
        render();
      });
    } else {
      store.clear();          // 清理半残会话（有 token 无 user 等脏数据）
      render();
    }
    // 兜底：若 8 秒后仍停在初始「加载中」，给出可见的重试入口，避免无声卡死
    setTimeout(() => {
      const load = document.getElementById('loading');
      if (load && document.body.contains(load)) {
        load.innerHTML = '页面加载超时。<br><button class="btn btn-primary btn-sm" id="hpp_reload" style="margin-top:10px">刷新重试</button>';
        const b = document.getElementById('hpp_reload');
        if (b) b.onclick = () => location.reload();
      }
    }, 8000);
  }
  boot();
})();
