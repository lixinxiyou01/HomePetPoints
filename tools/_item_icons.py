"""把商城道具的 AI 图标处理成页面资产。

输入：_itemgen/<code>/*.png （AI 生成、纯白底）
处理：rembg 抠图 → alpha 包围盒裁切 → 统一留白居中 → 输出 512 / 128
输出：public/assets/items/<code>.png、<code>@128.png、_sheet.png
"""
import os
import glob
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from rembg import remove, new_session

ROOT = r"D:\workspace\mine\HomePetPoints‌\HomePetPoints‌"
GEN = os.path.join(ROOT, "_itemgen")
OUT = os.path.join(ROOT, "public", "assets", "items")

# 按分类排列，便于总览图对照（食品 8 / 用品 8 / 套装 3 / 外观 1）
# 2026-10-24 套装化：下架 6 件单件配饰与槽扩展，上架 3 套套装
CODES = ["fish", "milk", "cake", "carrot", "apple", "pudding", "bone", "can",
         "soap", "facewash", "ball", "nest", "comb", "yarn", "shampoo", "bathtub", "frisbee", "musicbox",
         "suit_winter", "suit_hero", "suit_astronaut", "dye"]
LABELS = {
    "fish": "小饼干", "milk": "牛奶", "cake": "小蛋糕",
    "carrot": "胡萝卜", "apple": "红苹果", "pudding": "布丁", "bone": "香烤骨头", "can": "营养罐头",
    "soap": "香皂", "facewash": "洗面奶", "ball": "玩具球", "nest": "小窝",
    "comb": "小梳子", "yarn": "毛线球", "shampoo": "泡泡浴液", "bathtub": "大浴盆", "frisbee": "飞盘", "musicbox": "音乐盒",
    "suit_winter": "冬日毛线装", "suit_hero": "星辉英雄装", "suit_astronaut": "宇航服", "dye": "染色剂",
}

SIZE = 512
FILL = 0.84


def reframe(im, fill=FILL):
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
    os.makedirs(OUT, exist_ok=True)
    session = new_session("u2net")
    rows = []
    for code in CODES:
        files = [f for f in glob.glob(os.path.join(GEN, code, "*.png"))
                 if not os.path.basename(f).startswith("_")]
        if len(files) != 1:
            print(f"FAIL {code}: expected 1 file, got {len(files)}")
            continue
        img = Image.open(files[0]).convert("RGB")
        sq = reframe(remove(img, session=session))
        if sq is None:
            print(f"FAIL {code}: empty mask")
            continue
        sq.save(os.path.join(OUT, code + ".png"))
        sq.resize((128, 128), Image.LANCZOS).save(os.path.join(OUT, code + "@128.png"))
        cover = float((np.array(sq)[:, :, 3] > 12).mean())
        rows.append((code, cover))
        print(f"{code:12s} cover={cover:6.1%}")

    # 总览图：6 列 × 2 行，带中文名
    cell, cols = 180, 6
    rows_n = (len(CODES) + cols - 1) // cols
    head = 26
    sheet = Image.new("RGB", (cell * cols, (cell + head) * rows_n), (244, 246, 252))
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 15)
    except Exception:
        font = ImageFont.load_default()
    for i, code in enumerate(CODES):
        p = os.path.join(OUT, code + ".png")
        if not os.path.exists(p):
            continue
        x, y = (i % cols) * cell, (i // cols) * (cell + head)
        im = Image.open(p).convert("RGBA").resize((cell, cell), Image.LANCZOS)
        sheet.paste(im, (x, y), im)
        d.text((x + 10, y + cell + 4), f"{LABELS.get(code, code)}  {code}", fill=(50, 50, 70), font=font)
    sheet.save(os.path.join(OUT, "_sheet.png"))
    print("sheet ->", os.path.join(OUT, "_sheet.png"), f"({len(rows)}/{len(CODES)} ok)")


if __name__ == "__main__":
    main()
