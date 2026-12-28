/* 宠物展示形象自选 E2E（接口 + jsdom）
 * 需求：宠物升级后解锁了多个阶段的形象，让孩子自己选择用哪个阶段的形象展示。
 * 口径：
 *   · user_pet.display_stage NULL = 跟随当前等级形态；1/2/3 = 自选已解锁的往期形象（纯外观）
 *   · 只能选已解锁的（≤ 当前等级形态）；选当前形态等价于「跟随等级」（存回 NULL）
 *   · 形态跨阶段升级（如少年→成年）时后端自动清回 NULL，回到跟随当前形态
 *   · 幼年没有套装立绘：展示幼年形象时忽略已穿套装显示裸宠；套装本身不卸、切回少年/成年照常显示
 * 运行：NODE_PATH=<ws>/node_modules node tests/e2e.pet-display-stage.test.js
 */
const { JSDOM, VirtualConsole } = require('jsdom');
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const conf = require('../server/config');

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
async function dbExec(sql, params) {
  const conn = await mysql.createConnection({ ...conf.db });
  const [r] = await conn.execute(sql, params || []);
  await conn.end();
  return r;
}
async function setLevel(petId, level, exp) {
  await dbExec('UPDATE user_pet SET level = ?, exp = ?, is_active = 1, last_calc_at = NOW() WHERE id = ?', [level, exp || 0, petId]);
}
async function rawDisplayStage(petId) {
  const rows = await dbExec('SELECT display_stage FROM user_pet WHERE id = ?', [petId]);
  return rows[0] ? rows[0].display_stage : undefined;
}
async function renderPetPage(session) {
  const errs = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', (e) => { if (!/Not implemented: navigation/.test(e.message)) errs.push(e.message); });
  const dom = new JSDOM(HTML, { url: BASE + '/#/c/pet', runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc });
  const w = dom.window;
  w.fetch = (u, o) => fetch(u.startsWith('http') ? u : BASE + u, o);
  w.localStorage.setItem('hpp_store', JSON.stringify({ token: session.token, user: session.user, family: session.family }));
  w.eval(ZODIAC);
  w.eval(APP);
  await sleep(1200);
  return { w, doc: w.document, errs };
}

(async () => {
  console.log('=== 宠物展示形象自选 ===');
  const ts = Date.now() + Math.floor(Math.random() * 1000);

  // 准备家庭 A：孩子 + 首只宠物（子鼠）
  const reg = await api('POST', '/auth/register', { nickname: 'D' + ts, password: 'Admin@123', familyName: 'DF' + ts });
  const pt = reg.data.token;
  const invite = reg.data.family.inviteCode;
  const child = (await api('POST', '/members/child', {
    nickname: '小展示', grade: 3, avatarKey: 'rat', guardianConsent: true,
  }, pt)).data;
  await api('POST', '/points/adjust', { childId: child.id, delta: 2000, reason: '测试充值', idempotencyKey: 'ds' + ts }, pt);
  const login = (await api('POST', '/auth/child-login', { inviteCode: invite, avatarKey: 'rat' })).data;
  const fp = (await api('GET', '/pets/first-pick', null, login.token)).data;
  const pick = await api('POST', '/pets/first-pick', { petTemplateId: fp.options[0].id }, login.token);
  check('准备：领养首只宠物', pick.code === 0, pick.msg);
  const petId = pick.data.petId;
  const mine = async () => (await api('GET', '/pets/mine', null, login.token)).data.find((p) => p.id === petId);

  // --- 1. 未解锁阶段不能选 ---
  console.log('\n[1] 幼年期（只解锁 1 个阶段）');
  let p = await mine();
  check('默认展示形象 = 当前阶段（幼年 1）', p.display_stage === 1 && p.stage.stage === 1, `display=${p.display_stage} stage=${p.stage && p.stage.stage}`);
  const tooEarly = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 2 }, login.token);
  check('幼年期选少年形象被拒', tooEarly.code !== 0 && /没解锁/.test(tooEarly.msg || ''), JSON.stringify(tooEarly));
  const parentDenied = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 1 }, pt);
  check('家长端不能替孩子切换（403）', parentDenied.code === 403, parentDenied.code);
  const badStage = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 9 }, login.token);
  check('非法阶段值被拒', badStage.code !== 0, JSON.stringify(badStage));

  // 幼年期页面不应出现选择器
  let ui = await renderPetPage(login);
  check('幼年期不出「展示形象」按钮（只解锁 1 个形态）', !ui.doc.getElementById('btn_stage'));
  check('幼年期无脚本错误', ui.errs.length === 0, ui.errs.join(' | '));
  ui.w.close();

  // --- 2. 少年期（Lv.7，解锁 1、2） ---
  console.log('\n[2] 少年期可自选往期形象');
  await setLevel(petId, 7);
  p = await mine();
  check('少年期默认展示少年（2）', p.display_stage === 2 && p.stage.stage === 2, `${p.display_stage}/${p.stage.stage}`);
  const pickBaby = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 1 }, login.token);
  check('切到幼年形象成功', pickBaby.code === 0 && pickBaby.data.display_stage === 1, JSON.stringify(pickBaby));
  p = await mine();
  check('展示形象=1、真实形态仍是少年 2、等级不变', p.display_stage === 1 && p.stage.stage === 2 && Number(p.level) === 7,
    `display=${p.display_stage} stage=${p.stage.stage} lv=${p.level}`);
  check('库里存的是 1', Number(await rawDisplayStage(petId)) === 1, await rawDisplayStage(petId));
  const pickTeen = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 2 }, login.token);
  check('选当前形态（少年）= 跟随等级', pickTeen.code === 0 && pickTeen.data.display_stage === 2 && pickTeen.data.picked === null, JSON.stringify(pickTeen.data));
  check('选当前形态时库里清回 NULL', (await rawDisplayStage(petId)) === null, await rawDisplayStage(petId));
  const tooHigh = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 3 }, login.token);
  check('少年期选成年形象被拒', tooHigh.code !== 0 && /没解锁/.test(tooHigh.msg || ''), JSON.stringify(tooHigh));

  // --- 3. 界面：换装按钮旁多一个「展示形象」按钮，点开弹窗选 ---
  console.log('\n[3] 展示形象按钮与弹窗');
  ui = await renderPetPage(login);
  let { doc, w } = ui;
  check('卡片里不占位（没有内嵌选择区）', !doc.querySelector('.stage-pick') && !doc.querySelector('.pet-card .spick'));
  const stageBtn = doc.getElementById('btn_stage');
  check('场景工具条有「展示形象」按钮（与换装并排）', !!stageBtn && /少年/.test(stageBtn.textContent || ''),
    stageBtn && stageBtn.textContent);
  check('按钮紧挨换装按钮（同一 scene-tools 容器）', !!stageBtn && stageBtn.parentElement === doc.getElementById('btn_suit').parentElement);
  const imgSrc = () => (doc.querySelector('.pet-canvas img.pet-3d') || {}).getAttribute?.('src') || '';
  check('主立绘是少年原图', /\/rat\.png$/.test(imgSrc()), imgSrc());
  // 点开弹窗
  stageBtn.click();
  await sleep(260);
  check('弹窗出现 3 个形象位', doc.querySelectorAll('.stg-opt').length === 3, doc.querySelectorAll('.stg-opt').length);
  check('当前选中「少年」', (doc.querySelector('.stg-opt.on') || {}).dataset?.stageOpt === '2',
    doc.querySelector('.stg-opt.on') && doc.querySelector('.stg-opt.on').dataset.stageOpt);
  const adultChip = doc.querySelector('.stg-opt[data-stage-opt="3"]');
  check('成年形象位锁定（disabled + locked + Lv.10 解锁）', !!adultChip && adultChip.disabled && adultChip.classList.contains('locked') && /Lv\.10/.test(adultChip.textContent || ''));
  // 选「幼年」
  doc.querySelector('.stg-opt[data-stage-opt="1"]').click();
  await sleep(1000);
  check('选幼年后主立绘换成 -1 幼年图', /\/rat-1\.png$/.test(imgSrc()), imgSrc());
  check('弹窗自动关闭（#modal 加 hidden）', doc.getElementById('modal').classList.contains('hidden'));
  check('按钮文案变成「幼年」', /幼年/.test((doc.getElementById('btn_stage') || {}).textContent || ''));
  check('信息卡阶段徽章仍是真实阶段「少年」', /少年/.test((doc.querySelector('.stage-badge') || {}).textContent || ''),
    doc.querySelector('.stage-badge') && doc.querySelector('.stage-badge').textContent);
  check('库里已存 1', Number(await rawDisplayStage(petId)) === 1, await rawDisplayStage(petId));
  // 再点开选回「少年」
  doc.getElementById('btn_stage').click();
  await sleep(260);
  check('再点开弹窗时高亮「幼年」', (doc.querySelector('.stg-opt.on') || {}).dataset?.stageOpt === '1',
    doc.querySelector('.stg-opt.on') && doc.querySelector('.stg-opt.on').dataset.stageOpt);
  doc.querySelector('.stg-opt[data-stage-opt="2"]').click();
  await sleep(1000);
  check('选回少年后主立绘还原', /\/rat\.png$/.test(imgSrc()), imgSrc());
  check('按钮文案变回「少年」', /少年/.test((doc.getElementById('btn_stage') || {}).textContent || ''));
  check('选回当前阶段后库里清回 NULL', (await rawDisplayStage(petId)) === null, await rawDisplayStage(petId));
  check('切换过程无脚本错误', ui.errs.length === 0, ui.errs.join(' | '));
  w.close();

  // --- 4. 穿套装时展示幼年：忽略套装显示裸宠，套装不丢 ---
  console.log('\n[4] 展示幼年时穿套装的表现');
  const items = (await api('GET', '/items', null, login.token)).data;
  const suit = items.find((i) => i.code === 'suit_winter');
  const buy = await api('POST', '/items/' + suit.id + '/buy', { idempotencyKey: 'buySuit' + ts }, login.token);
  check('购买冬装套装', buy.code === 0, buy.msg);
  const eq = await api('POST', '/pets/' + petId + '/equip', { itemId: suit.id }, login.token);
  check('少年期穿上套装', eq.code === 0, eq.msg);
  await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 1 }, login.token);
  ui = await renderPetPage(login);
  doc = ui.doc;
  const srcBabySuit = (doc.querySelector('.pet-canvas img.pet-3d') || {}).getAttribute?.('src') || '';
  check('展示幼年 + 穿套装 → 显示幼年裸宠图（不是 404 套装路径）', /\/rat-1\.png$/.test(srcBabySuit), srcBabySuit);
  p = await mine();
  check('套装仍在身上', (p.equipment || []).some((e) => e.code === 'suit_winter'), JSON.stringify(p.equipment));
  doc.getElementById('btn_stage').click();
  await sleep(260);
  doc.querySelector('.stg-opt[data-stage-opt="2"]').click();
  await sleep(1000);
  const srcTeenSuit = (doc.querySelector('.pet-canvas img.pet-3d') || {}).getAttribute?.('src') || '';
  check('切回少年 → 穿上套装的立绘回来', /\/rat-winter\.png$/.test(srcTeenSuit), srcTeenSuit);
  ui.w.close();

  // --- 5. 成年期（Lv.10）：三个形象全解锁，可保留早先的选择 ---
  console.log('\n[5] 成年期三选一');
  await setLevel(petId, 10);
  await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 1 }, login.token);
  await setLevel(petId, 10);   // 升级跨阶段由互动触发；这里模拟此前已自选幼年
  p = await mine();
  check('满级后此前选的幼年仍生效（合法范围 1~3）', p.display_stage === 1 && p.stage.stage === 3, `${p.display_stage}/${p.stage.stage}`);
  const mid = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 2 }, login.token);
  check('成年期可选少年形象', mid.code === 0 && mid.data.display_stage === 2, JSON.stringify(mid.data));
  const adultAuto = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 3 }, login.token);
  check('成年期选成年 = 跟随等级（NULL）', adultAuto.code === 0 && adultAuto.data.display_stage === 3 && adultAuto.data.picked === null, JSON.stringify(adultAuto.data));
  check('库里清回 NULL', (await rawDisplayStage(petId)) === null, await rawDisplayStage(petId));
  const auto2 = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 'auto' }, login.token);
  check('传 auto 也回到跟随等级', auto2.code === 0 && auto2.data.display_stage === 3, JSON.stringify(auto2.data));

  // --- 6. 互动升级跨形态 → 自动清回跟随当前形态 ---
  console.log('\n[6] 升到成年形态时自动清掉旧的自选形象');
  await setLevel(petId, 9, 0);
  await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 1 }, login.token);
  check('9 级时先选了幼年形象', Number(await rawDisplayStage(petId)) === 1);
  const [needRow] = await dbExec('SELECT exp_need FROM level_config WHERE level = 9');
  await setLevel(petId, 9, Math.max(0, Number(needRow.exp_need) - 1));
  const pat = await api('POST', '/pets/' + petId + '/interact', { action: 'pat' }, login.token);
  check('抚摸升级到 10 级（跨形态）', pat.code === 0 && pat.data.leveledUp && pat.data.toLevel === 10, JSON.stringify(pat.data));
  check('返回 stageChanged=true', pat.data.stageChanged === true, pat.data.stageChanged);
  check('库里 display_stage 被清回 NULL', (await rawDisplayStage(petId)) === null, await rawDisplayStage(petId));
  p = await mine();
  check('展示形象回到成年（跟随当前形态）', p.display_stage === 3 && p.stage.stage === 3, `${p.display_stage}/${p.stage.stage}`);

  // 同形态内升级不应清选择（如 5→6 都在少年期，选幼年保持）
  const reg2 = await api('POST', '/auth/register', { nickname: 'E' + ts, password: 'Admin@123', familyName: 'EF' + ts });
  const pt2 = reg2.data.token;
  const invite2 = reg2.data.family.inviteCode;
  await api('POST', '/members/child', { nickname: '小二', grade: 2, avatarKey: 'rat', guardianConsent: true }, pt2);
  const login2 = (await api('POST', '/auth/child-login', { inviteCode: invite2, avatarKey: 'rat' })).data;
  const fp2 = (await api('GET', '/pets/first-pick', null, login2.token)).data;
  const pick2 = await api('POST', '/pets/first-pick', { petTemplateId: fp2.options[0].id }, login2.token);
  const petB = pick2.data.petId;
  await setLevel(petB, 5);
  await api('PATCH', '/pets/' + petB + '/display-stage', { stage: 1 }, login2.token);
  const [need5] = await dbExec('SELECT exp_need FROM level_config WHERE level = 5');
  await setLevel(petB, 5, Math.max(0, Number(need5.exp_need) - 1));
  const pat2 = await api('POST', '/pets/' + petB + '/interact', { action: 'pat' }, login2.token);
  check('少年期 5→6 升级（同形态）', pat2.code === 0 && pat2.data.leveledUp && pat2.data.toLevel === 6, JSON.stringify(pat2.data));
  check('同形态内升级不清自选形象', pat2.data.stageChanged === false && Number(await rawDisplayStage(petB)) === 1,
    `${pat2.data.stageChanged}/${await rawDisplayStage(petB)}`);
  const mineB = (await api('GET', '/pets/mine', null, login2.token)).data.find((x) => x.id === petB);
  check('6 级时仍展示幼年形象', mineB.display_stage === 1 && mineB.stage.stage === 2, `${mineB.display_stage}/${mineB.stage.stage}`);

  // --- 7. 越权：另一家庭不能改别人的宠物 ---
  console.log('\n[7] 跨家庭保护');
  const steal = await api('PATCH', '/pets/' + petId + '/display-stage', { stage: 1 }, login2.token);
  check('别的孩子改不了这只宠物（404）', steal.code === 404 || steal.code === 403, steal.code);

  console.log('\n=== 结果: ' + pass + ' PASS / ' + fail + ' FAIL ===');
  process.exit(fail === 0 ? 0 : 1);
})().catch((e) => { console.error('ERR', e); process.exit(1); });
