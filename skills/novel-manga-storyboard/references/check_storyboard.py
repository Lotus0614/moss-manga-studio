"""分镜稿 ↔ page.json 对账：查「稿子上说 2 格，存档里建了 6 格」。

这是这个 skill 最容易崩的一环。分镜稿写的是「一个巨格 + 1–2 条反应格」（3 格是常态），
转成 page.json 时很容易被顺手铺成 5–6 个等大的格（「多画几个细节总没错」），
出图就变成普通漫画密度，本子式的满版爽点全没了。
**稿子和存档必须逐页对得上，否则前面所有版面规则都白写。**

用法：

    python check_storyboard.py <分镜稿.md> --pages <data/projects/<slug>/pages>
    python check_storyboard.py <分镜稿.md> --patches <项目目录>/patches
    python check_storyboard.py <分镜稿.md> --patches patches --json

`--pages` 读 page.json（正式存档），`--patches` 读 patch.json（还没 page set 的草稿）。
两者都能给；同号页优先看 page.json。

退出码：0 全对得上 / 1 有对不上 / 2 参数或文件问题。

判据（写死在 PAGE-METRICS.md 与 STORYBOARD-TABLE.md 里）：
- 格数：存档格数必须等于稿子写的格数。**只查「多了」不查「少了」是错的**——
  少一格同样说明稿子没落地。
- 主格占比：与稿子写的 % 差不超过 12 个点（稿子是估算，留余量）。
- 整本：每页主格 ≥ 其余所有格之和（`dom ≥ 0.50` 且 `top2 ≥ 0.80`，**不分格数**）、
  3 格是众数（41%）、无连续 3 页 ≥4 格。旧判据「1 格页 ≥40%、1+2 格 ≥70%」已作废。
"""

import argparse
import json
import os
import re
import sys

# 版面换算只有一份实现（measure_page.py），别在这儿抄第二份——
# 两边各写一遍画布兜底逻辑，迟早分叉，然后对账和自检给出不同答案。
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from measure_page import measure_page_obj as measure_page_json_obj  # noqa: E402
from measure_page import DOM_LINE, TOP2_LINE  # noqa: E402

# ── 分镜稿解析 ────────────────────────────────────────────────────────────

PAGE_HEAD = re.compile(r'^##\s*第\s*(\d+)\s*页\s*[·・]\s*(.*)$')
TABLE_ROW = re.compile(r'^\|(.+)\|\s*$')


def split_row(line):
    """把 `| a | b | c |` 拆成 ['a','b','c']（去首尾竖线，保留内部竖线内容）。"""
    cells = line.strip()
    if cells.startswith('|'):
        cells = cells[1:]
    if cells.endswith('|'):
        cells = cells[:-1]
    return [c.strip() for c in cells.split('|')]


def is_sep_row(cells):
    return all(re.fullmatch(r':?-{2,}:?', c or '') for c in cells if c != '') and cells


def num(cell):
    """从 `78%` / `78` / `满版 100%` 里抠出数字；抠不到返回 None。"""
    m = re.search(r'(\d+(?:\.\d+)?)', cell or '')
    return float(m.group(1)) if m else None


def column_map(header):
    """按表头名字找列号。**不能按位置取**——不同稿子的列数不一样：

    - 新模板 7 列：页/页标题/页型/这页推进什么/页末钩子/格数/主格%
    - 旧稿  4 列：页/页标题/这页推进什么/页末钩子（**没有格数、主格%**）

    早先按「末两列固定是格数/主格%」取，遇到旧稿就会把
    「空调遥控器战争：她永远 26 度」里的 **26** 当成格数——静默错报，比报错更危险。
    """
    want = {
        'panels': ('格数', '格', '格子数', 'panels'),
        'dom': ('主格%', '主格', '主格占比', 'dom'),
        'page': ('页', '页码', 'page'),
        'title': ('页标题', '标题', 'title'),
    }
    out = {}
    for i, h in enumerate(header):
        key = h.strip().lower()
        for name, aliases in want.items():
            if name in out:
                continue
            if any(key == a.lower() or key.startswith(a.lower()) for a in aliases):
                out[name] = i
                break
    return out


def parse_markdown(path):
    """解析分镜稿，返回 {页码: {title, panels_declared, dom_declared, rows:[...]}}。

    `格数` / `主格%` 取「页清单」那张表；没有页清单时退回逐页格表数行数。
    """
    with open(path, encoding='utf-8') as fh:
        lines = fh.read().splitlines()

    pages = {}
    in_page_list = False
    cur = None
    in_table = False
    seen_sep = False
    cols = {}            # 页清单表的表头 → 列号
    header_row = None    # 页清单表头（还没等到分隔行）

    for line in lines:
        s = line.strip()

        if s.startswith('#'):
            # 「## 页清单」是汇总表，不是某一页——必须先于 PAGE_HEAD 判掉，
            # 否则它会被当成「页码解析失败」把 in_page_list 关掉，
            # 于是「格数」列整列被跳过，只能退回数逐页格表的行数（碰巧对上而已）。
            if '页清单' in s:
                in_page_list = True
                cur = None
                in_table = seen_sep = False
                cols = {}
                header_row = None
                continue
            m = PAGE_HEAD.match(s)
            cur = int(m.group(1)) if m else None
            in_table = seen_sep = False
            in_page_list = False
            if cur is not None:
                pages.setdefault(cur, {}).setdefault('title', m.group(2).strip())
                pages[cur].setdefault('rows', [])
            continue

        if not s.startswith('|'):
            in_table = False
            continue

        cells = split_row(s)
        if is_sep_row(cells):
            seen_sep = True
            in_table = True
            if in_page_list and header_row is not None:
                cols = column_map(header_row)
            continue

        if in_page_list:
            if not seen_sep:
                header_row = cells      # 分隔行之前的那一行就是表头
                continue
            page_col = cols.get('page', 0)
            if page_col >= len(cells) or not re.fullmatch(r'\d+', cells[page_col]):
                continue
            idx = int(cells[page_col])
            rec = pages.setdefault(idx, {'rows': []})
            if 'panels' in cols:
                rec['panels_declared'] = num(cells[cols['panels']])
            if 'dom' in cols:
                rec['dom_declared'] = num(cells[cols['dom']])
            t = cols.get('title')
            if t is not None and t < len(cells):
                rec['title'] = rec.get('title') or cells[t]
            continue

        if cur is not None and in_table:
            # 逐页格表：| 格 | 版面 | 景别·机位 | 画面 | 文字 | 作用 |
            if re.fullmatch(r'\d+', cells[0]):
                pages[cur]['rows'].append(cells)

    # 稿子没写「格数」列时，用逐页格表的行数兜底
    for idx, rec in pages.items():
        if rec.get('panels_declared') is None and rec.get('rows'):
            rec['panels_declared'] = len(rec['rows'])
    return pages


# ── 存档解析 ──────────────────────────────────────────────────────────────

def load_archive(directory, kind):
    """读一个目录下的 pNN.json / pNN.patch.json，返回 {页码: page dict}。"""
    out = {}
    if not directory or not os.path.isdir(directory):
        return out
    for f in sorted(os.listdir(directory)):
        m = re.fullmatch(r'p(\d+)' + (r'\.patch\.json' if kind == 'patch' else r'\.json'), f)
        if not m:
            continue
        try:
            with open(os.path.join(directory, f), encoding='utf-8') as fh:
                out[int(m.group(1))] = json.load(fh)
        except Exception as exc:
            print('  读不了 %s：%s' % (f, exc), file=sys.stderr)
    return out


def measure_page(page):
    """按 bbox 算真实格数与主格占比（委托给 measure_page.py，只有一份实现）。"""
    m = measure_page_json_obj(page)
    if not m:
        return dict(panels=0, dom=0.0, top2=0.0)
    return dict(panels=m['panels'], dom=m['dom'], top2=m['top2'])

def count_texts(page):
    """数气泡与拟声（native = 直接烧进画面的字/拟声）。

    SKILL.md 要求每页 3–8 条。这个数字一直只写在文档里、没人查，
    结果是稿子上写「一条独白」，转成 page.json 时顺手塞了 12 条气泡，
    出图整页被字糊死——和「格数悄悄变多」是同一类失误，只是发生在文字上。
    """
    bubbles = sum(1 for it in page.get('items', []) if it.get('type') == 'bubble')
    native = sum(1 for it in page.get('items', []) if it.get('type') == 'native')
    return bubbles, native


# 每页文字条数区间，来自 SKILL.md「每页 3–8 条」。
TEXT_MIN = 3
TEXT_MAX = 8


# ── 对账 ──────────────────────────────────────────────────────────────────

PANEL_TOL = 0          # 格数必须精确相等
DOM_TOL = 12           # 主格占比允许差 12 个百分点


def compare(board, archive, label):
    """逐页对比。返回 (rows, fails, notes)。

    「存档里有、稿子里没有」分两种，别混成一种报错：
    - 页号在稿子覆盖范围**之外**（稿子只写了 1–12 页，项目有 24 页）→ 正常，只记 note。
      分镜稿常常一次只交一段（第一幕 p01–p10），项目里后面还有上一版留下的页。
    - 页号在范围**之内却缺失**（稿子有 p05、存档没有）→ 真失败，这页没落地。
    """
    rows, fails, notes = [], [], []
    covered = set(board)
    if covered:
        lo, hi = min(covered), max(covered)
        in_range = set(range(lo, hi + 1))
    else:
        lo = hi = 0
        in_range = set()

    for idx in sorted(set(board) | set(archive)):
        b = board.get(idx)
        a = archive.get(idx)
        if a is None:
            fails.append('p%02d 稿子有、%s 里没有（这页没落地）' % (idx, label))
            rows.append((idx, b.get('panels_declared') if b else None, None,
                         b.get('dom_declared') if b else None, None, '缺页', None, None))
            continue
        if b is None:
            if idx in in_range:
                fails.append('p%02d 稿子范围 p%02d–p%02d 里缺这一页（存档有、稿子没写）'
                             % (idx, lo, hi))
            else:
                notes.append('p%02d 在稿子范围外（存档有、稿子只写到 p%02d），不计入对账'
                             % (idx, hi))
            continue

        m = measure_page(a)
        bubbles, native = count_texts(a)
        texts = bubbles + native
        dec_p = b.get('panels_declared')
        dec_d = b.get('dom_declared')
        act_d = m['dom'] * 100

        bad = []
        if dec_p is not None and abs(m['panels'] - dec_p) > PANEL_TOL:
            bad.append('格数 %g→%d' % (dec_p, m['panels']))
        if dec_d is not None and abs(act_d - dec_d) > DOM_TOL:
            bad.append('主格 %g%%→%.0f%%' % (dec_d, act_d))
        if bad:
            fails.append('p%02d %s' % (idx, '、'.join(bad)))
        # 文字条数超区间只记 note，不算 fail：稿子里的台词可能一句拆成两格气泡，
        # 也有的页刻意用拟声替代台词。但连续多页超 8 条要警告——那是「字糊死画面」的前兆。
        if texts > TEXT_MAX:
            notes.append('p%02d 有 %d 条文字（%d 气泡 + %d 拟声），超过每页 %d 条的上限'
                         % (idx, texts, bubbles, native, TEXT_MAX))
        elif texts < TEXT_MIN and m['panels'] >= 2:
            notes.append('p%02d 只有 %d 条文字，%d 格的页几乎没有台词（检查是不是漏了）'
                         % (idx, texts, m['panels']))
        rows.append((idx, dec_p, m['panels'], dec_d, act_d,
                     'OK' if not bad else '、'.join(bad), texts, m['top2']))
    return rows, fails, notes


def _panels_went_up(msg):
    """从 `p02 格数 6→5` 里判断格数是变多还是变少（True = 存档比稿子多）。"""
    m = re.search(r'格数\s*([\d.]+)\s*→\s*([\d.]+)', msg)
    return bool(m) and float(m.group(2)) > float(m.group(1))


def book_level(pages_measured):
    """整本口径：格数分布、主格达标、连续 4 格页。

    判据是**结构线**（主格 ≥ 其余所有格之和），不分格数：
    `dom >= 0.50` 且 `top2 >= 0.80`。旧版那套「1 格 ≥0.90 / 2 格 ≥0.50 / 3 格 ≥0.31 /
    4+ 格 ≥0.22」的分格数线已经删掉——它的分组来自白缝切格，而白缝切格把
    「大格 + 角上嵌格」并成 1 格，分组本身就是错的（见 PAGE-METRICS.md §2、§3）。
    """
    if not pages_measured:
        return {}
    counts = [p['panels'] for p in pages_measured]
    doms = [p['dom'] for p in pages_measured]
    n = len(counts)
    run = longest = 0
    for c in counts:
        run = run + 1 if c >= 4 else 0
        longest = max(longest, run)
    # 每页过不过，两条一起判：主格 ≥ 其余之和，且前两格 ≥ 八成页。
    ok = sum(1 for p in pages_measured
             if p['dom'] >= DOM_LINE and (p.get('top2') or 0) >= TOP2_LINE)
    ok_dom = sum(1 for p in pages_measured if p['dom'] >= DOM_LINE)
    return dict(
        n=n,
        one=sum(1 for c in counts if c == 1) / n,
        one2=sum(1 for c in counts if c <= 2) / n,
        three=sum(1 for c in counts if c == 3) / n,
        dense=sum(1 for c in counts if c >= 4) / n,
        dom_mean=sum(doms) / n,
        dom_min=min(doms),
        dom_pass=ok / n,
        dom_pass_only=ok_dom / n,
        longest_dense=longest,
        counts=counts,
    )


def main(argv=None):
    ap = argparse.ArgumentParser(description='分镜稿 ↔ page.json 对账')
    ap.add_argument('storyboard', help='分镜稿 .md')
    ap.add_argument('--pages', help='page.json 所在目录（正式存档）')
    ap.add_argument('--patches', help='patch.json 所在目录（未落盘的草稿）')
    ap.add_argument('--json', action='store_true', help='输出 JSON')
    args = ap.parse_args(argv)

    if not os.path.isfile(args.storyboard):
        print('找不到分镜稿：%s' % args.storyboard)
        return 2
    if not args.pages and not args.patches:
        print('至少要给 --pages 或 --patches 之一')
        return 2

    board = parse_markdown(args.storyboard)
    if not board:
        print('分镜稿里没解析出任何页——检查「## 第 N 页 · 标题」和「## 页清单」表头')
        return 2

    # 稿子里没有「格数」列时，格数退回「逐页格表有几行」。这能查，但要提醒：
    # 那种稿子多半是旧模板（4 列），本身就没按本子式排版（6 格/页很常见），
    # 对账通过了也不代表版面合格。
    if not any(p.get('panels_declared') is not None for p in board.values()):
        print('⚠ 稿子的页清单里没有「格数」列，格数按逐页格表的行数算。')
        print('  旧模板（4 列）对账能过，但它本身可能就是一页 6 格的普通漫画密度。')

    all_fails = []
    report = {'storyboard': args.storyboard, 'sources': {}}

    for kind, directory in (('pages', args.pages), ('patches', args.patches)):
        if not directory:
            continue
        archive = load_archive(directory, 'page' if kind == 'pages' else 'patch')
        if not archive:
            print('  %s：目录里没有可读的存档（%s）' % (kind, directory))
            continue
        label = 'page.json' if kind == 'pages' else 'patch.json'
        rows, fails, notes = compare(board, archive, label)
        # top2 必须一起带进整本统计，否则 book_level 里那条 top2 ≥ 0.80 永远拿 0 去比。
        measured = [dict(panels=r[2], dom=r[4] / 100, top2=r[7] or 0.0)
                    for r in rows if r[2] is not None]
        stat = book_level(measured)
        report['sources'][kind] = dict(dir=directory, rows=rows, fails=fails,
                                       notes=notes, book=stat)
        all_fails.extend('[%s] %s' % (label, f) for f in fails)

        if not args.json:
            print('=' * 78)
            print('%s  vs  %s   （%d 页）' % (os.path.basename(args.storyboard), directory, len(rows)))
            print('%-5s %6s %6s %8s %8s %6s   %s' % ('页', '稿格', '实格', '稿主格', '实主格', '文字', '判定'))
            for idx, dp, ap_, dd, ad, verdict, texts, _t2 in rows:
                print('p%-4d %6s %6s %8s %8s %6s   %s' % (
                    idx,
                    '-' if dp is None else '%g' % dp,
                    '-' if ap_ is None else ap_,
                    '-' if dd is None else '%g%%' % dd,
                    '-' if ad is None else '%.0f%%' % ad,
                    '-' if texts is None else texts,
                    verdict))
            if stat:
                print('-' * 78)
                print('整本：格数分布 1格 %.0f%% / 2格 %.0f%% / 3格 %.0f%% / ≥4格 %.0f%%'
                      '（参考：11 / 23 / 41 / 28）'
                      % (stat['one'] * 100, (stat['one2'] - stat['one']) * 100,
                         stat['three'] * 100, stat['dense'] * 100))
                print('      主格达标 %d/%d 页（dom ≥%.0f%% 且 top2 ≥%.0f%%）｜'
                      '最长连续 ≥4 格 %d 页（≤2）'
                      % (round(stat['dom_pass'] * stat['n']), stat['n'],
                         DOM_LINE * 100, TOP2_LINE * 100, stat['longest_dense']))
                if stat['dom_pass'] < 1.0:
                    print('      不达标的页见上表「判定」列（主格 < 其余格之和）。')
                missing = sum(1 for r in rows if r[2] is None)
                if missing:
                    # 缺页时这行只统计「已落地」的页，会虚高，必须说出来
                    print('      （只统计了 %d 页已落地的；还有 %d 页缺失，整本比例偏乐观）'
                          % (stat['n'], missing))
            if notes:
                print('-' * 78)
                # notes 现在是两类混在一起：页范围外的（正常）+ 文字条数异常的（提醒）。
                # 别用「N 页在稿子范围外」一句话盖掉，那会把文字问题说成页范围问题。
                out_of_range = [n for n in notes if '范围外' in n]
                text_warn = [n for n in notes if '条文字' in n]
                if out_of_range:
                    print('%d 页在稿子范围外（不算错）：' % len(out_of_range))
                    for n in out_of_range[:3]:
                        print('  · %s' % n)
                    if len(out_of_range) > 3:
                        print('  · …另有 %d 页' % (len(out_of_range) - 3))
                if text_warn:
                    print('文字条数异常 %d 页（每页 %d–%d 条，字多会糊掉画面）：'
                          % (len(text_warn), TEXT_MIN, TEXT_MAX))
                    for n in text_warn[:5]:
                        print('  · %s' % n)
                    if len(text_warn) > 5:
                        print('  · …另有 %d 页' % (len(text_warn) - 5))

    # 一个源都没读到 = 参数给错了，不能报「全对得上」。
    # 否则 --pages 路径打错时脚本会静默放行，正好是这个工具最该防的那种假绿。
    if not report['sources']:
        print('没有任何可读的存档目录，无法对账')
        return 2

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print('=' * 78)
        if all_fails:
            print('对不上 %d 处：' % len(all_fails))
            for f in all_fails:
                print('  · %s' % f)
            print()
            more = sum(1 for f in all_fails if '格数' in f and '→' in f
                       and _panels_went_up(f))
            fewer = sum(1 for f in all_fails if '格数' in f and '→' in f
                        and not _panels_went_up(f))
            if more:
                print('存档格数比稿子多 %d 页：多半是把稿子里「一个小格交代的事」拆成了几个独立 panel。'
                      % more)
                print('  本子式的爽点靠主格大；格一多主格就小，出图变成普通漫画密度。')
            if fewer:
                print('存档格数比稿子少 %d 页：稿子里写的那几格没全落地，或两格被并成一格。' % fewer)
                print('  先确认少掉的是哪一格——常常是「钩子」那格被省了，页末就没有悬念。')
            print('回去改 page.json 的 items，别靠 seed 补救；改了稿子就同步改两边。')
        else:
            print('全对得上。稿子和存档一致，可以渲染。')
    return 1 if all_fails else 0


if __name__ == '__main__':
    sys.exit(main())
