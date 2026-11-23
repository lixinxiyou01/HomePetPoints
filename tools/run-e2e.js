#!/usr/bin/env node
/**
 * 批量跑全部 e2e（并可在最后自动清理测试数据）。
 *
 * 用法：
 *   node tools/run-e2e.js               # 跑全部 e2e，结束后自动清理测试数据
 *   node tools/run-e2e.js --no-clean    # 只跑测试，不清理
 *   node tools/run-e2e.js item-icons    # 只跑名字含 item-icons 的用例
 * 用例统一放在 tests/ 目录，运行时 cwd 仍是项目根。
 *
 * 说明：每个 e2e 都会注册新家庭，跑完库里会堆积测试数据，所以默认跑完就清。
 */
const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const TESTS = path.join(ROOT, 'tests');
const args = process.argv.slice(2);
const NO_CLEAN = args.includes('--no-clean');
const keyword = args.find((a) => !a.startsWith('-'));

// 依赖（jsdom / mysql2）可能装在本地，也可能在托管 workspace
const cands = [
  process.env.NODE_PATH,
  path.join(ROOT, 'node_modules'),
  'C:/Users/LiXin/.workbuddy/binaries/node/workspace/node_modules',
].filter(Boolean);
const nm = cands.find((p) => {
  try { return fs.existsSync(path.join(p, 'jsdom')); } catch (e) { return false; }
});
const env = { ...process.env, NODE_PATH: nm || process.env.NODE_PATH || '' };

let files = fs.readdirSync(TESTS).filter((f) => /^e2e\..*\.test\.js$/.test(f)).sort();
if (keyword) files = files.filter((f) => f.includes(keyword));
if (!files.length) { console.log('未找到匹配的 e2e 测试文件'); process.exit(1); }

console.log('依赖目录：' + (nm || '(未找到 jsdom)'));
console.log('共 ' + files.length + ' 个用例\n' + '='.repeat(72));

const rows = [];
let failed = 0;
for (const f of files) {
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(TESTS, f)], { cwd: ROOT, env, encoding: 'utf8', timeout: 600000 });
  const out = (r.stdout || '') + (r.stderr || '');
  // 结果行有多种写法：「34 PASS / 0 FAIL」「PASS 49 / FAIL 0」
  const m = out.match(/(\d+)\s*PASS\s*\/\s*(\d+)\s*FAIL/i) || out.match(/PASS\s*(\d+)\s*\/\s*FAIL\s*(\d+)/i);
  const pass = m ? Number(m[1]) : 0;
  const fail = m ? Number(m[2]) : -1;
  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  if (!m || fail !== 0) failed++;
  rows.push({ f, pass, fail, sec, out });
  console.log(
    (m && fail === 0 ? '✓ ' : '✗ ') + f.padEnd(32) +
    (m ? (pass + 'PASS / ' + fail + 'FAIL') : ('无结果行 exit=' + r.status)) +
    '  ' + sec + 's'
  );
  if (m && fail > 0) {
    out.split('\n').filter((l) => /FAIL/.test(l)).slice(0, 5).forEach((l) => console.log('    ' + l.trim()));
  }
}

console.log('='.repeat(72));
const tp = rows.reduce((s, r) => s + r.pass, 0);
const tf = rows.reduce((s, r) => s + Math.max(0, r.fail), 0);
console.log('合计：' + tp + ' PASS / ' + tf + ' FAIL，' + failed + '/' + files.length + ' 个用例有问题');

if (!NO_CLEAN) {
  console.log('\n' + '='.repeat(72));
  console.log('清理测试数据…');
  spawnSync(process.execPath, [path.join(__dirname, 'cleanup-test-data.js')], { cwd: ROOT, env, stdio: 'inherit' });
}

process.exit(failed ? 1 : 0);
