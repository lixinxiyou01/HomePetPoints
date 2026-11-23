// 三阶段对照图：把同一物种的 幼年 / 少年 / 成年 立绘横向拼成一张，便于目视校验
// 用法：node tools/stage-compare.js <baby.png> <teen.png> <adult.png> <out.png>
const sharp = require('sharp');
const path = require('path');

async function main() {
  const [baby, teen, adult, out] = process.argv.slice(2);
  if (!out) {
    console.error('usage: node tools/stage-compare.js <baby> <teen> <adult> <out>');
    process.exit(1);
  }
  const CELL = 520;
  const PAD = 24;
  const labels = ['1 幼年', '2 少年', '3 成年'];
  const files = [baby, teen, adult];

  const cells = [];
  for (let i = 0; i < files.length; i++) {
    const buf = await sharp(files[i])
      .resize(CELL, CELL, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
    cells.push(buf);
  }

  const W = CELL * 3 + PAD * 4;
  const H = CELL + PAD * 2 + 44;
  const svgLabels = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${labels.map((t, i) => `<text x="${PAD + CELL * i + CELL / 2}" y="${H - 18}" font-family="Microsoft YaHei, sans-serif" font-size="30" fill="#2b2b3a" text-anchor="middle">${t}</text>`).join('')}
  </svg>`;

  const composites = cells.map((buf, i) => ({ input: buf, left: PAD + CELL * i + PAD * 0, top: PAD }));

  await sharp({
    create: { width: W, height: H, channels: 4, background: { r: 248, g: 246, b: 252, alpha: 1 } },
  })
    .composite([...composites, { input: Buffer.from(svgLabels), left: 0, top: 0 }])
    .png()
    .toFile(out);

  console.log('OK ->', path.resolve(out));
}

main().catch((e) => { console.error(e); process.exit(1); });
