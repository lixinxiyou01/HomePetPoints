/* 宠物切换 E2E 回归（jsdom）
 * 场景：孩子拥有多只宠物时，在宠物页切换培养宠物
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.pet-switch.test.js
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
  console.log('=== 宠物切换测试 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 1. 造数据：家长 + 孩子 + 充值 + 领养第二只
  const reg = await api('POST', '/auth/register', { nickname: 'P' + ts, password: 'Admin@123', familyName: 'F' + ts });
  const parentToken = reg.data.token;
  const inviteCode = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小明', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, parentToken)).data;

  const adj = await api('POST', '/points/adjust', {
    childId: child.id, delta: 600, reason: '测试充值', idempotencyKey: 'sw_' + ts,
  }, parentToken);
  check('家长充值成功', adj.code === 0, JSON.stringify(adj).slice(0, 100));

  const login = (await api('POST', '/auth/child-login', { inviteCode, avatarKey: 'rat' })).data;


  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）

  const __fp_login = (await api('GET', '/pets/first-pick', null, login.token)).data;

  if (__fp_login && __fp_login.available && __fp_login.options.length) {

    await api('POST', '/pets/first-pick', { petTemplateId: __fp_login.options[0].id }, login.token);

  }
  const tpls = (await api('GET', '/pets/templates', null, login.token)).data;
  const target = tpls.find((t) => t.species !== 'rat' && t.price <= 600);
  check('找到可领养的第二只宠物', !!target, target ? target.species : '无');

  const adopted = await api('POST', '/pets/adopt', { petTemplateId: target.id }, login.token);
  check('领养第二只成功', adopted.code === 0, JSON.stringify(adopted).slice(0, 100));

  let pets = (await api('GET', '/pets/mine', null, login.token)).data;
  check('现在拥有 2 只宠物', pets.length === 2, pets.length);
  const activeBefore = pets.find((p) => p.is_active === 1);
  check('有且只有 1 只出战', pets.filter((p) => p.is_active === 1).length === 1, activeBefore && activeBefore.pet_name);

  // 2. jsdom 加载宠物页
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, {
    url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc,
  });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: login.token, user: login.user, family: login.family }));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(1000);

  const doc = w.document;
  check('页面上没有旧的横向切换栏', !doc.querySelector('.pet-switch'));
  const swBtn = doc.getElementById('btn_switch_pet');
  check('渲染出「切换宠物」入口按钮', !!swBtn);
  check('入口按钮带数量徽标', swBtn && swBtn.querySelector('.ss-n') && swBtn.querySelector('.ss-n').textContent === '2',
    swBtn && swBtn.querySelector('.ss-n') && swBtn.querySelector('.ss-n').textContent);
  check('互动按钮搬进宠物场景内', doc.querySelectorAll('.pet-scene .scene-acts [data-act]').length === 4);

  // 3. 点入口按钮 → 弹窗九宫格 → 点另一只切换
  swBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(200);
  check('弹窗打开且标题正确', !doc.getElementById('modal').classList.contains('hidden')
    && doc.getElementById('modal-title').textContent.includes('切换宠物'),
    doc.getElementById('modal-title').textContent);
  const items = doc.querySelectorAll('#modal-body .ps-item');
  check('弹窗内切换项数量 = 宠物数', items.length === 2, items.length);
  check('当前宠物高亮 1 项', doc.querySelectorAll('#modal-body .ps-item.on').length === 1);
  check('高亮的是出战宠物', doc.querySelector('#modal-body .ps-item.on .ps-name').textContent.trim() === activeBefore.pet_name,
    doc.querySelector('#modal-body .ps-item.on .ps-name').textContent.trim());
  // 只有出战宠物衰减：弹窗里给出战/休息角标区分
  const onBadge = doc.querySelector('#modal-body .ps-item.on .ps-rest');
  check('出战项有「培养中」角标', onBadge && onBadge.textContent.trim() === '培养中', onBadge && onBadge.textContent);
  const restItems = Array.from(doc.querySelectorAll('#modal-body .ps-item:not(.on)'));
  check('休息项都有「休息中」角标', restItems.length === 1 && restItems[0].querySelector('.ps-rest').textContent.trim() === '休息中',
    restItems.map((el) => (el.querySelector('.ps-rest') || {}).textContent));
  check('弹窗说明休息不衰减', /不会下降/.test(doc.querySelector('#modal-body .hint').textContent));
  check('弹窗用「培养」而非「出战」', /开始培养/.test(doc.querySelector('#modal-body .hint').textContent) && !/出战/.test(doc.getElementById('modal-title').textContent));

  const other = Array.from(items).find((el) => !el.classList.contains('on'));
  const otherName = other.querySelector('.ps-name').textContent.trim();
  other.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(1200);

  check('切换后弹窗关闭', doc.getElementById('modal').classList.contains('hidden'));
  check('主舞台显示新宠物', (doc.querySelector('.pet-name') || {}).textContent.includes(otherName),
    (doc.querySelector('.pet-name') || {}).textContent);
  const swBtn2 = doc.getElementById('btn_switch_pet');
  check('重渲染后入口按钮仍在', !!swBtn2);
  swBtn2.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
  await sleep(200);
  const onNow = doc.querySelector('#modal-body .ps-item.on .ps-name');
  check('重开后高亮变为新宠物', onNow && onNow.textContent.trim() === otherName, onNow && onNow.textContent.trim());

  const after = (await api('GET', '/pets/mine', null, login.token)).data;
  const activeNow = after.find((p) => p.is_active === 1);
  check('后端 is_active 已切换', activeNow && activeNow.pet_name === otherName, activeNow && activeNow.pet_name);
  check('仍然只有 1 只出战', after.filter((p) => p.is_active === 1).length === 1);

  // 3.5 满级宠物不能再培养（否则挂在培养位 = 让其他宠物的状态永远冻结）
  {
    const mysql = require('mysql2/promise');
    const conf = require('../server/config');
    const dbc = await mysql.createConnection({ ...conf.db, connectionLimit: 1 });
    const cur = (await api('GET', '/pets/mine', null, login.token)).data;
    const act = cur.find((p) => p.is_active === 1);
    // 直接改成满级，模拟「已经养到 10 级」
    await dbc.execute('UPDATE user_pet SET level = 10, exp = 0 WHERE id = ?', [act.id]);
    const afterMax = (await api('GET', '/pets/mine', null, login.token)).data;
    const maxed = afterMax.find((p) => p.id === act.id);
    check('满级宠物自动退出培养位', maxed && Number(maxed.is_active) === 0, maxed && maxed.is_active);
    check('满级后没有宠物在培养', afterMax.filter((p) => p.is_active === 1).length === 0,
      afterMax.map((p) => p.is_active));

    const tryBack = await api('PATCH', '/pets/' + act.id + '/active', {}, login.token);
    check('满级宠物不能再设为培养', tryBack.code === 409 && /满级/.test(tryBack.msg || ''), tryBack);
    const stillOff = (await api('GET', '/pets/mine', null, login.token)).data.find((p) => p.id === act.id);
    check('被拒后依然没有在培养', Number(stillOff.is_active) === 0, stillOff.is_active);

    // 界面：没有宠物在培养时，场景里不给互动按钮，只给一个「开始培养 / 换一只」入口；
    // 切换弹窗里满级那只必须标成「已满级」且不可点
    const domMax = new JSDOM(HTML, { url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
    const wMax = domMax.window;
    wMax.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
    wMax.localStorage.setItem('hpp_store', JSON.stringify({ token: login.token, user: login.user, family: login.family }));
    wMax.eval(ZODIAC);
    wMax.eval(APP);
    await sleep(1000);
    const dMax = wMax.document;
    check('没有宠物在培养时不出现互动按钮', dMax.querySelectorAll('.pet-scene .scene-acts [data-act]').length === 0,
      dMax.querySelectorAll('.pet-scene .scene-acts [data-act]').length);
    const startBtn = dMax.getElementById('btn_start_cultivate');
    check('休息中的宠物给的是「培养」入口', !!startBtn && /培养/.test(startBtn.textContent), startBtn && startBtn.textContent);
    const swMax = dMax.getElementById('btn_switch_pet');
    if (swMax) {
      swMax.dispatchEvent(new wMax.MouseEvent('click', { bubbles: true }));
      await sleep(200);
      const maxItem = dMax.querySelector('#modal-body .ps-item.maxed');
      check('弹窗把满级宠物标成「已满级」', !!maxItem && /已满级/.test(maxItem.textContent), maxItem && maxItem.textContent);
      check('弹窗里只有 1 只满级', dMax.querySelectorAll('#modal-body .ps-item.maxed').length === 1,
        dMax.querySelectorAll('#modal-body .ps-item.maxed').length);
      // 满级宠物不能设为培养，但必须还能点开「查看」——否则退位后连换装都进不去
      check('满级项提示可点开查看', !!maxItem && /查看/.test(maxItem.getAttribute('title') || ''), maxItem && maxItem.getAttribute('title'));
      check('弹窗说明里写明满级可查看/换装', /查看/.test(dMax.querySelector('#modal-body .hint').textContent) && /换装/.test(dMax.querySelector('#modal-body .hint').textContent), (dMax.querySelector('#modal-body .hint') || {}).textContent);
      check('满级项不再禁用', !!maxItem && !maxItem.disabled && !maxItem.hasAttribute('aria-disabled'),
        maxItem && [maxItem.disabled, maxItem.getAttribute('aria-disabled')]);
      const maxName = maxItem ? maxItem.querySelector('.ps-name').textContent.trim() : '';
      if (maxItem) maxItem.dispatchEvent(new wMax.MouseEvent('click', { bubbles: true }));
      await sleep(900);
      check('点满级项后主舞台显示它', ((dMax.querySelector('.pet-name') || {}).textContent || '').includes(maxName),
        maxName + ' / ' + ((dMax.querySelector('.pet-name') || {}).textContent || ''));
      check('点满级项后弹窗关闭', dMax.getElementById('modal').classList.contains('hidden'));
      // 再打开弹窗：被查看的满级项应带 viewing 高亮，而且 .on（培养中）仍然一个都没有
      const swAgain = dMax.getElementById('btn_switch_pet');
      if (swAgain) {
        swAgain.dispatchEvent(new wMax.MouseEvent('click', { bubbles: true }));
        await sleep(300);
        const mv = dMax.querySelector('#modal-body .ps-item.maxed.viewing');
        check('重开弹窗，满级项带查看高亮', !!mv && mv.querySelector('.ps-name').textContent.trim() === maxName, maxName);
        check('查看满级不算培养中（.on 仍为 0）', dMax.querySelectorAll('#modal-body .ps-item.on').length === 0,
          dMax.querySelectorAll('#modal-body .ps-item.on').length);
        const closeBtn = dMax.querySelector('#modal-actions .btn');
        if (closeBtn) closeBtn.click();
        await sleep(150);
      }
      const afterView = (await api('GET', '/pets/mine', null, login.token)).data;
      check('查看满级宠物不占培养位', afterView.filter((p) => p.is_active === 1).length === 0,
        afterView.map((p) => p.is_active));
      check('查看满级宠物仍能换装', !!dMax.getElementById('btn_suit'));
      check('查看满级宠物不显示互动按钮', dMax.querySelectorAll('.pet-scene .scene-acts [data-act]').length === 0,
        dMax.querySelectorAll('.pet-scene .scene-acts [data-act]').length);
    }
    wMax.close();

    // 养到满级的那一刻也要自动结束培养（不能留着占位）
    const [needRows] = await dbc.execute('SELECT exp_need FROM level_config WHERE level = 9');
    const need9 = Number(needRows[0].exp_need) || 1;
    await dbc.execute('UPDATE user_pet SET level = 9, exp = ? WHERE id = ?', [Math.max(0, need9 - 1), act.id]);
    const back = await api('PATCH', '/pets/' + act.id + '/active', {}, login.token);
    check('未满级可以正常切回培养', back.code === 0, back);
    const pat = await api('POST', '/pets/' + act.id + '/interact', { action: 'pat' }, login.token);
    check('养到满级自动结束培养', pat.code === 0 && pat.data.autoRest === true && Number(pat.data.level) === 10, pat.data);
    const afterPat = (await api('GET', '/pets/mine', null, login.token)).data.find((p) => p.id === act.id);
    check('满级后确实没在培养', Number(afterPat.is_active) === 0, afterPat.is_active);
    await dbc.end();
  }

  // 4. 只有 1 只宠物时不显示切换栏
  const soloReg = await api('POST', '/auth/register', { nickname: 'S' + ts, password: 'Admin@123', familyName: 'S' + ts });
  await api('POST', '/members/child', { nickname: '小红', grade: 2, avatarKey: 'ox', guardianConsent: true }, soloReg.data.token);
  const soloLogin = (await api('POST', '/auth/child-login', { inviteCode: soloReg.data.family.inviteCode, avatarKey: 'ox' })).data;
  // 建档不再赠送宠物：首次登录免费自选一只（后续用例依赖有宠物）
  const __fp_soloLogin = (await api('GET', '/pets/first-pick', null, soloLogin.token)).data;
  if (__fp_soloLogin && __fp_soloLogin.available && __fp_soloLogin.options.length) {
    await api('POST', '/pets/first-pick', { petTemplateId: __fp_soloLogin.options[0].id }, soloLogin.token);
  }
  const dom2 = new JSDOM(HTML, { url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w2 = dom2.window;
  w2.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w2.localStorage.setItem('hpp_store', JSON.stringify({ token: soloLogin.token, user: soloLogin.user, family: soloLogin.family }));
  w2.eval(ZODIAC);
  w2.eval(APP);
  await sleep(1000);
  check('单只宠物时不显示切换入口', !w2.document.getElementById('btn_switch_pet') && !w2.document.querySelector('.pet-switch'));

  check('无脚本错误', errs.length === 0, errs.join(' | '));

  w.close(); w2.close();
  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
