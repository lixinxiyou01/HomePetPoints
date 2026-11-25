"""乌龟套装立绘流水线：_suitgen 白底图 -> rembg 抠图 -> 对齐 turtle.png / turtle-3.png。

对齐规则与 _suit_pets.py 一致：
- 等比缩放到「套装图包围盒高 = 底图包围盒高 × 1.02」
- 底边与底图底边对齐，水平中心与底图包围盒中心对齐
- 输出 640×640 RGBA 与 @256 缩略图到 public/assets/pets/3d/
- 另出一张 6 套 × 2 阶段总览图 _suits-turtle.png
"""
import os
import glob

from PIL import Image, ImageDraw, ImageFont
from rembg import remove, new_session

ROOT = r"D:\workspace\mine\HomePetPoints‌\HomePetPoints‌"
GEN = os.path.join(ROOT, "_suitgen")
D = os.path.join(ROOT, "public", "assets", "pets", "3d")
OUT = os.path.join(ROOT, "public", "assets", "pets", "_gear-preview")
SUITS = ["winter", "student", "hero", "christmas", "astronaut", "princess"]
SUIT_CN = {"winter": "冬装", "student": "学生装", "hero": "英雄装",
           "christmas": "圣诞装", "astronaut": "宇航服", "princess": "公主裙"}
SUF = {2: "", 3: "-3"}
FIT = 1.02
C = 640
THUMB = 256
MARGIN = 18         # 左右至少留白，避免披风/裙摆贴边被裁切

os.makedirs(OUT, exist_ok=True)
font = ImageFont.load_default(size=20)

session = new_session("u2net")
cuts = {}
for stage in (2, 3):
    for suit in SUITS:
        src = os.path.join(GEN, f"turtle_{stage}_{suit}", "gen.jpg")
        dst = os.path.join(GEN, f"turtle_{stage}_{suit}", "gen_cut.png")
        if not os.path.exists(dst):
            out = remove(Image.open(src).convert("RGB"), session=session)
            out.save(dst)
            print("cut", suit, stage)
        cuts[(stage, suit)] = dst

for stage in (2, 3):
    base = Image.open(os.path.join(D, "turtle" + SUF[stage] + ".png")).convert("RGBA")
    bb = base.split()[-1].getbbox()
    bh = bb[3] - bb[1]
    bcx = (bb[0] + bb[2]) / 2
    target_h = int(bh * FIT)
    for suit in SUITS:
        im = Image.open(cuts[(stage, suit)]).convert("RGBA")
        sbb = im.split()[-1].getbbox()
        im = im.crop(sbb)
        sw, sh = im.size
        k = min(target_h / sh, (C - 2 * MARGIN) / sw)
        tw, th = max(1, int(sw * k)), max(1, int(sh * k))
        im2 = im.resize((tw, th), Image.LANCZOS)
        canvas = Image.new("RGBA", base.size, (0, 0, 0, 0))
        canvas.alpha_composite(im2, (int(bcx - tw / 2), bb[3] - th))
        out = os.path.join(D, f"turtle{SUF[stage]}-{suit}.png")
        canvas.save(out)
        canvas.resize((THUMB, THUMB), Image.LANCZOS).save(
            os.path.join(D, f"turtle{SUF[stage]}-{suit}@256.png"))
        print("aligned", out)

CELL = 220
sheet = Image.new("RGBA", (CELL * 6, (CELL + 26) * 2), "#f4f6fb")
dr = ImageDraw.Draw(sheet)
for i, suit in enumerate(SUITS):
    for j, stage in enumerate((2, 3)):
        p = os.path.join(D, f"turtle{SUF[stage]}-{suit}.png")
        im = Image.open(p).convert("RGBA").resize((CELL - 20, CELL - 20), Image.LANCZOS)
        sheet.alpha_composite(im, (i * CELL + 10, j * (CELL + 26) + 10))
        dr.text((i * CELL + 10, j * (CELL + 26) + CELL + 2),
                f"{SUIT_CN[suit]}·{'少年' if stage == 2 else '成年'}",
                fill="#33406b", font=font)
sheet.convert("RGB").save(os.path.join(OUT, "_suits-turtle.png"))
print("sheet ->", os.path.join(OUT, "_suits-turtle.png"))
print("OK")
