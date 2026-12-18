#!/usr/bin/env python3
"""按「冲击力」预设检查一页（或整个项目）。

    python check_impact.py page.png
    python check_impact.py --project data/projects/<slug> --pages 1-12
    python check_impact.py data/projects/<slug>/pages/p03.json      # 只查版式

判据是**计分制**：明暗 6 项 + 出血 1 项，各 1 分，≥5 分算合格。
单看任何一项都会误判——参考本子（`impact_profile.json` 的 source）每一项单独
89–95% 都过，但全部同时通过只有 46%；改之前的页只有 1–3 分。

  明度（PNG）  paper / mid_min（有网点，是否决项）/ mid_max / mean / dark / ink
  出血（PNG）  bleed（四边 1.5% 框内深色像素占比）
  版式（page.json）  dom（主格面积占比）

**渲染图不判版式。** 早先用「找白缝」切格子，在参考本子上直接失灵（它的格子
之间没有贯通白缝，画到纸边、互相咬合），整页会被当成 1 格。那个量法算出的
「悬殊 6.8×」是假象，按 2D 正确重数后中位只有 1.44×。版式请用眼睛看，
或用 page.json 的 bbox（`--layout-only`）。

`page.json` 模式下明度无法测（还没出图），只有 dom 一项，分母随之折半，
这种模式只能查「是不是几个格子一样大」，不能替代看图。

退出码 0 = 全部合格；1 = 有页不合格；2 = 用法错误。
"""
import argparse
import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
DEFAULT_PROFILE = os.path.join(HERE, "impact_profile.json")
WORK_WIDTH = 700  # 细节密度只在固定工作宽度下可比


# ------------------------------------------------------------------ profile

def load_profile(path=DEFAULT_PROFILE):
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


# ------------------------------------------------------------------ measuring

def gray_of(path, width=WORK_WIDTH):
    im = Image.open(path).convert("L")
    if im.width != width:
        im = im.resize((width, max(1, round(im.height * width / im.width))), Image.LANCZOS)
    return np.asarray(im, dtype=np.float32)


def gray_native(path):
    """原生分辨率灰度——只给 screen_of 用（网屏是像素级的，不能缩放）。"""
    return np.asarray(Image.open(path).convert("L"), dtype=np.float32)


def tone_of(arr):
    """口径与 measure_page.py 一致：paper = 本页灰度 96 百分位。"""
    paper_level = float(np.percentile(arr, 96))
    if paper_level < 40:
        return None
    light = float((arr >= paper_level - 12).mean())
    dark = float((arr < paper_level * 0.35).mean())
    ink = float((arr < paper_level * 0.20).mean())
    mid = max(0.0, 1.0 - light - dark)
    gx = np.abs(np.diff(arr, axis=1)).mean()
    gy = np.abs(np.diff(arr, axis=0)).mean()
    return dict(paper=light, mid=mid, dark=dark, ink=ink,
                mean=float(arr.mean()), edge=float((gx + gy) / 2))


def screen_of(arr, block=8, win=24, purity=0.6):
    """网屏周期性：中间调到底是真的网点，还是灰面/沙粒。

    做法：按 block×block 求墨覆盖率，找一片覆盖率落在 0.12–0.60 的连续区域
    （那就是「网点区」），取其中 win×win 块（=192×192 像素）做 FFT，看有没有单一强峰。

    **在图片原生宽度上测，绝不重采样。** 网点的周期是像素级的，
    缩放会直接改变频谱：768 的页放大到 1152，2px 棋盘被插值成 3px 软点，
    分数从 61 虚高到 144——比 1152 原生出的 101 还高，完全失真。
    所以这里不吃 `gray_of()` 的 700 宽，直接收原图数组。

    实测分档（同一份 page.json，只改画布/措辞）：
      纯灰面填色（p19，`tone block`）  → None（根本找不到网点区）
      沙粒/噪点（p20，铺满加浓）       → 25
      768 宽 2px 棋盘（p22）           → 61   ← 有点，但周期贴奈奎斯特，是脏棋盘不是网屏
      1152 宽 3px 网点（p21）          → 101
      参考本真印刷网点（原生 2048）     → 可测的 124/239 页里 p10=95、中位 205
    """
    ink = (arr < 128).astype(np.float32)
    h, w = arr.shape
    hh, ww = h // block * block, w // block * block
    if hh < win * block or ww < win * block:
        return None
    blk = ink[:hh, :ww].reshape(hh // block, block, ww // block, block).mean(axis=(1, 3))
    mask = (blk > 0.12) & (blk < 0.60)
    if mask.sum() < win * win * 0.5:
        return None
    cs = mask.astype(np.float32).cumsum(0).cumsum(1)
    best = None
    for y in range(0, mask.shape[0] - win, 4):
        for x in range(0, mask.shape[1] - win, 4):
            s = cs[y + win, x + win] - cs[y, x + win] - cs[y + win, x] + cs[y, x]
            if best is None or s > best[0]:
                best = (s, y, x)
    s, y, x = best
    if s < win * win * purity:       # 这片「网点区」不够纯，别硬测
        return None
    patch = arr[y * block:(y + win) * block, x * block:(x + win) * block]
    patch = patch - patch.mean()
    F = np.abs(np.fft.fftshift(np.fft.fft2(patch)))
    cy, cx = np.array(F.shape) // 2
    F[cy - 1:cy + 2, cx - 1:cx + 2] = 0      # 去掉直流和最低频
    return float(F.max() / (F.mean() + 1e-6))


def _runs(mask, minlen):
    out, start = [], None
    for i, v in enumerate(mask):
        if v and start is None:
            start = i
        elif not v and start is not None:
            if i - start >= minlen:
                out.append((start, i))
            start = None
    if start is not None and len(mask) - start >= minlen:
        out.append((start, len(mask)))
    return out


def bands_of(arr):
    """把页面切成格子，返回每格 (宽, 高) 列表。

    先按横缝切横带，再在每条带内按竖缝切列——早先只切横带，
    并排的格子（左眼/右手）会被算成一个，格数系统性偏低。
    嵌格（被别的格子包住、没有贯通缝）仍然数不出来，这是已知局限。
    """
    h, w = arr.shape
    white = arr > 150
    row_white = white.mean(axis=1)
    cells = []
    for y0, y1 in _runs(row_white < 0.985, int(h * 0.02)):
        sub = white[y0:y1]
        col_white = sub.mean(axis=0)
        for x0, x1 in _runs(col_white < 0.97, int(w * 0.05)):
            cells.append((x1 - x0, y1 - y0))
    return cells


def bleed_of(arr):
    h, w = arr.shape
    m = max(2, int(w * 0.015))
    border = np.concatenate([arr[:m].ravel(), arr[-m:].ravel(),
                             arr[:, :m].ravel(), arr[:, -m:].ravel()])
    return float((border < 110).mean())


def layout_from_png(arr):
    """从渲染图猜版式。**不可靠，只作参考，不参与判分。**

    参考本子（以及多数商业本子）格子之间没有贯通的白缝——画到纸边、
    格子互相咬合、边框是黑的。任何基于「找白缝」的切分在这种页上都会
    把整页当成 1 格。版式请用 page.json 判（bbox 是精确的）。
    """
    cells = bands_of(arr)
    areas = sorted((cw * ch for cw, ch in cells), reverse=True)
    tot = sum(areas) or 1
    heights = [ch for _, ch in cells]
    disp = (max(heights) / min(heights)) if len(heights) > 1 and min(heights) > 0 else 1.0
    return dict(panels=len(cells), dom=areas[0] / tot if areas else 0.0,
                top2=(sum(areas[:2]) / tot) if areas else 0.0,
                disparity=disp, source="png")


def layout_from_page_json(path):
    """直接从 bbox 算，不经任何探测器。"""
    with open(path, encoding="utf-8") as fh:
        page = json.load(fh)
    panels = [i for i in page.get("items", []) if i.get("type") == "panel"]
    if not panels:
        return None
    # bbox 是 [x1,y1,x2,y2]（左上原点），宽高必须相减——
    # 早先写成 bbox[2]*bbox[3] 是把 x2*y2 当面积，全部算错。
    wh = [(p["bbox"][2] - p["bbox"][0], p["bbox"][3] - p["bbox"][1]) for p in panels]
    areas = sorted((w * h for w, h in wh), reverse=True)
    tot = sum(areas) or 1
    # 悬殊按**高度**比，与参考本子的量法一致（宽格子不该被自己的宽度算成"大格"）
    heights = [h for _, h in wh]
    disp = (max(heights) / min(heights)) if len(heights) > 1 and min(heights) > 0 else 1.0
    return dict(panels=len(panels), dom=areas[0] / tot,
                top2=sum(areas[:2]) / tot, disparity=disp, source="json")


# ------------------------------------------------------------------ judging

def score(tone, layout, bleed, prof, screen=None):
    """返回 (得分, 满分, [(项名, 是否通过, 说明)], 否决原因或 None)。

    「有网点」是否决项而不是计分项：一张纯线稿其他 6 项都能过，
    但中间调低于 mid_min 说明根本没有网点，那就不是印刷页。
    靠计分挡不住（7/9 仍然合格），所以单列成 veto。

    「网屏」只在测得出来时计分：中间调够了、但频谱是平的（沙粒/渐变灰），
    说明那块灰不是印刷网点。测不出来（纯灰面填色、或这页没有成片网点区）
    就不计这一项，只给一行提醒——参考本自己也有大半页测不出，
    拿它当否决会把正常页全判死。
    """
    g = prof["gates"]
    items = []
    veto = None

    if tone:
        items += [
            ("纸白", tone["paper"] >= g["paper_min"],
             f"{tone['paper']:.2f}（≥{g['paper_min']}）"),
            ("有网点", tone["mid"] >= g["mid_min"],
             f"{tone['mid']:.2f}（≥{g['mid_min']}，低于这个就是线稿，不是印刷页）"),
            ("中间调", tone["mid"] <= g["mid_max"],
             f"{tone['mid']:.2f}（≤{g['mid_max']}，超了就是发灰）"),
            ("亮度", tone["mean"] >= g["mean_min"],
             f"{tone['mean']:.0f}（≥{g['mean_min']:.0f}）"),
            ("纯黑", tone["dark"] <= g["dark_max"],
             f"{tone['dark']:.2f}（≤{g['dark_max']}）"),
            ("墨块", tone["ink"] <= g["ink_max"],
             f"{tone['ink']:.2f}（≤{g['ink_max']}）"),
        ]
        if tone["mid"] < g["mid_min"]:
            veto = f"没有网点（中间调 {tone['mid']:.2f} < {g['mid_min']}）：这是线稿，不是印刷页"

    if screen is not None:
        items.append(("网屏", screen >= g["screen_min"],
                      f"{screen:.0f}（≥{g['screen_min']}，频谱尖峰；"
                      f"平=沙粒或渐变灰，不是网点）"))

    if layout and layout["panels"] >= 2:
        # 只留主格占比。悬殊（disparity）不进判据——参考本子真实中位 1.44×，
        # 拿它当门槛会把 76% 的正常页判死（见 impact_profile.json 的 gates.note）。
        items.append(("主格占比", layout["dom"] >= g["dom_min"],
                      f"{layout['dom']:.2f}（≥{g['dom_min']}）"))

    if bleed is not None:
        items.append(("出血", bleed >= g["bleed_min"],
                      f"{bleed:.2f}（≥{g['bleed_min']}，画面要顶到纸边）"))

    got = sum(1 for _, ok, _ in items if ok)
    return got, len(items), items, veto


def verdict(got, total, prof, veto=None):
    g = prof["gates"]
    if veto:
        return False, g["pass_score"]
    need = g["pass_score"]
    # page.json 模式下项数不足 max_score，按比例折算
    if total < g["max_score"]:
        need = max(1, round(g["pass_score"] * total / g["max_score"]))
    return got >= need, need


# ------------------------------------------------------------------ checks

def check_image(path, prof):
    """只判明暗。版式一律不在这里判——渲染图上找格子不可靠（见 layout_from_png）。"""
    arr = gray_of(path)
    tone = tone_of(arr)
    if tone is None:
        return 0, 0, [("读图", False, "太暗，读不出纸白")], {}, 1
    bleed = bleed_of(arr)
    screen = screen_of(gray_native(path))
    got, total, items, veto = score(tone, None, bleed, prof, screen)
    return got, total, items, dict(tone=tone, bleed=bleed, screen=screen), veto


def check_page_json(path, prof):
    layout = layout_from_page_json(path)
    if layout is None:
        return 0, 0, [("版式", False, "页面里没有 panel")], {}, 1
    got, total, items, veto = score(None, layout, None, prof)
    return got, total, items, dict(layout=layout), veto


# ------------------------------------------------------------------ cli

def parse_pages(spec):
    out = []
    for part in spec.split(","):
        part = part.strip()
        if "-" in part:
            a, b = part.split("-")
            out.extend(range(int(a), int(b) + 1))
        elif part:
            out.append(int(part))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description="按冲击力预设检查页面（明暗 6 项 + 出血 + 网屏，≥5/8 合格）")
    ap.add_argument("paths", nargs="*", help="PNG/JPG 或 page.json")
    ap.add_argument("--project", help="存档目录，配合 --pages 批量检查")
    ap.add_argument("--pages", help="1-12 或 1,3,5")
    ap.add_argument("--profile", default=DEFAULT_PROFILE)
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--verbose", "-v", action="store_true", help="列出每一项的实测值")
    args = ap.parse_args(argv)

    prof = load_profile(args.profile)
    targets = list(args.paths)

    if args.project:
        pages_dir = os.path.join(args.project, "pages")
        nums = parse_pages(args.pages) if args.pages else None
        for name in sorted(os.listdir(pages_dir)):
            if not name.endswith(".json"):
                continue
            if nums is not None:
                digits = "".join(ch for ch in name if ch.isdigit())
                if not digits or int(digits) not in nums:
                    continue
            targets.append(os.path.join(pages_dir, name))

    if not targets:
        ap.print_help()
        return 2

    report, bad = [], 0
    for path in targets:
        if path.lower().endswith(".json"):
            got, total, items, data, hard = check_page_json(path, prof)
        else:
            got, total, items, data, hard = check_image(path, prof)

        ok, need = verdict(got, total, prof, hard)
        bad += 0 if ok else 1
        report.append(dict(path=path, ok=ok, score=got, total=total, need=need,
                           veto=hard if isinstance(hard, str) else None,
                           items=[dict(name=n, ok=o, detail=d) for n, o, d in items],
                           data=data))

    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2, default=str))
        return 0 if bad == 0 else 1

    for r in report:
        name = os.path.basename(r["path"])
        mark = "OK  " if r["ok"] else "FAIL"
        d = r["data"]
        bits = []
        if "tone" in d:
            t = d["tone"]
            bits.append(f"纸白{t['paper']:.2f} 中间{t['mid']:.2f} 黑{t['dark']:.2f} "
                        f"亮{t['mean']:.0f}")
        if "layout" in d:
            ly = d["layout"]
            bits.append(f"格{ly['panels']} 主格{ly['dom']:.2f}")
        if d.get("bleed") is not None:
            bits.append(f"出血{d['bleed']:.2f}")
        if d.get("screen") is not None:
            bits.append(f"网屏{d['screen']:.0f}")
        print(f"{mark} {r['score']}/{r['total']}（需 {r['need']}）  {name:<26} {'  '.join(bits)}")
        if r["veto"]:
            print(f"       ✗ 否决：{r['veto']}")
        if "screen" in d and d["screen"] is None:
            mid = (d.get("tone") or {}).get("mid")
            if mid is not None and mid >= prof["gates"]["mid_min"]:
                print("       · 网屏测不出，但中间调有灰：多半是**实心灰面**（不是网点），"
                      "放大看确认；参考本也有 37% 的页测不出，所以不计分")
            else:
                print("       · 网屏测不出：这页没有中间调区（全留白或全黑），该项不计分")
        if args.verbose or not r["ok"]:
            for it in r["items"]:
                if not it["ok"] or args.verbose:
                    flag = "✓" if it["ok"] else "✗"
                    print(f"       {flag} {it['name']}: {it['detail']}")

    print(f"\n{len(report) - bad}/{len(report)} 页合格")
    return 0 if bad == 0 else 1


if __name__ == "__main__":
    sys.exit(main())
