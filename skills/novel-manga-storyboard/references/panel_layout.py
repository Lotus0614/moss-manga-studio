# -*- coding: utf-8 -*-
"""量参考本子的**真实格位**：每页每一格占页面的哪个位置、多大、怎么切的。

`measure_page.py` 只回答「这页几格、主格多大」；这个脚本回答「格子在哪儿、怎么切」——
它把每页切成若干矩形，归一化成 0–1 的分数坐标，再把整个参考组里重复出现的版面
聚成「版式原型」。原型可以直接抄成 `page.json` 的 `bbox`（`--canvas 768x1280` 会算好像素值）。

**但先说结论：别指望「命名原型」。** 780 页上验过，20 个最高频的矩形版式只覆盖 35.1%，
其中 28.7% 是「满版 1 格」，第 2 名起每个只有 0.3–0.8%。本子不复用版面——
90.4% 的页是「有主格的混合切」，但主格位置和窄条挂法每页都在换。
这个脚本真正的用处是**看形态**（大格在哪一角、窄条是横是竖、压不压边）和
**抄一个大致骨架**，不是查表点号。详见 `PAGE-METRICS.md` §3.1。

用法：
    python panel_layout.py                          # 默认参考目录，每本抽 12 页，打印原型表
    python panel_layout.py <目录或.cbz> [每本页数]
    python panel_layout.py <目录> 20 --max-books 4 --json
    python panel_layout.py <目录> 20 --canvas 768x1280     # 原型附带像素 bbox
    python panel_layout.py <目录> 20 --all                # 全库跑（>2000 页要显式加这个）
    python panel_layout.py <目录> 4 --overlay D:\\tmp      # 把框画回原图，肉眼验收

算法是 XY-cut（递归找横贯整块区域的「白缝」再切开）：
- 一行里墨迹占比 < 1.5% 且连续长度 ≥ 页高 0.6% → 判为横向白缝，切一刀
- 列同理；横缝竖缝都在时，先切**相对更宽**的那条
- 切到没有白缝为止，剩下的叶子块面积 ≥ 页 1.5% 且含墨 ≥ 4% 才算一格

每页还会算一个**切分签名**，比如 `H(V(.,.),.)` = 先横切一刀，上半再竖切成两格，下半一格。
签名相同的页，版面骨架就相同——这是比坐标更稳的「版式指纹」。

**已知偏差**（读数字前必须知道）：
- 斜切格 / 破框 / 圆形格会被当成矩形，边界位置偏粗
- **嵌格（画中画）压在别的格上时量不出来**——它没有横贯整块区域的白缝，
  会被并进底下那个大格。所以「大格 + 角上小嵌格」这类页会被记成 1 格。
  这类页的真实数量看 `PAGE-METRICS.md` 的格数分布。
- 彩页（封面/彩插）直接跳过，不参与统计
- 出血页（人物顶到纸边）没有页边留白，能正确识别为 1 格

所以：**这份脚本量的是「矩形格怎么排」，不是「本子一共有几种版面」**。
嵌格、破框、斜切那些花招仍按 `DOUJIN-PAGE-GRAMMAR.md` §3 走。
"""
import json
import os
import random
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from measure_page import ARCHIVE_EXT, IMG_EXT, MEMBER_SEP, cbz_members, is_archive, read_image  # noqa: E402

DEFAULT_ROOT = '.'   # 不给路径就量当前目录；素材根自己传
WIDTH = 520          # 量版面用不着原图分辨率，缩到这个宽就够
MIN_GUTTER = 0.006   # 白缝至少占该方向 0.6%
INK_DROP = 22        # 比纸白暗 22 个灰阶才算「墨」
GUTTER_TOL = 12      # 比纸白暗 12 个灰阶以内都算「白」（容得下网点与 JPEG 噪声）
GUTTER_ABS = 0.55    # 白缝的绝对下限：白像素占比低于这个数就不是缝
GUTTER_REL = 0.18    # 还要比本块的白占比 60 分位再高这么多（自适应，深色页也能切）
MAX_GUTTER = 0.09    # 白段宽度超过本块该方向的 9% 就不是缝，是格内的大片白
MIN_AREA = 0.015     # 一格至少占整页 1.5%
MIN_SIDE = 0.06      # 但任何一边小于页宽/页高的 6% 一律不算格（见下）
MIN_INK = 0.04       # 一格至少含 4% 的墨，纯白块不算格
COLOR_SAT = 12.0     # 平均饱和度高过这个数就判为彩页，不参与版面统计
SNAP = 0.05          # 聚原型时把（归一化后的）坐标吸附到 5% 的格子
MAX_DEPTH = 10       # XY-cut 递归上限


# ---------------------------------------------------------------- 切分树

def _runs(mask):
    """把布尔序列切成连续 True 段，返回 [(start, end)]。"""
    out, start = [], None
    for i, v in enumerate(mask):
        if v and start is None:
            start = i
        elif not v and start is not None:
            out.append((start, i))
            start = None
    if start is not None:
        out.append((start, len(mask)))
    return out


def _smooth(frac, k=3):
    """滑动平均，压掉单像素噪声——网点页的剖面抖得厉害。"""
    if len(frac) <= k:
        return frac
    pad = np.pad(frac, (k // 2, k // 2), mode='edge')
    return np.convolve(pad, np.ones(k) / k, mode='valid')[:len(frac)]


def _best_gutter(frac, min_len):
    """找这块区域里**最像缝**的一条线。返回 (位置, 强度) 或 (None, 0)。

    `frac` 是「这一行/列里接近纸白的像素占比」。两条规矩：

    1. **不能要求接近 1.0**。满版单行本的格缝常只有 70–90% 白（夹着网点、
       对白框、人物衣角），纯白判据会在整页里一条缝都找不到，6 格页被读成 1 格。
    2. **一次只切一刀，切在最空的地方**。早先版本把所有超过阈值的段都切掉，
       结果格内的大片白（对白框、白衬衫）也被当成缝，一页切出 12 格。
       缝的定义是「这块区域里最空的那条横贯线」，所以每层只取一个全局峰。

    3. **缝是细的**。格与格之间的缝通常 3–15 像素；而格内的大片白
       （对白框、说明文字框、白衬衫）是几十像素宽的带状白。所以宽度超过
       `MAX_GUTTER` 的白段一律不算缝——这条把 `i_040` 那类「文字框被当成缝」
       的过切挡掉了大半。

    阈值是自适应的：`max(绝对下限, 本块白占比的 75 分位 + 增量)`，
    这样网点密的深色页和留白多的浅色页用同一套参数都能切。
    """
    f = _smooth(frac)
    thr = max(GUTTER_ABS, float(np.percentile(f, 75)) + GUTTER_REL)
    max_len = max(min_len, int(len(frac) * MAX_GUTTER))
    best, best_len = None, 0
    for s, e in _runs(f >= thr):
        if e - s < min_len or e - s > max_len:
            continue
        if e - s > best_len:
            best, best_len = (s + e) // 2, e - s
    if best is None:
        return None, 0.0
    return best, float(f[best])


def _cut_tree(content):
    """XY-cut 建树。节点是 ('H'|'V', pos, left, right) 或 ('leaf', (x0,y0,x1,y1))。

    `content` 直接就是「接近纸白的像素」布尔图——白缝 = 白像素占比高的行/列。
    """
    h, w = content.shape
    stack = [(0, 0, w, h, 0, 'root')]
    nodes = {'root': ('leaf', (0, 0, w, h))}
    while stack:
        x0, y0, x1, y1, depth, parent = stack.pop()
        sub = content[y0:y1, x0:x1]
        if sub.size == 0 or depth >= MAX_DEPTH:
            continue
        cut_y, sy = _best_gutter(sub.mean(axis=1), max(2, int(h * MIN_GUTTER)))
        cut_x, sx = _best_gutter(sub.mean(axis=0), max(2, int(w * MIN_GUTTER)))
        if cut_y is None and cut_x is None:
            continue
        # 横竖都有缝时，切「更像缝」的那条：用强度 × 长度归一化比较，
        # 早先按「占本块比例」比，结果总是先横切，长条格会被切歪。
        gy = sy * (cut_y is not None)
        gx = sx * (cut_x is not None)
        if cut_y is not None and (cut_x is None or gy >= gx):
            axis, pos = 'H', y0 + cut_y
            a = (x0, y0, x1, pos)
            b = (x0, pos, x1, y1)
        else:
            axis, pos = 'V', x0 + cut_x
            a = (x0, y0, pos, y1)
            b = (pos, y0, x1, y1)
        node = (axis, pos, a, b)
        nodes[parent] = node
        # 子块用坐标当 key，避免额外分配 id
        nodes[a] = ('leaf', a)
        nodes[b] = ('leaf', b)
        stack.append((a[0], a[1], a[2], a[3], depth + 1, a))
        stack.append((b[0], b[1], b[2], b[3], depth + 1, b))
    root = nodes['root']

    def build(n):
        if n[0] == 'leaf':
            return ('leaf', n[1])
        _axis, _pos, a, b = n
        return (n[0], build(nodes[a]), build(nodes[b]))

    return build(root)


def leaves(tree):
    """按「从上到下、从左到右」收集叶子框。"""
    out = []

    def walk(t):
        if t[0] == 'leaf':
            out.append(t[1])
            return
        walk(t[1])
        walk(t[2])

    walk(tree)
    return out


def signature(tree):
    """把切分树写成紧凑字符串：`.` 一格，`H(a,b)` 横切，`V(a,b)` 竖切。"""
    if tree[0] == 'leaf':
        return '.'
    return '%s(%s,%s)' % (tree[0], signature(tree[1]), signature(tree[2]))


# ---------------------------------------------------------------- 量一页

def detect(path):
    """量一页。返回 dict(panels, boxes, sig) 或 None（彩页/暗页/量不出）。"""
    im = read_image(path)
    rgb = im.convert('RGB')
    if rgb.width > WIDTH:
        rgb = rgb.resize((WIDTH, max(1, int(rgb.height * WIDTH / rgb.width))), 1)
    arr = np.asarray(rgb, dtype=np.float32)
    if float((arr.max(axis=2) - arr.min(axis=2)).mean()) > COLOR_SAT:
        return None                      # 彩页不是分镜参考，量了只会污染统计
    a = np.asarray(rgb.convert('L'), dtype=np.float32)
    h, w = a.shape
    paper = float(np.percentile(a, 96))
    if paper < 40:                       # 整页偏暗（黑页/暗调跨页），版面量不出来
        return None

    ink = a < (paper - INK_DROP)
    white = a >= (paper - GUTTER_TOL)
    if not (0.02 < ink.mean() < 0.95):
        return None

    tree = _cut_tree(white)
    boxes = []
    for (x0, y0, x1, y1) in leaves(tree):
        fw, fh = (x1 - x0) / float(w), (y1 - y0) / float(h)
        area = fw * fh
        if area < MIN_AREA:
            continue
        # 细条一律不是格。XY-cut 常把「页边/装订侧的窄边留白」切出来一条 1–4% 宽的竖条，
        # 或者把上一格与页边之间的一线空白切成一格；它们面积可能过 MIN_AREA，
        # 但真实本子里没有这么窄的格子。实测 448 个框里有 43 个（9.6%）是这种，
        # 其中 42 个贴页边——所以按「任一边 < 6%」直接丢，比按面积筛干净。
        if min(fw, fh) < MIN_SIDE:
            continue
        if ink[y0:y1, x0:x1].mean() < MIN_INK:
            continue                     # 页边留白切出来的纯白块
        boxes.append((x0 / w, y0 / h, x1 / w, y1 / h))
    if not boxes:
        return None
    boxes.sort(key=lambda b: (round(b[1], 3), round(b[0], 3)))
    return dict(path=path, panels=len(boxes), boxes=boxes, sig=signature(tree),
                sizes=[round((b[2] - b[0]) * (b[3] - b[1]), 3) for b in boxes])


# ---------------------------------------------------------------- 聚原型

def content_key(boxes):
    """按**内容外框**归一化后再吸附成网格，作为「原型」的指纹。

    这样「满版」和「带页边留白」会聚到一起——它们骨架相同，只是留白不同，
    而这正是我们想归类的：**格与格的相对关系**。页边留白另作一个维度看。
    """
    x0 = min(b[0] for b in boxes)
    y0 = min(b[1] for b in boxes)
    x1 = max(b[2] for b in boxes)
    y1 = max(b[3] for b in boxes)
    cw = max(1e-6, x1 - x0)
    ch = max(1e-6, y1 - y0)
    key = []
    for (a0, b0, a1, b1) in boxes:
        key.append(tuple(round(v / SNAP) for v in
                         ((a0 - x0) / cw, (b0 - y0) / ch, (a1 - x0) / cw, (b1 - y0) / ch)))
    return tuple(key)


def median_boxes(groups):
    """同一原型的多页取逐元素中位数，作为代表坐标。"""
    if len(groups) == 1:
        return [tuple(b) for b in groups[0]]
    arr = np.array([[list(b) for b in g] for g in groups], dtype=np.float32)
    med = np.median(arr, axis=0)
    return [tuple(round(float(v), 3) for v in row) for row in med]


def ascii_layout(boxes, cols=20, rows=13):
    """把一组归一化 box 画成字符图，每格用序号填满。

    行列比按 768×1280 ≈ 0.6 给（20 列 → 13 行），画出来才不变形。
    """
    grid = [[' '] * cols for _ in range(rows)]
    for i, (x0, y0, x1, y1) in enumerate(boxes):
        ch = str((i + 1) % 10)
        for r in range(rows):
            cy = (r + 0.5) / rows
            if not (y0 < cy < y1):
                continue
            for c in range(cols):
                cx = (c + 0.5) / cols
                if x0 < cx < x1:
                    grid[r][c] = ch
    return '\n'.join(''.join(row) for row in grid)


def to_pixels(boxes, canvas):
    """分数坐标 → 像素 bbox（对齐到 16 的倍数，符合 FORMAT.md 的画布约束）。"""
    w, h = canvas

    def snap(v, lim):
        v = int(round(v * lim))
        return max(0, min(lim, int(round(v / 16.0)) * 16))

    return [[snap(x0, w), snap(y0, h), snap(x1, w), snap(y1, h)] for (x0, y0, x1, y1) in boxes]


def overlay(path, boxes, out_dir):
    """把量到的框画回原图，用来肉眼验收探测准不准。

    只看数字很容易自欺：XY-cut 把两格并成一格、把页边留白当成格，
    打印出来都是「1 格」。这里直接画框，一眼就能看出漏了哪格。
    """
    from PIL import ImageDraw

    im = read_image(path).convert('RGB')
    d = ImageDraw.Draw(im)
    w, h = im.size
    for i, (x0, y0, x1, y1) in enumerate(boxes):
        d.rectangle([x0 * w, y0 * h, x1 * w, y1 * h], outline=(255, 0, 0), width=max(2, w // 200))
        d.text((x0 * w + 6, y0 * h + 6), str(i + 1), fill=(255, 0, 0))
    if not os.path.isdir(out_dir):
        os.makedirs(out_dir)
    name = os.path.splitext(os.path.basename(path.split(MEMBER_SEP)[0]))[0]
    tag = path.split(MEMBER_SEP)[1] if MEMBER_SEP in path else ''
    tag = os.path.splitext(os.path.basename(tag))[0] if tag else ''
    dst = os.path.join(out_dir, ('%s_%s.png' % (name, tag)).strip('_'))
    im.thumbnail((760, 1200))
    im.save(dst)
    return dst


# ---------------------------------------------------------------- 遍历素材

def find_books(root):
    """和 calibrate_metrics.py 同一套「本」的划分：一个目录一本，一个包（.cbz/.zip）一本。"""
    books = []
    label = os.path.basename(os.path.normpath(root))
    # 同 calibrate_metrics.py：直接把「一本」的目录传进来时，目录下就是图，别返回空表。
    loose_root = [f for f in sorted(os.listdir(root))
                  if os.path.splitext(f)[1].lower() in IMG_EXT]
    if loose_root:
        return [(label, label, [os.path.join(root, f) for f in loose_root])]
    for entry in sorted(os.listdir(root)):
        full = os.path.join(root, entry)
        if os.path.isdir(full):
            loose, cbzs = [], []
            for dp, _, fn in os.walk(full):
                for f in sorted(fn):
                    ext = os.path.splitext(f)[1].lower()
                    if ext in IMG_EXT:
                        loose.append(os.path.join(dp, f))
                    elif ext in ARCHIVE_EXT:
                        cbzs.append(os.path.join(dp, f))
            if loose:
                books.append((entry, entry, loose))
            for c in cbzs:
                books.append((entry, os.path.splitext(os.path.basename(c))[0], c))
        elif os.path.splitext(entry)[1].lower() in ARCHIVE_EXT:
            books.append((label, os.path.splitext(entry)[0], full))
    return books


def pages_of(source):
    if isinstance(source, list):
        return list(source)
    if is_archive(source):
        try:
            return cbz_members(source)
        except Exception:
            return []
    return [source]


# ---------------------------------------------------------------- CLI

def main(argv):
    positional, max_books, flags, canvas, out_overlay = [], None, set(), None, None
    it = iter(argv[1:])
    for a in it:
        if a in ('-h', '--help'):
            print(__doc__)
            return 0
        if a == '--max-books':
            try:
                max_books = int(next(it))
            except (StopIteration, ValueError):
                print('--max-books 后面要跟一个整数')
                return 2
            continue
        if a == '--canvas':
            try:
                w, h = next(it).lower().split('x')
                canvas = (int(w), int(h))
            except (StopIteration, ValueError):
                print('--canvas 写成 768x1280 这样')
                return 2
            continue
        if a == '--overlay':
            try:
                out_overlay = next(it)
            except StopIteration:
                print('--overlay 后面要跟一个输出目录')
                return 2
            continue
        if a.startswith('--'):
            flags.add(a)
            continue
        positional.append(a)

    root = positional[0] if positional else DEFAULT_ROOT
    try:
        per_book = int(positional[1]) if len(positional) > 1 else 12
    except ValueError:
        print('每本页数要是个整数，例如：python panel_layout.py <目录> 20')
        return 2
    if not os.path.isdir(root) and not is_archive(root):
        print('找不到参考目录：%s' % root)
        return 1

    books = find_books(root) if os.path.isdir(root) else [('(单本)', os.path.basename(root), root)]
    est = len(books) * per_book
    if est > 2000 and not max_books and '--all' not in flags:
        print('约 %d 页，太多。先抽样：--max-books 4；确实要全跑就加 --all。' % est)
        return 2
    if max_books:
        books = books[:max_books]

    rows = []
    for _group, name, source in books:
        pages = pages_of(source)
        if not pages:
            continue
        random.seed(11)
        random.shuffle(pages)
        got = []
        for p in pages:
            if len(got) >= per_book:
                break
            try:
                m = detect(p)
            except Exception:            # 坏页/坏包，跳过
                continue
            if m:
                got.append(m)
        if not got:
            continue
        rows.extend(got)
        if out_overlay:
            for m in got[:2]:
                overlay(m['path'], m['boxes'], out_overlay)
        print('%-44s %3d 页  格数均值 %.2f' % (name[:44], len(got),
                                              np.mean([g['panels'] for g in got])))

    if not rows:
        print('没有量到任何页面')
        return 1

    n = len(rows)
    print('-' * 96)
    dist = {}
    for r in rows:
        dist[r['panels']] = dist.get(r['panels'], 0) + 1
    print('n=%d  格数分布：' % n)
    for k in sorted(dist):
        print('  %d 格  %4d 页  %5.1f%%' % (k, dist[k], 100.0 * dist[k] / n))
    one = 100.0 * dist.get(1, 0) / n
    two = 100.0 * dist.get(2, 0) / n
    three = 100.0 * dist.get(3, 0) / n
    many = 100.0 * sum(c for k, c in dist.items() if k >= 4) / n
    # 注意：这里的格数来自本文件的切分（也是白缝式），和 PAGE-METRICS §2 的
    # 人眼计数（1 格 11% / 2 格 23% / 3 格 41% / ≥4 格 28%）不是同一个探测器，
    # 所以只报数、不拿它判合格。
    # 字面量里的 `%` 必须写成 `%%`：这是 % 格式化的字符串，一个裸 % 就会 TypeError。
    print('  1 格 %.1f%% ／ 2 格 %.1f%% ／ 3 格 %.1f%% ／ ≥4 格 %.1f%%'
          '   （人眼参考：11 / 23 / 41 / 28%%）'
          % (one, two, three, many))
    # 差量是单向的、可解释的：嵌格/破框/斜切没有横贯整块的白缝，会被并进底下的大格，
    # 于是「格子越多、花招越多」的页越容易被记成 1 格。所以本文件的 1 格占比永远偏高，
    # 只会把多格页并少、不会凭空造格。**格数看 PAGE-METRICS §2，形态看本文件。**
    print('     （差量单向：嵌格/破框/斜切被并进大格 → 1 格占比只会偏高，'
          '不会凭空造格。格数信 §2，形态信这里。）')

    # 切分签名分布：骨架层面的统计，比坐标更稳
    sigs = {}
    for r in rows:
        sigs[r['sig']] = sigs.get(r['sig'], 0) + 1
    print()
    print('切分签名（骨架）前 12：')
    for s, c in sorted(sigs.items(), key=lambda kv: -kv[1])[:12]:
        print('  %-34s %4d 页  %5.1f%%' % (s[:34], c, 100.0 * c / n))

    # 粗聚类：格数 × 主格九宫位 × dom 三档。
    # 这是「能稳定复用的维度」——比按坐标聚原型有用得多（原型除满版外全低于 1%）。
    # 切分签名家族也一并报：本子几乎全是「有主格的混合切」，纯竖条/纯横条排法基本不存在。
    fam = {'单格满版': 0, '纯竖切链': 0, '纯横切链': 0, '混合切（有主格）': 0}
    for s, c in sigs.items():
        if s == '.':
            fam['单格满版'] += c
        elif 'H' not in s:
            fam['纯竖切链'] += c
        elif 'V' not in s:
            fam['纯横切链'] += c
        else:
            fam['混合切（有主格）'] += c
    print()
    print('切分签名家族（骨架大类）：')
    for f, c in sorted(fam.items(), key=lambda kv: -kv[1]):
        print('  %-18s %4d 页  %5.1f%%' % (f, c, 100.0 * c / n))

    coarse = {}
    for r in rows:
        boxes = r['boxes']
        areas = [(b[2] - b[0]) * (b[3] - b[1]) for b in boxes]
        i = int(np.argmax(areas))
        dom = areas[i] / max(1e-9, sum(areas))
        b = boxes[i]
        cx, cy = (b[0] + b[2]) / 2.0, (b[1] + b[3]) / 2.0
        col = '左' if cx < 1 / 3.0 else ('中' if cx < 2 / 3.0 else '右')
        row = '上' if cy < 1 / 3.0 else ('中' if cy < 2 / 3.0 else '下')
        db = 'dom≥.70' if dom >= 0.70 else ('dom.55-.70' if dom >= 0.55 else 'dom<.55')
        coarse[(len(boxes), row + col, db)] = coarse.get((len(boxes), row + col, db), 0) + 1
    print()
    print('粗聚类（格数 × 主格九宫位 × dom 档）前 10——写稿按这三个维度轮换，别找「第 N 号原型」：')
    for k, c in sorted(coarse.items(), key=lambda kv: -kv[1])[:10]:
        print('  %d 格 · 主格%s · %-11s %4d 页  %5.1f%%' % (k[0], k[1], k[2], c, 100.0 * c / n))

    counts, groups = {}, {}
    for r in rows:
        k = content_key(r['boxes'])
        counts[k] = counts.get(k, 0) + 1
        groups.setdefault(k, []).append(r['boxes'])
    top = sorted(counts.items(), key=lambda kv: -kv[1])[:20]

    print('-' * 96)
    print('版面原型（前 %d 名，占全部页面的 %.1f%%）' % (
        len(top), 100.0 * sum(c for _k, c in top) / n))
    for rank, (k, c) in enumerate(top, 1):
        boxes = median_boxes(groups[k])
        sig = next(r['sig'] for r in rows if content_key(r['boxes']) == k)
        print()
        print('── 原型 %d ｜ %d 页（%.1f%%）｜ %d 格 ｜ %s'
              % (rank, c, 100.0 * c / n, len(boxes), sig))
        if canvas:
            print('   像素 bbox（%dx%d）：%s' % (canvas[0], canvas[1], to_pixels(boxes, canvas)))
        print('   分数：' + '  '.join('[%.2f,%.2f,%.2f,%.2f]' % tuple(b) for b in boxes))
        for line in ascii_layout(boxes).splitlines():
            print('   |' + line + '|')

    if '--json' in flags:
        out = []
        for k, c in top:
            boxes = median_boxes(groups[k])
            item = dict(count=c, share=round(100.0 * c / n, 1),
                        sig=next(r['sig'] for r in rows if content_key(r['boxes']) == k),
                        boxes=[[round(v, 3) for v in b] for b in boxes])
            if canvas:
                item['px'] = to_pixels(boxes, canvas)
            out.append(item)
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'layout-archetypes.json')
        with open(path, 'w', encoding='utf-8') as fh:
            json.dump(dict(n=n, dist=dist, sigs=sigs, archetypes=out), fh,
                      ensure_ascii=False, indent=2)
        print()
        print('已写出 %s' % path)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
