"""套装立绘流水线：把 _suitgen 的 1024 白底图抠成透明图，并对齐到底图宠物立绘。

对齐规则（与 _stage_pets.py 的 0.78/0.86/0.92 主体占比衔接）：
- 等比缩放到「套装图包围盒高 = 底图包围盒高 × 1.02」（套装比裸宠多了帽子/头盔/披风，
  整体略高，但必须留在画布内：幼年态上下各剩 45px，成年态各剩 26px）
- 底边与底图底边对齐（同样踩在地上），水平中心与底图包围盒中心对齐
- 输出到 public/assets/pets/3d/<species><STAGE_SUF>-<suitkey>.png（640×640 RGBA）
- 每套装一张总览图：_suits-<suit>.png（12 物种 × 2 阶段，带标签）
"""
import os
import glob

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from rembg import remove, new_session

ROOT = r"D:\workspace\mine\HomePetPoints‌\HomePetPoints‌"
D = os.path.join(ROOT, "public", "assets", "pets", "3d")
OUT = os.path.join(ROOT, "public", "assets", "pets", "_gear-preview")
SPECIES = ["rat", "ox", "tiger", "rabbit", "dragon", "snake",
           "horse", "goat", "monkey", "rooster", "dog", "pig"]
CN = {"rat": "鼠", "ox": "牛", "tiger": "虎", "rabbit": "兔", "dragon": "龙",
      "snake": "蛇", "horse": "马", "goat": "羊", "monkey": "猴", "rooster": "鸡",
      "dog": "狗", "pig": "猪"}
SUIT_CN = {"astronaut": "宇航服", "hero": "英雄装", "winter": "冬装"}
SUF = {2: "", 3: "-3"}
FIT = 1.02          # 套装图相对底图包围盒的缩放
C = 640             # 输出画布

os.makedirs(OUT, exist_ok=True)
font = ImageFont.load_default(size=20)

# 1) rembg 抠图（白底 -> 透明），用 Python API（CLI 的 python -m rembg 在本环境不可用）
#    排除已抠出的 *_cut.png，重跑时直接跳过抠图只做合成
jobs = sorted(glob.glob(os.path.join(ROOT, "_suitgen", "*", "*.png")))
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
    if (i + 1) % 12 == 0:
        print(f"  {i + 1}/{len(jobs)}")
print("rembg done")

# 2) 对齐合成
made = 0
for sp in SPECIES:
    for stage in (2, 3):
        base_p = os.path.join(D, sp + SUF[stage] + ".png")
        base = Image.open(base_p).convert("RGBA")
        bb = base.split()[-1].getbbox()
        bh = bb[3] - bb[1]
        bcx = (bb[0] + bb[2]) / 2
        target_h = int(bh * FIT)
        for suit in ("astronaut", "hero", "winter"):
            cut = os.path.join(ROOT, "_suitgen", f"{sp}_{stage}_{suit}")
            cands = glob.glob(os.path.join(cut, "*_cut.png"))
            if not cands:
                print("MISS", cut)
                continue
            im = Image.open(cands[0]).convert("RGBA")
            # 先把主体从 1024 画布里裁出来，再均匀缩放！
            # （旧版直接 resize((sw*k, sh*k)) 是非均匀缩放：画布是正方形，
            #   目标尺寸却按主体长宽比给，等于横向挤压 sw/sh 倍 → 宠物被压扁）
            sbb = im.split()[-1].getbbox()
            im = im.crop(sbb)
            sw, sh = im.size
            k = target_h / sh
            tw, th = max(1, int(sw * k)), max(1, int(sh * k))
            im2 = im.resize((tw, th), Image.LANCZOS)
            # 底边对齐底图底边，水平居中对齐包围盒中心
            x = int(bcx - tw / 2)
            y = bb[3] - th
            # 关键：底图只用来取包围盒做对齐参考，绝不作为背景垫图！
            # 套装立绘是完整角色（含自身身体/四肢），垫上裸宠底图后，
            # 抠图的半透明边缘与轮廓差处会露出底下的裸宠 → 重影/双宠
            canvas = Image.new("RGBA", base.size, (0, 0, 0, 0))
            canvas.alpha_composite(im2, (x, y))
            out = os.path.join(D, f"{sp}{SUF[stage]}-{suit}.png")
            canvas.save(out)
            made += 1
print("aligned", made)

# 3) 总览图（每套装一张：12 物种 × 2 阶段）
CELL = 170
for suit in ("astronaut", "hero", "winter"):
    cols, rows = 6, 4
    sheet = Image.new("RGBA", (cols * CELL, rows * (CELL + 26)), "#f4f6fb")
    dr = ImageDraw.Draw(sheet)
    for idx, sp in enumerate(SPECIES):
        for j, stage in enumerate((2, 3)):
            p = os.path.join(D, f"{sp}{SUF[stage]}-{suit}.png")
            im = Image.open(p).convert("RGBA").resize((CELL - 16, CELL - 16), Image.LANCZOS)
            cx = (idx % cols) * CELL
            # 每个物种占连续两行（少年/成年）——早年漏乘 j，两阶段叠在同一格成重影
            cy = ((idx // cols) * 2 + j) * (CELL + 26)
            sheet.alpha_composite(im, (cx + 8, cy + 8))
            dr.text((cx + 8, cy + CELL + 2), f"{CN[sp]}·{'少年' if stage == 2 else '成年'}", fill="#33406b", font=font)
    out = os.path.join(OUT, f"_suits-{suit}.png")
    sheet.convert("RGB").save(out)
    print("sheet ->", out)
print("OK")
