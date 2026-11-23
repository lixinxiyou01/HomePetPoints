/**
 * 官网打包：把 public/site/index.src.html 里引用的图片全部内联成 data URI，
 * 产出一个自包含的 public/site/index.html（单文件，可直接丢到任意静态服务器）。
 *
 *   node tools/build-site.js            # 构建
 *   node tools/build-site.js --check    # 只检查有没有残留外链，不写文件
 *
 * 改样式/文案请改 index.src.html，改完必须重新跑本脚本。
 */
const fs = require('fs');
const path = require('path');
let sharp;
try {
  sharp = require('sharp');
} catch (e) {
  console.error('缺少 sharp 模块。请在带 NODE_PATH 的环境下运行：');
  console.error('  NODE_PATH=C:/Users/LiXin/.workbuddy/binaries/node/workspace/node_modules node tools/build-site.js');
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '..');
const PUB = path.join(ROOT, 'public');
const SRC = path.join(PUB, 'site', 'index.src.html');
const OUT = path.join(PUB, 'site', 'index.html');

// 按显示尺寸降采样：宠物立绘在手机壳里最大 186px，2 倍屏给 400px 足够
const RESIZE = {
  'assets/pets/3d/dragon.png': { width: 400 },
};

const MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.gif': 'image/gif',
};

function kb(n) { return (n / 1024).toFixed(1) + ' KB'; }

async function encode(abs, urlPath) {
  const ext = path.extname(abs).toLowerCase();
  if (ext === '.svg') {
    const buf = fs.readFileSync(abs);
    return { mime: MIME[ext], b64: buf.toString('base64'), raw: buf.length, out: buf.length };
  }
  const raw = fs.statSync(abs).size;
  let img = sharp(abs);
  const opt = RESIZE[urlPath];
  if (opt && opt.width) img = img.resize({ width: opt.width, withoutEnlargement: true });
  const buf = await img.png({ compressionLevel: 9, palette: true, quality: 92, effort: 8 }).toBuffer();
  return { mime: 'image/png', b64: buf.toString('base64'), raw, out: buf.length };
}

(async () => {
  const checkOnly = process.argv.includes('--check');
  if (!fs.existsSync(SRC)) {
    console.error('缺少源文件:', SRC);
    process.exit(1);
  }
  let html = fs.readFileSync(SRC, 'utf8');

  // 找出所有以 / 开头的站内静态引用（src / href / url()）
  const refs = new Set();
  for (const m of html.matchAll(/(?:src|href)="(\/[^"#?]+\.[a-z0-9]{2,5})"/gi)) refs.add(m[1]);
  for (const m of html.matchAll(/url\((['"]?)(\/[^)'"]+)\1\)/gi)) refs.add(m[2]);

  const list = [...refs].sort();
  const report = [];
  for (const urlPath of list) {
    const abs = path.join(PUB, decodeURIComponent(urlPath).replace(/^\//, ''));
    if (!fs.existsSync(abs)) {
      console.error('引用不存在，跳过:', urlPath);
      continue;
    }
    const r = await encode(abs, urlPath.replace(/^\//, ''));
    const uri = `data:${r.mime};base64,${r.b64}`;
    html = html.split(urlPath).join(uri);
    report.push({ urlPath, raw: r.raw, out: r.out });
  }

  const left = [...html.matchAll(/(?:src|href)="(\/[^"#?]+)"/gi)].map((m) => m[1]);
  const inlineBytes = report.reduce((s, r) => s + r.out, 0);

  console.log('内联资源:');
  for (const r of report) {
    console.log(`  ${r.urlPath}  ${kb(r.raw)} → ${kb(r.out)}`);
  }
  console.log(`合计 ${report.length} 个文件，${kb(inlineBytes)}`);
  if (left.length) console.log('仍为站内链接（非资源，正常）:', left.join(' '));

  if (checkOnly) {
    console.log('check 模式，不写文件');
    return;
  }
  fs.writeFileSync(OUT, html, 'utf8');
  console.log(`\n已生成 ${path.relative(ROOT, OUT)}  ${kb(Buffer.byteLength(html))}`);
})().catch((e) => {
  console.error('构建失败:', e.message);
  process.exit(1);
});
