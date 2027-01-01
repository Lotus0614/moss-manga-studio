# 存档格式（存储层参考）

给修改存储逻辑、手动修复存档、排查版本/图片资产或接入第三方工具时读。
**只画漫画的 Agent 不需要读这份文件**：写 `page.json` 看 `FORMAT.md`，改代码看 `DEV.md`。

配置树与存档树分离：工作流和全局参数在配置根，项目与图片在存档根。

## 1. 目录与路径解析

- **配置根**：默认 `<仓库>/config`，由 `--config` 或环境变量 `MOSS_CONFIG` 覆盖。包含 `config.json`、`workflows/` 和随仓库固定的 `manga.mjs`。
- **存档根**：按 `--dir` / `--archive` > `MOSS_ARCHIVE` 环境变量 > `config.json` 的 `archive` > 默认 `<仓库>/data` 顺序解析。

```text
<存档根>/
├── server.json                     # 预览服务运行信息 { url, port, pid }（server.mjs 启动时写入）
├── server.pid                      # manga serve 的进程号
├── previews/                       # page boxes / render --box-preview 生成的框位对照图（引擎不扫描、不参与清理）
└── projects/<slug>/
    ├── project.json                # 项目设置 + 角色表 + 页序
    ├── pages/pNN.json              # 一页一个文件（创作格式见 FORMAT.md）
    ├── versions.json               # 版本索引 + 当前采用版本
    ├── versions/<id>.json          # 单版提示词与版面 items 快照
    ├── story.md                    # 可选：Agent 维护的剧情档案（纯 Markdown，引擎不读写，规则见 TECHNIQUES.md）
    └── images/<sha256>.<ext>       # 生成图、参考图、涂鸦图，按内容哈希命名
```

所有 JSON 读写都会去 BOM（`stripBom`），写入走「临时文件 + 原子 rename」。图片按内容 sha256 命名，同内容不重复落盘。

## 2. `project.json`

```jsonc
{
  "id": "proj-example",
  "slug": "proj-example",
  "name": "推しが、家にいる",
  "size": "page",
  "canvas": [896, 1152],
  "defaults": { "style": "mono", "vertical": true },
  "useRefs": true,
  "discarded": true,
  "params": { "lora_data": "<lora:...:0.4>" },
  "characters": [],
  "pages": ["p01", "p02"],
  "createdAt": "2026-10-24T20:18:24.646Z"
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` / `slug` | string | 目录名与项目标识，`slug` 由名称转 ASCII，重名追加 `-2` 等后缀 |
| `name` | string | 显示名，可中文 |
| `size` | string | 画布档位：`page` / `page-hd` / `square` / `wide`（`project new --canvas` 只改 `canvas`，`size` 默认仍为 `page`） |
| `canvas` | `[number, number]` | 新建页面继承的像素尺寸，宽高为 16 的倍数 |
| `defaults` | `{ style, vertical }` | 新建页面的默认画风与竖排开关；`project set --style` 改的是这里的 `style` |
| `useRefs` | boolean | 人物参考开关；`useRefs !== false` 时允许按页面 `cast` 注入参考图（旧项目缺字段视为启用） |
| `discarded` | boolean? | 是否为废案；只有 `true` 时保存，取消标记时删除该字段。网页项目列表默认隐藏废案 |
| `params` | object? | 项目级工作流参数覆盖，优先于全局 `config.params`；由 `project set --params` 维护 |
| `characters` | array | 角色表（结构见下） |
| `pages` | string[] | 页序，存页面 `id`（如 `"p01"`），`page list` 顺序以此为准 |

### 2.1 `characters[]` 与参考图元数据

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 小写 ASCII（清洗为 `[a-z0-9_-]`），页面 `cast[].ref` 与 `character` 框的 `ref` 引用它 |
| `name` | string | 进提示词的英文名，约定 `CHARACTER ONE - MIO`；带变种时合并显示为 `${name} (${variant.name \|\| variant.id})` |
| `look` | string | 基础外貌原文（用英文描述，不写汉字） |
| `note` | string? | 中文备注，只给人看 |
| `refPrompt` | string? | 参考图生成的自定义提示词，与 `look` 分开；非空时整段替换默认四视图模板（不拼 `look`、不自动追加 `completely nude`），不进页面提示词 |
| `ref` | object? | 基础参考图元数据 `{ file, source?, seed?, workflow?, weight?, note?, createdAt? }` |
| `variants` | array? | `[{ id, name, look, note?, refPrompt?, ref? }]`；同一角色内 `id` 去重，缺 `look` 的条目会被清洗掉，数组顺序即默认顺序（第一个为默认变种）；变种的 `refPrompt` 只作用于该变种的参考图生成 |

`ref` 对象各字段：

- `file`：只存 `images/` 下的裸文件名（`normalizeRef` 会剥掉路径与非法字符），不存路径或 URL；
- `source`：`"generated"`（CLI 生成）或 `"uploaded"`（上传图片）；
- `seed` / `workflow` / `createdAt`：生成时的种子、工作流文件名与时间；
- `weight`：参考图默认权重（0–2），页面 `cast[].weight` 可覆盖。

### 2.2 参考图生成与选图规则

- **自定义参考图提示词**：`character.refPrompt`（基础图）或 `variant.refPrompt`（该变种图）非空时，生成参考图直接使用这段文本作为提示词，**整段覆盖**默认模板：不拼接 `look`、不自动追加 `completely nude`、也不做黑白颜色词替换；尺寸、工作流选择、变种参考基础图的 SnapRef 逻辑保持不变。留空 / 未设置则走下面的默认模板规则；基础与变种的 `refPrompt` 互不继承。
- **基础参考图**：`1248×832` 四视图 Layout，提示词 = 基础 `look` + 代码追加的 `completely nude`，走普通工作流。
- **变种参考图**：提示词 = 基础 `look` + 变种 `look`（不拼 `completely nude`）；已有基础图时走 SnapRef 工作流并以基础图为参考，没有基础图时按普通文生图生成。
- `style` 为 `mono` 或 `sketch` 时，默认模板会自动把颜色词替换为明度词（`monoColorWords`）；自定义 `refPrompt` 原样使用。
- **渲染选图**（`core/references.mjs` 的 `planPageReferences`，只看 `page.cast`，不读 `character` 框）：
  1. `cast` 条目指定的变种有 `ref` → 用该变种参考图；
  2. 变种没有 `ref` → 回退角色基础 `ref`；
  3. 角色基础也没有 `ref` → 该角色只靠 `look` 文本出图；
  4. 同一角色同页配了多个变种 → 按 `ref|variant` 各自解析参考图，解析到**不同图片文件**时各占一个参考图槽位（携带该 `cast` 条目自己的 `weight`）；回退到同一张图片文件时只放一个槽位（summary 角色表始终按 `ref|variant` 各占一行）；
  5. 最终参考图数量 `refs.length > 1` → `multi_character=true`、`multiCharacter=true`；参考图最多 8 张，产出 `reference_1..8`、`weight_1..8`、`enable_snapref`、`mix_roles` 等自动占位符值。
- 整页无可用参考图、或 `project.useRefs === false`、或 `render --no-ref` → 走普通 `workflow.name`；有参考图时优先用 `snapref.name`（未单独配置时要求普通工作流自带 SnapRef 占位符）。

### 2.3 角色级联与资产清理

角色表通过 CLI 或网页修改时会执行归一化、级联清理和无引用资产清理；直接手改 `project.json` 不会触发级联。

- 删除角色：各页 `cast` 移除该角色条目；各页 `character` 框清掉 `ref` 与 `variant`（保留 `bbox`、`desc` 等版面）。
- 删除变种：`cast` 指向该变种的条目退回基础角色（同角色同页按 `ref|variant` 去重）；`character` 框清掉 `variant`。
- `pruneUnusedAssets()` 只清理没有任何引用的 `images/` 文件和找不到所属版本的 `versions/<id>.json` 快照。图片引用来源包括：角色基础/变种 `ref.file`、所有版本的 `file` / `image` / `overlay` 文件名。因此代码里清理资产一律走引用判定，不直接删共享图片。

## 3. `page.json` 的归一化与持久化细节

页面创作字段见 `FORMAT.md`；这里记录 `normalizePage()` / `normalizeItem()` 的存储行为：

- `normalizePage()` 构造固定字段集合：`id`、`index`、`title`、`version`、`size`、`style`、`vertical`、`scene`、`note`、`summaryMeta`、`summaryCaption`、`cast`、`items`（可选 `fidelity`、`renderScale`；`renderScale` 为 `0.5–4` 且不等于 `1` 时写入，出图时按比例放大喂给模型的坐标与宽高，不改排版 `size`/`bbox`）。**未列出的额外顶层字段（如手写 `reading`）在保存时会丢失**。
- 旧版数据迁移：v1 的 `panels` + `bubbles` 数组合并进 `items`；`version < 2` 时 `caption` 搬到 `desc`；`bubbles` 的 `type` 映射为 `kind`。
- `size` 也接受 `{ width, height }` 对象形式读入，归一化后统一存 `[w, h]`；非法或非 16 倍数的 `size` 回退默认 `[896, 1152]`。
- `item` 公共字段的落盘条件：`note` / `caption` 非空字符串才写入，`tags` / `palette` 非空数组才写入（空值保存时省略）。
- `panel` 的 `shape` / `frame` / `camera`：缺省（`undefined`）回退 `rect` / `border` / `medium`，显式写 `""` 保留 `""` 表示不拼该段措辞。
- `character` 框按注册字段表保留字段（空字符串不保留），`castAt` 缺省时不落盘、编译按页面级处理。
- `bubble` 额外保留内部字段 `size`（字号初值，默认 `22`，不进提示词）；`kind` 为 `""` 时保留 `""`。
- `page new` 未加 `--blank` 时由 `archive.mjs` 预置一个整页框；加 `--blank` 则 `items: []`。

## 4. 页面删除与版本存储

### 4.1 删除页面

`removePage()`（`page delete` 或网页删除页）：

- 删除该页的所有版本记录与 `versions/<id>.json` 快照；
- 其余页面保持原 `id` 与文件名 `pNN.json` 不变，`index` 重排为 `1..N`，并同步更新 `project.pages` 和 `versions.json` 中各版本的 `pageIndex`；
- 清理该页所有版本引用的、且不再被其它版本或角色参考图引用的图片。

### 4.2 `versions.json` 与 `versions/<id>.json`

```jsonc
{
  "currentByPage": { "p01": "v003" },
  "nextId": 5,
  "items": [
    {
      "id": "v003", "at": "2026-12-27T10:00:00.000Z",
      "page": "p01", "pageIndex": 1,
      "image": "/media/<slug>/<sha>.png", "file": "<sha>.png", "hash": "<sha>",
      "kind": "render", "seed": 909507867, "width": 896, "height": 1152,
      "params": { "steps": 11 }, "workflow": "default.json", "ms": 18183,
      "comfyPromptId": "…", "hasLayout": true,
      "snapref": {
        "enabled": true, "workflow": "snapref.json", "mode": "Character",
        "multiCharacter": false, "fidelity": 0.85, "strength": 1,
        "refs": [{ "slot": 1, "charId": "mio", "variant": "home", "from": "variant", "file": "<sha>.png", "weight": 1 }]
      }
    },
    {
      "id": "v004", "kind": "edit", "base": "v003", "page": "p01", "pageIndex": 1,
      "image": "/media/<slug>/<sha2>.png", "hasLayout": true,
      "editPrompt": "把左上角气泡的尾巴删掉", "prompt": "包装后的整句…",
      "overlay": "<sha-overlay>.png", "marks": [{ "tool": "rect", "color": "red", "hex": "#e11d48", "bbox": [640, 60, 800, 320], "refId": "bb_one" }],
      "workflow": "edit.json", "ms": 32400
    }
  ]
}
```

- `nextId`：版本号单调递增，删除版本后不复用；`id` 形如 `v001`。
- `currentByPage`：记录每页当前采用的版本 `id`；切当前版本影响预览图与修图基准版，不修改图片文件。
- `hasLayout: true`：`versions/<id>.json` 中存有当次 `items` 快照，可以执行 `version apply`。
- 版本 `kind` 取值：`render`（文生图渲染）、`edit`（修图版，带 `base` 与 `editPrompt`；网页「直接应用涂鸦」不调模型，额外标 `manual: true`）、`upload`（画布上方手动上传的图片版本，网页与服务端双重校验像素尺寸须与 `page.size` 完全相等）。三者落盘时都会把新 id 写入 `currentByPage` 立即设为当前采用图。
  - `versions/<id>.json` 结构：`{ id, page, promptJson?, editPrompt?, prompt?, items, snapref?, createdAt? }`（渲染存 `promptJson` + `items`；修图存 `editPrompt`、包装后 `prompt` + `items`）。
  - `version apply` 只把快照 `items` 写回当前页面，并把 `currentByPage` 切到该版；`style`、`size`、`scene`、`cast`、`fidelity` 等保持页面当前值。没有快照的旧版本报错。
- `version delete`：删除版本记录和对应 `versions/<id>.json`；删除的是当前采用版时自动回退到该页最新剩余版本（没有剩余版本则该页无采用图）；清理不再被引用的图片。

## 5. 编译产物（MOSS Layout JSON）与坐标换算

`compilePage(page, project)` 生成发给 ComfyUI 的 `prompt` 字符串，内容固定为四个顶层字段：

```jsonc
{
  "summary": {
    "meta": ["comic", "multi_panel"],
    "canvas": "multi_panel",
    "caption": "<画风短语>\n\nThe page is divided into N panels.\n\n<scene>\n\n<|character_list|>…"
  },
  "items": [
    { "label": "object | character | text", "caption": "…", "bbox": [0, -440, 432, 0], "text": "…", "tags": [], "palette": [] }
  ],
  "bbox_coord_space": "abs_centralized",
  "bbox_format": "yxyx"
}
```

- `summary.meta`：页面 `summaryMeta` 非空时优先，否则用当前画风 `STYLES[].meta`。
- `summary.canvas`：`panels`（`role: 'panel'` 的类型）数 > 1 或编译后 `label === 'text'` 的项 > 1 时为 `multi_panel`，否则 `single`。
- `summary.caption`：`summaryCaption` 非空时整段覆盖（连角色表也不追加）；否则按「画风 phrase → 格数句 → `page.scene` → 角色表块」以 `\n\n` 连接。`page.note` 不进这里。
- 角色表来源：`page.cast` 条目 + 所有 `castAt !== 'item'` 的 `character` 框，按 `ref|variant` 合并去重后查角色表，输出 `- ${name}: ${基础look}, ${变种look}` 行。
- `items[]`：按 `page.items` 顺序遍历，未知 `type` 或 `compile()` 返回空值的项跳过；`item.label` 可覆盖默认 label，`item.caption` 非空可整段覆盖 caption；`text` 来自编译结果，`tags` / `palette` 非空时透传。
- 校验层 `ALLOWED_SUMMARY` 允许 `meta/canvas/caption/palette`，但当前 `buildSummary` 只返回前三个键。

坐标换算（`core/manga-doc.mjs` 的 `toMoss`）：

- 页面文件存左上原点绝对像素 `[x1, y1, x2, y2]`；产物存中心原点偏移的 `yxyx`。
- 设画布中心 `(dx, dy) = (W/2, H/2)`，产物 bbox = `[floor(min(y1,y2)) - dy, floor(min(x1,x2)) - dx, ceil(max(y1,y2)) - dy, ceil(max(x1,x2)) - dx]`。
- 反变换 `fromMoss` 为 `[top + dy, left + dx, bottom + dy, right + dx]`。换算只由编译器执行。
