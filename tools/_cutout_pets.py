"""用 rembg 抠出主体 → 裁切居中 → 输出统一尺寸透明 PNG
输出：public/assets/pets/3d/<species>.png (640) 与 <species>@256.png
"""
import os
import glob
import numpy as np
from PIL import Image
from rembg import remove, new_session

SRC = r"D:\workspace\mine\HomePetPoints‌\HomePetPoints‌\public\assets\pets"
OUT = os.path.join(SRC, "3d")
os.makedirs(OUT, exist_ok=True)

MAP = [
    ("chibi_mouse", "rat"),
    ("chibi_ox", "ox"),
    ("chibi_tiger", "tiger"),
    ("chibi_rabbit", "rabbit"),
    ("chibi_baby_dr", "dragon"),
    ("chibi_baby_sn", "snake"),
    ("chibi_pony", "horse"),
    ("chibi_lamb", "goat"),
    ("chibi_baby_mo", "monkey"),
    ("chibi_baby_ro", "rooster"),
    ("chibi_puppy", "dog"),
    ("chibi_piglet", "pig"),
]


def species_of(filename):
    for pat, key in MAP:
        if pat in filename:
            return key
    return None


def cutout(img, session):
    return remove(img, session=session)

def square(cut, size=640, pad_ratio=0.06):
    arr = np.array(cut)
    alpha = arr[:, :, 3]
    ys, xs = np.where(alpha > 12)
    if len(ys) == 0:
        return None
    y0, y1, x0, x1 = int(ys.min()), int(ys.max()), int(xs.min()), int(xs.max())
    pad = int(max(x1 - x0, y1 - y0) * pad_ratio)
    box = (max(0, x0 - pad), max(0, y0 - pad), min(cut.width, x1 + pad), min(cut.height, y1 + pad))
    c = cut.crop(box)
    w, h = c.size
    s = max(w, h)
    canvas = Image.new("RGBA", (s, s), (0, 0, 0, 0))
    canvas.paste(c, ((s - w) // 2, (s - h) // 2), c)
    return canvas.resize((size, size), Image.LANCZOS)


def main():
    session = new_session("u2net")
    files = sorted(glob.glob(os.path.join(SRC, "3D_rendered_*.png")))
    print("found", len(files))
    for f in files:
        key = species_of(os.path.basename(f))
        if not key:
            print("SKIP (no map):", os.path.basename(f))
            continue
        img = Image.open(f).convert("RGB")
        cut = cutout(img, session)
        sq = square(cut)
        if sq is None:
            print("FAIL (empty mask):", key)
            continue
        sq.save(os.path.join(OUT, key + ".png"))
        sq.resize((256, 256), Image.LANCZOS).save(os.path.join(OUT, key + "@256.png"))
        # 透明覆盖率，用来判断抠图是否合理（太低=误删主体，太高=没抠掉背景）
        a = np.array(sq)[:, :, 3]
        cover = float((a > 12).mean())
        print(f"{key:9s} ok  cover={cover:.1%}  src={os.path.basename(f)[:34]}")


if __name__ == "__main__":
    main()
