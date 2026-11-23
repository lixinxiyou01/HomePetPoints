"""量化两个问题：
1) 横向压扁：套装图与底图的长宽比偏差（只按高度对齐，宽度跟套装图自身比例走）
2) 重影回声：中低 alpha（60~230）区域面积占比——干净图只有一圈细边缘，
   有回声的图会有一大片中等透明度形成第二个主体
"""
import os

import numpy as np
from PIL import Image

ROOT = r"D:\workspace\mine\HomePetPoints‌\HomePetPoints‌"
D = os.path.join(ROOT, "public", "assets", "pets", "3d")
SPECIES = ["rat", "ox", "tiger", "rabbit", "dragon", "snake",
           "horse", "goat", "monkey", "rooster", "dog", "pig"]
SUF = {2: "", 3: "-3"}

print(f"{'file':<24}{'baseAR':>8}{'suitAR':>8}{'AR差%':>8}{'宽比':>7}{'中alpha%':>9}")
rows = []
for sp in SPECIES:
    for stage in (2, 3):
        base_p = os.path.join(D, sp + SUF[stage] + ".png")
        ba = np.array(Image.open(base_p).convert("RGBA"))[:, :, 3]
        bmask = ba > 128
        bys, bxs = np.where(bmask)
        bw, bh = bxs.max() - bxs.min() + 1, bys.max() - bys.min() + 1
        bar = bw / bh
        for suit in ("astronaut", "hero", "winter"):
            p = os.path.join(D, f"{sp}{SUF[stage]}-{suit}.png")
            a = np.array(Image.open(p).convert("RGBA"))[:, :, 3]
            mask = a > 128
            ys, xs = np.where(mask)
            sw, sh = xs.max() - xs.min() + 1, ys.max() - ys.min() + 1
            sar = sw / sh
            ar_dev = (sar / bar - 1) * 100
            core = (a > 128).sum()
            mid = ((a > 60) & (a < 230)).sum()
            mid_pct = mid / max(core, 1) * 100
            rows.append((f"{sp}{SUF[stage]}-{suit}", bar, sar, ar_dev, mid_pct))

# 按问题排序输出
print("\n== 长宽比偏差 top（|AR差|>8% 判压扁/撑宽）==")
for r in sorted(rows, key=lambda r: -abs(r[3])):
    if abs(r[3]) > 8:
        print(f"{r[0]:<24}{r[1]:>8.3f}{r[2]:>8.3f}{r[3]:>+8.1f}{'':>7}{'':>9}")
print("\n== 中alpha 回声 top（>6% 判有重影）==")
for r in sorted(rows, key=lambda r: -r[4]):
    if r[4] > 6:
        print(f"{r[0]:<24}{r[1]:>8.3f}{r[2]:>8.3f}{'':>8}{'':>7}{r[4]:>9.1f}")
