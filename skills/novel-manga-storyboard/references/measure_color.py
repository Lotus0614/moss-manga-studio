"""彩色页的量测：明度预算 + 是不是真的上了色。

黑白页用 measure_page.py（纸白 / 网点 / 墨块那套判据，取自 269 本单行本 × 20 页 = 5307 页，
见 PAGE-METRICS.md §4.4）。
**彩色页不能套那一套**：彩色页没有「纸白」，暖色填充会被判成「暗」，
整页会被误判成不合格（我们第一版三张彩色页全被判 FAIL，就是这么来的）。

⚠ 这里的阈值是**自定**的，不是从参考本子标定出来的——手上 269 本标定素材全是黑白
（`survey_material.py` 会把彩色本筛掉，它们会污染 paper 分位数）。
下面括号里是我们自己 3 张彩色页的实测值，只当起点，不当真理。
量的是四件事：

  L     整页平均明度（0-255）——140–210 之间；低于 140 闷，高于 210 发白
  hi    L>200 的像素占比——>= 0.15；亮部太少，页就是一片中灰，没有呼吸
  lo    L<70 的像素占比——<= 0.20；死黑太多会把彩色页压成黑白页
        （注意：深色头发本身就算「死黑」，双黑发页会偏高，别一看到就改）
  sat   平均彩度（HSV 的 S）——0.10–0.45；低于 0.10 说明几乎没上色，
        高于 0.45 是艳俗，不是「低饱和平涂」
  warm/cool  彩色像素里偏暖 / 偏冷各占多少——两侧都该有肉，
        单侧 > 0.95 说明这一页只有一种光，没有冷暖对比

用法：
  python measure_color.py a.png b.png
  python measure_color.py data/projects/<slug>/images/*.png
"""

import sys
import os

try:
    from PIL import Image
except ImportError:
    print("需要 Pillow：pip install pillow")
    sys.exit(2)

# 判定线（自定，见文件头）
L_MIN, L_MAX = 140.0, 210.0
HI_MIN = 0.15
LO_MAX = 0.20
SAT_MIN, SAT_MAX = 0.10, 0.45


def measure(path):
    im = Image.open(path).convert("RGB")
    w, h = im.size
    im = im.resize((max(1, w // 2), max(1, h // 2)), Image.LANCZOS)

    try:
        import numpy as np

        a = np.asarray(im, dtype=np.float32)
        r, g, b = a[..., 0], a[..., 1], a[..., 2]
        lum = 0.299 * r + 0.587 * g + 0.114 * b
        n = lum.size
        mean_l = float(lum.mean())
        hi = float((lum > 200).sum()) / n
        lo = float((lum < 70).sum()) / n

        mx = a.max(axis=2)
        mn = a.min(axis=2)
        sat_map = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1), 0.0)
        sat = float(sat_map.mean())

        coloured = (sat_map > 0.18).sum()
        if coloured:
            warm = float(((sat_map > 0.18) & (r >= b)).sum()) / float(coloured)
        else:
            warm = 0.0
        cool = 1.0 - warm if coloured else 0.0
    except ImportError:
        px = list(im.getdata())
        n = len(px)
        lum = [0.299 * r + 0.587 * g + 0.114 * b for r, g, b in px]
        mean_l = sum(lum) / n
        hi = sum(1 for v in lum if v > 200) / n
        lo = sum(1 for v in lum if v < 70) / n
        sats = []
        warm_n = 0
        coloured = 0
        for r, g, b in px:
            mx, mn = max(r, g, b), min(r, g, b)
            s = 0.0 if mx == 0 else (mx - mn) / mx
            sats.append(s)
            if s > 0.18:
                coloured += 1
                if r >= b:
                    warm_n += 1
        sat = sum(sats) / n
        warm = warm_n / coloured if coloured else 0.0
        cool = 1.0 - warm if coloured else 0.0

    return dict(
        path=path, size=(w, h), L=mean_l, hi=hi, lo=lo, sat=sat, warm=warm, cool=cool
    )


def verdict(m):
    bad = []
    if m["L"] < L_MIN:
        bad.append("整页偏闷")
    elif m["L"] > L_MAX:
        bad.append("整页发白")
    if m["hi"] < HI_MIN:
        bad.append("亮部不足")
    if m["lo"] > LO_MAX:
        bad.append("死黑过多")
    if m["sat"] < SAT_MIN:
        bad.append("几乎没上色")
    elif m["sat"] > SAT_MAX:
        bad.append("彩度过高")
    if max(m["warm"], m["cool"]) > 0.95:
        bad.append("只有单侧冷暖")
    return bad


def main(argv):
    paths = [p for p in argv if os.path.isfile(p)]
    if not paths:
        print(__doc__.strip() if __doc__ else "用法：python measure_color.py <png...>")
        return 0 if any(a in ('-h', '--help') for a in argv) else 2

    rows = []
    for p in paths:
        m = measure(p)
        bad = verdict(m)
        rows.append((m, bad))
        print(
            f"{os.path.basename(p)[:42]:42s} "
            f"L={m['L']:6.1f} hi={m['hi']:.3f} lo={m['lo']:.3f} "
            f"sat={m['sat']:.3f} warm={m['warm']:.2f} cool={m['cool']:.2f}  "
            f"{'、'.join(bad) or 'OK'}"
        )

    ok = sum(1 for _, b in rows if not b)
    n = len(rows)
    print("-" * 100)
    print(
        f"汇总 n={n}  L={sum(m['L'] for m, _ in rows) / n:.1f}  "
        f"hi={sum(m['hi'] for m, _ in rows) / n:.3f}  "
        f"lo={sum(m['lo'] for m, _ in rows) / n:.3f}  "
        f"sat={sum(m['sat'] for m, _ in rows) / n:.3f}"
    )
    print(f"合格 {ok}/{n}")
    return 0 if ok == n else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
