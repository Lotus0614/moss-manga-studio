# -*- coding: utf-8 -*-
"""盘点一个素材目录：哪些本能用、哪些不能用、能用的是哪一类。

补素材时的**第一步**，跑完再谈取线。它不量灰度分位数（那是 `calibrate_metrics.py`
的事），只回答「这批里有多少本能进标定，剩下的为什么不能进」：

| 判定 | 含义 | 怎么办 |
|---|---|---|
| `ok` | zip 能打开、能解出图 | 候选 |
| `open-fail` | zipfile 打不开 | 多半是下载不完整（见下） |
| `no-images` | 能打开但里面没有图 | 跳过 |
| `color` | 彩色本 | 走 `measure_color.py`，不进黑白线 |
| `noncomic` | 事典 / 攻略本 / 小说 / 画集 | 不是分镜，跳过 |
| `dup` | 同一作品多个版本/多个汉化 | 只留一本 |

**为什么必须做这一步**：素材库里「看起来是本子」的包，有相当一部分是
**下载没下完的残包**——开头或中间整段是 0x00，`zipfile` 直接 `BadZipFile`。
这类包不是坏了，是缺块，`git pull` 式的修复没有意义，只能重下。
实测 2022 单行本那批 381 个包里 123 个是这种（占 39.8 GB），
而按文件名完全看不出来（大小正常、后缀正常）。不先筛一遍，
标定会静默地少掉三分之一样本，还以为是「这批书风格统一」。

用法：

    python survey_material.py <素材目录>                      # 盘点 + 写清单
    python survey_material.py <素材目录> --out list.csv
    python survey_material.py <素材目录> --no-color           # 跳过彩度量测，快很多
    python survey_material.py <素材目录> --books 40           # 只抽查 40 个包

产物是一份 CSV（默认 `<目录>/_manifest.csv`），列见 `COLS`。
`calibrate_metrics.py --manifest <csv>` 可以直接拿它跑标定，
于是「先筛后标定」变成两步命令，不用手工挑目录。
"""
import csv
import os
import random
import re
import sys
import zipfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from measure_page import ARCHIVE_EXT, IMG_EXT, read_image  # noqa: E402

# 不是漫画：事典 / 攻略 / 小说 / 画集。这些页量出来的数是「印刷品」，不是「分镜」。
NONCOMIC_WORDS = ('事典', '攻略本', '資料館', '资料馆', '小说', '小説', '畫集', '画集',
                  '設定集', '设定集', '原画', 'イラストカード集', '同人合同', '合同誌')

# 题材线索：只用来给人工分流，**不参与任何阈值**。
# 命中多个就都记（`純愛` 的本子里也可能有 `学校`）。
GENRE_WORDS = {
    '纯爱': ('純愛', '恋人', '彼女', '幼なじみ', '同棲', '新婚', 'らぶ', '好き',
             'いっしょ', '甘', 'いちゃ'),
    '牛头人': ('寝取', 'NTR', 'ネトラレ', '不倫', '浮気', '人妻', '妻の事情', '奥さん',
               '間男', '奪', '背徳'),
    '校园': ('学園', '学校', '女子校', '生徒', '制服', '教室', '部活', '学援', 'スクール'),
    '社会': ('上司', '会社', 'OL', '勤め', '営業', '団地', 'アパート', '大家',
             '風俗', 'デリヘル', '熟女', '未亡人', '人妻'),
    '异世界': ('異世界', '異邦', '魔王', '勇者', 'ダンジョン', 'ファンタジー', '魔法',
               'エルフ', '姫', '王国', 'ギルド', '触手', 'サキュバス', '女神', '奴隷'),
}

# 彩度（RGB 三通道极差均值）超过这个数就判彩色本。黑白扫描件实测 0.0–3.5，
# 彩色本 17–60，中间是空的，所以这条线不敏感、不用标定。
COLOR_SAT = 12.0

COLS = ['folder', 'name', 'stage', 'pages', 'sat', 'color', 'noncomic', 'genre',
        'dup', 'pick', 'path']

PREFIX = re.compile(r'^(?:\[[^\]]*\]|\([^)]*\)|【[^】]*】)\s*')
BRACKET = re.compile(r'\[[^\]]*\]|【[^】]*】|\([^)]*\)')


def book_key(name):
    """归一化书名，用来找「同一作品的不同版本」。

    只做保守归一：去汉化组前缀、去所有括号、去版本后缀。
    宁可漏判重复，也不要把两本不同的书并成一本——漏判只是多量一本，
    误判会让一本好书被标成 dup 而进不了标定。
    """
    s = os.path.splitext(name)[0]
    s = PREFIX.sub('', s)
    s = BRACKET.sub('', s)
    s = re.sub(r'\s*(?:v\d+版?|修正版|拼接版|重制版|整合版|~)\s*$', '', s, flags=re.I)
    return re.sub(r'\s+', '', s).strip('_-~ ')


def stage_of(path):
    """分三级：能不能打开 → 里面有没有图。读不出成员的算 ok（成员坏是局部问题）。"""
    try:
        z = zipfile.ZipFile(path)
    except Exception:
        return 'open-fail', 0
    try:
        n = sum(1 for m in z.namelist()
                if not m.endswith('/') and os.path.splitext(m)[1].lower() in IMG_EXT)
    except Exception:
        n = 0
    finally:
        z.close()
    return ('no-images' if not n else 'ok'), n


def color_of(path, pages=3):
    """量几页的彩度，取中位。读不出来返回 None。"""
    try:
        z = zipfile.ZipFile(path)
        ms = [m for m in z.namelist()
              if not m.endswith('/') and os.path.splitext(m)[1].lower() in IMG_EXT]
        ms.sort()
        z.close()
    except Exception:
        return None
    if not ms:
        return None
    picks = [ms[len(ms) * k // (pages + 1)] for k in range(1, pages + 1)]
    sats = []
    for m in picks:
        try:
            im = read_image('%s#%s' % (path, m)).convert('RGB')
        except Exception:
            continue
        im.thumbnail((64, 64))
        a = np.asarray(im, dtype=np.float32)
        sats.append(float((a.max(axis=2) - a.min(axis=2)).mean()))
    return float(np.median(sats)) if sats else None


def find_archives(root):
    """素材目录下的所有包（.zip/.cbz）。散图目录不算「本」，这里只盘点包。"""
    out = []
    for dp, _, fn in os.walk(root):
        for f in sorted(fn):
            if os.path.splitext(f)[1].lower() in ARCHIVE_EXT:
                out.append(os.path.join(dp, f))
    out.sort()
    return out


def survey(root, measure_color=True, limit=None):
    paths = find_archives(root)
    if limit and limit < len(paths):
        random.seed(11)          # 固定种子，抽查结果可比
        paths = sorted(random.sample(paths, limit))
    rows = []
    for i, p in enumerate(paths):
        name = os.path.basename(p)
        stage, pages = stage_of(p)
        r = dict(path=p, folder=os.path.basename(os.path.dirname(p)), name=name,
                 stage=stage, pages=pages)
        r['noncomic'] = int(any(w in name for w in NONCOMIC_WORDS))
        r['genre'] = '|'.join(g for g, ws in GENRE_WORDS.items()
                              if any(w in name for w in ws))
        sat = color_of(p) if (measure_color and stage == 'ok') else None
        r['sat'] = '' if sat is None else round(sat, 1)
        r['color'] = '' if sat is None else int(sat > COLOR_SAT)
        rows.append(r)
        if (i + 1) % 50 == 0:
            print('  ...%d/%d' % (i + 1, len(paths)), flush=True)

    # 重复：同 key 多本 → 标记，但**不自动删**。`pick` 只挑一本留作候选，
    # 挑谁由 stage（能读优先）决定；剩下的留 dup 标记给人看。
    groups = {}
    for r in rows:
        groups.setdefault(book_key(r['name']), []).append(r)
    for key, vs in groups.items():
        if len(vs) == 1:
            vs[0]['dup'] = ''
            continue
        vs.sort(key=lambda r: (r['stage'] != 'ok', r['noncomic'], str(r['pages'])))
        for i, r in enumerate(vs):
            r['dup'] = '%s#%d/%d' % (key[:16], i + 1, len(vs))

    for r in rows:
        ok = r['stage'] == 'ok'
        r['pick'] = int(ok and not r['noncomic'] and r['color'] == 0
                        and (not r['dup'] or r['dup'].endswith('#1/%d' % len(groups[book_key(r['name'])]))))
    return rows


def report(rows):
    ok = [r for r in rows if r['stage'] == 'ok']
    fail = [r for r in rows if r['stage'] == 'open-fail']
    print('-' * 78)
    print('包数 %d' % len(rows))
    print('  能打开    %4d  (%d 页)' % (len(ok), sum(r['pages'] for r in ok)))
    print('  打不开    %4d  ← 残包/坏包，见下' % len(fail))
    print('  没有图    %4d' % sum(1 for r in rows if r['stage'] == 'no-images'))
    if ok:
        print('  彩色本    %4d  ← 走 measure_color.py，不进黑白线'
              % sum(1 for r in ok if r['color'] == 1))
        print('  非漫画本  %4d  ← 事典/攻略/小说' % sum(r['noncomic'] for r in ok))
        print('  重复包    %4d  ← 同作品多版本' % sum(1 for r in ok if r['dup']))
    pick = [r for r in rows if r['pick']]
    print('  可进标定  %4d  (pick=1)' % len(pick))
    if pick:
        import collections
        c = collections.Counter(g for r in pick for g in (r['genre'].split('|') if r['genre'] else []))
        if c:
            print('    题材线索：' + '  '.join('%s=%d' % kv for kv in c.most_common()))
    if fail:
        print()
        print('打不开的包多半是**下载不完整**（不是文件损坏，是缺块）：')
        print('  特征：大小正常、后缀正常，但开头或中间整段是 0x00。')
        print('  只能重下，修不了。清单里 stage=open-fail 的就是这批。')
        for r in fail[:5]:
            print('    %.0fMB %s' % (os.path.getsize(r['path']) / 1048576, r['name'][:56]))
        if len(fail) > 5:
            print('    ... 还有 %d 个' % (len(fail) - 5))


def main(argv):
    positional, flags, out, limit, no_color = [], set(), None, None, False
    it = iter(argv[1:])
    for a in it:
        if a in ('-h', '--help'):
            print(__doc__)
            return 0
        if a == '--out':
            out = next(it, None)
            continue
        if a == '--books':
            try:
                limit = int(next(it))
            except (StopIteration, ValueError):
                print('--books 后面要跟一个整数')
                return 2
            continue
        if a == '--no-color':
            no_color = True
            continue
        if a.startswith('--'):
            flags.add(a)
            continue
        positional.append(a)

    if not positional:
        print(__doc__)
        return 2
    root = positional[0]
    if not os.path.isdir(root):
        print('找不到目录：%s' % root)
        return 1

    rows = survey(root, measure_color=not no_color, limit=limit)
    if not rows:
        print('这个目录下没有 .zip / .cbz')
        return 1
    report(rows)

    out = out or os.path.join(root, '_manifest.csv')
    with open(out, 'w', newline='', encoding='utf-8-sig') as fh:
        w = csv.DictWriter(fh, fieldnames=COLS)
        w.writeheader()
        for r in rows:
            w.writerow({k: r.get(k, '') for k in COLS})
    print()
    print('清单 -> %s' % out)
    print('下一步：python calibrate_metrics.py --manifest "%s"' % out)
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
