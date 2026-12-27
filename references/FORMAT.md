# 存档格式

**这份文档只讲「文件长什么样」**：目录、每个文件的字段、字段能填哪些值、坐标与尺寸规则。
「怎么写才画得对」不在这里——那是 `TECHNIQUES.md` 的事，成人向见 `R18-MANGA.md`。

配置和存档是两棵树：配置（含工作流）在配置根，存档只放项目数据。

```
config  默认 config/（MOSS_CONFIG 可覆盖）
├── config.json                 # ComfyUI 地址、当前工作流、出图参数
├── manga.mjs                   # 漫画方言：词表、字段、类型、句式
└── workflows/                  # ComfyUI 工作流（全局，跟存档无关）

data    默认 config/archive（config.archive 或 --dir 可改）
└── projects/<slug>/
    ├── project.json            # 项目 + 人物设定 + 页序
    ├── pages/p01.json          # 一页一个文件
    ├── versions.json           # 渲染 / 修图历史
    ├── versions/<id>.json      # 该版提示词 + 当时的版面 items 快照
    └── images/<sha256>.png
```

MOSS 原生格式的完整字段白名单、`canvas` / `tags` / `palette` 用法见 `references/MOSSS_LAYOUT.md`。

---

## 1. project.json

```jsonc
{
    "id": "proj-example",
    "slug": "proj-example",       // 目录名，ASCII
    "name": "推しが、家にいる",     // 只作显示
    "size": "page",               // 画布档位：page | page-hd | square | wide
    "canvas": [896, 1152],        // 实际像素，16 的倍数；新页继承它
    "defaults": { "style": "mono", "vertical": true },
    "useRefs": true,              // 人物参考开关：页面有可用参考图时走 SnapRef 工作流
    "params": { "lora_data": "<lora:...:0.4>" },  // 可选：项目级工作流参数覆盖（由 project set --params 写入，例如 lora_data）
    "characters": [               // 角色表：一个角色 = 基础外貌 + 任意多个变种 + 参考人设图
        {
            "id": "mio",
            "name": "CHARACTER ONE - MIO",
            "note": "母亲",        // 中文备注，只给人看
            "look": "40 years old, 1girl, long straight black brown hair, pale skin",
            "ref": {               // 可选：基础参考人设图（半身 + 三视图，代码自动拼 completely nude）
                "file": "<sha256>.png", "source": "generated",
                "seed": 20261224, "workflow": "default.json", "createdAt": "…"
            },
            "variants": [
                {
                    "id": "home", "name": "HOME", "note": "在家",
                    "look": "a beige cardigan over a white blouse, a long skirt",
                    "ref": { "file": "<sha>.png", "source": "generated" }  // 可选变种参考图
                }
            ]
        }
    ],
    "pages": ["p01", "p02"],      // 页序，决定 page list 的顺序
    "createdAt": "2026-10-24T20:18:24.646Z",
}
```

### characters[]（角色表）

**一个角色只建一次**：`look` 写永远不变的东西，会变的（服装、裸体、道具）写进 `variants`。

| 字段 | 值 |
| --- | --- |
| `id` | ASCII，页面里用 `ref` 引用它。网页里新建时自动生成，不用手填 |
| `name` | **必须写成 `CHARACTER ONE - MIO`**：`角色 N - 名字`，编译器靠这个格式把它拼进 summary 的角色表 |
| `look` | 基础外貌（脸、五官、发型、肤色、体型基准）；已知动漫/游戏角色 tag 也直接写在这里。**不要写汉字名**——汉字会被模型当成要渲染的字画到画面上 |
| `note` | 中文备注，**只给人看**，不进提示词。写「主角 / 她妈妈 / 15 岁回忆里的样子」这种一眼能认的话 |
| `ref` | 可选。基础参考人设图元数据：`{ file, source: "generated"\|"uploaded", seed?, workflow?, createdAt?, note? }`。基础图由代码自动拼 `completely nude`。图片本体存在项目 `images/` |
| `variants` | 变种数组，可省略。`[{ id, name, look, note, ref? }]`：`look` 是**差分**，会拼在基础 `look` 后面；`name` 是进提示词的英文短标（`NUDE 15`），角色表里显示成 `CHARACTER TWO - HIKARI (NUDE 15)`；`ref` 是该变种的参考人设图（生成时自动参考角色基础图） |

**参考图提示词**直接由 `look` 原文拼成：基础图 = 基础 `look` + 代码自动拼的 `completely nude`；变种图 = 基础 `look` + 变种 `look`（不拼 `completely nude`）。

- `look` **只写人物永久外貌**（脸、五官、发型、肤色、体型基准），不要写衣服、裸体、内衣——这些会跟着基础 `look` 进到每一张图里
- 基础参考图由代码自动拼一个 `completely nude`，避免参考图里的衣服把后续换装锁死
- 变种图只拼基础 `look` + 变种 `look`，所以变种 `look` 写衣服 / 裸体等差分

**参考图在渲染时怎么选**（`project.useRefs` 不为 `false` 且页面有可用参考图时自动启用 SnapRef 工作流）：
- 页面 `cast` 里配了角色 + 变种、变种有 `ref` → 用变种的图
- 否则角色有基础 `ref` → 回退基础图
- 都没有 → 该角色不注入参考图，只靠 `look` 文本
- 同一角色同页出现多个变种 → 参考图取第一次出现的变种，并给一条 warning
- 多个不同角色分别带参考图 → 自动 `multi_character=true`，每个角色占一张参考卡（最多 8 张）
- 整页没有可用参考图 → 仍用普通工作流，不上传参考图

```jsonc
{
    "id": "hikari",
    "name": "CHARACTER TWO - HIKARI",
    "note": "光莉，主角",
    "look": "1girl, long straight dark chestnut hair down to her waist, blunt bangs …, pale skin",
    "variants": [
        { "id": "15_nude", "name": "NUDE 15", "note": "15 岁、裸体", "look": "15 years old, slim, medium breasts, completely naked" },
        { "id": "15_sailor", "name": "SAILOR 15", "note": "15 岁、校服", "look": "15 years old, slim, medium breasts, a white sailor uniform" }
    ]
}
```

- 变种 `id` 规则同角色 `id`；同一角色内不许重复；**没有 `look` 的变种会被丢掉**
- 变种顺序 = 界面里的顺序，**第一个是默认值**（勾选本页角色、`page cast add` 不写 `--variant` 时用它）
- 删除角色：页面 `cast` 去掉该角色的条目，各页 `character` 框清掉 `ref` 与 `variant`（框的 `bbox` / `desc` 等版面保留）；删除变种：页面 `cast` 里指向它的条目退回基础角色（同角色同页去重），各页 `character` 框清掉 `variant`。没有其它引用的参考图随之清理

改角色表用 CLI 或网页顶栏「角色表」，别手改 `project.json`：

```bash
node manga.mjs character add --id mio --name "CHARACTER ONE - MIO" --look "24, long silver-grey hair"
node manga.mjs character set --id mio --look "…"
node manga.mjs character variant set --id mio --variant topless --name TOPLESS --look "completely topless, a long skirt"
node manga.mjs character ref generate --id mio
node manga.mjs character ref generate --id mio --variant topless
node manga.mjs character ref set --id mio --file ./mio.png
node manga.mjs character list
```

---

## 2. page.json

页面内容元素都在 `items` 里，用 `type` 区分；本页角色单独放在 `cast` 里（独立于角色框）。

```jsonc
{
    "id": "p01",
    "index": 1,
    "title": "车厢",
    "version": 2,          // 存档格式版本，v2 起「画面描述」叫 desc
    "size": [896, 1152],   // 本页画布，16 的倍数
    "style": "mono",       // mono | color | sketch | real | 3d
    "vertical": true,      // 全局竖排；单条 bubble 可用自己的 vertical 覆盖
    "scene": "",           // 整页场景与版式，写法见 TECHNIQUES「页面提示词的结构」
    "note": "",            // 整页备注，只给人看，不进 summary（和 item 的 note 一个意思）
    "summaryMeta": [],     // summary.meta，留空 = 用画风自带的
    "summaryCaption": "",  // ⚠️ 整段覆盖，填了格数/文字锁/角色表全部失效。留空
    "fidelity": 0.9,       // 可选：本页 SnapRef 参考保真度（0–1），不填跟随项目 / 全局 / 工作流默认
    "cast": [              // 本页角色（页面级独立配置，不受 character 框绑定）
        { "ref": "mio", "variant": "home", "weight": 1.2 } // weight 可选：0–2，本页覆盖该参考图权重
    ],
    "items": [],
}
```

页面文件名固定 `pNN.json`。删除一页后其余页面保持原 `id` 与文件名，`index` 按剩余页序重排为 `1..N`，`project.pages` 与 `versions.json` 里的 `pageIndex` 同步更新；被删页面的所有版本、版本快照和不再被引用的图片一并清理。

### 2.1 页面字段

| 字段 | 类型 | 值 / 说明 |
| --- | --- | --- |
| `style` | enum | `mono` 黑白网点、`color` 彩色、`sketch` 线稿、`real` 真实、`3d` 3D。整页总基调，写在 summary 开头 |
| `vertical` | bool | 全局文字竖排，默认 `true` |
| `scene` | longtext | 整页场景 + 版式。**这是剧情和构图唯一的入口**，格式见 TECHNIQUES |
| `note` | longtext | 整页备注，**只给人看，不进提示词**（和 item 的 note 一样） |
| `fidelity` | number? | 页面级 SnapRef 参考保真度（0–1），只在本页有参考图时生效。不填 = 跟随项目 / 全局 / 工作流默认。网页右栏「本页角色」底部滑块 |
| `cast` | array | 本页角色：`[{ ref, variant?, weight? }]`。独立于角色框，决定 summary 的 `CHARACTERS IN THIS PAGE` 角色表和参考图注入；`weight`（0–2）覆盖该参考图标权重，不填跟随参考图自身 `weight` / 1。网页右栏「本页角色」里勾选角色、选变种、调权重 |
| `summaryMeta` | tags | `summary.meta`，留空 = 用画风自带的 `meta` |
| `summaryCaption` | longtext | **整段覆盖**。填了它，`scene`、格数、文字锁、角色表全都不进提示词。**保持空** |

### 2.2 items 一览

| `type` | 是什么 | 专有字段 |
| --- | --- | --- |
| `panel` | 一个分格 | `bbox` `desc` `shape` `frame` `camera` |
| `character` | 一个指定位置的人物 | `bbox` `ref` `variant` `desc` `castAt` |
| `bubble` | 一条文字 | `bbox` `text` `kind` `desc` `vertical` |
| `native` | 原生 Moss item，绕过语义层 | `bbox` `label` `text` `caption` |

四条共用的字段：

| 字段 | 作用 |
| --- | --- |
| `note` | 备注，**写中文**，只给人看，**不进提示词**（画布上优先显示它） |
| `caption` | **整段覆盖**：留空就按类型自动拼，填了就只用这段，其余字段不再进提示词 |
| `tags` | 透传进 Moss JSON，也当分类用 |
| `palette` | 透传进 Moss JSON，`#RRGGBB` 数组 |

`id` 稳定：改内容保留原 `id`，补丁才能按 id 覆盖对应项。

### 2.3 一个最小的页面

```jsonc
{
    "type": "panel", "id": "pn_a", "bbox": [8, 8, 760, 424],
    "shape": "rect", "frame": "border", "camera": "wide",
    "desc": "PANEL ONE, top band across the full width — a crowded platform, grey silhouettes",
    "note": "第一格：交代站台和人群",
}
```

---

## 3. panel

| 字段 | 值 |
| --- | --- |
| `bbox` | `[x1,y1,x2,y2]`，左上原点、绝对像素、整数 |
| `shape` | `rect` 矩形 / `slant` 斜切（方向由模型发挥）/ `bleed` 出血（方向由模型发挥）/ `circle` 圆形。不写默认 `rect`；写 `""` 表示清空，不拼形状 |
| `frame` | `border` 描边（默认）/ `none` 无边。**出血形状自动丢掉边框**，写了也没用；写 `""` 表示清空，不拼边框 |
| `camera` | `eye` 平视 / `high` 俯视 / `low` 仰视 / `wide` 全景 / `medium` 中景（默认）/ `close` 特写 / `xclose` 大特写 / `ots` 过肩 / `dutch` 荷兰角。写 `""` 表示清空，不拼机位 |
| `desc` | 必填。这一格**看得见什么**，开头自己写 `PANEL 编号` |

编译产物 = 形状 + 边框 + 机位 + `desc` + 收尾约束，用逗号连起来。`shape`/`frame`/`camera`
只是替你拼那句英文，具体措辞在 `config/manga.mjs`。

**`desc` 的推荐写法**：

```
PANEL ONE, the tall panel across the FULL WIDTH at the TOP — a dark study at night…
PANEL TWO, the RIGHT panel of the middle row, to the RIGHT of PANEL THREE — close up of her face…
```

- 编号写英文单词，**一页之内连续、不重复**
- 编号后面接方位与横竖，最后才写画面
- 编号怎么排、方位怎么描述、破框怎么写、两人同框怎么拆 → `TECHNIQUES.md`「编号与方位」
- 特写格、双人框、并排格的对齐 → `TECHNIQUES.md`「多格页面的硬规则」和「排查」

出血格（`bleed`）可以超出画布；其它形状超出只会被裁，并在出图前校验时报警告。

---

## 4. character

| 字段 | 值 |
| --- | --- |
| `bbox` | 同上 |
| `ref` | 必填，项目 `characters[].id` |
| `variant` | 选填，该项目角色的 `variants[].id`。选完角色再选变种，summary 里的外貌 = 基础 + 这个差分 |
| `desc` | 必填，这一格的完整画面：`编号 + 名字 + 位置 + 姿势` |
| `castAt` | 角色提示词位置：`summary`（默认，页面级：外貌进整页 summary 角色表，多个按 `ref\|variant` 去重）/ `item`（当前：外貌拼进这一格的 caption）。**和 `page.cast`（本页角色）互相独立：本页角色也单独往 summary 加外貌，两者只做去重** |

编译产物**就是 `desc` 原文**（补一个句号），再加收尾的画风约束。
没有编号补全、没有位置推断、没有外貌注入——**除非**「角色提示词位置」选了「当前」（`item`）：那时外貌会拼在 `desc` 后面。

```jsonc
{ "type": "character", "id": "c1", "ref": "hikari", "variant": "15_nude", "bbox": [560, 900, 740, 1200],
  "desc": "CHARACTER TWO - HIKARI (NUDE 15), inside PANEL ONE only, filling the CENTRE of PANEL ONE, kneeling" }

// 一次性特例：外貌拼进这一格（不影响本页角色表）
{ "type": "character", "id": "c2", "ref": "mio", "variant": "home", "castAt": "item", "bbox": [80, 200, 420, 700],
  "desc": "CHARACTER THREE - MIO (HOME), inside PANEL ONE only, kneeling, badly bruised on one cheek" }
// → caption = "CHARACTER THREE - MIO (HOME), inside PANEL ONE only, kneeling, badly bruised on one cheek.
//              40 years old, 1girl, mature female, …, a beige cardigan over a white blouse, a long skirt."
```

- **外貌不写在格子里**：summary 末尾的 `CHARACTERS IN THIS PAGE` 来自两个独立来源——页面 `cast`（右栏「本页角色」）和 `castAt` 为页面级的 character 框；合并后按 `ref|variant` 去重，每个占一行
- 同一个角色一页出现两次 → 放两个 character 项，各自写 `inside PANEL ONE only`；配了不同变种时，角色表占两行、名字带变种标
- 名字用罗马音；台词里叫名字用中文
- 换装 / 裸体 / 长大或变小 → **建变种**，别新建角色
- **一次性外貌**（只有这一个镜头特殊：受伤、湿发、临时造型）→ 把「角色提示词位置」选成「当前」，外貌会拼进这一格，`desc` 里只写姿势和这份特例（「badly bruised on one cheek」）。跟项目角色表完全无关的临时人物（路人、回忆里的人），拉 `native` + `label: "character"` 的框更省事

---

## 5. bubble

| 字段 | 值 |
| --- | --- |
| `bbox` | 同上。气泡通常做成**窄而高**，尺寸与位置见 `TECHNIQUES.md`「文字与气泡」 |
| `kind` | 见下表，默认 `speech`；写 `""` 表示清空，不拼气泡形态 |
| `text` | 要渲染的字，原样。换行用 `\n` |
| `desc` | **位置 + 说话人**，自己写 |
| `vertical` | 不写就跟随页面 `vertical`；写 `true`/`false` 单独覆盖（不在表单里，手写页面才用） |

### kind 可用值

| 值 | 界面名 | 拼进去的措辞 | 什么时候用 |
| --- | --- | --- | --- |
| `speech` | 对话 | white oval speech bubble, thin black outline, single pointed tail | 默认，普通台词 |
| `speech-notail` | 对话·无指向 | white oval speech bubble, thin black outline, no tail, no point | **说话人不在画面里**（POV、画外音） |
| `shout` | 喊叫 | jagged explosion speech bubble, sharp triangular spikes, loud shout bubble, single tail, white fill, black outline | 2–6 字的短促喊叫 |
| `burst` | 毛刺爆裂 | radial spiky speech bubble, dense short black spikes around the edge, sharp emphasis, white fill, black outline | 震惊、大怒、强烈强调 |
| `tremble` | 颤抖 | wavy irregular speech bubble, shaky trembling outline, uneven edges, white fill, black outline | 哭腔、发抖 |
| `thought` | 内心 | cloud-shaped thought bubble, scalloped edges, small circle chain, no pointed tail, white fill, black outline | 内心独白（要有虚线小圆指向本人，见 TECHNIQUES） |
| `cracked` | 破碎气泡 | cracked broken speech bubble, fractured outline, broken pieces, weak voice, white fill, black outline | 虚弱、濒临崩溃、断断续续的声音 |
| `robot` | 机械多边形 | angular polygonal speech bubble, geometric edges, robot voice bubble, sharp corners, no rounded curves, white fill, black outline | 机器人、机械音、系统语音 |
| `electronic` | 电子音 | rectangular speech bubble with small spikes, electronic voice bubble, noisy electric effect, square corners, white fill, black outline | 电子设备、通讯器、广播、电波感声音 |
| `narration` | 旁白·白框 | plain white rectangular narration box, thin black border, no tail | 描述性旁白，压在复杂画面上也能读清 |
| `narration-bare` | 旁白·裸字 | narration printed directly on artwork, no box, thin white outline | 无框旁白，靠白色描边浮起来 |
| `sfx` | 拟声词 | manga sound effect, hand-lettered | 拟声词，手写感 |

**气泡没有「尾巴方向」字段**：形态只由 `kind` 决定，谁说的写进 `desc`。

### `desc` 的推荐写法

```
in the TOP LEFT of PANEL ONE, SPOKEN BY CHARACTER ONE - SHION
in the LOWER RIGHT of PANEL ONE, between PANEL ONE and PANEL THREE, SPOKEN BY CHARACTER TWO - TOUMA
in the LEFT EDGE of PANEL TWO. It is the narrator, not a character speaking.
laid over the CENTRE of PANEL ONE          ← 拟声词只写位置
```

不要重复气泡形状（`kind` 已经给了），`desc` 只回答两件事：**在哪**、**谁说的**。
尾巴指错人怎么救 → `TECHNIQUES.md`「文字」。

### 竖排的限制

- 竖排气泡和名牌里**数字写汉字**：`720日元` → `七百二十日元`。阿拉伯数字在竖排里会叠成乱码
- 人名中间**不留半角空格**：`白石 凛` 的空格会被画成圆圈 `O`，写 `白石凛`
- 屏幕、书页等画面内的横排文字照常写阿拉伯数字

---

## 6. native

语义层覆盖不到时的逃生口，直接把字段写进 Moss JSON：

| 字段 | 值 |
| --- | --- |
| `label` | `object` / `text` / `character` |
| `text` | `label: text` 时必填 |
| `caption` | 原样拼进产物 |

`native` 没有 `desc`——要写的内容直接放 `caption`。编辑器里它显示为虚线框。

---

## 7. tags / palette

两个可选字段，原样透传进 Moss JSON 的同名位置。

**tags**：只在这个元素容易被画错时写，3–6 个全小写英文短词，多词用下划线。

```jsonc
"tags": ["convenience_store", "fluorescent_light"]
```

text 项可以用它标文字性质（`ui_text`、`calligraphy`）。只标「这是什么」，不重复 `desc`。

**palette**：只在颜色是硬要求时写，`#RRGGBB` 3–5 个，按面积从大到小；文字项固定两个（文字色 + 底色）。

```jsonc
"palette": ["#1F3D2B", "#F2E8DA"]
```

普通题材省略。写了 palette 也仍要在 `desc` 里描述色彩关系。

---

## 8. 坐标

只有一套：**左上原点、绝对像素 `[x1,y1,x2,y2]`**。

- 整数，`x1 < x2`、`y1 < y2`
- 四边留 8–16px 安全边
- 中心原点 `yxyx` 的换算由编译器做，**不要手算**；换算公式见 `MOSSS_LAYOUT.md`

## 9. 尺寸

`size` 是 `[宽, 高]`，**都必须是 16 的倍数**（要保证 `W/2`、`H/2` 是整数）。

项目档位 `size`：`page` 896×1152（默认）/ `page-hd` 1152×1920 / `square` 1024×1024 / `wide` 1536×1024。
新建项目用 `--canvas` 直接给像素。画布尺寸是项目级设置，建项后整本项目固定，说明见 `TECHNIQUES.md`「尺寸」。

## 10. 校验不变量

`render` 前自动编译并校验：`error` 阻止渲染，`warn` 随结果提示；`compile` 单独输出同一份校验结果。校验覆盖这些不变量：

1. `bbox` 四个整数，`x1<x2`、`y1<y2`
2. `size` 是 16 的倍数
3. 页面 id 形如 `p01`，项目 slug 是 ASCII
4. 图片文件名是内容 sha256，同内容不重复写；清理时只删没有任何引用的图片（引用来源：`project.characters` 基础 / 变种 `ref.file` 与 `versions.json` 各版本的 `file` / `image` / `overlay`）
5. item 的 `id` 稳定，改内容不换 id
6. 类型必须在 `config/manga.mjs` 的 `TYPES` 里；`required` 字段不能空
7. 非出血形状不能越界（越界是警告，出血形状除外）

## 11. 编译产物

发给 ComfyUI 的顶层只有四个字段：

```jsonc
{ "summary": {...}, "items": [...], "bbox_coord_space": "abs_centralized", "bbox_format": "yxyx" }
```

`summary` 有 `meta` / `canvas` / `caption` 三个键；`width` / `height` 不进产物（只用于换算）。
`canvas` 由格数和文字数决定：多格或多条文字是 `multi_panel`，否则 `single`。

---

## 12. versions.json

```jsonc
{
    "currentByPage": { "p01": "v003" },
    "nextId": 5,                  // 下一个版本号，单调递增，删除版本后也不复用
    "items": [
        { "id": "v003", "page": "p01", "pageIndex": 1, "image": "/media/<slug>/<sha>.png",
          "kind": "render", "seed": 909507867, "width": 896, "height": 1152,
          "steps": 11, "cfg": 2, "sampler": "euler", "scheduler": "sgm_uniform",
          "workflow": "moss-user.json", "ms": 18183, "hasLayout": true,
          "snapref": {
              "enabled": true, "workflow": "snapref.json", "mode": "Character",
              "multiCharacter": false, "fidelity": 0.85, "strength": 1,
              "refs": [ { "slot": 1, "charId": "mio", "variant": "home", "from": "variant",
                          "file": "<sha>.png", "weight": 1 } ]
          } },

        { "id": "v004", "page": "p01", "pageIndex": 1, "image": "/media/<slug>/<sha>.png",
          "kind": "edit", "base": "v003", "hasLayout": true,
          "editPrompt": "把左上角气泡的尾巴删掉", "prompt": "包好的整句…",
          "workflow": "edit.json", "ms": 32400 },
    ],
}
```

- `kind`：`render` 渲染 / `edit` 修图
- `base`：修图出发的那一版，可能是 `render` 也可能是 `edit`（界面上会推荐从渲染版改，连续编辑容易偏移）
- `overlay` + `marks`：修图时圈过区域才有——画好标记的整页图（存在 `images/`）和标记清单（`[{tool,color}]`）
- `versions/<id>.json` 存着当次完整提示词（渲染是 `promptJson`，修图是 `editPrompt` + 包好的 `prompt`）和当时的页面 `items` 快照；走人物参考的渲染还会存 `snapref` 快照（用了哪些参考图、模式、强度）
- `hasLayout: true`：这个版本带 `items` 快照，可以「应用版本」。应用只把快照里的 `items` 写回页面并把 `currentByPage` 切到这一版，页面 / 项目设置（`style`、`size`、`scene`、`cast`、`fidelity` 等）保持当前值；没有 `hasLayout` 的旧版本不能应用
- 切 `currentByPage` 只影响预览和修图基准用哪一版，不改图片。删除版本会清理它的 `versions/<id>.json` 和不再被引用的图片；删掉当前版时回退到该页最新剩余版本，没有版本则该页无采用图
- 删除页面会删掉该页所有版本和版本快照；没有任何引用的图片才会从 `images/` 物理删除

## 13. 扩展：config/manga.mjs

方言全在一个文件里：词表、页面字段、item 类型、句子模板、`buildSummary`。
编译、校验、右栏表单、画布标签都直接 import 它。

```js
export const PAGE = [ … ];      // 页面字段
export const TYPES = [ … ];     // item 类型
export const SNIPPETS = { … };  // 句子模板
export function buildSummary({ page, items }) { … }
```

少了字段、枚举没选项、`default` 越界，`node tools/check.mjs` 会报出来。

### 13.1 词表

每张词表是数组，一项是 `{ value, label, phrase }`：

| 键 | 是什么 |
| --- | --- |
| `value` | 存进 page.json 的值 |
| `label` | 右栏下拉、画布标签上显示的字 |
| `phrase` | 拼进提示词的英文 |

```js
export const CAMERAS = [
  { value: 'eye', label: '平视', phrase: 'eye-level shot' },
  { value: 'high', label: '俯视', phrase: 'high-angle shot looking down' },
];
```

有的项多带自己专用的键，就写在那一项里：

- `STYLES`：`meta`（进 `summary.meta`）、`phrase`（summary 开头那一句，整页只写一次）
- `SHAPES`：`bleed: true`（可以超出画布，校验时不再报越界，且不拼边框）
- `BUBBLES`：只有 `value` / `label` / `phrase`，形态由 `kind` 决定

改措辞就改 `phrase`；加一个机位就在数组里加一项，下拉和提示词同时就有了。

### 13.2 字段

页面字段和 item 字段是同一种格式：

```js
{ key: 'camera', type: 'enum', label: '机位', options: CAMERAS, default: 'medium', canvas: true }
```

- `type`：`text` / `longtext` / `number` / `enum` / `bool` / `tags` / `palette`
- `enum` 的 `options` 可以是数组（引用常量或就地写），也可以是**函数** `(ctx) => 选项数组`。
  `ctx` = `{ item, page, characters }`：角色下拉（`ref`）和变种下拉（`variant`）就是靠它
  按当前项目和当前格子动态拼选项的，所以它们只是普通 `enum`，没有专用字段类型
- `hint`：字段下面那行灰字，字符串或 `(ctx) => 字符串`（返回空串就不显示）
- `tooltip`：字段标签旁问号的悬停提示，字符串或 `(ctx) => 字符串`；适合放解释性说明，不占版面
- `default`：新建 item 时的初值，枚举必须出现在 `options` 里；`bool` 不写 `default` 时按 `true` 算
- `required`：右栏表单标星
- `canvas: true`：这一项的值会出现在画布左上角的标签里
- `advanced: true`：右栏默认收进「高级选项」折叠块，只显示一行摘要；
  这一项本来就有值时会自动展开，收起时摘要上会写「已填 n」。
  `summary.meta` / `summary.caption` / `caption` / `tags` / `palette` 就是这么收起来的

### 13.3 类型

```js
{
  key: 'panel',          // 存进 page.json 的 type
  label: '面板',          // 按钮与右栏标题
  role: 'panel',         // 算作面板格数（只用来数，不参与编号）
  fields: [ … ],         // 右栏表单按这个生成；note/caption/tags/palette 从 BASE_FIELDS 继承
  compile({ item, page, resolveCharacter }) { … },   // 返回 { label, caption, text?, tags?, palette? }，bbox 由核心补
}
```

`compile` 拿到 `{ item, page, resolveCharacter }`：
`resolveCharacter(ref, variant)` 返回**已经合并好基础 + 变种**的角色（`{ name, look, … }`，找不到返回 `null`），
`character` 把外貌拼进格子时用得上它（「角色提示词位置」选「当前」），`buildSummary` 用它拼 summary 角色表（本页角色 + 页面级 character 框）。
同文件里的辅助函数只有 `textLayoutOf`（竖排/横排）和 `panelsOf`（数格数）。
**编号、定位、九宫格一概不计算**——版式由作者写在 `desc` 里。

### 13.4 句子模板

`SNIPPETS` 里是整句模板，`{xxx}` 是占位符（`{n}` 面板数、`{panels}` / `{texts}` 数量、`{order}` 阅读顺序那句）。
改句子时保留占位符。改完这些句子，所有页面的 summary 都跟着变。

### 13.5 buildSummary

`items` 已经是编译后的 Moss item，返回 `{ meta, canvas, caption }`。`caption` 的拼装顺序：

1. **前半段**：填了 `page.summaryCaption` 就整段用它；没填就用自动骨架
   （画风 → 格数 → 文字锁 → `page.scene`；`page.note` 是备注，不进这里）
2. **后半段**：`<|character_list|>` 角色表，从页面 `cast`（本页角色，独立于角色框）按 **`ref` + `variant`** 去重自动生成
   （同一个人同页用了两个变种就占两行，名字各带各的变种标）。
   手写 `summaryCaption` 时**整段覆盖，连角色表也不追加**

### 13.6 画布标签

画布左上角那行字由字段声明上的 `canvas: true` 决定，不写死在画布代码里：

```
面板3 · 中景 / 矩形
气泡 · 对话
```

规则：类型名开头（`panel` 带序号），只列 `canvas: true` 的字段，空值跳过，枚举取 `label`，
用 `·` 连类型和值、`/` 连多个值。
