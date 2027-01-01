"""把每日翻牌贴纸的 AI 原图处理成页面资产。

输入：D:/workspace/mine/hpp-stickergen/<key>/img.* （AI 生成、纯白底）
处理：rembg 抠图 → alpha 包围盒裁切 → 统一留白居中 → 输出 256 / 128
输出：public/assets/stickers/<key>.png、<key>@128.png、_sheet.png
"""
import os
import glob
import numpy as np
from PIL import Image, ImageDraw, ImageFont
from rembg import remove, new_session

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GEN = r"D:\workspace\mine\hpp-stickergen"
OUT = os.path.join(ROOT, "public", "assets", "stickers")

# 与 server/services/fun.js 的 STICKERS 顺序保持一致
STICKERS = [
    ("star", "小星星"), ("rainbow", "小彩虹"), ("candy", "小糖果"), ("flower", "小花朵"),
    ("crown", "小皇冠"), ("rocket", "小火箭"), ("cloud", "小云朵"), ("dino", "小恐龙"),
    ("cat", "小猫咪"), ("dog", "小狗"), ("rabbit", "小兔子"), ("bear", "小熊"),
    ("panda", "小熊猫"), ("fox", "小狐狸"), ("lion", "小狮子"), ("tiger", "小老虎"),
    ("monkey", "小猴子"), ("koala", "考拉"), ("frog", "小青蛙"), ("pig", "小猪"),
    ("cow", "小奶牛"), ("chick", "小鸡"), ("penguin", "小企鹅"), ("owl", "猫头鹰"),
    ("unicorn", "独角兽"), ("bee", "小蜜蜂"), ("butterfly", "小蝴蝶"), ("ladybug", "小瓢虫"),
    ("turtle", "小乌龟"), ("fish", "小鱼儿"), ("whale", "小鲸鱼"), ("dolphin", "小海豚"),
    ("octopus", "小章鱼"), ("crab", "小螃蟹"), ("snail", "小蜗牛"), ("hedgehog", "小刺猬"),
    ("squirrel", "小松鼠"), ("deer", "小鹿"), ("elephant", "大象"), ("giraffe", "长颈鹿"),
    ("zebra", "小斑马"), ("sheep", "小绵羊"), ("horse", "小马"), ("duck", "小鸭子"),
    ("swan", "小天鹅"), ("parrot", "小鹦鹉"), ("peacock", "孔雀"), ("flamingo", "火烈鸟"),
    ("dragon", "小龙"), ("ghost", "小幽灵"), ("robot", "小机器人"), ("alien", "小外星人"),
    ("snowman", "小雪人"), ("angel", "小天使"), ("wizard", "小魔法师"), ("fairy", "小精灵"),
    ("mermaid", "小美人鱼"), ("apple", "小苹果"), ("strawberry", "小草莓"), ("cherry", "小樱桃"),
    ("grape", "小葡萄"), ("watermelon", "小西瓜"), ("orange", "小橘子"), ("lemon", "小柠檬"),
    ("peach", "小桃子"), ("pear", "小梨子"), ("banana", "小香蕉"), ("pineapple", "小菠萝"),
    ("coconut", "小椰子"), ("carrot", "小胡萝卜"), ("corn", "小玉米"), ("mushroom", "小蘑菇"),
    ("cupcake", "小蛋糕"), ("donut", "小甜甜圈"), ("cookie", "小饼干"), ("lollipop", "棒棒糖"),
    ("icecream", "冰淇淋"), ("chocolate", "巧克力"), ("honey", "小蜂蜜"), ("bread", "小面包"),
    ("cheese", "小奶酪"), ("milk", "小牛奶"), ("tea", "小茶杯"), ("popcorn", "爆米花"),
    ("sun", "小太阳"), ("moon", "小月亮"), ("snowflake", "小雪花"), ("leaf", "小叶子"),
    ("tree", "小树"), ("cactus", "小仙人掌"), ("clover", "四叶草"), ("tulip", "小郁金香"),
    ("sunflower", "小向日葵"), ("rose", "小玫瑰"), ("earth", "小地球"), ("comet", "小流星"),
    ("balloon", "小气球"), ("gift", "小礼物"), ("heart", "小爱心"), ("key", "小钥匙"),
]

SIZE = 256
FILL = 0.86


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


def find_img(key):
    for ext in ("jpg", "jpeg", "png", "webp"):
        p = os.path.join(GEN, key, "img." + ext)
        if os.path.exists(p):
            return p
    return None


def main():
    os.makedirs(OUT, exist_ok=True)
    session = new_session("u2net")
    ok, missing = [], []
    for key, _ in STICKERS:
        src = find_img(key)
        if not src:
            missing.append(key)
            continue
        img = Image.open(src).convert("RGB")
        sq = reframe(remove(img, session=session))
        if sq is None:
            print(f"FAIL {key}: empty mask")
            missing.append(key)
            continue
        sq.save(os.path.join(OUT, key + ".png"))
        sq.resize((128, 128), Image.LANCZOS).save(os.path.join(OUT, key + "@128.png"))
        ok.append(key)
        print(f"OK {key}")
    print(f"done {len(ok)}/{len(STICKERS)} missing={missing}")

    # 总览图：10 列，带中文名
    cell, cols, head = 128, 10, 20
    rows_n = (len(STICKERS) + cols - 1) // cols
    sheet = Image.new("RGB", (cell * cols, (cell + head) * rows_n), (244, 246, 252))
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype(r"C:\Windows\Fonts\msyh.ttc", 12)
    except Exception:
        font = ImageFont.load_default()
    for i, (key, label) in enumerate(STICKERS):
        p = os.path.join(OUT, key + "@128.png")
        if not os.path.exists(p):
            continue
        x, y = (i % cols) * cell, (i // cols) * (cell + head)
        im = Image.open(p).convert("RGBA")
        sheet.paste(im, (x, y), im)
        d.text((x + 8, y + cell + 2), f"{label} {key}", fill=(50, 50, 70), font=font)
    sheet.save(os.path.join(OUT, "_sheet.png"))
    print("sheet ->", os.path.join(OUT, "_sheet.png"))


if __name__ == "__main__":
    main()
