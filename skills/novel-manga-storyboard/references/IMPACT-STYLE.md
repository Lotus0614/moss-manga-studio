# 冲击力画风（impact）

从一本高反差本子量出来的画风预设。**不是感觉，是数字。**

- 参考本子：`[きょくちょ] 楓と鈴 (全)`（239 页，抽 80 页量）
- 预设文件：`impact_profile.json`
- 自检脚本：`check_impact.py`

一句话：**画风预设 `impact` 管明暗反差（能测），版式管构图（只能看）——两样都到位，才是「冲击力」。**

---

## 1. 为什么单独做这一版

原来的 `mono`（黑白网点）只说了「黑白、有网点、不要彩色」。它不管**反差**：
出图时模型容易把整页糊成一片中间调（0.45–0.55），看着「灰」，没有冲击力。

实测对比（同一份 page.json，只换 style）：

| | 纸白 | 中间调 | 纯黑 | 亮度 | 得分 |
|---|---:|---:|---:|---:|---:|
| 改前（mono） | 0.26–0.39 | 0.35–0.48 | 0.26–0.36 | 148–160 | 1–3/7 |
| 改后（impact） | **0.56** | **0.16** | 0.28 | 174 | **6/7** |

参考本子自己的中位数：纸白 0.58 / 中间调 0.23 / 纯黑 0.17 / 亮度 202。

**中间调是那个真正卡人的数**：参考本子 90% 的页 ≤0.32，超过就是发灰。
但它也有下界——低于 **0.13** 就是根本没有网点，是线稿（我第一次那版就栽在这儿）。

---

## 2. 怎么用

### 画布：先定这个，比画风更底层

**`1152×1632`。不要 `768×1088`，更不要 `768×1280`。**

实测：**768 宽出网点失败，1152 宽成功**（同一份 page.json、同一 seed、同一措辞）。
最可能的机制是分辨率——按 B5 成品宽 17.6cm 折算：

| 画布宽 | 折算 dpi | 50 LPI 网点周期 |
|---:|---:|---:|
| 768 | 111 | 2.2 px |
| 896 | 129 | 2.6 px |
| 1152 | 166 | 3.3 px |

网点周期只有 2 像素多的时候，一个「点」和一个「缝」各占 1px，
模型画不出可辨认的点阵，只会画成连续灰。**这是相关性很强的解释，不是我验证过的因果**
——但「换宽就出网点」这条是可复现的，照着做就行。

**对照实验（p21 vs p22）**：把 p21 的 JSON 逐字复制，只把 `size` 改成 `768×1088`、
bbox 按 768/1152 等比缩，同一份措辞重渲：

| | 画布 | 纸白 | 中间调 | 亮度 | `screen` | 放大看 |
|---|---|---:|---:|---:|---:|---|
| p21 | 1152×1632 | 0.54 | 0.29 | 190 | **101** | 3px 圆点，和参考本同档 |
| p22 | 768×1088 | 0.55 | 0.29 | 197 | **61** | 2px 棋盘格，点和缝各 1px |

p22 明暗四项反而更好（纸白 0.55、亮度 197），**只有网屏掉了**——这正是「不能只看明暗」的原因：
灰度统计分不出「3px 圆点」和「2px 棋盘」。放大对比图 `z768b.jpg`（左 1152、右 768）一眼可见。

并排效果见 `impact-vs-reference.jpg`（左：参考本子 021 页；右：`impact` 画风 v4）。

代价是慢：1152×1632 一页约 **233 秒**（768 约 60–90 秒）。
调试构图时用 768 快出，定稿再用 1152。

> 新建项目时画布来自 `config/config.json` 的 `defaults.canvas`，页面继承项目画布
> （`page.json` 里字段叫 `size`，不是 `canvas`）。已经建好的项目要改画布：
> 改 `project.json` 的 `canvas` **不会**回溯到已有页面，得逐页改 `size` 并按新尺寸重算 bbox。

### 画风

`page.json` 里 `"style": "impact"`（项目级默认值在 `project.json` 的 `defaults.style`）。
它和 `mono` 的区别全在 phrase 上：写死了「大片留白 + 实心纯黑 + 硬边 + 不要灰渐变 + 不要画背景」。
定义在 `moss-manga-studio/config/manga.mjs` 的 `STYLES` 里，想改措辞就改那儿。

### 自检

```bash
python references/check_impact.py <图.png>                    # 单页
python references/check_impact.py --project data/projects/<slug> --pages 1-12
python references/check_impact.py data/projects/<slug>/pages/p03.json   # 只查版式
```

**计分制：明暗 6 项 + 出血 1 项 + 网屏 1 项，各 1 分，≥5 分合格。**

| 项 | 门槛 | 参考本子通过率 | 我们改前 |
|---|---|---:|---:|
| 纸白 `paper` | ≥0.45 | 94% | 0/4 |
| 有网点 `mid` | ≥0.13 | 99% | 0/4 |
| 不发灰 `mid` | ≤0.32 | 90% | 3/4 |
| 亮度 `mean` | ≥175 | 91% | 0/4 |
| 纯黑 `dark` | ≤0.28 | 91% | 1/4 |
| 墨块 `ink` | ≤0.30 | 95% | 2/4 |
| 出血 `bleed` | ≥0.02 | 89% | 3/4 |
| 网屏 `screen` | ≥80 | 89%（其余测不出，不计分） | — |

> **为什么用计分不用「全部通过」**：参考本子每一项单独都有 89–99% 通过，
> 但 7 项**同时**通过只有 71%（86% 是旧数字，含了作废的悬殊项）。
> 计分制下它 92% 合格，我们改前的页 1–3 分，分得很开。
> 加 `screen` 项之后重测：**参考本前 60 页 58/60 合格**（唯二失败的 048/049 是跨页彩插）。

**「有网点」是否决项，不是加分项。** 中间调低于 0.13 说明这张图根本没有网点——
是线稿，不是印刷页，不管其他项多高都直接判不合格。第一版就栽在这里：
它拿了 8/8 满分，但并排一看就是张干净线稿。

**「网屏」只在测得出时计分。** `mid` 过了只证明「有灰」，不证明「灰是网点」——
模型很容易给你一片沙粒或渐变灰，`mid` 照样 0.30。`screen_of()` 的做法是：
按 8px 块求墨覆盖率，找一片覆盖率 0.12–0.60 的连续区域（那就是网点区），
取其中 24×24 块（192×192 像素）做 FFT 看有没有单一强峰。

**必须在原生分辨率上测，绝不重采样。** 网点周期是像素级的：768 宽的 2px 棋盘放大到 1152，
会被插值成 3px 软点，分数从 61 虚高到 144——比 1152 原生出的 101 还高，完全失真。
`check_impact.py` 里明暗用 700 宽的 `gray_of()`，网屏单独用 `gray_native()`。

| 页 | 写法 | `screen` | 结果 |
|---|---|---:|---|
| 参考本 021 | 真印刷网点 | **205** | 基准 |
| 参考本 030 | 大格平涂、网点碎 | 测不出 | 不计分 |
| p19 | `flat hard-edged tone block` | **None** | 灰色实心块，一个点都没有 |
| p20 | `dense flat tone block` 铺满 | **25** | 沙粒，频谱平 |
| p21 | `LIGHT even mid-grey dot field` | **101** | 真网屏，合格 |
| p22 | 同 p21 但画布 768 | **61** | 2px 棋盘，贴奈奎斯特，不合格 |

测不出（`None`）**不计分也不否决**——参考本自己大半页测不出（整页网点被画进人脸、
被黑压住，找不到 32×32 的纯网点区），拿它当否决会把 89% 的正常页判死。
必须在 **1152 宽**上测，不能沿用 `tone_of` 的 700 宽：网点周期约 3px，
缩到 700 后点和缝糊成一片，覆盖率全落在 0.75 以上，永远找不到网点区。


### 校验自己的预设

改完阈值要验一遍，否则可能把参考本子自己判掉：

```bash
# 应该 ≥85% 合格
python references/check_impact.py <参考本子的页...>
```

---

## 3. 版式：冲击力在构图上，不在格子尺寸比上

> **先过 `DOUJIN-PAGE-GRAMMAR.md` §2 的「删格测试」。** 格子的数量和大小是这一页有几个 beat 的
> **结果**，不是目标。**别为了「满」加没有意义的镜头**——一张脸切四块不等于冲击力，
> 那只是在占空间。

**先说一个我踩过的坑，免得你也照着错的数字排页。**

早先我用「找白缝」的办法切格子，量出参考本子「最大格/最小格 = 6.8×」，
写进文档当判据。后来把参考页和我的渲染页并排一比才发现完全不像，回头去查：

> **这本的格子之间根本没有贯通的白缝。** 画面画到纸边、格子互相咬合、
> 边框是黑的。逐行查 `021.jpg` 的强度，每一行 p95 都是 255、p05 都约 32，
> 没有任何一行接近全白——探测器于是把「1 大格 + 3 小格」当成 1 格。

按 2D 正确切分（先切横带、再带内切列）重数 37 个多格页，真实的悬殊是：

| 悬殊 | 占比 |
|---|---:|
| ≥1.5× | 46% |
| ≥2× | 24% |

**中位数 1.44×**，不是 6.8×。如果按 2× 当门槛，会把 76% 的正常页判死。
所以这一项已经从判据里删掉了。

那它的冲击力来自哪？来自三样**量不出来、只能看**的东西：

1. **一张大脸顶满整页**（往往占 60–70% 高度），眼睛压到画幅边缘、头顶被裁掉
2. **小格极小**——眼睛、手、半张脸这种「特写切片」，只占 8–18% 高度
3. **格线被人物压过**（破框），或者整页干脆没格线、靠留白和黑块分区域

这三样对应的是「主格占比」和「构图」，不是「格子高度比」。`dom ≥ 0.45`
还能查（`--layout-only` 用 page.json 的 bbox 算，精确），其余靠眼睛。

### 格数分布（40 页实测，**这组数字不可信，看下面的更正**）

| 格数 | 1 | 2 | 3 | 4 | 5 | 6+ |
|---|---:|---:|---:|---:|---:|---:|
| 占比（白缝探测器） | 52% | 13% | 5% | 3% | 5% | 22% |

**这组数字系统性偏低，别照抄。** 它和上面的 6.8× 是同一个探测器的产物。
本子的格线是细黑线、格子错落咬合、人物压过格线，白缝探测器会把 3 格并成 1 格。

人工看 `021.jpg`：一个满宽巨格压在上面，底下左右各一格——**3 格**（不是 1 格）。
格子少，可每格是满的：多句台词、两个人的身体、动作全挤在同一格里。探测器只会给 1–2 格。

后来又试了三种改法，全部失败，**结论是这条路走不通，别浪费时间**：

| 尝试 | 结果 |
|---|---|
| 找全白行（`dark<200` 占比） | `021` 横缝 0 条，每行最低占比 0.083——根本没有全白行 |
| 找长黑段（行内连续黑 ≥45% 宽） | `full_017/021/030` 全判 1 格 |
| 找最长连续黑段（≥25% 宽） | `021` 只给 1 条横线 0 条竖线；`017` 给 5×3 网格 = 24 格（高估） |
| FFT 分块找网点周期 | 有网点页 91.0%、无网点页 93.6%——**分不开，线稿边缘被误判成网点** |

**格数按这一页有几拍来定（`DOUJIN-PAGE-GRAMMAR.md` §2 的删格测试），别照抄这组数**；
拿不准就用眼睛对照 `impact-layout-vs-reference.jpg`。

### 三种页型（`impact_profile.json` 的 `layout_recipes`）

**A. 一个巨格 + 2 条窄条**（通用页型）

```
┌───────────────┐
│               │
│   主格 60%    │
│   脸顶满整格   │
├───────┬───────┤
│ 眼 8% │ 手 8% │
├───────┴───────┤
│   反应格 24%  │
└───────────────┘
```

**B. 满版大格压顶 + 下方三小格**

```
┌───────────────┐
│▓▓▓▓▓▓▓▓▓▓▓▓▓▓▓│
│▓  出血大格 70% ▓│
│▓  画到纸边     ▓│
├────┬────┬─────┤
│ 18%│ 18%│ 18% │
└────┴────┴─────┘
```

**C. 破框：人物跨格**（最强冲击）

```
┌───────────────┐
│  上格（被侵入）│
│      ╱▔▔╲     │
├─────╱ 头肩 ╲──┤
│    ╱ 越线压上 ╲│
│    ╲  主格    ╱│
├─────╲________╱─┤
│  左 30% │ 右 70%│
└────────┴───────┘
```

破框做法：`character` 的 bbox 越过格线 **100–220px**，desc 写
`in the PANEL TWO and broken out to the PANEL ONE`。
完整例子见 `moss-manga-studio/references/TECHNIQUES.md`「破框」。

---

## 4. 写 desc 的固定句

**必须有**：

- `extremely high contrast black and white`
- `large areas of untouched white paper`
- 背景写 `the background is completely empty white paper, nothing drawn behind her`

**网点/灰**只能这样写：

> `screentone dots and hatching only — no soft airbrush gradient, no grey wash`

### 实黑只给头发，阴影一律用网点（这条是量出来的）

`pure black solid masses, hard edges` 这句**不能当万能句撒**。它写在阴影、墙面、
袖子、指缝上，模型就会拿大块实黑去填，结果是纯黑爆掉、中间调塌掉：

| 同一页（p14，7 格） | 纸白 | 中间调 | 纯黑 | 亮度 | 判定 |
| --- | --- | --- | --- | --- | --- |
| 阴影写成 `solid pure black` | 0.56 | **0.11** | **0.33** | 163 | FAIL 3/7 |
| 阴影改成 `coarse screentone dots` | 0.59 | **0.19** | **0.22** | 187 | OK 7/7（旧 7 项制） |
| 参考本子（021 / 017） | 0.51 / 0.56 | 0.28 / 0.27 | 0.21 / 0.17 | 184 / 198 | — |

所以分配是：

- **实黑**：头发（整块）、瞳孔、极小的重音（一道睫毛线、一条泪线、一格墙沿）
- **网点**：脸上的暗面、脖子锁骨、衣褶、指缝、整面墙、袖口
- 写网点时带上用途和方向，模型才画得出来：
  `coarse screentone dots cover the shadow side of her neck and collarbone`、
  `a broad screentone dot pattern that fades toward the top of the panel`

**也别写 `no screentone`**。早期版本每格结尾都挂一句 `No screentone, no grey`，
等于主动禁掉网点，中间调直接掉到 0.06——被 `mid_min` 判成「这是线稿，不是印刷页」。
要表达「干净」就写 `bare white paper`，不要用「没有网点」去表达。

### 网点要写成「点阵」，不能写成「色块」（这条是放大对比出来的）

同一页改三版，只动网点那一句，其余措辞和 seed 不动：

| p19→p20→p21 | 网点怎么写 | 纸白 | 中间调 | 亮度 | `screen` | 放大看 |
|---|---|---:|---:|---:|---:|---|
| p19 | `flat hard-edged tone block`（成块实心） | 0.64 | 0.16 | 195 | **None** | 一整块**灰**，一个点都没有 |
| p20 | `dense flat tone block`（铺满整页） | 0.46 | 0.30 | **168** | 25 | 沙粒/噪点，越铺越脏 |
| p21 | `LIGHT even mid-grey dot field`（浅一号点阵） | 0.54 | 0.29 | 190 | **101** | **规则点阵，和参考本同档** |
| 参考本 021 | 真印刷网点 | 0.51 | 0.28 | 184 | **205** | — |

三条可以直接照抄的结论：

1. **`tone block` 这个词模型会画成实心灰面。** 想要网点就别用 `block`，
   用 `dot field` / `screentone dots`，并给它一个浓度：
   `a light even mid-grey dot field at roughly 25 to 30 percent ink coverage`。
2. **网点要「铺满背景」才像本子。** p19 只有边角几块，纸白 0.64 太干净；
   参考本是 0.51。把背景（墙、门、地板、家具、暗面衣褶）全部指定成网点区，
   纸白自然落到 0.45–0.55。**但浓度要浅**——p20 就是铺满了还加浓，亮度掉到 168。
3. **判断「是不是网点」不能只看中间调。** p19 中间调 0.16 已经「有网点」，
   实际是纯灰面。要 `check_impact.py` 的 `screen` 项（FFT 频谱尖峰）才分得开。

写 p21 那版的实际句子（每格都带，别只写在 scene 里）：

> `The entire door and the wall behind her are one flat LIGHT even tone block with hard edges;`
> `the tone is a light even mid-grey dot field, distinctly lighter than the black contour lines.`

scene 里对应改成：

> `About 45 percent of the page is flat tone blocks, but those blocks are LIGHT AND EVEN — a mid-grey`
> `dot field at roughly 25 to 30 percent ink coverage, clearly lighter than the black lines around them,`
> `never a near-black field. About 20 percent is solid black, and about 35 percent is bare white paper.`


**绝对不要出现**（出现一个就会把页面拉灰拉暗）：

`dim` `dark` `shadowy` `pitch black` `moody` `gloomy` `dimly lit` `low key`
`heavy shadows` `dark atmosphere` `at night`（除非真的需要夜景，且同时给了大面积留白）

**头发**单独交代：`hair as one solid mass of pure black with a few sharp white highlight streaks`。
别写 `black hair`——实测同一页只改这一句，墨块 0.299 → 0.149。

### 带角色的页先给「衣服的白」写死（《再多五分钟》p01 实测）

第一张带角色的 impact 页只有 **3/7**：纯黑 0.34、亮度 158。两个元凶都是「实黑」：
`one big dark umbrella`（伞盖 37% 整块黑）＋ 角色 look 的 `dark hoodie over a white t-shirt`
（帽衫也涂成整块黑，pn3 平均 109）。只改措辞重渲 → **7/8**：

| 第 1 页 · 3 格 55/28/15 · 1152×1632 | 纸白 | 中间调 | 纯黑 | 亮度 | screen | 分 |
|---|---:|---:|---:|---:|---:|---:|
| 改前（伞盖 / 帽衫实黑） | 0.44 | 0.22 | 0.34 | 158 | None | 3/7 |
| 改后 | 0.57 | 0.27 | 0.16 | 199 | 65 | 7/8 |

改法：伞盖改成 `a flat LIGHT even mid-grey dot field at roughly 25 to 30 percent ink coverage
with hard straight edges, not solid black`；给每个角色补一句 `his hoodie and T-shirt are bare
white paper with thin black contour lines only`；scene 配比从 50/30/20 改 **60/30/10**。
剩下的 `screen` 65（阈 80）还差一口气，其它全过。

### 手：先降级，再谈写法（《再多五分钟》p02 实测）

**负向提示词救不了手。** 给 config 加了 `params.negative`（bad hands, extra fingers,
fused fingers…）并同 seed 重渲，手还是崩的。

**手崩不是形容词不够，是动作本身太复杂。** p02 原来写「一只手把两只手腕按在头顶 +
另一只手捏下巴」，两个不同握姿同格 —— 画出来托下巴那只手是一团扁平的块。改法按顺序试了三档：

| p02 第 1 格（同 1152×1632） | 手怎么写 | 结果 |
|---|---|---|
| 原版 | 两只手抓手腕 + 捏下巴 | 手一团糊，指头分不开 |
| 第 2 版 | 掌心贴门板 + 托下巴（仍两只手） | 脸的比例好了，**手被模型整个丢掉** |
| 第 3 版 | 一只**拳头**攥住卫衣 + 另一只**小臂**撑门板（手裁出画） | 手出来了，指节清楚 |

能用的写法（按可靠程度排）：

1. **不给手**：`his forearm braced against the door board above her head, hand cropped off
   by the top edge of the panel` —— 只写小臂，手在画外，反而稳。
2. **拳头**：`her hand curled into a fist gripping the front of his hoodie` —— 攥拳头比
   张开五指好画得多。
3. **手腕 / 脚踝**：`his hand closed around her ankle` 这类「一整只握住」还行。
4. **禁止**：`fingers spread wide`、`thumb along her cheek, four fingers along the jawline`、
   `two fingers inside her`、`gripping her hair` —— 越细越崩。
5. 一格**最多一只手**，并写死：`Only one fist and one forearm are visible in the whole panel
   - no open palm, no spread fingers, no other hand, no other arm.`
6. 手别放脸旁边（会被画大、画糊）。
7. 比例锚点补一句：`adult proportions, head about one seventh of total body height,
   shoulders about two head-widths wide, natural neck length, natural joint angles`

---

## 5. 和通用判据的关系

`PAGE-METRICS.md` §4.4 的**地板线 / 好页线**（纸白 ≥0.26/0.34、纯黑 ≤0.22/0.17、亮度 ≥169/183）
是从 **354 本 × 15 页 = 5310 页**标定出来的**全体中位数**，管的是「像不像印出来的本子」。

本预设是**单一画风**（一本高反差本子）的收紧版，管的是「像不像**这一本**」。
两者不冲突：

- 想画得**稳**（不出错）→ 用 `PAGE-METRICS.md` 的地板线
- 想画得**像这本**（高冲击）→ 用 `check_impact.py` 的 ≥5/8

注意参考本子按通用「好页线」只过 57%——它是偏黑的高反差例外。
**这正是它看起来有冲击力的原因**：纯黑比一般本子多（0.17 vs 0.19 中位差不多，
但它的分布更宽，p90 到 0.27），纸白也更多（0.58 vs 0.41）。
它靠的是**拉开差距**，不是整体调暗。

---

## 6. 换一本参考本子怎么办

这份预设是**一本**的特征。想换成另一本的风格：

```bash
# 1. 量新本子的分布
python references/calibrate_metrics.py "<新本子目录>" 15 --pass-rate

# 2. 按 p10/p25/p50/p75/p90 改 impact_profile.json 的 gates
#    （或复制一份 impact_profile-<名字>.json，用 --profile 指定）

# 3. 验：新本子自己应该 ≥85% 合格（这本 239 页全量是 90%）
python references/check_impact.py <新本子的页...>

# 4. 验：旧页应该大面积不合格（否则门槛没意义）
python references/check_impact.py <你自己改前的页...>
```

第 4 步别省。**一个什么都放过的检查器等于没有。**

诚实的数字：旧页的区分力只是**中等**，不是「一票否决」。
我这边的实测——参考本子 239 页全量 **90%** 合格；三个旧项目分别
**70%（proj-o4o0xu）/ 50%（proj-nbvin5）/ 47%（proj-p3lne6）**。
也就是说这个检查器能说明「明暗分布离参考本子有多远」，**不能**说明「这张好不好看」。
别把它当质量分，它是个筛子。

第 3、4 步之间还要看一眼**并排图**——数字全过但一看就不像，是这个领域最常见的失败。
我第一次就是这样：8/8 满分，并排一看是张干净线稿，完全没有网点。

```bash
# 把参考页和你的页拼一张，直接看
python references/compare_page.py "<参考页.jpg>" "<你的页.png>" -o cmp.jpg
```
