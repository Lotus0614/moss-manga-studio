"""重标定判定线：在参考本子上跑一遍所有指标的分位数。

判定线（PAGE-METRICS.md §4.4）不是拍脑袋定的，是从这份分布里取的，而且是**两条**：

    地板线（低于它 = 明显跑偏）   paper ← p10      dark ← p90      mean ← p10
    好页线（冲着它画 = 像本子）   paper ← p25      dark ← p75      mean ← p25

`ink` 不取线了：它和 `dark` 相关 0.91，去掉它通过率只动 0.4 个百分点，只留作报警。

**为什么是两条**：旧版一条 `0.30/0.21/0.17/170`（取自 4 本参考本），在 269 本真单行本上
把 23% 的正常页判成不合格。问题不在数值，在一条线同时干了「不能更差」和「要够好」两件事。

改阈值之前先跑这个，别手调。用法：

    python calibrate_metrics.py                       # 默认参考目录，每本抽 40 页
    python calibrate_metrics.py <参考目录> [每本页数]
    python calibrate_metrics.py <参考目录> 40 --by-source   # 再按来源分组对比
    python calibrate_metrics.py <参考目录> 40 --max-books 40
    python calibrate_metrics.py <参考目录> 15 --all         # 全跑（不设规模上限）
    python calibrate_metrics.py <参考目录> 60 --pass-rate   # 逐本按现行线算通过率
    python calibrate_metrics.py --manifest <清单.csv> 40     # 只量清单里 pick=1 的本
    python calibrate_metrics.py --manifest <清单.csv> 15 --all --by-genre   # 按题材分组 + 书级置换检验

补素材时先跑 `--pass-rate`，别急着取线：某本通过率明显偏低（<80%），
多半不是它画得差，而是它跟你现在这套线不是一路画风（例：高反差单行本 楓と鈴 只有 68%）。
这种样本要么单独建组，要么别并进参考组——直接并进去会把线拉歪。
注意杂志（ペンギンクラブ 那批）因为混了整页彩插/广告，通过率天然偏低（实测 47–80%），
那是样本脏，不是画风问题，看它们的通过率没有意义。

**补素材的标准流程是两步**，别跳过第一步：

    python survey_material.py <素材目录>                 # 先筛：残包/彩页/非漫画/重复
    python calibrate_metrics.py --manifest <目录>/_manifest.csv 40 --by-source

跳过 survey 直接对目录跑，会把这些样本一起量进去：打不开的残包（静默少掉，
你只会觉得「这批书怎么没量到」）、彩色本（paper 天然低，把 p10 拉下去）、
事典/攻略本（整页彩印，根本不是分镜）。2022 单行本那批 381 个包里
123 个残包 + 18 个彩色本 + 8 本非漫画，占 40% 以上。

「本」怎么算：
- 一个**目录**里的散图 = 一本（同人志、画师合集都是这种）
- 一个 **.cbz / .zip** = 一本（杂志、单行本，几十本几百页都在包里）
  素材库里 159 本杂志是 cbz、2022 单行本那批是 zip，都是 zip 容器，不解开就等于没标定。

抽样固定 `random.seed(11)`，同一个目录每次抽到同一批页，数字可比。

规模保护：估计页数超过 3000 会拒绝开跑，提示用 `--max-books` 或 `--all`。
"""

import os
import random
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from measure_page import ARCHIVE_EXT, IMG_EXT, cbz_members, is_archive, measure  # noqa: E402

DEFAULT_ROOT = '.'   # 不给路径就量当前目录；素材根自己传
KEYS = ('paper', 'mid', 'dark', 'ink', 'mean', 'dom')
PCTS = (5, 10, 25, 50, 75, 90, 95)
LINES = dict(paper='paper≥p10', dark='dark≤p90', ink='ink(p95，仅报警)', mean='mean≥p10')


def find_books(root):
    """把参考目录拆成「一本一页源」。返回 [(来源组, 书名, [页路径])]。"""
    books = []
    root_label = os.path.basename(os.path.normpath(root))
    # 直接把「一本」的目录当 root 传进来时（目录下就是 jpg），别当成空目录返回。
    # 这是个真踩过的坑：单本验收时 `calibrate_metrics.py "<一本书的目录>"` 会静默返回
    # 0 本、然后报「没有量到任何页面」，看着像素材坏了。
    loose_root = [f for f in sorted(os.listdir(root))
                  if os.path.splitext(f)[1].lower() in IMG_EXT]
    if loose_root:
        return [(root_label, root_label, [os.path.join(root, f) for f in loose_root])]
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
            # 直接放在根目录下的包，按根目录名归组（不然一整批杂志会挤进「(根目录散包)」，
            # --by-source 就看不出这批是什么了）
            books.append((root_label, os.path.splitext(entry)[0], full))
    return books


def pages_of(source):
    """`source` 是散图列表、单张图路径、或 cbz 路径，统一返回可喂给 measure() 的页路径列表。"""
    if isinstance(source, list):
        return list(source)
    if is_archive(source):
        try:
            return cbz_members(source)
        except Exception:
            return []
    return [source]


def books_from_manifest(csv_path, group_by='folder'):
    """从 `survey_material.py` 的清单里取书，只要 `pick=1` 的。

    `pick=1` 的含义是「能打开 + 黑白 + 是漫画 + 不是重复版本」，
    由 survey 定好，这里不再重判——两边各写一套判定，早晚会不一致。

    按 `folder` 归组（对应 `--by-source` 的分组），因为素材目录常常是按
    「批次/来源」分的，同一批的画风更接近，分组看差异才有意义。
    """
    import csv as _csv
    with open(csv_path, encoding='utf-8-sig') as fh:
        rows = list(_csv.DictReader(fh))
    books = []
    for r in rows:
        if str(r.get('pick', '')).strip() != '1':
            continue
        path = (r.get('path') or '').strip()
        if not path or not os.path.exists(path):
            continue
        name = os.path.splitext(r.get('name') or os.path.basename(path))[0]
        books.append((r.get('folder') or group_by, name, path))
    return books


def genres_from_manifest(csv_path):
    """`path` → 题材标签列表。题材是 `survey_material.py` 从**文件名**猜的，可能为空。

    猜的成分很大（见 `GENRES.md` §0 的告警），只够做「这类书是不是整体更暗」这种粗比较，
    不够当「这本书就是某题材」的权威标注。
    """
    import csv as _csv
    out = {}
    with open(csv_path, encoding='utf-8-sig') as fh:
        for r in _csv.DictReader(fh):
            p = (r.get('path') or '').strip()
            g = (r.get('genre') or '').strip()
            if p and g:
                out[p] = [t.strip() for t in g.split('|') if t.strip()]
    return out


def perm_test(vals, mask, n=5000, seed=7):
    """书级置换检验：这个题材的书，**书级中位**和「随机抽同样多的书」差得开吗。

    **必须在书级做，不能在页级做。** 同一本书的 20 页高度相关（同一画风、同一扫描），
    当成 20 个独立样本会把 p 值压小一个数量级，几乎什么都能「显著」。

    统计量用**中位**而不是分位：`vals` 已经是「每本书一个数」了，再对它取 p10
    就变成「24 本里第 2 小的那本」，被单本书牵着走，p 值会乱跳。
    """
    rng = random.Random(seed)
    vals = np.asarray(vals, dtype=float)
    k = int(mask.sum())
    obs = float(np.median(vals[mask]))
    idx = list(range(len(vals)))
    null = np.array([np.median(vals[rng.sample(idx, k)]) for _ in range(n)])
    center = float(np.median(null))
    p = float(np.mean(np.abs(null - center) >= abs(obs - center)))
    return obs, center, p


def sample_book(name, source, per_book):
    """从一本里抽 per_book 页量出来。cbz 的页路径是 `包.cbz#成员`。"""
    paths = pages_of(source)
    if not paths:
        return []
    random.seed(11)              # 固定种子，保证每次抽到同一批页
    random.shuffle(paths)
    rows, picked = [], 0
    for p in paths:
        if picked >= per_book:
            break
        try:
            m = measure(p)
        except Exception:
            continue
        if m:
            rows.append(m)
            picked += 1
    return rows


def pct_table(rows, label=''):
    """打印一张分位数表。"""
    head = '%-6s' % '指标' + ''.join('  p%02d  ' % p for p in PCTS) + '   max'
    print(head)
    for k in KEYS:
        v = np.array([r[k] for r in rows])
        cells = ''.join('  %5.3f' % np.percentile(v, p) for p in PCTS)
        print('%-6s%s  %5.3f' % (k, cells, v.max()))


def line_of(rows, pct=None):
    """按分位数把线算出来，方便直接抄进 PAGE-METRICS.md。

    默认走**地板线**口径：paper←p10、dark←p90、mean←**p10**。
    传 pct=(25, 75, 25) 就是**好页线**口径（paper←p25、dark←p75、mean←p25）。
    `ink` 照算但不参与判定（和 dark 相关 0.91，只当报警器）。

    ⚠ **mean 这里曾经写成 p05，和文档对不上。** 文档 §4.4 的规则是「地板线取 p10/p90，
    90% 的真本子能过」，地板线写的是 `mean ≥ 169`，而 269 本那批的 `mean p10 = 168.6`、
    `p05 = 160.8`——169 是 p10 取出来的。脚本按 p05 算会打出 160.8，比文档松 10 个灰阶，
    拿它去判页会多放过一批明显偏暗的页。2026-12 用 354 本复算时才发现。
    """
    p_lo, p_hi, p_mean = pct or (10, 90, 10)
    out = {}
    for k in ('paper', 'dark', 'ink', 'mean'):
        v = np.array([r[k] for r in rows])
        if k == 'paper':
            out[k] = float(np.percentile(v, p_lo))
        elif k == 'dark':
            out[k] = float(np.percentile(v, p_hi))
        elif k == 'mean':
            out[k] = float(np.percentile(v, p_mean))
        else:
            out[k] = float(np.percentile(v, 95))
    v = np.array([r['dom'] for r in rows])
    # dom 只报中位数供参考，**不取线**：它是结构线（主格 ≥ 其余之和），不分格数，
    # 而且像素切格会把嵌格并进大格、把 dom 抬高，这里的 dom 只能看个大概。
    out['dom'] = float(np.percentile(v, 50))
    return out


def main(argv):
    # 手写解析而不是 `[a for a in argv if not a.startswith('--')]`：
    # 那样 `--max-books 40` 里的 40 会掉进位置参数，被当成「每本页数」。
    # 更糟的是 `--help` 完全没人拦，脚本会直接开跑整个素材根目录（8000+ 页）。
    positional, max_books, flags, manifest = [], None, set(), None
    it = iter(argv[1:])
    for a in it:
        if a in ('-h', '--help'):
            print(__doc__)
            return 0
        if a == '--max-books':
            try:
                max_books = int(next(it))
            except (StopIteration, ValueError):
                print('--max-books 后面要跟一个整数，例如 --max-books 40')
                return 2
            continue
        if a == '--manifest':
            manifest = next(it, None)
            if not manifest:
                print('--manifest 后面要跟一个 CSV 路径（survey_material.py 的产物）')
                return 2
            continue
        if a.startswith('--'):
            flags.add(a)
            continue
        positional.append(a)

    if manifest:
        # --manifest 模式下位置参数只剩「每本页数」：目录信息已经在清单里了。
        try:
            per_book = int(positional[0]) if positional else 40
        except ValueError:
            print('每本页数要是个整数，例如：python calibrate_metrics.py --manifest x.csv 40')
            return 2
        if not os.path.isfile(manifest):
            print('找不到清单：%s' % manifest)
            return 1
        books = books_from_manifest(manifest)
        if not books:
            print('清单里没有 pick=1 的书。先跑 survey_material.py 生成清单，或检查 pick 列。')
            return 1
        root = os.path.dirname(os.path.abspath(manifest))
    else:
        root = positional[0] if positional else DEFAULT_ROOT
        try:
            per_book = int(positional[1]) if len(positional) > 1 else 40
        except ValueError:
            print('每本页数要是个整数，例如：python calibrate_metrics.py <目录> 40')
            return 2
        if not os.path.isdir(root):
            print('找不到参考目录：%s' % root)
            return 1
        books = find_books(root)
    # 素材根目录是 8000+ 页，不设上限直接跑要十几分钟、还看不出跑没跑飞。
    # 超过 3000 页就要求显式确认，别让它闷头跑。
    est = len(books) * per_book
    if est > 3000 and not max_books and '--all' not in flags:
        print('这本目录有 %d 本，按每本 %d 页算约 %d 页，太多。' % (len(books), per_book, est))
        print('先抽样：--max-books 40（抽 40 本）；确实要全跑就加 --all。')
        return 2
    if max_books:
        books = books[:max_books]

    rows, by_source, by_book = [], {}, []
    for group, name, source in books:
        got = sample_book(name, source, per_book)
        if not got:
            continue
        rows.extend(got)
        by_source.setdefault(group, []).extend(got)
        # 书级统计：题材检验和「这书是不是同一画风」都要用，页级行不能代替。
        by_book.append((name, source if isinstance(source, str) else '', got))
        print('%-44s %3d 页' % (name[:44], len(got)))

    if not rows:
        print('没有量到任何页面')
        return 1

    print('-' * 96)
    print('n=%d  （%d 本，每本最多 %d 页）' % (len(rows), len(books), per_book))
    pct_table(rows)

    if '--by-source' in flags:
        print('-' * 96)
        print('按来源分组（看杂志/单行本/同人志差多少，决定要不要分线）')
        print('%-34s %5s %7s %7s %7s %7s %7s' % ('来源', 'n', 'paper10', 'dark90', 'ink95', 'mean05', 'dom50'))
        for group in sorted(by_source):
            g = by_source[group]
            ln = line_of(g)
            print('%-34s %5d %7.3f %7.3f %7.3f %7.1f %7.3f' % (
                group[:34], len(g), ln['paper'], ln['dark'], ln['ink'], ln['mean'], ln['dom']))

    # 全样本的线先算出来：--by-genre 要拿地板线去算「这个题材会被误判多少」，
    # 放在后面算会变成「先看结果再取线」，顺序得是「先有线，再拿线去量各组」。
    ln = line_of(rows)
    tg = line_of(rows, pct=(25, 75, 25))
    ln_floor = ln

    if '--by-genre' in flags:
        if not manifest:
            print('-' * 96)
            print('--by-genre 要配 --manifest 用：题材标签是 survey_material.py 写进清单的。')
        else:
            genre_map = genres_from_manifest(manifest)
            groups = {}
            for name, source, got in by_book:
                for tag in genre_map.get(source) or []:
                    groups.setdefault(tag, []).append((name, got))
            print('-' * 96)
            print('按题材分组（⚠ 题材是从**文件名**猜的，样本少时结论很脆，见 GENRES.md §0）')
            print('%-8s %4s %6s %8s %8s %8s' % ('题材', '本', '页', 'paper10', 'dark90', 'mean05'))
            for tag in sorted(groups, key=lambda t: -len(groups[t])):
                books_g = groups[tag]
                flat = [m for _n, got in books_g for m in got]
                ln_g = line_of(flat)
                print('%-8s %4d %6d %8.3f %8.3f %8.1f' % (
                    tag[:8], len(books_g), len(flat), ln_g['paper'], ln_g['dark'], ln_g['mean']))
            # 书级置换检验：页级做会把 p 值压小一个数量级，几乎什么都能「显著」。
            #
            # 但**别只报一个 p 值**。同一批数据换个统计量（p10 换中位、p90 换中位），
            # p 就能从 0.014 跳到 0.951（纯爱 dark），跨度 0.94。那不是数据在说话，
            # 是「先看到显著、再挑统计量」在说话。所以这里报**效应量 + 口径稳定性**：
            #   - 效应量除以全样本 IQR：<0.5 就是文档口径下的「没差别」，不用看 p
            #   - 几个口径下 p 的跨度：>0.3 就说明这个题材的结论不可信，别写进文档
            print()
            print('书级检验（5000 次置换；每本先算一个数，再对「书」置换）')
            print('⚠ 只看 p 会被骗：换个统计量 p 能跨 0.9。先看「IQR 比」，<0.5 直接算没差别。')
            print()
            stat_specs = [
                ('paper p10', 'paper', lambda v: float(np.percentile(v, 10))),
                ('paper 中位', 'paper', lambda v: float(np.median(v))),
                ('dark p90', 'dark', lambda v: float(np.percentile(v, 90))),
                ('dark 中位', 'dark', lambda v: float(np.median(v))),
                ('mean p05', 'mean', lambda v: float(np.percentile(v, 5))),
                ('mean 中位', 'mean', lambda v: float(np.median(v))),
            ]
            per_book_vals = {}
            for label, key, fn in stat_specs:
                per_book_vals[label] = np.array([fn([m[key] for m in got]) for _n, _s, got in by_book])
            pass_rates = np.array([
                float(np.mean([1.0 if (m['paper'] >= ln_floor['paper'] and m['dark'] <= ln_floor['dark']
                                       and m['mean'] >= ln_floor['mean']) else 0.0 for m in got]))
                for _n, _s, got in by_book])
            print('%-8s %4s  %-9s %-9s %-9s  %-8s' % ('题材', '本', 'paper中位', 'dark中位', 'mean中位', 'IQR比'))
            for tag in sorted(groups, key=lambda t: -len(groups[t])):
                hit = {n for n, _g in groups[tag]}
                mask = np.array([n in hit for n, _s, _g in by_book])
                if mask.sum() < 5:
                    print('%-8s %4d  样本太少（<5 本），跳过' % (tag[:8], int(mask.sum())))
                    continue
                cells, worst_ratio = [], 0.0
                for label in ('paper 中位', 'dark 中位', 'mean 中位'):
                    v = per_book_vals[label]
                    iqr = np.percentile(v, 75) - np.percentile(v, 25)
                    eff = float(np.median(v[mask]) - np.median(v))
                    ratio = abs(eff) / iqr if iqr else 0.0
                    worst_ratio = max(worst_ratio, ratio)
                    cells.append('%+8.3f' % eff)
                print('%-8s %4d  %s  %5.2f%s' % (
                    tag[:8], int(mask.sum()), ' '.join(cells), worst_ratio,
                    '  ← 没差别' if worst_ratio < 0.5 else ''))
            print()
            print('%-8s %4s %9s  %-24s %s' % ('题材', '本', '通过率差', 'p 值（6 个口径）', '跨度'))
            for tag in sorted(groups, key=lambda t: -len(groups[t])):
                hit = {n for n, _g in groups[tag]}
                mask = np.array([n in hit for n, _s, _g in by_book])
                if mask.sum() < 5:
                    continue
                ps = []
                for label, _key, _fn in stat_specs:
                    _obs, _ctr, p = perm_test(per_book_vals[label], mask)
                    ps.append(p)
                _o, _c, p_pass = perm_test(pass_rates, mask)
                spread = max(ps) - min(ps)
                flag = ' ⚠ 不可信' if spread > 0.3 else ''
                print('%-8s %4d %+8.1f%%  %-24s %.2f%s' % (
                    tag[:8], int(mask.sum()), 100 * (np.median(pass_rates[mask]) - np.median(pass_rates)),
                    ' '.join('%.2f' % p for p in ps), spread, flag))
            print('  通过率差用现行地板线算，最贴近「这条线会不会误判这个题材」。')
            print('  跨度 >0.3 = 结论取决于你怎么算，别写进文档。')

    print('-' * 96)
    print('据此取线（全样本）：')
    print('    地板线  paper ≥ %.2f   dark ≤ %.2f   mean ≥ %.1f' % (
        ln['paper'], ln['dark'], ln['mean']))
    print('    好页线  paper ≥ %.2f   dark ≤ %.2f   mean ≥ %.1f' % (
        tg['paper'], tg['dark'], tg['mean']))
    print('    ink     p95 = %.2f（只当报警线，别拿它当主目标）' % ln['ink'])
    print('注意 dom 不在这里取：它是结构线（主格 ≥ 其余所有格之和，dom ≥ 0.50 且 top2 ≥ 0.80），')
    print('     不分格数、也不靠像素切格——要从 page.json 的 bbox 或人眼数（PAGE-METRICS.md §3）。')

    # 杂志/单行本里整页彩插、跨页广告、无边出血页很多，白缝切不出格，
    # 会被算成「1 格满版」，把 dom 中位推到 0.9 以上。这种样本的 dom 不能拿来取线。
    if ln['dom'] > 0.85:
        print()
        print('⚠ 这批样本的 dom 中位是 %.2f，明显偏高：多半混进了整页彩插 / 跨页广告 / 无边出血页。' % ln['dom'])
        print('  这批只用来扩 paper / dark / ink / mean 的样本，dom 一律不从这里取。')

    if '--pass-rate' in flags:
        print_pass_rate(books, per_book)
    return 0


# 现行判定线（PAGE-METRICS.md §4.4）。改这里必须同步改文档，反之亦然。
# 两条线：地板线判生死，好页线判好坏。旧版单线 0.30/0.21/0.17/170 已废。
FLOOR = dict(paper=0.26, dark=0.22, mean=169.0)    # p10 / p90 / p10
TARGET = dict(paper=0.34, dark=0.17, mean=183.0)   # p25 / p75 / p25
INK_WARN = 0.19                                    # 只报警，不判不合格
EXEMPT = dict(dark=0.23, paper=0.45, mean=180.0)   # 双黑发大特写豁免（§4.3）


def passes(m, line=None):
    """按灰度线判一页（默认地板线）。line 传 TARGET 就是判好页线。

    不含 dom：dom 是结构线，要从 page.json 的 bbox 算，像素模式量出来的 dom 会偏高，
    而且这条线不分格数（旧版那套 1 格 0.90 / 2 格 0.50 / 3 格 0.31 / 4 格 0.22 已作废）。
    """
    ln = line or FLOOR
    if m['paper'] < ln['paper'] or m['mean'] < ln['mean']:
        return False
    if m['dark'] <= ln['dark']:
        return True
    return (m['dark'] <= EXEMPT['dark'] and m['paper'] >= EXEMPT['paper']
            and m['mean'] >= EXEMPT['mean'])


def print_pass_rate(books, per_book):
    """每本书单独过一遍两条线，看它是不是「同一种画风」。

    这是补素材时的第一步筛子：同一批里某本**地板线**通过率明显偏低（<80%），
    多半不是它画得差，而是它跟你现在这套线不是一路画风（例：高反差单行本 楓と鈴）。
    这种样本要么单独建组取线，要么别并进参考组，否则会把线拉歪。
    好页线通过率低是正常的（真本子平均只有 62%），别拿它筛样本。
    """
    print('-' * 96)
    print('按现行两条线逐本算通过率（看地板线那一列；明显偏低 = 不是同一种画风）')
    print('地板线：paper ≥ %.2f  dark ≤ %.2f  mean ≥ %.0f     好页线：paper ≥ %.2f  dark ≤ %.2f  mean ≥ %.0f' % (
        FLOOR['paper'], FLOOR['dark'], FLOOR['mean'],
        TARGET['paper'], TARGET['dark'], TARGET['mean']))
    print('%-44s %5s %8s %8s' % ('书', 'n', '地板线', '好页线'))
    for _group, name, source in books:
        got = sample_book(name, source, per_book)
        if not got:
            continue
        f_ok = sum(1 for m in got if passes(m))
        t_ok = sum(1 for m in got if passes(m, TARGET))
        f_rate = 100.0 * f_ok / len(got)
        flag = '  ← 偏低，先确认画风是否一致' if f_rate < 80 else ''
        print('%-44s %5d %7.0f%% %7.0f%%%s' % (
            name[:44], len(got), f_rate, 100.0 * t_ok / len(got), flag))


if __name__ == '__main__':
    sys.exit(main(sys.argv))
