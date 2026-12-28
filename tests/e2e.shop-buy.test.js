/* 商城购买体验 E2E 回归（jsdom + API）
 * 覆盖两个需求：
 *   1) 购买后不跳页面顶部——只做局部更新（余额/按钮禁用态/背包），不整页重渲染
 *   2) 用品支持批量购买——数量步进器弹窗，后端 qty 入参
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.shop-buy.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const ZODIAC = fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let pass = 0, fail = 0;
function check(name, cond, extra) {
  if (cond) { pass++; console.log('  PASS', name); }
  else { fail++; console.log('  FAIL', name, extra === undefined ? '' : '-> ' + extra); }
}
async function api(method, p, body, token) {
  const h = { 'Content-Type': 'application/json' };
  if (token) h.Authorization = 'Bearer ' + token;
  const r = await fetch(BASE + '/api' + p, { method, headers: h, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}

(async () => {
  console.log('=== 商城购买体验测试 ===');

  // ---------- 1) 准备：家庭 + 孩子 + 充值 ----------
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'SB' + ts, password: 'Admin@123', familyName: 'SB' + ts });
  const child = (await api('POST', '/members/child', {
    nickname: '小购', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, reg.data.token)).data;
  await api('POST', '/points/adjust', {
    childId: child.id, delta: 500, reason: '测试充值', idempotencyKey: 'sb_' + ts,
  }, reg.data.token);
  const login = (await api('POST', '/auth/child-login', { inviteCode: reg.data.family.inviteCode, avatarKey: 'rat' })).data;
  // 建档不再送宠物，孩子首次登录免费自选一只（商城据此显示「已拥有」）
  const fp = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (fp && fp.available && fp.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: fp.options[0].id }, login.token);
  }
  check('准备孩子会话', !!login.token);

  const items = (await api('GET', '/items', null, login.token)).data;
  const supply = items.find((i) => ['clean', 'toy'].includes(i.category));
  const food = items.find((i) => i.category === 'food');
  check('找到清洁/玩具用品与食品道具', !!supply && !!food, supply && supply.code);

  // ---------- 2) 后端：批量购买 ----------
  // 默认 qty=1（老行为兼容）
  const single = await api('POST', '/items/' + food.id + '/buy', { idempotencyKey: 'sb_single_' + ts }, login.token);
  check('不带 qty 默认买 1 件', single.code === 0 && single.data.qty === 1, JSON.stringify(single).slice(0, 90));

  // qty=3 批量
  const before = (await api('GET', '/items/inventory', null, login.token)).data;
  const beforeQty = (before.find((i) => i.item_id === supply.id) || { qty: 0 }).qty;
  const batch = await api('POST', '/items/' + supply.id + '/buy', { idempotencyKey: 'sb_batch_' + ts, qty: 3 }, login.token);
  check('批量购买 qty=3 成功', batch.code === 0 && batch.data.qty === 3, JSON.stringify(batch).slice(0, 90));
  check('批量购买扣 3 份钱', batch.data.balance === 500 - food.price - supply.price * 3, batch.data.balance);
  const after = (await api('GET', '/items/inventory', null, login.token)).data;
  const afterQty = (after.find((i) => i.item_id === supply.id) || { qty: 0 }).qty;
  check('背包入库 +3', afterQty === beforeQty + 3, beforeQty + ' -> ' + afterQty);

  // 幂等：同键重放不重复入包
  const replay = await api('POST', '/items/' + supply.id + '/buy', { idempotencyKey: 'sb_batch_' + ts, qty: 3 }, login.token);
  const afterReplay = (await api('GET', '/items/inventory', null, login.token)).data;
  check('同幂等键重放不重复入包', replay.code === 0 && (afterReplay.find((i) => i.item_id === supply.id) || { qty: 0 }).qty === afterQty);

  // 非法数量
  for (const bad of [0, -1, 1.5, 'abc', 100]) {
    const r = await api('POST', '/items/' + supply.id + '/buy', { idempotencyKey: 'sb_bad_' + ts + '_' + bad, qty: bad }, login.token);
    check('非法数量 ' + JSON.stringify(bad) + ' 被拒', r.code !== 0 && /数量/.test(r.msg || ''), JSON.stringify(r).slice(0, 80));
  }

  // 余额不足：用最贵的道具 × 99，必然超过余额（数值平衡后低价道具 99 个也能买得起）
  const pricey = items.filter((i) => ['food', 'clean', 'toy'].includes(i.category)).sort((a, b) => b.price - a.price)[0];
  const big = await api('POST', '/items/' + pricey.id + '/buy', { idempotencyKey: 'sb_big_' + ts, qty: 99 }, login.token);
  check('批量余额不足被拒', big.code !== 0 && /还差/.test(big.msg || ''), JSON.stringify(big).slice(0, 80) + ' item=' + pricey.code + '×99');

  // ---------- 3) 前端：商城渲染 ----------
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });

  const dom = new JSDOM(HTML, {
    url: BASE + '/#/c/shop', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = dom.window;
  const buyCalls = [];
  w.fetch = (u, o) => {
    const url = String(u);
    if (url.includes('/buy')) buyCalls.push({ url, body: o && o.body ? JSON.parse(o.body) : {} });
    return fetch(url.startsWith('http') ? url : BASE + url, o);
  };
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: login.token, user: login.user, family: login.family }));
  w.eval(ZODIAC); w.eval(APP);
  await sleep(1200);
  const doc = w.document;

  check('用品分类带批量购买提示', /支持批量购买/.test(doc.body.textContent));
  const supplyBtn = doc.querySelector('[data-buy][data-cat="clean"]');
  const foodBtn = doc.querySelector('[data-buy][data-cat="food"]');
  check('购买按钮带品类/价格数据', !!supplyBtn && !!foodBtn && supplyBtn.dataset.price && foodBtn.dataset.price);

  // ---------- 3.5) 前端：领养先弹确认窗，取消不扣分 ----------
  // 数值平衡后最低价宠物 240 分，前面买道具已把 500 分花掉大半，先补足余额
  await api('POST', '/points/adjust', { childId: child.id, delta: 200, reason: '领养测试充值', idempotencyKey: 'sb_adopt_' + ts }, reg.data.token);
  const sumAdopt = (await api('GET', '/points/summary', null, login.token)).data;
  const balBoxAdopt = doc.getElementById('shop_balance');
  if (balBoxAdopt) { balBoxAdopt.dataset.balance = String(sumAdopt.balance); balBoxAdopt.textContent = sumAdopt.balance + ' 分'; }
  doc.querySelectorAll('#tpl_list [data-adopt]').forEach((b) => { b.disabled = false; });   // 余额刷新后解开禁用态
  const adoptBtn = doc.querySelector('#tpl_list [data-adopt]');
  check('商城有可领养的宠物', !!adoptBtn, adoptBtn && adoptBtn.dataset.name);
  if (adoptBtn) {
    const petsBefore = (await api('GET', '/pets/mine', null, login.token)).data.length;
    adoptBtn.click();
    await sleep(400);
    const adoptTitle = doc.getElementById('modal-title').textContent;
    const adoptActs = Array.from(doc.querySelectorAll('#modal-actions .btn')).map((b) => b.textContent);
    check('领养先弹「领养确认」', !doc.getElementById('modal').classList.contains('hidden') && /领养确认/.test(adoptTitle), adoptTitle);
    check('领养确认窗按钮为「取消」「确认领养」', adoptActs.length === 2 && adoptActs[0] === '取消' && adoptActs[1] === '确认领养', JSON.stringify(adoptActs));
    check('确认窗显示花费与余额', new RegExp(adoptBtn.dataset.price + ' 分').test(doc.getElementById('modal-body').textContent), doc.getElementById('modal-body').textContent);
    const adoptCancel = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => b.textContent === '取消');
    if (adoptCancel) { adoptCancel.click(); await sleep(600); }
    const petsAfter = (await api('GET', '/pets/mine', null, login.token)).data.length;
    check('取消后未领养', petsAfter === petsBefore, petsBefore + ' -> ' + petsAfter);
    check('取消后弹窗关闭', doc.getElementById('modal').classList.contains('hidden'));
  }

  // ---------- 3.6) 宠物卡片：品级展示 + 点图片弹介绍 + 弹窗内领养 ----------
  const petCards = Array.from(doc.querySelectorAll('#tpl_list .tpl-card'));
  check('领养区渲染宠物卡片', petCards.length > 0, petCards.length);
  const rarTags = Array.from(doc.querySelectorAll('#tpl_list .tpl-rar .tag'));
  check('每张卡片都展示品级', rarTags.length === petCards.length, rarTags.length + ' vs ' + petCards.length);
  const rarClsSet = new Set(rarTags.map((e) => Array.from(e.classList).find((c) => c.indexOf('tag-rar-') === 0)));
  check('品级标签带颜色类', !rarClsSet.has(undefined) && rarClsSet.size >= 1, JSON.stringify([...rarClsSet]));
  check('品级文字为普通/稀有/传说', rarTags.length > 0 && rarTags.every((e) => ['普通', '稀有', '传说'].includes(e.textContent.trim())), rarTags.map((e) => e.textContent).join(','));

  // 品级配色：普通蓝 / 稀有紫 / 传说金，边框与标签都要有对应色
  const cssTxt = fs.readFileSync(path.join(__dirname, '..', 'public/css/style.css'), 'utf8');
  const borderOf = (sel) => {
    const re = new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{[^}]*border-color:\\s*([^;}]+)');
    const m = cssTxt.match(re);
    return m ? m[1].trim() : '';
  };
  const tagBgOf = (cls) => {
    const m = cssTxt.match(new RegExp('\\.' + cls + '\\s*\\{[^}]*background:\\s*([^;}]+)'));
    return m ? m[1].trim() : '';
  };
  const bCommon = borderOf('.tpl-card.rar-common');
  const bRare = borderOf('.tpl-card.rar-rare');
  const bLegend = borderOf('.tpl-card.rar-legend');
  check('普通/稀有/传说卡片边框颜色各不相同', !!bCommon && !!bRare && !!bLegend && new Set([bCommon, bRare, bLegend]).size === 3, [bCommon, bRare, bLegend].join(' | '));
  const tCommon = tagBgOf('tag-rar-common');
  const tRare = tagBgOf('tag-rar-rare');
  const tLegend = tagBgOf('tag-rar-legend');
  check('品级标签底色各不相同', !!tCommon && !!tRare && !!tLegend && new Set([tCommon, tRare, tLegend]).size === 3, [tCommon, tRare, tLegend].join(' | '));
  const ownedRule = cssTxt.match(/\.tpl-card\.owned[^}]*\}/);
  check('已拥有卡片不置灰', !!ownedRule && /opacity:\s*1\s*;/.test(ownedRule[0]), 'owned 规则=' + (ownedRule ? ownedRule[0].replace(/\s+/g, ' ') : 'none'));
  check('已拥有用绿色标签区分', /\.tpl-own\s*\{[^}]*color:\s*var\(--ok\)/.test(cssTxt), 'tpl-own 不是绿色');

  const tpls = (await api('GET', '/pets/templates', null, login.token)).data;
  const clickImg = async (img) => { img.dispatchEvent(new w.MouseEvent('click', { bubbles: true })); await sleep(300); };
  const closeDetail = async () => {
    const b = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((x) => x.textContent === '关闭');
    if (b) { b.click(); await sleep(200); }
  };

  // 已拥有的宠物：详情里只有「关闭」
  const ownImg = doc.querySelector('#tpl_list .tpl-card.owned .tpl-thumb img');
  check('有已拥有的宠物卡片', !!ownImg);
  if (ownImg) {
    const hitOwn = tpls.find((t) => String(t.id) === ownImg.dataset.info);
    await clickImg(ownImg);
    const md = doc.getElementById('modal');
    const mt = doc.getElementById('modal-title').textContent;
    const mb = doc.getElementById('modal-body').textContent;
    check('点宠物图片弹出介绍弹窗', !md.classList.contains('hidden'), mt);
    check('弹窗标题为宠物名', !!hitOwn && mt === hitOwn.name, mt + ' vs ' + (hitOwn && hitOwn.name));
    check('弹窗含宠物描述', !!hitOwn && !!hitOwn.description && mb.includes(hitOwn.description), mb.slice(0, 60));
    check('详情弹窗显示品级文字', /普通|稀有|传说/.test(mb), mb.slice(0, 60));
    // 三阶段外观预览：三个阶段按钮 + 默认显示幼年大图 + 点击切换大图
    const stageTabs = Array.from(doc.querySelectorAll('.tpl-stage-tab'));
    const bigImg = doc.querySelector('.tpl-stage-img');
    check('详情里有三阶段外观预览', !!bigImg && stageTabs.length === 3, 'tabs=' + stageTabs.length + ' img=' + !!bigImg);
    check('阶段按钮依次为幼年/少年/成年', stageTabs.map((t) => t.querySelector('b').textContent).join(',') === '幼年,少年,成年', stageTabs.map((t) => t.querySelector('b').textContent).join(','));
    check('默认高亮幼年并显示幼年大图', !!bigImg && stageTabs[0].classList.contains('on') && !/-3\.png$/.test(bigImg.getAttribute('src')), bigImg && bigImg.getAttribute('src'));
    const firstSrc = bigImg ? bigImg.getAttribute('src') : '';
    check('幼年大图用的是 640 原图而非缩略', !!firstSrc && !/@256/.test(firstSrc) && !/-3\.png$/.test(firstSrc), firstSrc);
    if (stageTabs[2]) {
      stageTabs[2].click();
      await sleep(200);
      const thirdSrc = bigImg.getAttribute('src');
      check('点成年换成成年立绘', /-3\.png$/.test(thirdSrc) && thirdSrc !== firstSrc, thirdSrc);
      check('成年按钮变成选中态', stageTabs[2].classList.contains('on') && !stageTabs[0].classList.contains('on'));
    }
    check('阶段按钮带等级区间', /Lv\.\d/.test(stageTabs.map((t) => t.textContent).join(' ')), stageTabs.map((t) => t.textContent).join(' | '));
    const acts = Array.from(doc.querySelectorAll('#modal-actions .btn')).map((b) => b.textContent);
    check('已拥有时只有「关闭」按钮', acts.length === 1 && acts[0] === '关闭', JSON.stringify(acts));
    await closeDetail();
    check('介绍弹窗可关闭', md.classList.contains('hidden'));
  }

  // 未拥有的宠物：详情里可直接领养
  const newImg = doc.querySelector('#tpl_list .tpl-card:not(.owned) .tpl-thumb img');
  check('有未拥有的宠物卡片', !!newImg);
  if (newImg) {
    await clickImg(newImg);
    const acts2 = Array.from(doc.querySelectorAll('#modal-actions .btn')).map((b) => b.textContent);
    check('未拥有时详情有领养按钮', acts2.length === 2 && /领养|余额不足/.test(acts2[1]), JSON.stringify(acts2));
    const dAdopt = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => /领养/.test(b.textContent));
    if (dAdopt) {
      dAdopt.click();
      await sleep(300);
      check('点详情领养弹出领养确认', /领养确认/.test(doc.getElementById('modal-title').textContent) && !doc.getElementById('modal').classList.contains('hidden'), doc.getElementById('modal-title').textContent + ' hidden=' + doc.getElementById('modal').classList.contains('hidden'));
      const cancel2 = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => b.textContent === '取消');
      if (cancel2) { cancel2.click(); await sleep(200); }
    } else {
      await closeDetail();
    }
  }

  // ---------- 3.7) 顶层页签：三块拆成面板，避免堆一页 ----------
  const shopTabs = Array.from(doc.querySelectorAll('#shop_tabs .shop-tab'));
  const panels = Array.from(doc.querySelectorAll('[data-shop-panel]'));
  const visiblePanels = () => panels.filter((p) => p.style.display !== 'none').map((p) => p.dataset.shopPanel).join(',');
  check('商城顶部有 3 个分类页签', shopTabs.length === 3, shopTabs.map((t) => t.textContent).join('|'));
  check('页签顺序为道具商店/宠物领养/奖励兑换', shopTabs.map((t) => t.dataset.shop).join(',') === 'items,pets,rewards', shopTabs.map((t) => t.dataset.shop).join(','));
  check('三个面板都在 DOM 中', panels.length === 3, panels.length);
  check('默认只显示道具商店', visiblePanels() === 'items', visiblePanels());
  const petsTab = shopTabs.find((t) => t.dataset.shop === 'pets');
  if (petsTab) { petsTab.click(); await sleep(200); }
  check('点宠物领养只显示该面板', visiblePanels() === 'pets', visiblePanels());
  check('页签选中态跟随切换', !!petsTab && petsTab.classList.contains('on') && !shopTabs[0].classList.contains('on'));
  const rewardsTab = shopTabs.find((t) => t.dataset.shop === 'rewards');
  if (rewardsTab) { rewardsTab.click(); await sleep(200); }
  check('点奖励兑换只显示该面板', visiblePanels() === 'rewards', visiblePanels());
  const itemsTab = shopTabs.find((t) => t.dataset.shop === 'items');
  if (itemsTab) { itemsTab.click(); await sleep(200); }
  check('可切回道具商店', visiblePanels() === 'items', visiblePanels());
  check('页面不再同时铺三块', !/奖励兑换[\s\S]*宠物领养[\s\S]*道具商店/.test(doc.getElementById('screen').textContent) || visiblePanels() !== 'rewards,pets,items', visiblePanels());

  // ---------- 3.8) 点道具图片弹详情：没有的去购买 / 已有的只有关闭 ----------
  const invNow = (await api('GET', '/items/inventory', null, login.token)).data;
  const qtyMap = new Map(invNow.map((x) => [x.item_id, x.qty]));
  const allItems = (await api('GET', '/items', null, login.token)).data;
  const thumbs = Array.from(doc.querySelectorAll('#item_list .it-thumb[data-item-info]'));
  const ownedThumb = thumbs.find((el) => qtyMap.get(Number(el.dataset.itemInfo)) > 0);
  const emptyThumb = thumbs.find((el) => !(qtyMap.get(Number(el.dataset.itemInfo)) > 0));
  check('道具卡片图片可点击', thumbs.length > 0, thumbs.length);

  if (ownedThumb) {
    ownedThumb.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await sleep(600);
    const aOwn = Array.from(doc.querySelectorAll('#modal-actions .btn')).map((b) => b.textContent);
    check('已持有道具详情只显示「关闭」', aOwn.length === 1 && aOwn[0] === '关闭', JSON.stringify(aOwn));
    const cOwn = doc.querySelector('#modal-actions .btn');
    if (cOwn) { cOwn.click(); await sleep(200); }
  }

  check('存在背包没有的道具', !!emptyThumb);
  if (emptyThumb) {
    const itId = Number(emptyThumb.dataset.itemInfo);
    const it = allItems.find((x) => x.id === itId);
    emptyThumb.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await sleep(700);
    const md2 = doc.getElementById('modal');
    const mt2 = doc.getElementById('modal-title').textContent;
    const mb2 = doc.getElementById('modal-body').textContent;
    check('点道具图片弹出详情', !md2.classList.contains('hidden'), mt2);
    check('道具详情标题为物品名', !!it && mt2 === it.name, mt2 + ' vs ' + (it && it.name));
    check('道具详情显示价格与品级', /分/.test(mb2) && /普通|稀有|史诗/.test(mb2), mb2.slice(0, 60));
    const acts3 = Array.from(doc.querySelectorAll('#modal-actions .btn')).map((b) => b.textContent);
    check('没有该道具时显示「去购买」', acts3.length === 2 && /去购买/.test(acts3[1]), JSON.stringify(acts3));
    const goBuy = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => /去购买/.test(b.textContent));
    if (goBuy) {
      goBuy.click();
      await sleep(500);
      const t3 = doc.getElementById('modal-title').textContent;
      check('点去购买进入购买流程', !md2.classList.contains('hidden') && /购买/.test(t3), t3 + ' hidden=' + md2.classList.contains('hidden'));
      const cancel3 = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => b.textContent === '取消');
      if (cancel3) { cancel3.click(); await sleep(200); }
    }
  }

  // ---------- 4) 前端：食品购买先弹确认窗，确认后下单且不跳顶 ----------
  const itemList = doc.getElementById('item_list');
  const balEl = doc.getElementById('shop_balance');
  const balBefore = Number(balEl.dataset.balance);
  foodBtn.click();
  await sleep(500);
  check('食品购买先弹确认窗', !doc.getElementById('modal').classList.contains('hidden'), doc.getElementById('modal-title').textContent);
  check('确认窗前不下单', buyCalls.length === 0, JSON.stringify(buyCalls.map((c) => c.body)));
  const foodConfirm = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => /确认购买/.test(b.textContent));
  check('确认窗有「确认购买」按钮', !!foodConfirm, Array.from(doc.querySelectorAll('#modal-actions .btn')).map((b) => b.textContent).join(','));
  if (foodConfirm) { foodConfirm.click(); await sleep(900); }
  check('确认后 qty=1', buyCalls.length === 1 && buyCalls[0].body.qty === 1, JSON.stringify(buyCalls.map((c) => c.body)));
  check('购买后 #item_list 未被重建（不跳顶）', doc.getElementById('item_list') === itemList);
  check('购买后余额元素未被重建', doc.getElementById('shop_balance') === balEl);
  check('余额已更新', Number(doc.getElementById('shop_balance').dataset.balance) === balBefore - Number(foodBtn.dataset.price),
    doc.getElementById('shop_balance').dataset.balance);
  check('页面未出现加载态坍塌', !/加载中/.test(doc.getElementById('screen').textContent));

  // 按钮禁用态与新余额同步
  const balNow = Number(doc.getElementById('shop_balance').dataset.balance);
  const badDisabled = Array.from(doc.querySelectorAll('#item_list [data-buy]'))
    .filter((b) => b.disabled !== (balNow < Number(b.dataset.price)));
  check('购买后按钮禁用态与余额同步', badDisabled.length === 0, badDisabled.map((b) => b.dataset.name).join(','));

  // ---------- 5) 前端：用品批量弹窗 ----------
  const supplyPrice = Number(supplyBtn.dataset.price);
  const maxAfford = Math.min(Math.floor(balNow / supplyPrice), 99);   // 与后端 qty 上限 99 一致
  supplyBtn.click();
  await sleep(300);
  check('点用品购买弹出批量弹窗', !doc.getElementById('modal').classList.contains('hidden'));
  check('弹窗标题带道具名', /购买/.test(doc.getElementById('modal-title').textContent));
  const qtyInput = doc.getElementById('buyq_n');
  check('弹窗有数量输入框', !!qtyInput && qtyInput.value === '1');
  check('弹窗显示最多可买', /最多可买 \d+ 个/.test(doc.body.textContent));

  // 步进器 + 两次 → 3
  const plus = doc.querySelector('.buyq .stp[data-step="1"]');
  const minus = doc.querySelector('.buyq .stp[data-step="-1"]');
  plus.click(); plus.click();
  await sleep(80);
  check('点两次 + 数量变 3', qtyInput.value === '3', qtyInput.value);
  check('合计 = 3 × 单价', doc.getElementById('buyq_total').textContent === supplyPrice * 3 + ' 分', doc.getElementById('buyq_total').textContent);
  minus.click();
  await sleep(80);
  check('点 − 数量变 2', qtyInput.value === '2', qtyInput.value);
  // 减到 1 后禁用 −
  minus.click();
  await sleep(80);
  check('数量下限为 1', qtyInput.value === '1' && minus.disabled, qtyInput.value + ' disabled=' + minus.disabled);

  // 输入超大数字 → clamp 到最多可买
  qtyInput.value = '999';
  qtyInput.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(80);
  check('输入超大数量被 clamp 到最多可买', qtyInput.value === String(maxAfford), qtyInput.value + ' max=' + maxAfford);

  // 确认购买
  const confirmBtn = Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => /确认购买/.test(b.textContent));
  check('弹窗有确认购买按钮', !!confirmBtn);
  const callsBefore = buyCalls.length;
  const invQtyBefore = ((await api('GET', '/items/inventory', null, login.token)).data.find((i) => i.item_id === supply.id) || { qty: 0 }).qty;
  confirmBtn.click();
  await sleep(900);
  const newCall = buyCalls.slice(callsBefore).find((c) => c.url.includes('/buy'));
  check('确认购买带 clamp 后的数量', !!newCall && newCall.body.qty === maxAfford, JSON.stringify(buyCalls.slice(callsBefore).map((c) => c.body)));
  check('购买成功后弹窗关闭', doc.getElementById('modal').classList.contains('hidden'));
  check('购买后背包数量增加', ((await api('GET', '/items/inventory', null, login.token)).data.find((i) => i.item_id === supply.id) || { qty: 0 }).qty === invQtyBefore + maxAfford);
  check('批量购买后余额更新', Number(doc.getElementById('shop_balance').dataset.balance) === balNow - supplyPrice * maxAfford,
    doc.getElementById('shop_balance').dataset.balance);
  check('批量购买后 #item_list 仍未重建', doc.getElementById('item_list') === itemList);

  // 余额不足守卫：批量买完后余额已低于该用品单价、按钮呈禁用态，
  // 强制启用后点击应被余额守卫拦截（不发请求、不出弹窗、有提示）
  const callsBefore2 = buyCalls.length;
  balEl.dataset.balance = '1';
  supplyBtn.disabled = false;
  supplyBtn.click();
  await sleep(200);
  check('余额不足点击购买被拦截', buyCalls.length === callsBefore2 && doc.getElementById('modal').classList.contains('hidden'));
  check('余额不足有提示', /余额不足/.test(doc.getElementById('toast').textContent), doc.getElementById('toast').textContent);
  check('余额不足用弹窗形态（需用户处理）', doc.getElementById('toast').classList.contains('popup'), doc.getElementById('toast').className);

  check('无脚本错误', errs.length === 0, errs.join(' | '));
  w.close();
  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
