"""把三阶段立绘处理成页面可用资产。

输入：_stagegen/<species>-baby|adult/*.png （AI 生成、纯白底）
处理：rembg 抠图 → 按 alpha 包围盒裁切 → 按阶段不同留白重排 → 输出 640 / 256
输出：
    public/assets/pets/3d/<species>-1.png  幼年（FILL_BABY）
    public/assets/pets/3d/<species>-3.png  成年（FILL_ADULT）
    <same>@256.png
少年阶段直接复用已有的 <species>.png（FILL_TEEN）。

留白（FILL）是画布内主体的占比，配合形态差异形成"越小越缩、越大越撑"的观感。
"""
import os
import glob
import numpy as np
from PIL import Image, ImageDraw
from rembg import remove, new_session

ROOT = r"D:\workspace\mine\HomePetPoints‌\HomePetPoints‌"
GEN = os.path.join(ROOT, "_stagegen")
OUT = os.path.join(ROOT, "public", "assets", "pets", "3d")

ORDER = ["rat", "ox", "tiger", "rabbit", "dragon", "snake",
         "horse", "goat", "monkey", "rooster", "dog", "pig"]

SIZE = 640
FILL = {"baby": 0.78, "adult": 0.92}


def reframe(im, fill):
    a = np.array(im)[:, :, 3]
    ys, xs = np.where(a > 12)
    if len(ys) == 0:
        return None
    c = im.crop((int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1))
    w, h = c.size
    target = int(SIZE * fill)
    scale = target / max(w, h)
    nw, nh = max(1, int(w * scale)), max(1, int(h * scale))
    c = c.resize((nw, nh), Image.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
    canvas.paste(c, ((SIZE - nw) // 2, (SIZE - nh) // 2), c)
    return canvas


def main():
    session = new_session("u2net")
    report = []
    for key in ORDER:
        for stage, suffix in (("baby", "-1"), ("adult", "-3")):
            files = [f for f in glob.glob(os.path.join(GEN, f"{key}-{stage}", "*.png"))
                     if not os.path.basename(f).startswith("_")]
            if len(files) != 1:
                print(f"FAIL {key}-{stage}: expected 1 file, got {len(files)}")
                report.append((key, stage, None, 0.0, "missing"))
                continue
            img = Image.open(files[0]).convert("RGB")
            cut = remove(img, session=session)
            sq = reframe(cut, FILL[stage])
            if sq is None:
                print(f"FAIL {key}-{stage}: empty mask")
                report.append((key, stage, None, 0.0, "empty"))
                continue
            sq.save(os.path.join(OUT, key + suffix + ".png"))
            sq.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, key + suffix + "@256.png"))
            al = np.array(sq)[:, :, 3]
            cover = float((al > 12).mean())
            report.append((key, stage, sq, cover, "ok"))
            print(f"{key:8s}{stage:6s} cover={cover:6.1%}")

    # 3 行（阶段）× 12 列（物种）总览，浅底便于看边缘
    cell = 170
    sheet = Image.new("RGB", (cell * 12, cell * 3 + 34), (238, 242, 251))
    for col, key in enumerate(ORDER):
        for row, path in enumerate([f"{key}-1.png", f"{key}.png", f"{key}-3.png"]):
            p = os.path.join(OUT, path)
            if not os.path.exists(p):
                continue
            im = Image.open(p).convert("RGBA").resize((cell, cell), Image.LANCZOS)
            sheet.paste(im, (col * cell, row * cell), im)
    d = ImageDraw.Draw(sheet)
    for row, text in enumerate(["stage 1  baby", "stage 2  teen", "stage 3  adult"]):
        d.text((8, cell * 3 + 8 + row * 0), text, fill=(40, 40, 60))
    d.text((8, cell * 3 + 8), "row1=baby  row2=teen  row3=adult", fill=(40, 40, 60))
    sheet.save(os.path.join(OUT, "_stages.png"))
    print("sheet ->", os.path.join(OUT, "_stages.png"))


if __name__ == "__main__":
    main()
