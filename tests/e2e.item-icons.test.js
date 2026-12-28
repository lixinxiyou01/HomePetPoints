/* 商城道具图标 E2E 回归（jsdom + 资产检查）
 * 校验：
 *   1) 23 个道具的 512 / 128 图标资产齐全
 *   2) /api/items 与 /api/items/inventory 都返回 avatar_key
 *   3) 商城渲染成卡片网格，每张卡片有图标 img 且指向存在的文件
 *   4) avatar_key 缺失时回退 emoji（伪造一条无图道具）
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.item-icons.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');

const BASE = process.env.HPP_BASE || 'http://localhost:3200';
const HTML = fs.readFileSync(path.join(__dirname, '..', 'public/index.html'), 'utf8');
const ZODIAC = fs.readFileSync(path.join(__dirname, '..', 'public/js/zodiac.js'), 'utf8');
const APP = fs.readFileSync(path.join(__dirname, '..', 'public/js/app.js'), 'utf8');
const ART = path.join(__dirname, '..', 'public/assets/items');

const CODES = ['fish', 'milk', 'cake', 'carrot', 'apple', 'pudding', 'bone', 'can', 'tart',
  'soap', 'ball', 'nest', 'comb', 'yarn', 'shampoo', 'frisbee', 'musicbox',
  'suit_winter', 'suit_hero', 'suit_astronaut', 'suit_christmas', 'suit_student', 'suit_princess', 'suit_hanfu', 'suit_evening', 'dye'];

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
  console.log('=== 商城道具图标测试 ===');

  // 1) 资产
  let missing = [];
  for (const c of CODES) {
    for (const suf of ['', '@128']) {
      const f = path.join(ART, c + suf + '.png');
      if (!fs.existsSync(f) || fs.statSync(f).size < 1024) missing.push(path.basename(f));
    }
  }
  check('24 道具 × 2 尺寸图标齐全', missing.length === 0, missing.join(','));

  // 2) 准备孩子会话
  const ts = Date.now() + Math.floor(Math.random() * 1000);
  const reg = await api('POST', '/auth/register', { nickname: 'IC' + ts, password: 'Admin@123', familyName: 'IC' + ts });
  const child = (await api('POST', '/members/child', {
    nickname: '小图', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, reg.data.token)).data;
  await api('POST', '/points/adjust', {
    childId: child.id, delta: 800, reason: '测试充值', idempotencyKey: 'ic_' + ts,
  }, reg.data.token);
  const login = (await api('POST', '/auth/child-login', { inviteCode: reg.data.family.inviteCode, avatarKey: 'rat' })).data;
  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_login = (await api('GET', '/pets/first-pick', null, login.token)).data;
  if (__fp_login && __fp_login.available && __fp_login.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_login.options[0].id }, login.token);
  }
  check('准备孩子会话', !!login.token);

  // 3) 接口字段
  const items = (await api('GET', '/items', null, login.token)).data;
  check('商城返回 28 个道具', items.length === 28, items.length);
  const noKey = items.filter((i) => !i.avatar_key);
  check('每个道具都有 avatar_key', noKey.length === 0, noKey.map((i) => i.code).join(','));
  const badKey = items.filter((i) => !fs.existsSync(path.join(ART, i.avatar_key + '@128.png')));
  check('avatar_key 都能对上图标文件', badKey.length === 0, badKey.map((i) => i.avatar_key).join(','));

  // 买一套套装，验证背包也带图标（单件配饰已下架，装扮分类现在只有套装）
  const suit = items.find((i) => i.code === 'suit_astronaut');
  const bought = await api('POST', '/items/' + suit.id + '/buy', { idempotencyKey: 'buysuit_' + ts }, login.token);
  check('购买宇航服成功', bought.code === 0, JSON.stringify(bought).slice(0, 90));
  const inv = (await api('GET', '/items/inventory', null, login.token)).data;
  check('背包接口返回 avatar_key', inv.length > 0 && inv.every((i) => i.avatar_key), JSON.stringify(inv.map((i) => i.avatar_key)));

  // 4) 商城页面渲染
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });

  const dom = new JSDOM(HTML, {
    url: BASE + '/#/c/shop', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = dom.window;
  w.fetch = (u, o) => fetch(String(u).startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: login.token, user: login.user, family: login.family }));
  w.eval(ZODIAC); w.eval(APP);
  await sleep(1200);

  const doc = w.document;
  const cards = doc.querySelectorAll('.item-card');
  check('商城渲染 28 张道具卡片', cards.length === 28, cards.length);
  const imgs = doc.querySelectorAll('.item-card img.item-img');
  check('每张卡片都带图标', imgs.length === 28, imgs.length);
  const badSrc = Array.from(imgs).filter((im) => !/^\/assets\/items\/[a-z_]+@128\.png$/.test(im.getAttribute('src')));
  check('图标 src 指向道具资产', badSrc.length === 0, badSrc.slice(0, 3).map((b) => b.getAttribute('src')).join(','));
  check('分类页签显示 5 类', doc.querySelectorAll('#item_list .inv-tab').length === 5, doc.querySelectorAll('#item_list .inv-tab').length);
  // 属性展示：food/supply 卡片显示效果属性，wear/appearance 不显示
  const consumCount = items.filter((i) => ['food', 'clean', 'toy'].includes(i.category)).length;
  const attrBoxes = doc.querySelectorAll('#item_list .it-attrs');
  check('食物+清洁+玩具卡片都含属性区', attrBoxes.length === consumCount, attrBoxes.length + ' vs ' + consumCount);
  const findCard = (code) => { const it = items.find((i) => i.code === code); if (!it) return null; const b = doc.querySelector('#item_list .item-card [data-buy="' + it.id + '"]'); return b ? b.closest('.item-card') : null; };
  const tartCard = findCard('tart');
  check('蛋挞(食品)显示饱食/心情/经验', !!tartCard && /饱食\+64/.test(tartCard.textContent) && /心情\+19/.test(tartCard.textContent) && /经验\+22/.test(tartCard.textContent), tartCard ? (tartCard.querySelector('.it-attrs') || {}).textContent : 'no card');
  const soapCard = findCard('soap');
  check('香皂(用品)显示清洁属性', !!soapCard && /清洁\+13/.test(soapCard.textContent), soapCard ? (soapCard.querySelector('.it-attrs') || {}).textContent : 'no card');
  const suitCard = findCard('suit_astronaut');
  check('装扮卡片不显示属性区', !!suitCard && !suitCard.querySelector('.it-attrs'), suitCard ? 'has .it-attrs' : 'no card');
  // 点「装扮」页签 → 仅该类面板可见，其余隐藏
  const shopWearTab = Array.from(doc.querySelectorAll('#item_list .inv-tab')).find(t => t.dataset.cat === 'wear');
  if (shopWearTab) {
    shopWearTab.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await sleep(100);
    const wearPanel = doc.querySelector('#shop_cat_panels .shop-cat-panel[data-panel="wear"]');
    const foodPanel = doc.querySelector('#shop_cat_panels .shop-cat-panel[data-panel="food"]');
    check('点「装扮」页签后切到该类面板', shopWearTab.classList.contains('on') && wearPanel.style.display !== 'none' && foodPanel.style.display === 'none',
      `wear.on=${shopWearTab.classList.contains('on')} wearDisp=${wearPanel.style.display} foodDisp=${foodPanel.style.display}`);
  }
  check('epic 道具带稀有度边框', !!doc.querySelector('.item-card.rar-epic'));
  // 背包已转移到宠物页：单独渲染宠物页验证图标
  const petDom = new JSDOM(HTML, {
    url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const pw = petDom.window;
  pw.fetch = (u, o) => fetch(String(u).startsWith('http') ? u : BASE + u, o);
  pw.localStorage.setItem('hpp_store', JSON.stringify({ token: login.token, user: login.user, family: login.family }));
  pw.eval(ZODIAC); pw.eval(APP);
  await sleep(1200);
  const petInvImgs = pw.document.querySelectorAll('#inv_list img.item-img');
  check('宠物页背包也带图标', petInvImgs.length >= 1, petInvImgs.length);
  const invTabs = pw.document.querySelectorAll('#inv_list .inv-tab');
  check('背包有分类页签（全部/食品/清洁用品/玩具/装扮/外观）', invTabs.length === 6, invTabs.length);
  check('分类页签带数量徽标', Array.from(invTabs).every(t => t.querySelector('.inv-n')), '');
  // 点「装扮」页签 → 过滤后只显示装扮类
  const wearTab = Array.from(invTabs).find(t => t.dataset.cat === 'wear');
  const allCount = Number(pw.document.querySelector('#inv_list .inv-tab[data-cat="all"] .inv-n').textContent);
  if (wearTab && allCount > 0) {
    wearTab.dispatchEvent(new pw.MouseEvent('click', { bubbles: true }));
    await sleep(150);
    const shown = pw.document.querySelectorAll('#inv_items .item-row').length;
    check('点「装扮」页签后列表被过滤', shown >= 1 && shown <= allCount, shown + '/' + allCount);
  }
  pw.close();

  // 5) 图片可达
  const codes = Array.from(imgs).map((im) => im.getAttribute('src'));
  let notFound = [];
  for (const src of codes) {
    const r = await fetch(BASE + src);
    if (r.status !== 200) notFound.push(src + ':' + r.status);
  }
  check('所有图标文件 HTTP 200', notFound.length === 0, notFound.join(','));

  // 6) 无图回退
  const dom2 = new JSDOM(HTML, {
    url: BASE + '/#/c/shop', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w2 = dom2.window;
  const fakeItems = [{ code: 'ghost', name: '无图道具', category: 'supply', price: 5, rarity: 'common', avatar_key: '', description: '测试回退' }];
  w2.fetch = (u, o) => {
    const url = String(u);
    if (url.includes('/api/items/inventory')) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ code: 0, data: [] }) });
    if (url.endsWith('/api/items')) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ code: 0, data: fakeItems }) });
    return fetch(url.startsWith('http') ? url : BASE + url, o);
  };
  w2.localStorage.setItem('hpp_store', JSON.stringify({ token: login.token, user: login.user, family: login.family }));
  w2.eval(ZODIAC); w2.eval(APP);
  await sleep(1100);
  const fb = w2.document.querySelector('.item-card .it-fb');
  check('avatar_key 为空时回退 emoji', !!fb && fb.textContent.trim().length > 0, fb ? fb.textContent : 'none');
  check('回退时不产生 img 请求', w2.document.querySelectorAll('.item-card img.item-img').length === 0);

  check('无脚本错误', errs.length === 0, errs.join(' | '));

  w.close(); w2.close();
  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
