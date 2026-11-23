"""统一留白重排 + 生成 12 生肖总览图（contact sheet）"""
import os
import glob
import numpy as np
from PIL import Image

D = r"D:\workspace\mine\HomePetPoints‌\HomePetPoints‌\public\assets\pets\3d"
SIZE = 640
FILL = 0.86

ORDER = ["rat", "ox", "tiger", "rabbit", "dragon", "snake",
         "horse", "goat", "monkey", "rooster", "dog", "pig"]


def reframe(path):
    im = Image.open(path).convert("RGBA")
    a = np.array(im)[:, :, 3]
    ys, xs = np.where(a > 12)
    if len(ys) == 0:
        return None
    c = im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    w, h = c.size
    target = int(SIZE * FILL)
    scale = target / max(w, h)
    nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
    c = c.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(c, ((SIZE - nw) // 2, (SIZE - nh) // 2), c)
    return canvas


for key in ORDER:
    p = os.path.join(D, key + ".png")
    if not os.path.exists(p):
        print("MISS", key)
        continue
    out = reframe(p)
    out.save(p)
    out.resize((256, 256), Image.LANCZOS).save(os.path.join(D, key + "@256.png"))

# 总览图 4x3，浅色背景便于看边缘
cols, rows, cell = 4, 3, 300
sheet = Image.new("RGB", (cols * cell, rows * cell), (238, 242, 251))
for i, key in enumerate(ORDER):
    p = os.path.join(D, key + ".png")
    if not os.path.exists(p):
        continue
    img = Image.open(p).convert("RGBA").resize((cell, cell), Image.LANCZOS)
    x, y = (i % cols) * cell, (i // cols) * cell
    sheet.paste(img, (x, y), img)
sheet.save(os.path.join(D, "_sheet.png"))
print("done", len(ORDER))
