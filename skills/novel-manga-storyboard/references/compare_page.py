#!/usr/bin/env python3
"""把参考页和自己的渲染页拼成一张对比图——数字全过但一看就不像，是最常见的失败。

    python compare_page.py "参考本子/021.jpg" "data/projects/x/images/abc.png" -o cmp.jpg
    python compare_page.py "参考本子" "data/projects/x/images" -o cmp.jpg --pick 3

两种用法：
  单页对比  两个文件路径 → 左右并排
  批量挑页  两个目录     → 按「冲击力」自动挑 N 张最像的参考页，各配一张你的页

为什么需要它：`check_impact.py` 只能说明「明暗分布落在参考区间里」，
说明不了「格子排得像不像」。我第一次那页拿了 8/8 满分，并排一看是张干净线稿，
一个网点都没有——纯靠指标看不出这种事。

退出码 0 = 生成了图；2 = 用法错误或找不到图。
"""
import argparse
import os
import sys

from PIL import Image

EXTS = (".png", ".jpg", ".jpeg", ".webp")


def _load(path, height):
    im = Image.open(path).convert("RGB")
    w = max(1, round(im.width * height / im.height))
    return im.resize((w, height), Image.LANCZOS)


def _files(folder):
    return [os.path.join(folder, n) for n in sorted(os.listdir(folder))
            if n.lower().endswith(EXTS)]


def _impact_key(path):
    """挑参考页用：中间调越多、黑越重，越像「冲击力强」的页。

    只用明暗，不看版式——版式探测器在参考本子上不可靠（见 check_impact.py 的说明）。
    """
    import numpy as np
    im = Image.open(path).convert("L")
    im = im.resize((350, max(1, round(im.height * 350 / im.width))), Image.LANCZOS)
    a = np.asarray(im, dtype=np.float32)
    paper_level = float(np.percentile(a, 96))
    if paper_level < 40:
        return 0.0
    light = float((a >= paper_level - 12).mean())
    dark = float((a < paper_level * 0.35).mean())
    mid = max(0.0, 1.0 - light - dark)
    return mid + dark * 0.5


def strip(images, out, gap=16, bg=(245, 245, 245), labels=None):
    h = images[0].height
    W = sum(i.width for i in images) + gap * (len(images) + 1)
    canvas = Image.new("RGB", (W, h + gap * 2), bg)
    x = gap
    for im in images:
        canvas.paste(im, (x, gap))
        x += im.width + gap
    canvas.save(out, quality=92)
    return canvas.size


def main(argv=None):
    ap = argparse.ArgumentParser(description="参考页 vs 渲染页 并排对比")
    ap.add_argument("reference", help="参考本子目录，或单张参考图")
    ap.add_argument("mine", help="我的图片目录，或单张渲染图")
    ap.add_argument("-o", "--out", default="compare.jpg")
    ap.add_argument("--height", type=int, default=1080, help="每张图统一高度（默认 1080）")
    ap.add_argument("--pick", type=int, default=3, help="目录模式下挑几张参考页（默认 3）")
    args = ap.parse_args(argv)

    ref_is_dir = os.path.isdir(args.reference)
    mine_is_dir = os.path.isdir(args.mine)

    if not ref_is_dir and not mine_is_dir:
        if not (os.path.isfile(args.reference) and os.path.isfile(args.mine)):
            print("找不到图", file=sys.stderr)
            return 2
        ims = [_load(args.reference, args.height), _load(args.mine, args.height)]
        print("已生成", args.out, strip(ims, args.out))
        return 0

    refs = _files(args.reference) if ref_is_dir else [args.reference]
    mines = _files(args.mine) if mine_is_dir else [args.mine]
    if not refs or not mines:
        print("目录里没有图", file=sys.stderr)
        return 2

    refs = sorted(refs, key=_impact_key, reverse=True)[:args.pick]
    ims = []
    for r in refs:
        ims.append(_load(r, args.height))
        if mines:
            ims.append(_load(mines.pop(0), args.height))
    print("已生成", args.out, strip(ims, args.out))
    print("参考页:", ", ".join(os.path.basename(r) for r in refs))
    return 0


if __name__ == "__main__":
    sys.exit(main())
