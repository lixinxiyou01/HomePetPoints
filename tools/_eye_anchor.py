"""从 3D 立绘里估算眼睛高度，输出 200 网格坐标（供 gear.js 的 eyeY 使用）。
思路：眼睛是画面上最深的成片区域 → 逐行统计"深色且不透明"像素数，取峰值带中心。
运行：<venv>/python tools/_eye_anchor.py
"""
import os
import glob
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
D = os.path.join(ROOT, "public", "assets", "pets", "3d")

res = {}
for f in sorted(glob.glob(os.path.join(D, "*.png"))):
    sp = os.path.basename(f)[:-4]
    if "-" in sp or "@" in sp or sp.startswith("_"):
        continue
    im = Image.open(f).convert("RGBA").resize((200, 200), Image.LANCZOS)
    a = np.array(im).astype(np.float32)
    alpha = a[:, :, 3]
    lum = 0.299 * a[:, :, 0] + 0.587 * a[:, :, 1] + 0.114 * a[:, :, 2]
    dark = (lum < 90) & (alpha > 200)
    # 只在前 62% 高度里找（排除肚子下缘与地面阴影）
    dark[125:, :] = False
    # 只保留左右"眼睛区"的列，排除中轴（鼻子/嘴/胸前阴影都在中线）
    keep = np.zeros_like(dark)
    keep[:, 42:84] = True
    keep[:, 116:158] = True
    dark = dark & keep
    rows = dark.sum(axis=1)
    if rows.max() < 6:
        print(f"{sp:9s} SKIP (no dark cluster)")
        continue
    peak = int(rows.argmax())
    lo, hi = max(0, peak - 6), min(200, peak + 7)
    w = rows[lo:hi]
    cen = (np.arange(lo, hi) * w).sum() / max(1, w.sum())
    res[sp] = round(float(cen), 1)
    print(f"{sp:9s} eyeY={res[sp]:5.1f}  darkPx={int(rows.max())}")

print("\n--- gear.js ANCHOR 片段 ---")
for sp, y in res.items():
    print(f"    {sp}: {{ eyeY: {y} }},")
