"""梦幻公主裙立绘流水线（2026-10-31）

沿用 _suit_pets.py 的对齐口径，只是把套装键换成 princess：
- rembg(u2net) 抠白底 -> 透明
- 等比缩放到「包围盒高 = 底图包围盒高 × 1.02」，底边对齐底图底边、水平居中对齐包围盒中心
- 输出 public/assets/pets/3d/<species><SUF>-princess.png（640×640 RGBA）
- 另出一张总览图 _gear-preview/_suits-princess.png（12 物种 × 少年/成年，带标签）

用法（venv 里跑）：
  .venv-rembg/Scripts/python.exe tools/_suit_princess.py
"""
import os
import glob

from PIL import Image, ImageDraw, ImageFont
from rembg import remove, new_session

ROOT = r"D:\workspace\mine\HomePetPoints‌\HomePetPoints‌"
D = os.path.join(ROOT, "public", "assets", "pets", "3d")
OUT = os.path.join(ROOT, "public", "assets", "pets", "_gear-preview")
GEN = os.path.join(ROOT, "_suitgen")
SUIT = "princess"
SPECIES = ["rat", "ox", "tiger", "rabbit", "dragon", "snake",
           "horse", "goat", "monkey", "rooster", "dog", "pig"]
CN = {"rat": "鼠", "ox": "牛", "tiger": "虎", "rabbit": "兔", "dragon": "龙",
      "snake": "蛇", "horse": "马", "goat": "羊", "monkey": "猴", "rooster": "鸡",
      "dog": "狗", "pig": "猪"}
SUF = {2: "", 3: "-3"}
FIT = 1.02
C = 640

os.makedirs(OUT, exist_ok=True)
try:
    font = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 20)
except Exception:  # noqa: BLE001
    font = ImageFont.load_default(size=20)

jobs = sorted(glob.glob(os.path.join(GEN, f"*_*_{SUIT}", "*.png")))
jobs = [j for j in jobs if not os.path.basename(j).startswith("_") and not j.endswith("_cut.png")]
session = new_session("u2net")
print(f"rembg {len(jobs)} 张 …")
for i, src in enumerate(jobs):
    dst = os.path.splitext(src)[0] + "_cut.png"
    if os.path.exists(dst):
        continue
    try:
        out = remove(Image.open(src).convert("RGB"), session=session)
        out.save(dst)
    except Exception as e:  # noqa: BLE001
        print("REMBG FAIL", src, str(e)[-160:])
    print(f"  {i + 1}/{len(jobs)} {os.path.basename(os.path.dirname(src))}")
print("rembg done")

made = 0
for sp in SPECIES:
    for stage in (2, 3):
        base_p = os.path.join(D, sp + SUF[stage] + ".png")
        base = Image.open(base_p).convert("RGBA")
        bb = base.split()[-1].getbbox()
        bh = bb[3] - bb[1]
        bcx = (bb[0] + bb[2]) / 2
        target_h = int(bh * FIT)
        cands = glob.glob(os.path.join(GEN, f"{sp}_{stage}_{SUIT}", "*_cut.png"))
        if not cands:
            print("MISS", sp, stage)
            continue
        im = Image.open(cands[0]).convert("RGBA")
        sbb = im.split()[-1].getbbox()
        im = im.crop(sbb)
        sw, sh = im.size
        k = target_h / sh
        tw, th = max(1, int(sw * k)), max(1, int(sh * k))
        im2 = im.resize((tw, th), Image.LANCZOS)
        x = int(bcx - tw / 2)
        y = bb[3] - th
        canvas = Image.new("RGBA", base.size, (0, 0, 0, 0))
        canvas.alpha_composite(im2, (x, y))
        dst = os.path.join(D, f"{sp}{SUF[stage]}-{SUIT}.png")
        canvas.save(dst)
        made += 1
print("aligned", made)

CELL = 170
cols, rows = 6, 4
sheet = Image.new("RGBA", (cols * CELL, rows * (CELL + 26)), "#f4f6fb")
dr = ImageDraw.Draw(sheet)
for idx, sp in enumerate(SPECIES):
    for j, stage in enumerate((2, 3)):
        p = os.path.join(D, f"{sp}{SUF[stage]}-{SUIT}.png")
        if not os.path.exists(p):
            continue
        im = Image.open(p).convert("RGBA").resize((CELL - 16, CELL - 16), Image.LANCZOS)
        cx = (idx % cols) * CELL
        cy = ((idx // cols) * 2 + j) * (CELL + 26)
        sheet.alpha_composite(im, (cx + 8, cy + 8))
        dr.text((cx + 8, cy + CELL + 2), f"{CN[sp]}·{'少年' if stage == 2 else '成年'}", fill="#33406b", font=font)
out = os.path.join(OUT, f"_suits-{SUIT}.png")
sheet.convert("RGB").save(out)
print("sheet ->", out)
print("OK")
