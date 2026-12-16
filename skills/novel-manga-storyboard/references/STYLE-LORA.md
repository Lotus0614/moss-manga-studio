# 画风 LoRA：把「本子感」从提示词挪到权重里

> 这一章回答一个问题：**版面已经对了，为什么出图还是「干净但平」？**

**先看这一条，别急着训 LoRA：**

> 我最初把「平」归因于「画风不在提示词里，得挂 LoRA」。后来做控制变量实验
> （画布 768/1152 × 有无 LoRA × 措辞提不提网点）才发现，**决定因素是画布宽度和措辞，
> 不是 LoRA**：
>
> | 画布 | LoRA | 措辞 | 结果 |
> |---|---|---|---|
> | 768 | 有 | 不提网点 | 平滑，无网点 |
> | 768 | 无 | 要求网点 | 平滑，无网点（screen 61 的 2px 棋盘） |
> | 1152 | 有 | 要求网点 | 规则网点 |
> | 1152 | 无 | 要求网点 | 规则网点（screen 101） |
>
> 补充一组更干净的对照（同 JSON 同措辞，只改画布）：1152 → screen 101、768 → 61，
> 而**明暗四项 768 反而更好**（纸白 0.55 / 亮度 197）。灰度统计分不出「3px 圆点」和
> 「2px 棋盘」，必须靠 check_impact.py 的 screen 项，且要在原生分辨率上测。

> 按 B5 宽 17.6cm 折算，768 宽是 111 dpi（50 LPI 网点周期 2.2px）、
> 1152 宽是 166 dpi（3.3px）——周期只有 2px 时画不出可辨认的点阵。
> **先改画布（`IMPACT-STYLE.md` §2）和措辞
> （`impact` 画风），这两样不花钱、不用显卡。LoRA 是等这两样都调到极限还差一口气时才上的。**

LoRA 仍然有用——它管的是「墨线质感、网点密度」这类提示词抢不过的东西。
`GENRES.md` §0.8 也量过：让分布漂移的是**画风**，不是题材。

## 0. 先分清 LoRA 能改什么、不能改什么

| 你想要 | LoRA 管用吗 | 为什么 |
|---|---|---|
| 墨线质感、网点密度、黑白对比（「像印出来的」） | ✅ 最强 | 画风本来就是权重里的事，一句话提示词抢不过它 |
| 同一角色跨页长得一样 | ✅ 经典强项 | 角色 LoRA / 固定 tag 都行 |
| **版式：巨格、横带、出血、破框** | ❌ 基本没用 | 版式由 `page.json` 的 `bbox` 决定，`compile` 把它写成 `<|layout|>` 整段发给模型；LoRA 不读几何 |
| 格数、主格占比 | ❌ 没用 | 同上，这是 `items` 里 `type:"panel"` 的个数和面积 |

**所以：先按七条铁律把版面写对，再用 LoRA 调画风。** 反过来做，只会得到「画风很本子、版式很网漫」的页。

实测佐证（同一份 `p01.json`、同一 seed 只换 LoRA）：主格占比在 0.30–0.66 之间跳，
但**跳的原因是模型自己重画了构图，不是 LoRA 改了版式**——`compile --json` 里的 `summary` 一格没变。
版式想稳，只能靠 `check_storyboard.py` 对账（见 SKILL.md「交接后必须对账」）。

## 1. 两个实测过的 MOSS LoRA

都要求 **MOSS-Image 底座**，直接丢进 `ComfyUI/models/loras/` 即可。

| LoRA | 来源 | 底座 | 体积 | 触发词 | 路子 |
|---|---|---|---|---|---|
| `MOSS-Image-Anime-LoRA-ComfyUI.safetensors` | `axiomofmind/Moss-image-anime-lora`（apache-2.0） | MOSS-Image-**SFT** | 70.9 MB | `moss_seinen_style`（可省） | 青年漫画 / 写实系动画，墨色足、脸有厚度 |
| `moss_manga_alpha_image_lora.safetensors` | `paralaif/MOSS-Manga-Alpha-Image-LoRA`（apache-2.0） | MOSS-Image-**Base** | 126 MB | 无 | 黑白漫画线稿 + **透明背景（RGBA）**，纸白极高 |

> 国内直连 HuggingFace 不稳时走 `hf-mirror.com` 镜像，路径把域名换掉即可。

## 2. 实测：同一页四个版本

同一份 `data/projects/<slug>/pages/p01.json`（3 格、主格 66%、黑白、纸白预算 45%），
只换 LoRA 和强度，`measure_page.py` 量出来：

| 版本 | paper | mid | dark | ink | mean | 判定 |
|---|---:|---:|---:|---:|---:|---|
| A 无 LoRA（基线） | 0.356 | **0.550** | 0.094 | 0.069 | 210.0 | 过线，但中间调糊成一片 |
| B Manga-Alpha s=0.8 | **0.693** | 0.216 | 0.091 | 0.070 | **220.6** | 纸白爆表，像线稿 |
| C Anime-seinen **s=1.3** | 0.352 | 0.532 | 0.117 | 0.090 | **201.7** | **最贴目标带**（两项差 ≤0.008） |
| D 同上，走 CLI 正式渲染 | 0.384 | 0.461 | 0.155 | 0.128 | 191.3 | 过好页线，墨更重（seed 不同） |

对照 SKILL.md 铁律 5 的目标带：**纸白 36–51% · 中间调 39–53% · 纯黑 8–12% · 亮度 197–204**。
逐项算偏差（出界多少）：

| 版本 | 出界的项 | 最大偏差 |
|---|---|---:|
| A 无 LoRA | paper / mid / mean | 6.0（亮度） |
| B Alpha 0.8 | paper / mid / mean | 16.6（纸白） |
| C Anime 1.3 | paper / mid | **0.008**（纸白 −0.008、中间调 +0.002） |
| D CLI 正式渲染 | dark / mean | 5.7（亮度） |

- **基线的问题不是太黑，是太灰**：`mid=0.550` 超上限 0.02，整页像加了柔光滤镜，
  没有印刷网点那种「黑白分明」。
- **Alpha 的问题是太白**：`paper=0.693` 超上限 0.18，它本来就是给「抠图 / 透明背景」训练的，
  留白优先，不适合直接当成品页。
- **Anime-seinen s=1.3 是四者里唯一「贴线」的**：两项出界但只差 0.008 / 0.002（约等于量测噪声），
  另两项在带内。**这是最接近目标带的版本，不是「四项全中」**——别把它当达标证明。


对比图：`style-lora-comparison.jpg`（A/B/C/D 四联，同页同 prompt）。

## 3. 接进工作流（CLI 链路）

`manga.mjs` 只认 ComfyUI 的 API 格式工作流，所以**在节点图里插一个 `LoraLoaderModelOnly`**，
位置在模型加载之后、采样器之前：

```jsonc
// config/workflows/default-lora.json
"20": {
  "inputs": {
    "lora_name": "moss_anime_seinen.safetensors",  // models/loras 下的文件名
    "strength_model": 1.3,                          // 见下节怎么挑
    "model": ["1", 0]                               // 1 = MOSSImageHFLoader
  },
  "class_type": "LoraLoaderModelOnly",
  "_meta": { "title": "Style LoRA (anime seinen)" }
}
```

然后把原来指向 loader 的那个采样节点改指向 20：

```jsonc
"15": { "inputs": { "model": ["20", 0], /* 其余不动 */ }, "class_type": "ModelSamplingSD3" }
```

存盘并设为当前工作流：

```bash
node manga.mjs workflow save config/workflows/default-lora.json --name default-lora.json
node manga.mjs doctor      # 应显示「工作流：default-lora.json ✓ 8 个参数」
node manga.mjs render --page 1
```

**只改 `model` 这一路**。`clip` 那一路保持指向 loader——MOSS 的文本编码器和 LoRA 训练时的
CLIP 是同一个，套 `LoraLoaderModelOnly`（不带 clip）比 `LoraLoader` 稳。

> `config/workflows/` 在 `.gitignore` 里，所以这份 JSON 不会进仓库，每人自己建。
> 想换风格就改 `lora_name` / `strength_model`，其余不用动。

## 4. 强度怎么挑

| strength | 表现 | 什么时候用 |
|---:|---|---|
| 0.6–0.8 | 只上一点墨感，构图最听话 | 想让模型严格照 `desc` 画、只借质感 |
| **1.0–1.3** | 画风明显、构图还认提示词 | **默认起点**，实测 1.3 最贴目标带 |
| 1.5+ | 画风压过提示词，人物和机位开始漂 | 只在「就是要那个味道」时试 |

挑法：**固定 seed、固定 page.json，只改强度跑 3 张**，`measure_page.py` 三张一起量，
选落在目标带里的那档。别凭眼睛选——眼睛分不清「墨重」和「暗部超线」。

## 5. 三条坑

1. **LoRA 会让模型重画构图。** 同一份 `p01.json`，A 版是「3 格、主格偏左」，C 版主格跑到 0.611。
   这不是 bug：模型对整页的理解变了。**出图后一定要 `read_image` 复核版式**，
   再看 `compile --json` 的 `summary` 确认格线是不是 `multi_panel`。
2. **Alpha 那类「透明背景」LoRA 别当成品用。** 它的强项是抠出人物做素材，
   直接出整页会得到大片死白（`paper` 0.69–0.71），和本子那种「纸白 + 网点」不是一回事。
3. **LoRA 治不了「一坨深色」。** 如果 `dark` 超线，先回去改 `scene` 的压暗词和头发写法
   （铁律 5、`PAGE-METRICS.md` §4.1），换 LoRA 只会换个方式黑。

## 6. 复算

```bash
# 四张对比图一起量
python references/measure_page.py 图A.png 图B.png 图C.png 图D.png
```

对比图里的四张原图没有进仓库（体积），但 `p01.json` 在示范项目里，
按上面第 3 节的节点接法可以原样复现。
