# 页面格式（page.json）

画漫画只需懂这份 `page.json` 格式；角色表、参考图、历史版本一律用 CLI 维护（见 `CLI.md`）。
写法与版式查 `TECHNIQUES.md`，命令参数查 `CLI.md`。

## 1. 坐标、画布与公共规则

- 页面路径：默认 `data/projects/<slug>/pages/pNN.json`（存档根可被配置或 `--dir` 覆盖）。直接改文件后跑 `render` 即读最新内容。
- `size: [宽, 高]`：宽高均为 **16 的倍数**；画布项目级固定（默认 `896×1152`），同项目所有页共用，改页不动 `size`。
- `bbox: [x1, y1, x2, y2]`：左上原点、绝对像素、**四个整数**，`x1 < x2`、`y1 < y2`。四边建议留 8–16px 安全边；`bleed` 可超出画布，其余 `panel` 越界会被裁切并报警告。中心原点换算由编译器完成，不手算。
- `note`：每个 item 写一句**中文备注**，只给人看、画布优先显示，不进提示词。
- `id`：同页唯一且稳定，改内容保留原 `id`（`page set` 按它合并）。
- `caption` / `summaryCaption`：默认留空。填了是**整段覆盖**，对应的自动拼装会让位。

## 2. 最小完整页面示例（合法 JSON）

```json
{
  "id": "p01", "index": 1, "title": "教室", "version": 2,
  "size": [896, 1152], "style": "color", "vertical": true,
  "scene": "<|background_setting|>A quiet classroom in the afternoon, warm sunlight through the windows.<|/background_setting|>\n<|layout|>\nLAYOUT AND STORY: One single full-page panel. CHARACTER ONE - RIN stands on the right side of the classroom, one speech bubble above and to the right of her head.\n<|/layout|>",
  "note": "第 1 页：教室里的凛",
  "summaryMeta": [], "summaryCaption": "",
  "cast": [{ "ref": "rin", "variant": "school" }],
  "items": [
    { "type": "panel", "id": "pn_one", "bbox": [8, 8, 888, 1144], "shape": "rect", "frame": "border", "camera": "medium",
      "desc": "PANEL ONE, the single large panel filling the whole page — a quiet classroom in the afternoon, warm sunlight through the windows", "note": "第一格：午后教室全景" },
    { "type": "character", "id": "ch_rin", "ref": "rin", "variant": "school", "castAt": "summary", "bbox": [500, 420, 780, 1120],
      "desc": "CHARACTER ONE - RIN, inside PANEL ONE only, on the RIGHT side of PANEL ONE, standing and looking toward the viewer", "note": "凛站在画面右侧看向读者" },
    { "type": "bubble", "id": "bb_one", "bbox": [640, 60, 800, 320], "kind": "speech", "text": "你终于来了。",
      "desc": "in the TOP RIGHT of PANEL ONE, above CHARACTER ONE - RIN, SPOKEN BY CHARACTER ONE - RIN", "note": "凛的台词" }
  ]
}
```

## 3. 页面字段

| 字段 | 值 / 规则 |
| --- | --- |
| `style` | `mono`（黑白网点）/ `color`（彩色）/ `sketch`（线稿）/ `real`（真实）/ `3d`（3D），新建页继承项目画风 |
| `vertical` | 布尔，全局竖排文字，默认 `true`；日漫竖排 `true`，普通左到右横排 `false` |
| `scene` | 整页场景与版式（剧情和构图总入口），用 `<\|background_setting\|>` 与 `<\|layout\|>` 两段标签，写法见 `TECHNIQUES.md`「页面提示词的结构」 |
| `title` / `note` | 页面标题 / 整页中文备注，都只给人看，不进提示词 |
| `size` | `[w, h]`，保持项目画布值 |
| `cast` | 本页角色清单：`[{ ref, variant?, weight? }]`（见 §3.1） |
| `fidelity` | 可选 `0–1`，本页 SnapRef 参考保真度；不填跟随默认 |
| `summaryMeta` | 保持 `[]`（空则用画风自带 `meta`） |
| `summaryCaption` | 保持 `""`（非空会整段替换画风、格数、`scene` 和角色表） |

系统字段 `id`（形如 `p01`）、`index`（页码）、`version`（`2`）保持原值。

### 3.1 `page.cast`、`character` 框与 `castAt`

1. **`cast` 管外貌与参考图**：`ref` 为角色 `id`，`variant` 可选变种 `id`，`weight` 可选 `0–2` 覆盖参考图权重。SnapRef 参考图注入**只看 `cast`**。
2. **`character` 框管位置和姿势**：`bbox` 圈人、`desc` 写位置与姿势。两者独立：只配 `cast` 不放 `character` 框，人没有画面位置；只放 `character` 框不配 `cast`（默认 `castAt: "summary"`）也会把外貌汇入角色表，但不注入参考图。**常规做法：两者配同一 `ref + variant`**。
3. **角色表去重**：summary 末尾角色表 = `page.cast` + `castAt` 非 `"item"` 的 `character` 框，按 `ref|variant` 去重；同角色两个变种占两行、名字各带变种标。
4. **同角色多变种**：`cast` 里可放同一 `ref` 的多条不同 `variant`（例如基础服与战斗服同页出现），summary 角色表各占一行；各自有参考图时各占一个参考图槽位，若回退到同一张基础参考图则只放一次，也可给不同条目各配 `weight`。CLI `page cast add` 不写 `--variant` 自动取第一个变种；手写页面 JSON 省略 `variant` 则用基础角色（无变种差分）。
5. **`castAt`**：
   - `"summary"`（默认推荐）：格子 caption 只编译 `desc`，外貌统一放 summary 角色表。
   - `"item"`：把该角色「基础 + 变种 `look`」直接拼到这格 `desc` 后，且不汇入 summary 角色表。用于多参考串特征需格内锁外貌，或镜头特例（特例写进 `desc`）。

## 4. items 公共字段与四种类型

所有 item 有 `type`、`id`、`bbox`，建议都写中文 `note`。可选公共字段：

- `caption`：默认留空；非空整段替换自动拼出的 `caption`（`bubble` 的 `text` 仍单独传入，画风短语仍在 summary）。
- `tags`：字符串数组，3–6 个小写英文短词（多词用下划线），只在易画错时标「这是什么」，如 `["convenience_store"]`。
- `palette`：`#RRGGBB` 数组，3–5 个按面积从大到小（文字项 2 个：文字色+底色）；只在颜色是硬要求时写，写了仍在 `desc` 描述色彩关系。

### 4.1 `panel`（分格）

| 字段 | 值 |
| --- | --- |
| `desc` | 必填，骨架：`PANEL ONE, <页面位置/与其他格关系> — <环境、道具、光线、动作与构图>`；编号与写法见 `TECHNIQUES.md` §5–6 |
| `shape` | `rect`（默认）/ `slant`（斜切）/ `bleed`（出血，自动无边框且可越界）/ `circle`；写 `""` 不拼形状 |
| `frame` | `border`（默认）/ `none`（无边）；写 `""` 不拼边框 |
| `camera` | `medium`（默认）/ `eye`（平视）/ `high`（俯视）/ `low`（仰视）/ `wide`（全景）/ `close`（特写）/ `xclose`（大特写）/ `ots`（过肩）/ `dutch`（荷兰角）；写 `""` 不拼机位 |

`panel.desc` 写环境与构图，人物长相与姿势交给 `character` 框，避免重复导致多出人物。

### 4.2 `character`（人物框）

| 字段 | 值 |
| --- | --- |
| `ref` / `variant` | `ref` 必填（角色表 `id`）；`variant` 可选（变种 `id`） |
| `bbox` | 人物框建议收紧（单人常见宽 150–300px），过宽易多画人 |
| `desc` | 必填，骨架：`CHARACTER ONE - RIN, inside PANEL ONE only, <位置与姿势>`；只写姿势动作，不写外貌与解释句 |
| `castAt` | `summary`（默认）或 `item`，见 §3.1 |

- `ref` 或 `desc` 缺失时该项编译直接跳过（画不出人）。
- 带变种时提示词里的名字是 `角色表name (变种name)`（如 `CHARACTER ONE - RIN (SCHOOL)`）；统一用英文角色名，不写汉字名。
- 同角色同页多姿势放多个 `character` 框、各写 `inside PANEL X only`；破框、overlay、同格双视角见 `TECHNIQUES.md` §7。

### 4.3 `bubble`（文字与气泡）

| 字段 | 值 |
| --- | --- |
| `text` | 必填，要画的字原文，换行 `\n`（长句分行利于竖排） |
| `kind` | 见下表，默认 `speech`；写 `""` 不拼气泡形态 |
| `bbox` | 竖排通常窄而高（常见宽 80–100、高 150–300，按字数调） |
| `desc` | 只写**位置 + 说话人**（不重复形状）：`in the TOP LEFT of PANEL ONE, SPOKEN BY CHARACTER ONE - RIN` |
| `vertical` | 可选布尔，不写跟随页面 `vertical` |

特殊 `desc`：画外音写位置 + `SPOKEN BY ...` 并配 `speech-notail`；旁白写 `in the LEFT EDGE of PANEL TWO. It is the narrator, not a character speaking.`；拟声词（`sfx`）只写位置（如 `laid over the CENTRE of PANEL ONE`），可跨格。气泡没有“尾巴方向”字段；竖排数字、人名空格、内心气泡小圆链见 `TECHNIQUES.md` §8。

| `kind` | 用途 | `kind` | 用途 |
| --- | --- | --- | --- |
| `speech` | 普通对话（默认，单尖尾椭圆） | `cracked` | 虚弱、崩溃、断续声音（裂纹框） |
| `speech-notail` | 画外音 / 说话人不在画面（无尾） | `robot` | 机械音、系统语音（直角多边形） |
| `shout` | 2–6 字短促喊叫（锯齿爆炸框） | `electronic` | 通讯/广播电子音（带小刺矩形） |
| `burst` | 震惊、大怒、强强调（密刺框） | `narration` | 旁白（白底细框方框） |
| `tremble` | 哭腔、发抖（波浪抖边） | `narration-bare` | 无框旁白（白描边裸字） |
| `thought` | 内心独白（云朵边 + 小圆链） | `sfx` | 拟声词（手写图形字） |

### 4.4 `native`（原生项，绕过语义层）

不用 `desc`，内容直接写 `caption`（**必填**且原样进产物）；`label` 取 `object`（默认）/ `character` / `text`，`label: "text"` 时 **`text` 字段必填**：

- **局部特写**（眼、手、衣褶等）：`label: "object"`，`caption` 以 `Extreme close-up inset showing ONLY the …` 开头（避免画出整人，也避开 `text` 校验）。
- **一次性路人**（不进角色表）：`label: "character"`，`caption` 写全位置 + 外貌 + 姿势。
- **画面内横排文字**（手机屏幕、书页）：`label: "text"`，`text` 写显示的字，`caption` 写明 `HORIZONTAL lettering` 与位置。

## 5. 出图前自检（与代码校验一致）

`render` 自动编译校验：`error` 阻止提交 ComfyUI 并一次列全；`warn` 不拦出图，随结果返回。写页后对照：

1. 合法 JSON（无注释、无尾逗号）；`items` 非空（空报 `page.empty` error）。
2. `size` 宽高为 16 的倍数（否则 `size.grid` error）。
3. `bbox` 四个整数且 `x1<x2`、`y1<y2`（否则 `doc.item.bbox` error）。
4. 非 `bleed` 的 `panel` 不越界（越界 `panel.out` warn）；非文字 item 宽高 ≥ 40px（否则 `item.tiny` warn）。
5. `panel` 有 `desc`（空报 `panel.blank` warn）；`character` 同时有 `ref` 和 `desc`（缺一则跳过编译）。
6. `bubble` 有 `text`；`native` 有非空 `caption`（空最终报 `doc.item.caption` error），`label:"text"` 必有 `text`（缺报 `doc.item.text` error）。
7. `ref` / `variant` 在角色表中存在（不存在报 `character.ref` / `character.variant` warn，变种缺失回退基础外貌）。
8. `PANEL ONE`、`PANEL TWO`… 英文编号连续不重复，阅读顺序符合日漫右→左或普通左→右；`summaryCaption` 与 `caption` 保持空。
