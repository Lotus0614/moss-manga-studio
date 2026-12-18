# -*- coding: utf-8 -*-
"""量一页的「本子度」：三色配比 + 格数 + 主格占比。

用法：
    python measure_page.py <图片或目录> [更多图片/目录...]
    python measure_page.py D:\\dshwork\\moss-manga-studio\\data\\projects\\proj-nbvin5\\images
    python measure_page.py --page <page.json> [更多 page.json...]     # 按版面核算，最准
    python measure_page.py --bleed <满版页图片...>                     # 单格满版页，别让脚本猜格数

目录里混着 .cbz / .zip 时自动展开（素材库里 159 本杂志是 cbz，2022 单行本那批是 zip，
两者都是 zip 容器、读法一样，不解开等于没标定）。
**别把整个素材根目录丢给它**：那是 8000+ 页，会跑很久。标定用
`calibrate_metrics.py`（自带按本抽样），这里只用来量你手上这几页。

判定线（见 PAGE-METRICS.md §4.4，取自 269 本单行本 × 20 页 = 5307 页）：
    **地板线**（低于这条 = 明显跑偏，必须改）
        paper >= 0.26 (p10)   dark <= 0.22 (p90)   mean >= 169 (p10)
    **好页线**（冲着这条画 = 像印出来的本子）
        paper >= 0.34 (p25)   dark <= 0.17 (p75)   mean >= 183 (p25)
    **报警**（只提示，不判不合格）
        ink > 0.19   ← 它和 dark 相关 0.91，几乎是同一个量，别拿它当主目标
    dom >= 0.50 且 top2 >= 0.80   ← **结构线，不分格数**

**为什么是两条线不是一条**：旧版这里是一条 `0.30 / 0.21 / 0.17 / 170`（取自参考组 4 本），
在 269 本真单行本上把 **23% 的正常页判成不合格**。问题不在数值，在**一条线干了两件事**：
既当「不能更差」，又当「要够好」。拆开之后，地板线 82.9% 的真本子能过，
好页线 61.7% 能过——这才是个能用的判据。

**为什么 ink 降级成报警**：`dark` 与 `ink` 的相关系数是 0.91，`mean` 对 `paper+dark` 的 R²=0.919。
边际贡献实测：去掉 `ink` 通过率只动 0.4 个百分点，去掉 `mean` 只动 0.2，
而**去掉 `paper` 会动 8.9 个百分点**。真正在筛东西的只有 `paper` 和 `dark`。
`ink`/`mean` 留着当报警器——某一项单独爆掉时说明出事了，但别拿它们当主要目标。

**为什么 dom 不分格数**：`dom >= 0.50` 的字面意思就是「主格 ≥ 其余所有格之和」，
它和格数无关，所以不需要分线。旧版这里有一套按格数分的 DOM_LINE
（1 格 0.90 / 2 格 0.50 / 3 格 0.31 / 4 格 0.22），**已经删掉**：那套线的分组数据来自
白缝切格，而白缝切格会把「大格 + 角上嵌格」并成 1 格，于是「1 格页占一半、dom 中位 1.000」
这个形状本身就是坏探测器的指纹。人眼逐页数过 66 页之后，真实格数分布是 3 格众数（41%），
不是 1 格占一半。**拿分错组的表取线，越精确越错。** 见 PAGE-METRICS.md §2、§3、§4.2。

两种模式各管什么：
- `--page` 读 page.json 的 bbox，算出真实格数与主格占比 —— **写稿阶段用这个**，
  不受画面内容干扰。**这是唯一可信的格数来源**（图片模式数不准）。
- 图片模式量三色配比 —— **出图之后用这个**，因为留白/压暗只有画出来才知道。
  它的 `dom` 会被格内大片浅色（被子、白墙）切断而低估，只当粗筛：
  `dom` 明显低于 page.json 算出来的值，就以 page.json 为准。

判据说明：
- paper = 该页灰度 96 百分位（每页自己的白，不用固定 255）
- 纸白 = a >= paper-12；纯黑 = a < paper*0.35；中间调 = 其余（主要是网点）
- ink = a < paper*0.20，比 dark 更严，专抓「黑头发/黑底占了半页」
  （参考本子 160 页实测：中位 5.1%、p90 10.5%、p95 14.5%、最大 26.3%）
- 格数 = 整行/整列白缝切出的矩形，面积 >=1.5% 页且自身含墨 >=10%
  **这条切法在本素材上系统性高估 1 格页**（嵌格/破框/压边窄条没有横贯白缝，
  会被并进底下的大格）。自动格位探测试过五类判据全失败，别再调它——
  格数靠 `--page` 读 bbox 或人眼数。图片模式的 `panels` 只当「大概几块」看。
"""
import io
import os
import re
import sys
import zipfile

import numpy as np

# 主格占比的**结构线**：主格必须 ≥ 其余所有格之和，即 dom >= 0.50。
# 它和格数无关——1 格页天然 1.00、3 格页 0.50 意味着两条窄格合计 0.50，
# 正是「一个巨格 + 2 条反应格」的正确形态。低于 0.50 就是四个格子差不多大（平铺）。
#
# 旧版这里是一张 DOM_LINE = {1: 0.90, 2: 0.50, 3: 0.31, 4: 0.22}（按格数分线），
# 已经删掉：那张表的分组来自白缝切格，而白缝切格把「大格 + 角上嵌格」并成 1 格，
# 于是「1 格页占一半」本身就是错的分组。人眼数 66 页后真实分布是 3 格众数（41%）。
# 拿分错组的表取线，越精确越错。见 PAGE-METRICS.md §2、§3。
DOM_LINE = 0.50
TOP2_LINE = 0.80

# 两条线（PAGE-METRICS.md §4.4，269 本单行本 × 20 页 = 5307 页标定）。
# 旧版是一条 0.30/0.21/0.17/170（参考组 4 本），在大样本上把 23% 的正常页判成不合格。
# 拆成两条：地板线判生死（真本子 82.9% 能过），好页线判好坏（61.7% 能过）。
FLOOR = dict(paper=0.26, dark=0.22, mean=169.0)    # p10 / p90 / p10
TARGET = dict(paper=0.34, dark=0.17, mean=183.0)   # p25 / p75 / p25
# ink 降级成报警：它和 dark 相关 0.91，去掉它通过率只动 0.4 个百分点。
INK_WARN = 0.19


def dom_line(panels=None):
    """主格占比下限。参数保留只为兼容旧调用点；**不再随格数变化**。"""
    return DOM_LINE


def top2_line(panels=None):
    """主格 + 第二格合计的下限。同样不分格数。"""
    return TOP2_LINE


# 图片模式量出来的 dom 天生比 bbox 算法小：格缝、页边、格内留白都不算进墨块。
# 这个余量是拿 6 本参考书 240 页对着 page.json 复算出来的中位差。
IMG_DOM_SLACK = 0.20
from PIL import Image

WIDTH = 420
IMG_EXT = {'.jpg', '.jpeg', '.png', '.webp', '.bmp'}
# 打包格式。`.cbz` 是漫画圈的标准叫法，但素材库里同样多的本子是直接 `.zip`，
# 两者都是 zip 容器，读法完全一样——只认 .cbz 会让一半素材「看不见」。
ARCHIVE_EXT = {'.cbz', '.zip'}
MEMBER_SEP = '#'      # 包内成员的伪路径：book.cbz#0001.webp


def is_cbz_member(path):
    """`xxx.cbz#成员` / `xxx.zip#成员` 都算。"""
    return bool(re.search(r'\.(?:cbz|zip)' + re.escape(MEMBER_SEP), path, re.I))


def read_image(path):
    """打开一张图。path 可以是普通图片，也可以是 `xxx.cbz#成员名` / `xxx.zip#成员名`。"""
    if is_cbz_member(path):
        archive, member = path.split(MEMBER_SEP, 1)
        with zipfile.ZipFile(archive) as z:
            data = z.read(member)
        im = Image.open(io.BytesIO(data))
        im.load()                 # 解压后的 BytesIO 会被回收，先读进内存
        return im
    return Image.open(path)


def cbz_members(archive):
    """列出一个包（.cbz/.zip）里的图片成员，返回 `包.cbz#成员` 伪路径（按名字排序 = 页序）。"""
    with zipfile.ZipFile(archive) as z:
        names = [n for n in z.namelist()
                 if not n.endswith('/') and os.path.splitext(n)[1].lower() in IMG_EXT]
    return ['%s%s%s' % (archive, MEMBER_SEP, n) for n in sorted(names)]


def is_archive(path):
    return os.path.splitext(path)[1].lower() in ARCHIVE_EXT


def measure_page_obj(page, path=''):
    """按一个已解析的 page dict 算格数与主格占比（不看画面内容）。

    `check_storyboard.py` 直接喂 dict，不为了量版面再写一遍文件。
    """
    boxes = []
    for it in page.get('items', []):
        if it.get('type') != 'panel':
            continue
        x0, y0, x1, y1 = it['bbox']
        boxes.append((x0, y0, x1, y1))
    if not boxes:
        return None

    # size 缺失时按 bbox 外接矩形推画布，**不要退回 768×1280**：
    # 实际画布 1024×1536 的页会因此算出 dom=1.6、top2=1.7 这种不可能的数值，
    # 而且还会照常打 OK/FAIL，等于白量。
    size = page.get('size')
    if size and len(size) == 2 and size[0] > 0 and size[1] > 0:
        w, h = float(size[0]), float(size[1])
        size_src = 'page.size'
    else:
        w = float(max(b[2] for b in boxes))
        h = float(max(b[3] for b in boxes))
        size_src = '推自bbox'
    canvas = w * h

    shares = sorted((((b[2] - b[0]) * (b[3] - b[1])) / canvas for b in boxes), reverse=True)
    texts = sum(1 for it in page.get('items', []) if it.get('type') == 'bubble')
    return dict(
        path=path,
        title=page.get('title', ''),
        size=[int(w), int(h)],
        size_src=size_src,
        panels=len(shares),
        dom=round(shares[0], 3),
        top2=round(sum(shares[:2]), 3),
        share=[round(s, 3) for s in shares],
        texts=texts,
    )


def measure_page_json(path):
    """按 page.json 的 bbox 算格数与主格占比（不看画面内容）。"""
    import json

    with open(path, encoding='utf-8-sig') as fh:
        page = json.load(fh)
    return measure_page_obj(page, path)


def verdict_page(m):
    fails = []
    # 比例超过 1 只可能是 bbox 越出画布（size 写小了、或坐标用了别的分辨率）
    if m['dom'] > 1.001 or m['top2'] > 1.001:
        fails.append('画布尺寸不符')
    # 格数**不在这里判**：3 格是众数（41%），4 格也正常（20%），
    # 真正的毛病是「连续好几页都很密」，那是整本口径，得由 check_storyboard.py
    # 的 book_level() 看上下文才判得出来。单页只看版面比例。
    if m['dom'] < dom_line(m['panels']):
        fails.append('主格太小')
    t2 = top2_line(m['panels'])
    if t2 is not None and m['top2'] < t2:
        fails.append('前两格不够大')
    return 'OK' if not fails else 'FAIL: ' + '/'.join(fails)


def load(path, width=WIDTH):
    return _to_gray_array(read_image(path), width)


def _to_gray_array(im, width=WIDTH):
    g = im.convert('L')
    if g.width > width:
        g = g.resize((width, max(1, int(g.height * width / g.width))), Image.BILINEAR)
    return np.asarray(g, dtype=np.float32)


def _runs(mask):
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


def measure(path):
    return _measure_array(load(path), path)


def measure_image(im):
    """量一张已经打开的 PIL 图（从 cbz 里直接读出来的就是这种）。"""
    return _measure_array(_to_gray_array(im), '')


def _measure_array(a, path):
    h, w = a.shape
    paper = float(np.percentile(a, 96))
    if paper < 40:
        return None

    light = float((a >= paper - 12).mean())
    dark = float((a < paper * 0.35).mean())
    ink_share = float((a < paper * 0.20).mean())
    mid = max(0.0, 1.0 - light - dark)

    ink = a < paper * 0.80
    if not (0.02 < ink.mean() < 0.95):
        panels, dom, top2 = 0, 0.0, 0.0
    else:
        rows = _runs(ink.mean(axis=1) > 0.05)
        cols = _runs(ink.mean(axis=0) > 0.05)
        cells = []
        for y0, y1 in rows:
            for x0, x1 in cols:
                area = (y1 - y0) * (x1 - x0)
                if area < h * w * 0.015:
                    continue
                if ink[y0:y1, x0:x1].mean() < 0.10:
                    continue
                cells.append(area)
        cells.sort(reverse=True)
        panels = len(cells)
        dom = round(cells[0] / (h * w), 3) if cells else 0.0
        top2 = round(sum(cells[:2]) / (h * w), 3) if cells else 0.0

    return dict(
        path=path,
        paper=round(light, 3),
        mid=round(mid, 3),
        dark=round(dark, 3),
        ink=round(ink_share, 3),
        mean=round(float(a.mean()), 1),
        std=round(float(a.std()), 1),
        panels=panels,
        dom=dom,
        top2=top2,
    )


def verdict(m):
    """两条线：地板线判生死，好页线判好坏，ink 只报警。

    返回值三种形状（`passed()` 只看前缀是不是 OK）：
      'FAIL: …'                    低于地板线，必须改
      'OK（未达好页线：…）'         在地板线内但没到好页线，能交但不算像本子
      'OK'                         到了好页线
    """
    fails = []
    # —— 地板线：低于这条就是明显跑偏（269 本真本子有 82.9% 能过）——
    if m['paper'] < FLOOR['paper']:
        fails.append('纸白不足')
    # 双黑发大特写豁免：两个人都是黑发、脸又顶满格时，暗部天然偏高。
    # 只要纸白和亮度都够（说明白纸没被吃掉），暗部允许到 0.23。
    hair_ok = m['dark'] <= 0.23 and m['paper'] >= 0.45 and m['mean'] >= 180
    if m['dark'] > FLOOR['dark'] and not hair_ok:
        fails.append('暗部过多')
    if m['mean'] < FLOOR['mean']:
        fails.append('整页偏暗')
    # 图片模式的 dom 是「量出来的墨块面积 / 整页」，天然不含页边与格缝，
    # 所以永远比 page.json 按 bbox 算的值小一截（本文件开头已声明「只当参考」）。
    # 这里因此放宽 IMG_DOM_SLACK，只抓「主格被画成了碎格」这种粗差；
    # 精确判据一律走 --page 模式。top2 在图片模式更不可靠，干脆不判。
    if m['dom'] < max(0.30, dom_line(m['panels']) - IMG_DOM_SLACK):
        fails.append('主格太小')
    if fails:
        return 'FAIL: ' + '/'.join(fails)

    # —— 报警项：超了只提示，不判不合格 ——
    warns = []
    if m['ink'] > INK_WARN:
        warns.append('墨块偏大 %.2f' % m['ink'])
    # —— 好页线：在地板线内但没到这条，说明还只是「不算坏」，不是「像本子」——
    short = []
    if m['paper'] < TARGET['paper']:
        short.append('paper %.2f' % m['paper'])
    if m['dark'] > TARGET['dark'] and not hair_ok:
        short.append('dark %.2f' % m['dark'])
    if m['mean'] < TARGET['mean']:
        short.append('mean %.0f' % m['mean'])
    if hair_ok and m['dark'] > FLOOR['dark']:
        warns.append('双黑发大特写豁免')
    if short:
        return 'OK（未达好页线：%s）%s' % ('/'.join(short), (' ⚠' + '、'.join(warns)) if warns else '')
    return 'OK' + ((' ⚠' + '、'.join(warns)) if warns else '')


def collect(args, exts=None, cbz=True):
    """展开参数里的图片。目录里的 .cbz 会被拆成 `book.cbz#成员` 伪路径。"""
    exts = exts or IMG_EXT
    files = []
    for a in args:
        if os.path.isdir(a):
            for dp, _, fn in os.walk(a):
                for f in sorted(fn):
                    full = os.path.join(dp, f)
                    if os.path.splitext(f)[1].lower() in exts:
                        files.append(full)
                    elif cbz and is_archive(f):
                        try:
                            files.extend(cbz_members(full))
                        except Exception:      # 坏包/加密包，跳过就好
                            continue
        elif os.path.isfile(a):
            if cbz and is_archive(a):
                files.extend(cbz_members(a))
            else:
                files.append(a)
        else:
            print('跳过（不存在）：%s' % a)
    return files


def passed(v):
    """verdict() 可能返回 'OK'、'OK（…豁免）' 或 'FAIL: …'。"""
    return v.startswith('OK')


def main(argv):
    args = argv[1:]
    if not args or args[0] in ('-h', '--help'):
        print(__doc__)
        return 0 if args else 2

    if args[0] == '--page':
        pages = collect(args[1:], {'.json'}, cbz=False)
        if not pages:
            print('没有找到 page.json')
            return 1
        ok = 0
        for p in pages:
            m = measure_page_json(p)
            if not m:
                print('%-40s 没有 panel' % os.path.basename(p))
                continue
            v = verdict_page(m)
            ok += passed(v)
            print('%-34s %-18s 格数=%d 主格=%.3f 前两格=%.3f 文字=%d  %s'
                  % (os.path.basename(p)[:34], (m['title'] or '')[:18],
                     m['panels'], m['dom'], m['top2'], m['texts'], v))
        print('合格 %d/%d' % (ok, len(pages)))
        return 0

    # 满版/出血页没有白缝，像素分格会把它切成好几块、dom 被低估。
    # 这种页用 --bleed 明说，别让脚本猜。
    force_bleed = '--bleed' in args
    args = [a for a in args if a != '--bleed']

    files = collect(args)
    if not files:
        print('没有找到图片')
        return 1

    rows = []
    for f in files:
        try:
            m = measure(f)
        except Exception as exc:  # noqa: BLE001
            print('读不了 %s：%s' % (f, exc))
            continue
        if not m:
            continue
        if force_bleed:
            m['panels'], m['dom'], m['top2'] = 1, 1.0, 1.0
        rows.append(m)
        print('%-44s paper=%.3f mid=%.3f dark=%.3f ink=%.3f mean=%5.1f panels=%d dom=%.3f  %s'
              % (os.path.basename(f)[:44], m['paper'], m['mid'], m['dark'], m['ink'],
                 m['mean'], m['panels'], m['dom'], verdict(m)))

    if not rows:
        print('没有可测量的页面')
        return 1

    def avg(k):
        return float(np.mean([r[k] for r in rows]))

    print('-' * 100)
    print('汇总 n=%d  paper=%.3f  mid=%.3f  dark=%.3f  ink=%.3f  mean=%.1f  panels=%.2f  dom=%.3f  top2=%.3f'
          % (len(rows), avg('paper'), avg('mid'), avg('dark'), avg('ink'), avg('mean'),
             avg('panels'), avg('dom'), avg('top2')))
    # 两条线分开数，别只报一个「合格」——地板线过 82.9% 和好页线过 61.7% 是两件事，
    # 混成一个数会让人误以为「合格了」就等于「像本子」。
    ok = sum(1 for r in rows if passed(verdict(r)))
    print('过地板线 %d/%d（%.0f%%）' % (ok, len(rows), 100.0 * ok / len(rows)))
    # verdict 里已经算了「未达好页线」，这里再单独点一下数，方便一眼看出离好页还差多少
    short = sum(1 for r in rows if '未达好页线' in verdict(r))
    print('其中已过好页线 %d/%d；未达好页线但在地板线内 %d 张'
          % (ok - short, len(rows), short))
    if len(rows) > 1 and avg('paper') < 0.26:
        print('⚠ 纸白均值只有 %.3f：如果这批里混了彩色页，先把 style 分开量（彩色走 measure_color.py）。'
              % avg('paper'))
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
