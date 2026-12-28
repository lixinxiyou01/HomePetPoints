/* 徽章系统 E2E 回归（jsdom）
 * 覆盖：12 枚徽章定义、孩子「我的」页徽章墙渲染、三级判定（积分赢家/小富翁 金）、
 *       未解锁灰显、新徽章提示、已读清红点、家长开关（关闭后孩子不可见）、设置页开关渲染。
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.badges.test.js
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

async function renderPage(token, user, family, hash) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + hash, runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token, user, family }));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(1000);
  return { w, doc: w.document, errs };
}

(async () => {
  console.log('=== 徽章系统测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 1. 造数据：家长 + 孩子 + 5000 分（积分赢家/小富翁 应达金级）
  const reg = await api('POST', '/auth/register', { nickname: 'BP' + ts, password: 'Admin@123', familyName: 'BF' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '星星', grade: 2, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 5000, reason: '测试', idempotencyKey: 'bg_' + ts }, parentToken);

  // 2. 家长徽章开关列表（数量随 badge_def 变化，不写死）
  const st = await api('GET', '/badges/settings', null, parentToken);
  const total = (st.data || []).length;
  check('家长拿到全部徽章开关', st.code === 0 && total >= 18, 'total=' + total);

  // 3. 孩子登录 + 「我的」页徽章墙
  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;
  let { w, doc, errs } = await renderPage(login.token, login.user, login.family, '/#/c/mine');
  check('我的页无 JS 错误', errs.length === 0, errs[0]);
  const grid = doc.querySelector('.badge-grid');
  check('徽章墙存在', !!grid);
  const items = doc.querySelectorAll('.badge-item');
  check('渲染全部徽章', items.length === total, items.length + '/' + total);

  const pw = doc.querySelector('[data-badge="point_winner"]');
  check('积分赢家达到金级(lv3)', !!pw && pw.classList.contains('lv3'), pw && pw.className);
  const rk = doc.querySelector('[data-badge="rich_kid"]');
  check('小富翁达到金级(lv3)', !!rk && rk.classList.contains('lv3'), rk && rk.className);
  const ath = doc.querySelector('[data-badge="athlete"]');
  check('运动健将未解锁(lv0 灰显)', !!ath && ath.classList.contains('lv0'), ath && ath.className);
  check('徽章图使用位图资源（非 emoji）', !!pw && !!pw.querySelector('img[src*="/assets/badges/"]'),
    pw && pw.querySelector('img') && pw.querySelector('img').getAttribute('src'));
  await sleep(500);
  const ach = doc.querySelector('.ach-overlay');
  check('出现成就达成弹窗', !!ach, 'no .ach-overlay');
  check('弹窗展示徽章名', !!ach && /积分赢家|小富翁|徽章/.test(ach.textContent), ach && ach.textContent.slice(0, 60));

  // 4. 已读清红点：再次请求无新事件
  const again = (await api('GET', '/badges/mine?childId=' + child.id, null, parentToken)).data;
  check('已读后不再有新事件', Array.isArray(again.events) && again.events.length === 0,
    JSON.stringify(again.events));

  // 5. 家长关闭「积分赢家」→ 孩子徽章墙少一枚且不再出现
  const off = await api('PATCH', '/badges/settings', { code: 'point_winner', enabled: false }, parentToken);
  check('关闭徽章成功', off.code === 0, JSON.stringify(off).slice(0, 80));
  const after = (await api('GET', '/badges/mine?childId=' + child.id, null, parentToken)).data;
  check('关闭后徽章数减 1', after.badges.length === total - 1, after.badges.length + '/' + total);
  check('关闭的徽章不再出现', !after.badges.some((b) => b.code === 'point_winner'));
  await api('PATCH', '/badges/settings', { code: 'point_winner', enabled: true }, parentToken);

  // 5b. 购物狂：消费必须同时包含「兑换奖励」和「直接买道具」（此前只算兑换）
  const rw = (await api('POST', '/rewards', { name: '公主贴纸', cost: 60, stock: -1, need_fulfil: false }, parentToken)).data;
  const rd = await api('POST', '/redemptions', { rewardId: rw.id, idempotencyKey: 'rdsh' + ts }, login.token);
  check('兑换 60 分奖励成功', rd.code === 0, JSON.stringify(rd).slice(0, 90));
  const foodItems = (await api('GET', '/items?category=food', null, login.token)).data;
  const carrot = foodItems.find((i) => i.code === 'carrot');
  const buy = await api('POST', '/items/' + carrot.id + '/buy', { idempotencyKey: 'buysh' + ts }, login.token);
  check('购买 4 分胡萝卜成功', buy.code === 0, JSON.stringify(buy).slice(0, 90));
  const bd2 = (await api('GET', '/badges/mine?childId=' + child.id, null, parentToken)).data;
  const shopper = bd2.badges.find((b) => b.code === 'shopper');
  const expectSpend = 60 + Number(carrot.price);   // 兑换 60 + 道具实际售价（价格以接口为准）
  check('购物狂统计到购买道具（=兑换+道具价）', shopper && Number(shopper.cur) === expectSpend,
    (shopper && String(shopper.cur)) + ' expect ' + expectSpend);
  check('购物狂不再只算兑换（>60）', shopper && Number(shopper.cur) > 60, shopper && String(shopper.cur));
  check('购物狂文案已改为「商城消费」', shopper && /商城消费/.test(shopper.description), shopper && shopper.description);

  // 6. 家长设置页：徽章墙收进弹窗（不再平铺），点「管理」打开
  ({ w, doc, errs } = await renderPage(parentToken, reg.data.user, reg.data.family, '/#/p/settings'));
  check('设置页无 JS 错误', errs.length === 0, errs[0]);
  const mgrBtn = doc.getElementById('btn_badge_mgr');
  check('设置页有「徽章墙」管理入口', !!mgrBtn);
  check('设置页不再平铺徽章开关', doc.querySelectorAll('[data-badge-toggle]').length === 0, String(doc.querySelectorAll('[data-badge-toggle]').length));
  if (mgrBtn) mgrBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(200);
  const toggles = doc.querySelectorAll('#modal-body [data-badge-toggle]');
  check('弹窗渲染全部徽章开关', toggles.length === total, toggles.length + '/' + total);
  const pwT = doc.querySelector('#modal-body [data-badge-toggle="point_winner"]');
  check('积分赢家开关为已开启', !!pwT && pwT.checked === true, pwT && String(pwT.checked));

  // 弹窗内关闭「积分赢家」→ 孩子徽章数变 11，再恢复
  if (pwT) {
    pwT.checked = false;
    pwT.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(400);
    const after2 = (await api('GET', '/badges/mine?childId=' + child.id, null, parentToken)).data;
    check('弹窗内关闭后孩子徽章数减 1', after2.badges.length === total - 1, after2.badges.length + '/' + total);
    await api('PATCH', '/badges/settings', { code: 'point_winner', enabled: true }, parentToken);
  }

  // 7. 家长自定义徽章铜/银/金阶段目标
  console.log('\n[7] 徽章阶段目标');
  const tierBtns = doc.querySelectorAll('#modal-body [data-tier-edit]');
  check('管理弹窗每行有阶段入口', tierBtns.length === total, tierBtns.length + '/' + total);
  const rowTiers = doc.querySelector('#modal-body .bsr-tiers');
  check('行内显示三档目标', !!rowTiers && /铜/.test(rowTiers.textContent) && /金/.test(rowTiers.textContent),
    rowTiers && rowTiers.textContent.trim());

  const tierBtn = doc.querySelector('#modal-body [data-tier-edit="point_winner"]');
  if (tierBtn) {
    tierBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    await sleep(200);
    check('阶段编辑器有 3 个输入框', doc.querySelectorAll('#modal-body .bte-row input').length === 3,
      doc.querySelectorAll('#modal-body .bte-row input').length);
    doc.getElementById('bte_0').value = '10';
    doc.getElementById('bte_1').value = '20';
    doc.getElementById('bte_2').value = '30';
    Array.from(doc.querySelectorAll('#modal-actions .btn')).find((b) => b.textContent === '保存').click();
    await sleep(900);
    const st2 = await api('GET', '/badges/settings', null, parentToken);
    const pwDef = (st2.data || []).find((d) => d.code === 'point_winner');
    check('自定义阈值已保存', pwDef && JSON.stringify(pwDef.tiers) === '[10,20,30]', pwDef && JSON.stringify(pwDef.tiers));
    check('保存后标记为自定义', pwDef && pwDef.custom === true);
    check('系统默认值仍可回看', pwDef && JSON.stringify(pwDef.base_tiers) === '[500,2000,5000]',
      pwDef && JSON.stringify(pwDef.base_tiers));
    // 孩子侧按新阈值重新判定（已 5000 分 → 金牌）
    const mine2 = (await api('GET', '/badges/mine?childId=' + child.id, null, parentToken)).data;
    const pw2 = mine2.badges.find((b) => b.code === 'point_winner');
    check('孩子端读取到自定义阈值', pw2 && JSON.stringify(pw2.tiers) === '[10,20,30]', pw2 && JSON.stringify(pw2.tiers));
    // 恢复默认
    await api('PATCH', '/badges/settings', { code: 'point_winner', tiers: null }, parentToken);
    const st3 = await api('GET', '/badges/settings', null, parentToken);
    const pwDef2 = (st3.data || []).find((d) => d.code === 'point_winner');
    check('恢复默认成功', pwDef2 && pwDef2.custom === false && JSON.stringify(pwDef2.tiers) === '[500,2000,5000]',
      pwDef2 && JSON.stringify(pwDef2.tiers));
  }

  console.log('\n' + pass + ' PASS / ' + fail + ' FAIL');
  process.exit(fail ? 1 : 0);
})().catch((e) => { console.error('FATAL', e); process.exit(1); });
