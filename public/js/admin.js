/* 平台管理端（超级管理员）
 *
 * 独立页面：不动家长/孩子端的 app.js，后台代码也不会下发给普通用户。
 * 身份：platform_admin（不属于任何家庭），Token 带 scope=admin。
 * 功能：概览、家庭列表（搜索/筛选/分页）、家庭详情、禁用启用、重置主家长密码、改自己的密码。
 */
(function () {
  'use strict';

  const LS = 'hpp_admin';
  const state = {
    token: '', admin: null,
    stats: null,
    items: [], total: 0, page: 1, size: 20, q: '', status: '',
    loading: false,
  };
  let searchTimer = null;

  // ---------------- 基础工具 ----------------
  const $ = (sel) => document.querySelector(sel);
  const root = () => document.getElementById('root');

  function esc(v) {
    return String(v === null || v === undefined ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtTime(v) {
    if (!v) return '—';
    const d = new Date(v);
    if (isNaN(d.getTime())) return '—';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
  }
  function fmtDay(v) {
    if (!v) return '—';
    const d = new Date(v);
    if (isNaN(d.getTime())) return '—';
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }
  const num = (v) => Number(v || 0).toLocaleString('zh-CN');

  let toastTimer = null;
  function toast(msg, bad) {
    let el = document.getElementById('ad-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'ad-toast';
      el.className = 'ad-toast';
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.className = 'ad-toast show' + (bad ? ' bad' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'ad-toast'; }, 2600);
  }

  // ---------------- 请求 ----------------
  async function api(method, path, body) {
    const headers = { 'Content-Type': 'application/json' };
    if (state.token) headers.Authorization = 'Bearer ' + state.token;
    const r = await fetch('/api/platform' + path, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    });
    let d = null;
    try { d = await r.json(); } catch (_) { /* 非 JSON */ }
    if (!d) throw new Error('网络异常，请稍后重试');
    if (d.code === 401) {
      logout(true);
      throw new Error(d.msg || '登录已过期');
    }
    if (d.code !== 0) throw new Error(d.msg || '操作失败');
    return d.data;
  }

  function saveSession(token, admin) {
    state.token = token || '';
    state.admin = admin || null;
    if (token) localStorage.setItem(LS, JSON.stringify({ token, admin }));
    else localStorage.removeItem(LS);
  }
  function logout(expired) {
    saveSession('', null);
    state.stats = null; state.items = []; state.total = 0; state.page = 1;
    renderLogin(expired ? '登录已过期，请重新登录' : '');
  }

  // ---------------- 登录 ----------------
  function renderLogin(errMsg) {
    document.title = '平台管理 · 神兽成长积分';
    root().innerHTML = `
      <div class="ad-login">
        <div class="ad-login-card">
          <div class="ad-login-top">
            <div class="ad-brand"><span class="dot">◆</span>神兽成长积分<span class="sub">平台管理</span></div>
            <p>仅限平台运维人员使用。此处可查看全部家庭数据、停用家庭、重置主家长密码。</p>
          </div>
          <div class="ad-login-body">
            <div class="ad-err ${errMsg ? 'show' : ''}" id="l_err">${esc(errMsg || '')}</div>
            <div class="ad-field">
              <label>管理员账号</label>
              <input id="l_user" class="ad-input" autocomplete="username" placeholder="administrator" />
            </div>
            <div class="ad-field">
              <label>密码</label>
              <input id="l_pwd" class="ad-input" type="password" autocomplete="current-password" placeholder="请输入密码" />
            </div>
            <button class="btn btn-primary btn-block" id="l_go">登录</button>
          </div>
        </div>
      </div>`;
    const userEl = $('#l_user'), pwdEl = $('#l_pwd'), btn = $('#l_go'), errEl = $('#l_err');

    const showErr = (m) => {
      errEl.textContent = m;
      errEl.classList.add('show');
    };
    const go = async () => {
      const username = userEl.value.trim(), password = pwdEl.value;
      if (!username || !password) {
        showErr('请输入账号和密码');
        (username ? pwdEl : userEl).classList.add('invalid');
        return;
      }
      btn.disabled = true; btn.textContent = '登录中…';
      try {
        const d = await api('POST', '/login', { username, password });
        saveSession(d.token, d.admin);
        errEl.classList.remove('show');
        await enterApp();
        toast('欢迎回来，' + d.admin.username);
      } catch (e) {
        showErr(e.message);
        pwdEl.value = '';
        pwdEl.focus();
        btn.disabled = false; btn.textContent = '登录';
      }
    };
    btn.onclick = go;
    [userEl, pwdEl].forEach((el) => {
      el.addEventListener('input', () => el.classList.remove('invalid'));
      el.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); });
    });
    userEl.focus();
  }

  // ---------------- 主界面骨架 ----------------
  const ICO = {
    home: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#ff7a59" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/></svg>',
    check: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#2bb673" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
    stop: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#e8554e" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/></svg>',
    parent: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5b83ff" stroke-width="2.1" stroke-linecap="round"><circle cx="12" cy="8" r="3.4"/><path d="M5 20c0-3.6 3.1-5.6 7-5.6s7 2 7 5.6"/></svg>',
    child: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#f4a832" stroke-width="2.1" stroke-linecap="round"><circle cx="12" cy="9" r="3.2"/><path d="M6 20c0-3.2 2.7-5 6-5s6 1.8 6 5"/></svg>',
    paw: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#8a93a6" stroke-width="2.1" stroke-linecap="round"><circle cx="7" cy="8" r="1.9"/><circle cx="12" cy="6" r="1.9"/><circle cx="17" cy="8" r="1.9"/><path d="M8 14.5c0-2.2 1.8-3.6 4-3.6s4 1.4 4 3.6c0 2.6-2 4.1-4 4.1s-4-1.5-4-4.1Z"/></svg>',
    search: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2b2f38" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.2-3.2"/></svg>',
  };

  function mountShell() {
    document.title = '平台管理 · 神兽成长积分';
    root().innerHTML = `
      <header class="ad-header">
        <div class="ad-header-in">
          <div class="ad-brand"><span class="dot">◆</span>神兽成长积分<span class="sub">平台管理</span></div>
          <div class="spacer"></div>
          <div class="ad-who"><span class="av">${esc((state.admin && state.admin.username || 'A').slice(0, 1).toUpperCase())}</span><span class="nm">${esc(state.admin && state.admin.username || '')}</span></div>
          <button class="ad-hbtn" id="h_pwd">修改密码</button>
          <button class="ad-hbtn" id="h_out">退出</button>
        </div>
      </header>
      <main class="ad-wrap">
        <div class="ad-section-title">平台概览 <small>数据实时取自数据库</small></div>
        <div class="ad-cards" id="ad-cards"></div>

        <div class="ad-section-title">已注册家庭 <small id="ad-total-tip"></small></div>
        <div class="ad-toolbar">
          <div class="ad-search">
            ${ICO.search}
            <input id="ad-q" placeholder="搜家庭名 / 家庭码 / 主家长昵称" value="${esc(state.q)}" />
          </div>
          <div class="ad-seg" id="ad-seg">
            <button data-st="" class="${state.status === '' ? 'on' : ''}">全部</button>
            <button data-st="1" class="${state.status === '1' ? 'on' : ''}">正常</button>
            <button data-st="0" class="${state.status === '0' ? 'on' : ''}">已禁用</button>
          </div>
          <div class="spacer"></div>
          <button class="btn btn-ghost btn-sm" id="ad-refresh">刷新</button>
        </div>
        <div class="ad-panel">
          <div class="ad-table-scroll">
            <table class="ad-table">
              <thead><tr>
                <th>家庭</th><th>家庭码</th><th>主家长</th><th>成员</th><th>宠物</th>
                <th>积分合计</th><th>状态</th><th>注册时间</th><th style="text-align:right">操作</th>
              </tr></thead>
              <tbody id="ad-tbody"></tbody>
            </table>
          </div>
          <div class="ad-pager">
            <span class="info" id="ad-pinfo"></span>
            <div class="spacer"></div>
            <button class="btn btn-ghost btn-sm" id="ad-prev">上一页</button>
            <button class="btn btn-ghost btn-sm" id="ad-next">下一页</button>
          </div>
        </div>
      </main>`;

    $('#h_out').onclick = () => { if (confirm('确定退出平台管理端？')) logout(false); };
    $('#h_pwd').onclick = openChangePwd;
    $('#ad-refresh').onclick = () => loadAll(true);
    $('#ad-prev').onclick = () => { if (state.page > 1) { state.page--; loadFamilies(); } };
    $('#ad-next').onclick = () => {
      if (state.page * state.size < state.total) { state.page++; loadFamilies(); }
    };
    $('#ad-q').addEventListener('input', (e) => {
      const v = e.target.value;
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => { state.q = v.trim(); state.page = 1; loadFamilies(); }, 320);
    });
    $('#ad-seg').addEventListener('click', (e) => {
      const b = e.target.closest('button[data-st]');
      if (!b) return;
      state.status = b.dataset.st;
      state.page = 1;
      Array.from($('#ad-seg').children).forEach((x) => x.classList.toggle('on', x === b));
      loadFamilies();
    });
  }

  function paintStats() {
    const s = state.stats || {};
    const cards = [
      { n: s.families, l: '家庭总数', ic: ICO.home },
      { n: s.familiesActive, l: '正常使用', ic: ICO.check, cls: 'ok' },
      { n: s.familiesDisabled, l: '已禁用', ic: ICO.stop, cls: s.familiesDisabled > 0 ? 'warn' : '' },
      { n: s.parents, l: '家长账号', ic: ICO.parent },
      { n: s.children, l: '孩子账号', ic: ICO.child },
      { n: s.pets, l: '宠物总数', ic: ICO.paw },
      { n: s.newFamiliesToday, l: '今日新建家庭', ic: ICO.home },
      { n: s.newChildrenToday, l: '今日新增孩子', ic: ICO.child },
    ];
    $('#ad-cards').innerHTML = cards.map((c) => `
      <div class="ad-card ${c.cls || ''}">
        <div class="ic">${c.ic}</div>
        <div class="n">${num(c.n)}</div>
        <div class="l">${c.l}</div>
      </div>`).join('');
  }

  function paintTable() {
    const tb = $('#ad-tbody');
    if (!state.items.length) {
      tb.innerHTML = `<tr><td colspan="9"><div class="ad-empty"><div class="big">○</div>
        ${state.q || state.status ? '没有符合条件的家庭' : '还没有家庭注册'}</div></td></tr>`;
    } else {
      tb.innerHTML = state.items.map((f) => {
        const on = Number(f.status) === 1;
        return `<tr data-id="${f.id}">
          <td>
            <div class="fam-name">${esc(f.name)}</div>
            <div class="fam-sub">ID ${f.id} · 最近活跃 ${f.last_active_at ? fmtDay(f.last_active_at) : '—'}</div>
          </td>
          <td><span class="ad-code">${esc(f.invite_code)}</span></td>
          <td>
            <div>${esc(f.owner_nickname || '—')}</div>
            ${Number(f.owner_status) === 0 ? '<div class="fam-sub" style="color:#d8443d">账号已停用</div>' : ''}
          </td>
          <td class="ad-num">${num(f.parent_count)} 大 / ${num(f.child_count)} 小</td>
          <td class="ad-num">${num(f.pet_count)}</td>
          <td class="ad-num">${num(f.points_total)}</td>
          <td><span class="ad-badge ${on ? 'on' : 'off'}">${on ? '正常' : '已禁用'}</span></td>
          <td class="ad-muted">${fmtTime(f.created_at)}</td>
          <td>
            <div class="ad-actions">
              <button class="btn btn-ghost btn-sm" data-act="detail">详情</button>
              <button class="btn btn-sm ${on ? 'btn-danger' : 'btn-ok'}" data-act="toggle">${on ? '禁用' : '启用'}</button>
              <button class="btn btn-ghost btn-sm" data-act="reset">重置密码</button>
            </div>
          </td>
        </tr>`;
      }).join('');
    }
    $('#ad-total-tip').textContent = `共 ${num(state.total)} 个${state.q ? '（搜索：' + state.q + '）' : ''}`;
    const from = state.total ? (state.page - 1) * state.size + 1 : 0;
    const to = Math.min(state.page * state.size, state.total);
    $('#ad-pinfo').textContent = `第 ${from}-${to} 条 / 共 ${num(state.total)} 条`;
    $('#ad-prev').disabled = state.page <= 1;
    $('#ad-next').disabled = state.page * state.size >= state.total;
  }

  // 行内按钮事件（事件委托，避免每次重绘重新绑）
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('#ad-tbody button[data-act]');
    if (!btn) return;
    const tr = btn.closest('tr');
    const id = Number(tr && tr.dataset.id);
    const f = state.items.find((x) => Number(x.id) === id);
    if (!f) return;
    if (btn.dataset.act === 'detail') openDetail(f);
    else if (btn.dataset.act === 'toggle') toggleFamily(f);
    else if (btn.dataset.act === 'reset') openResetPwd(f);
  });

  // ---------------- 数据加载 ----------------
  async function loadAll(showToast) {
    try {
      const [stats] = await Promise.all([api('GET', '/stats')]);
      state.stats = stats;
      paintStats();
      await loadFamilies();
      if (showToast) toast('已刷新');
    } catch (e) {
      if (state.token) toast(e.message, true);
    }
  }

  async function loadFamilies() {
    if (state.loading) return;
    state.loading = true;
    try {
      const qs = new URLSearchParams({ page: String(state.page), size: String(state.size) });
      if (state.q) qs.set('q', state.q);
      if (state.status !== '') qs.set('status', state.status);
      const d = await api('GET', '/families?' + qs.toString());
      state.items = d.items || [];
      state.total = Number(d.total) || 0;
      // 页码越界（删到空页）时回退一页
      if (!state.items.length && state.page > 1) {
        state.page = Math.max(1, Math.ceil(state.total / state.size));
        state.loading = false;
        return loadFamilies();
      }
      paintTable();
    } catch (e) {
      toast(e.message, true);
    } finally {
      state.loading = false;
    }
  }

  async function enterApp() {
    mountShell();
    // 先画空骨架，数据到了再填，避免白屏
    paintStats();
    paintTable();
    await loadAll(false);
  }

  // ---------------- 通用弹窗 ----------------
  function sheet({ title, body, footer, small }) {
    closeModal();
    const mask = document.createElement('div');
    mask.className = 'ad-mask';
    mask.id = 'ad-mask';
    mask.innerHTML = `
      <div class="ad-sheet ${small ? 'sm' : ''}" role="dialog" aria-modal="true">
        <div class="ad-sheet-hd"><h3>${esc(title)}</h3><div class="spacer"></div>
          <button class="ad-x" id="ad-x" aria-label="关闭">×</button></div>
        <div class="ad-sheet-bd">${body}</div>
        ${footer ? `<div class="ad-sheet-ft">${footer}</div>` : ''}
      </div>`;
    document.body.appendChild(mask);
    mask.addEventListener('click', (e) => { if (e.target === mask) closeModal(); });
    $('#ad-x').onclick = closeModal;
    return mask;
  }
  function closeModal() {
    const m = document.getElementById('ad-mask');
    if (m) m.remove();
  }
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeModal(); });

  // ---------------- 家庭详情 ----------------
  async function openDetail(f) {
    sheet({
      title: '家庭详情 · ' + f.name,
      body: '<div class="ad-empty">加载中…</div>',
      footer: '<button class="btn btn-ghost" id="d_close">关闭</button>',
    });
    $('#d_close').onclick = closeModal;
    try {
      const d = await api('GET', '/families/' + f.id);
      const fam = d.family;
      const members = d.members || [];
      const pets = d.pets || [];
      const txs = d.transactions || [];
      const logs = d.platformLogs || [];
      const roleName = { owner: '主家长', guardian: '家长', child: '孩子' };
      const body = `
        <div class="ad-kv">
          <div><div class="k">家庭名称</div><div class="v">${esc(fam.name)}</div></div>
          <div><div class="k">家庭码</div><div class="v"><span class="ad-code">${esc(fam.invite_code)}</span></div></div>
          <div><div class="k">状态</div><div class="v"><span class="ad-badge ${Number(fam.status) === 1 ? 'on' : 'off'}">${Number(fam.status) === 1 ? '正常' : '已禁用'}</span></div></div>
          <div><div class="k">注册时间</div><div class="v">${fmtTime(fam.created_at)}</div></div>
          <div><div class="k">主家长</div><div class="v">${esc(fam.owner_nickname || '—')}</div></div>
          <div><div class="k">家庭 ID</div><div class="v">${fam.id}</div></div>
        </div>

        <div class="ad-sub-h">成员 <span class="cnt">${members.length}</span></div>
        <table class="ad-mini">
          <thead><tr><th>身份</th><th>昵称</th><th>年级</th><th>积分</th><th>宠物</th><th>状态</th><th>加入时间</th></tr></thead>
          <tbody>${members.map((m) => `<tr>
            <td>${roleName[m.role] || m.role}</td>
            <td>${esc(m.nickname)}</td>
            <td>${m.grade ? m.grade + ' 年级' : '—'}</td>
            <td class="num">${num(m.balance)}</td>
            <td class="num">${num(m.pet_count)}</td>
            <td>${Number(m.status) === 1 ? '<span class="ad-badge on">正常</span>' : '<span class="ad-badge off">已停用</span>'}</td>
            <td class="ad-muted">${fmtDay(m.created_at)}</td>
          </tr>`).join('') || '<tr><td colspan="7" class="ad-muted">没有成员</td></tr>'}</tbody>
        </table>

        <div class="ad-sub-h">宠物 <span class="cnt">${pets.length}</span></div>
        <table class="ad-mini">
          <thead><tr><th>归属</th><th>宠物</th><th>等级</th><th>经验</th><th>饱食</th><th>心情</th><th>清洁</th><th>领养时间</th></tr></thead>
          <tbody>${pets.map((p) => `<tr>
            <td>${esc(p.child_nickname)}</td>
            <td>${esc(p.pet_name || p.template_name)}</td>
            <td class="num">Lv.${p.level}</td>
            <td class="num">${num(p.exp)}</td>
            <td class="num">${p.satiety}</td>
            <td class="num">${p.mood}</td>
            <td class="num">${p.clean}</td>
            <td class="ad-muted">${fmtDay(p.adopted_at)}</td>
          </tr>`).join('') || '<tr><td colspan="8" class="ad-muted">还没有宠物</td></tr>'}</tbody>
        </table>

        <div class="ad-sub-h">最近积分流水 <span class="cnt">${txs.length}</span></div>
        <table class="ad-mini">
          <thead><tr><th>时间</th><th>变动</th><th>余额</th><th>类型</th><th>说明</th></tr></thead>
          <tbody>${txs.map((t) => `<tr>
            <td class="ad-muted">${fmtTime(t.biz_at || t.created_at)}</td>
            <td class="num" style="color:${Number(t.delta) >= 0 ? '#1f9d63' : '#d8443d'}">${Number(t.delta) > 0 ? '+' : ''}${num(t.delta)}</td>
            <td class="num">${num(t.balance_after)}</td>
            <td>${esc(t.type)}</td>
            <td>${esc(t.remark || t.rule_name_snapshot || '')}</td>
          </tr>`).join('') || '<tr><td colspan="5" class="ad-muted">没有流水</td></tr>'}</tbody>
        </table>

        ${logs.length ? `<div class="ad-sub-h">平台操作记录 <span class="cnt">${logs.length}</span></div>
        <table class="ad-mini">
          <thead><tr><th>时间</th><th>管理员</th><th>操作</th></tr></thead>
          <tbody>${logs.map((l) => `<tr>
            <td class="ad-muted">${fmtTime(l.created_at)}</td>
            <td>${esc(l.admin_name)}</td>
            <td>${actionName(l.action)}</td>
          </tr>`).join('')}</tbody>
        </table>` : ''}
      `;
      const bodyEl = document.querySelector('#ad-mask .ad-sheet-bd');
      if (bodyEl) bodyEl.innerHTML = body;
    } catch (e) {
      toast(e.message, true);
      closeModal();
    }
  }

  function actionName(a) {
    const m = {
      'family.disable': '停用家庭',
      'family.enable': '恢复家庭',
      'family.reset_owner_password': '重置主家长密码',
      'admin.change_password': '修改自己的密码',
    };
    return m[a] || a;
  }

  // ---------------- 禁用 / 启用 ----------------
  function toggleFamily(f) {
    const on = Number(f.status) === 1;
    const to = on ? 0 : 1;
    const body = on
      ? `<div class="ad-tip">停用后，这个家庭的<b>所有账号立即无法登录</b>（已登录的会被踢下线），
           商城、答题、宠物等接口一并拒绝。数据不会被删除，随时可以恢复。</div>
         <div class="ad-kv" style="margin-top:14px">
           <div><div class="k">家庭</div><div class="v">${esc(f.name)}</div></div>
           <div><div class="k">家庭码</div><div class="v">${esc(f.invite_code)}</div></div>
           <div><div class="k">成员</div><div class="v">${num(f.parent_count)} 大 / ${num(f.child_count)} 小</div></div>
         </div>`
      : `<div class="ad-tip">恢复后，该家庭的全部账号可以正常登录，数据与停用前一致。</div>
         <div class="ad-kv" style="margin-top:14px">
           <div><div class="k">家庭</div><div class="v">${esc(f.name)}</div></div>
           <div><div class="k">家庭码</div><div class="v">${esc(f.invite_code)}</div></div>
         </div>`;
    sheet({
      title: on ? '停用家庭' : '恢复家庭',
      small: true,
      body,
      footer: `<button class="btn btn-ghost" id="t_cancel">取消</button>
               <button class="btn ${on ? 'btn-danger' : 'btn-primary'}" id="t_ok">${on ? '确认停用' : '确认恢复'}</button>`,
    });
    $('#t_cancel').onclick = closeModal;
    $('#t_ok').onclick = async () => {
      const btn = $('#t_ok');
      btn.disabled = true; btn.textContent = '处理中…';
      try {
        await api('PATCH', '/families/' + f.id, { status: to });
        closeModal();
        toast(on ? '已停用该家庭' : '已恢复该家庭');
        await loadFamilies();
        await api('GET', '/stats').then((s) => { state.stats = s; paintStats(); }).catch(() => {});
      } catch (e) {
        toast(e.message, true);
        btn.disabled = false; btn.textContent = on ? '确认停用' : '确认恢复';
      }
    };
  }

  // ---------------- 重置主家长密码 ----------------
  function openResetPwd(f) {
    sheet({
      title: '重置主家长密码',
      small: true,
      body: `
        <div class="ad-tip">给「${esc(f.name)}」的主家长设置一个新的登录密码。
          <b>留空则由系统生成一个随机密码</b>（推荐）。重置后原密码立即失效。</div>
        <div class="ad-field" style="margin-top:14px">
          <label>新密码（可选，至少 8 位，需含字母和数字）</label>
          <input id="rp_pwd" class="ad-input" placeholder="留空自动生成" autocomplete="new-password" />
        </div>
        <div class="ad-err" id="rp_err"></div>`,
      footer: `<button class="btn btn-ghost" id="rp_cancel">取消</button>
               <button class="btn btn-primary" id="rp_ok">确认重置</button>`,
    });
    $('#rp_cancel').onclick = closeModal;
    $('#rp_ok').onclick = async () => {
      const pwd = $('#rp_pwd').value.trim();
      const errEl = $('#rp_err');
      if (pwd && pwd.length < 8) {
        errEl.textContent = '密码至少 8 位'; errEl.classList.add('show'); return;
      }
      const btn = $('#rp_ok');
      btn.disabled = true; btn.textContent = '重置中…';
      try {
        const d = await api('POST', '/families/' + f.id + '/reset-owner-password', pwd ? { password: pwd } : {});
        showPwdResult(f, d);
        await loadFamilies();
      } catch (e) {
        errEl.textContent = e.message; errEl.classList.add('show');
        btn.disabled = false; btn.textContent = '确认重置';
      }
    };
  }

  function showPwdResult(f, d) {
    sheet({
      title: '密码已重置',
      small: true,
      body: `
        <div class="ad-tip">「${esc(f.name)}」的主家长 <b>${esc(d.ownerNickname)}</b> 的新密码：</div>
        <div class="ad-pwd-shown">
          <code id="pw_val">${esc(d.password)}</code>
          <button class="btn btn-ghost btn-sm" id="pw_copy">复制</button>
        </div>
        <div class="ad-tip">${d.generated ? '这是系统生成的随机密码。' : '这是你刚才设置的密码。'}
          <b>关闭后无法再次查看</b>，请立即告知家长并提醒他登录后自行修改。</div>`,
      footer: '<button class="btn btn-primary" id="pw_done">我已记下</button>',
    });
    $('#pw_done').onclick = closeModal;
    $('#pw_copy').onclick = async () => {
      const txt = d.password;
      try {
        await navigator.clipboard.writeText(txt);
        toast('已复制到剪贴板');
      } catch (_) {
        // 非 HTTPS / 旧浏览器：退回手工选中
        const el = $('#pw_val');
        const r = document.createRange();
        r.selectNodeContents(el);
        const sel = window.getSelection();
        sel.removeAllRanges(); sel.addRange(r);
        toast('已选中，请按 Ctrl+C 复制');
      }
    };
  }

  // ---------------- 修改自己的密码 ----------------
  function openChangePwd() {
    sheet({
      title: '修改管理员密码',
      small: true,
      body: `
        <div class="ad-field"><label>原密码</label>
          <input id="cp_old" class="ad-input" type="password" autocomplete="current-password" /></div>
        <div class="ad-field"><label>新密码（至少 8 位，需含字母和数字）</label>
          <input id="cp_new" class="ad-input" type="password" autocomplete="new-password" /></div>
        <div class="ad-field"><label>确认新密码</label>
          <input id="cp_new2" class="ad-input" type="password" autocomplete="new-password" /></div>
        <div class="ad-err" id="cp_err"></div>`,
      footer: `<button class="btn btn-ghost" id="cp_cancel">取消</button>
               <button class="btn btn-primary" id="cp_ok">保存</button>`,
    });
    $('#cp_cancel').onclick = closeModal;
    $('#cp_ok').onclick = async () => {
      const oldPwd = $('#cp_old').value, n1 = $('#cp_new').value, n2 = $('#cp_new2').value;
      const errEl = $('#cp_err');
      const bad = (m) => { errEl.textContent = m; errEl.classList.add('show'); };
      if (!oldPwd || !n1) return bad('请填写原密码和新密码');
      if (n1.length < 8) return bad('新密码至少 8 位');
      if (!/[A-Za-z]/.test(n1) || !/[0-9]/.test(n1)) return bad('新密码需同时包含字母和数字');
      if (n1 !== n2) return bad('两次输入的新密码不一致');
      const btn = $('#cp_ok');
      btn.disabled = true; btn.textContent = '保存中…';
      try {
        await api('POST', '/change-password', { oldPassword: oldPwd, newPassword: n1 });
        closeModal();
        toast('密码已修改，请用新密码重新登录');
        setTimeout(() => logout(false), 900);
      } catch (e) {
        bad(e.message);
        btn.disabled = false; btn.textContent = '保存';
      }
    };
  }

  // ---------------- 启动 ----------------
  async function boot() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(LS) || 'null'); } catch (_) { saved = null; }
    if (saved && saved.token) {
      saveSession(saved.token, saved.admin);
      try {
        const me = await api('GET', '/me');
        state.admin = me || saved.admin;
        saveSession(state.token, state.admin);
        await enterApp();
        return;
      } catch (e) {
        // Token 失效：api() 已处理 401 跳转，这里兜住其他异常
        if (state.token) { toast(e.message, true); renderLogin(e.message); }
        return;
      }
    }
    renderLogin('');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
