# CLI 参考

入口：`node scripts/manga.mjs <命令> [参数]`。所有命令支持 `--json`，失败时退出码非零。

全局参数：

| 参数 | 作用 |
|---|---|
| `--config <路径>` | 配置根，默认 `config/`（或环境变量 `MOSS_CONFIG`）；只管 `config.json` 与工作流，方言固定是仓库里的 `config/manga.mjs` |
| `--dir <路径>` | 存档目录，默认 `config/archive`（或 `config.archive` / `MOSS_ARCHIVE`） |
| `--project <slug>` | 项目；只有一个项目时可省略 |
| `--json` | 输出结构化 JSON |

---

## doctor

```bash
manga doctor [--json] [--fresh] [--no-update]
```

```json
{
  "configured": true,
  "version": "2.0.0",
  "archive": "C:\\Users\\me\\.moss-manga",
  "comfy": { "url": "http://127.0.0.1:8188", "reachable": true, "version": "0.3.x", "checkpoints": 14, "loras": 30 },
  "workflow": { "name": "default.json", "ok": true, "params": ["prompt", "seed", "width", "height", "steps", "cfg", "ckpt"] },
  "snapref": { "name": "snapref.json", "ok": true, "params": ["prompt", "enable_snapref", "reference_1"], "missing": [], "node": true, "adapters": ["snapref_moss_v4.safetensors"], "installUrl": "https://hf-mirror.com/0ppxnhximxr/SnapRef-Moss-v4" },
  "edit": { "name": "edit.json", "ok": true, "params": ["image", "prompt"], "missing": [] },
  "ckpt": "moss_v1.safetensors",
  "projects": 2,
  "update": {
    "state": "ok",
    "current": "2.1.0",
    "latest": "2.2.0",
    "hasUpdate": true,
    "via": "https://gh-proxy.com/https://raw.githubusercontent.com/Lotus0614/moss-manga-studio/main/package.json"
  },
  "problems": []
}
```

`configured` 为 false 时看 `problems`，一条一条解决。`edit` 是修图工作流：没配就一直是 `{"name": ""}`，不算问题；配了但文件缺失或缺 `{{prompt}}`/`{{image}}` 才算问题。`snapref` 是人物参考（SnapRef）工作流：没配不算问题（但会提示推荐安装链接）；配了就要检查文件、`{{enable_snapref}}`/`{{reference_1}}` 占位符、ComfyUI 的 `SnapRefMoss` 节点与 adapter。

`update` 是**只读**的版本自查：拉一次远端仓库的 `package.json`，只比 `version` 那一行，不跑 git、不碰工作区。人话就一行：

| 输出 | 意思 |
|---|---|
| `版本：2.1.0 · 已是最新` | 没事 |
| `版本：2.1.0 · ⚠ 当前有新版本（2.2.0）！推荐先询问用户是否更新到最新` | 有新版 |
| `版本：2.1.0 · 更新：查不了（超时）` | 连不上，跳过，不算故障 |

`state`：`ok`（看 `hasUpdate`）／`offline`（连不上）／`http`（404、限流、返回不是 JSON）／`skipped`（加了 `--no-update`）。
查不了不影响 `configured`，也不改退出码；结果缓存 30 分钟（查不了缓存 5 分钟），`--fresh` 强制重查。
地址先走 gh-proxy 前缀、再兜底直连 GitHub，可以写一个或一组（`config set update.url=...`）。
有新版时由人和 agent 决定要不要更新，流程见 `AGENTS.md`「8. 更新」；CLI 不会自己 pull。

---

## init / config / workflow

```bash
manga init [--comfy URL] [--ckpt 文件名] [--workflow 文件] [--snapref 文件] [--archive 路径]
manga config get [点号路径]
manga config set 键=值 [键=值...]
manga workflow path                    # 打印配置根与工作流目录
manga workflow save <文件> [--name default.json] [--as snapref] [--no-activate]
manga workflow check [--name default.json | --snapref]
manga workflow list
manga workflow show [--name default.json]
```

`workflow save` 只做两件事：校验是 API 格式、复制到 `config/workflows/<name>`，然后报告占位符情况。**它不改你的文件**——`{{prompt}}` / `{{width}}` / `{{height}}` 这些由调用方（AI）读懂 JSON 后自己写进文件。保存后默认把它设为当前生图工作流；加 `--no-activate` 只存不切（导修图工作流时必须加）。带 SnapRef 占位符 / `SnapRefMoss` 节点的工作流会被认作 SnapRef 工作流，自动设到 `config.snapref.name`；也可以显式加 `--as snapref`。

> **Agent 查当前工作流有哪些参数**：跑 `manga workflow check --json`（普通）、`manga workflow check --snapref --json`（SnapRef）、`manga workflow list --json`（全部），或 `manga doctor --json`。不要读源码猜参数；`prompt` / `width` / `height` / `seed` / `image` 和 SnapRef 自动占位符由代码填，其余占位符是可配参数。

`workflow check` 的输出：

```json
{
  "ok": false,
  "nodeCount": 7,
  "params": [{ "name": "prompt", "count": 1, "type": "string" }, { "name": "width", "count": 1, "type": "number" }],
  "missing": ["height"],
  "warnings": ["没有 {{height}}：尺寸由工作流写死，改不了画布"]
}
```

`ok: false` 不阻止保存，但 `doctor` 会把它列为问题。带 `{{image}}` 的工作流会被认作**修图工作流**，只要求 `{{prompt}}` + `{{image}}`（尺寸、步数、模型都在工作流里），`missing` 也只列这两个。

`config set` 的值会先尝试当 JSON 解析，所以 `editable.layout=true` 是布尔、`defaults.steps=30` 是数字。

常用键：

| 键 | 含义 |
|---|---|
| `archive` | 存档路径（留空 = `config/archive`） |
| `comfy.url` | ComfyUI 地址 |
| `comfy.timeoutMs` | 单张超时 |
| `defaults.ckpt` | 检查点文件名（只有工作流里写了 `{{ckpt}}` 才需要） |
| `defaults.steps` `defaults.cfg` `defaults.sampler` `defaults.scheduler` | 出图参数 |
| `defaults.negative` | 负面提示词 |
| `defaults.lora` | 默认 LoRA，形如 `<lora:名字:0.7>` |
| `workflow.name` | 当前普通生图工作流文件名 |
| `snapref.name` | 人物参考（SnapRef）工作流文件名（可选，推荐；页面有参考图时自动用它） |
| `edit.name` | 修图工作流文件名（留空 = 不修图，网页不显示修图按钮） |
| `editable.layout` `editable.text` `editable.bubbleType` `editable.style` | Agent 能不能改这些 |
| `editable.params.seed` 等 | Agent 能不能改这些参数 |

---

## project

```bash
manga project new --name "雨中的便利店" [--canvas 896x1152] [--style color] [--refs]
manga project set [--project slug] [--name 名字] [--style color] [--params '{"lora_data":"<lora:...:0.8>"}']
manga project refs on|off [--project slug]
manga project list
manga project show [--project slug]
manga project delete [--project slug]
```

`project new` 返回 slug（ASCII，用于后续所有命令）。中文名只作显示。`--style` 就是项目默认画风（`mono` / `color` / `sketch` / `real` / `3d`，不写跟随全局），和网页项目设置里的「默认画风」是同一个字段；`--refs` 开启人物参考（SnapRef），之后在角色表生成/上传参考图，页面渲染时会自动带上；之后可以用 `project refs on|off` 或在网页项目设置里开关。旧项目没有 `useRefs` 字段时按启用处理。

`project set` 修改已有项目的名称、默认画风或**项目级工作流参数**。`--params`（也接受以 `{` 开头的 `--config` JSON）接收一个 JSON 对象，合并进项目 `params`，用来覆盖当前工作流的占位符参数——例如 LoRA 组合就是工作流参数 `lora_data`，不是项目专有字段：

```bash
manga project set --project slug --params '{"lora_data":"<lora:moss_hgk_style_v1_:0.40><lora:...>"}'
manga project set --project slug --params '{"lora_data":null}'   # 清除覆盖，回退到全局 params
```

网页里对应路径是「项目 → 项目设置 → 模型设置」；参数列表由工作流占位符自动生成。

---

## character

角色的外貌只写一次，存在 `project.json` 的 `characters` 里；本页有哪些角色 / 变种由页面 `cast` 单独配置，和角色框无关。

一个角色 = **基础外貌**（脸、发型、肤色、体型基准）+ **任意多个变种**（服装、裸体、道具）。
换装换状态就加变种，不要新建角色。

```bash
manga character list [--project slug]
manga character add --id reina --name Reina --look "18, long straight black hair" [--note "主角"]
manga character set --id reina --look "18, long straight black hair, glasses"   # 改基础外貌
manga character remove --id reina

manga character variant list --id reina
manga character variant set --id reina --variant 15_nude --name "NUDE 15" [--note "15 岁、裸体"] --look "15 years old, completely naked"
manga character variant remove --id reina --variant 15_nude

manga character ref list
manga character ref generate --id reina [--variant 15_nude] [--seed S] [--dry-run]
manga character ref set --id reina [--variant 15_nude] --file ./ref.png [--note "备注"]
manga character ref clear --id reina [--variant 15_nude]
```

- 已知动漫 / 游戏角色 tag 直接写进 `--look`，没有单独的 tag 字段
- `character ref generate --id X`：用当前普通工作流 + Layout JSON 生成基础参考人设图（放大半身 + 三视图），风格跟随项目默认画风；黑白 / 线稿会自动把颜色词换成明度词。基础图由代码自动拼 `completely nude`；`look` 只写人物永久外貌，不要写衣服 / 裸体 / 内衣
- `character ref generate --id X --variant V`：生成变种人设图；角色已有基础图时自动参考基础图走 SnapRef 工作流，没有基础图时直接用文生图按文字画
- 变种没有自己的参考图时，页面渲染回退基础图；`ref set` 可以上传现成图片，`ref clear` 清掉引用，没有其它引用的旧图一起从 `images/` 删除
- `character remove` / `variant remove` 会同步清理所有页面：删角色清掉页面 `cast` 里该角色的条目、清掉 `character` 框的 `ref` 与 `variant`（保留框的版面）；删变种把 `cast` 里对应条目退回基础角色、清掉 `character` 框的 `variant`；不再被引用的参考图一并删除
- 渲染时如果本页有可用的角色参考图，会自动切到 `config.snapref.name` 工作流并上传参考图；`manga render --no-ref` 可临时关闭参考图做对比

- `--id` / `--variant` 只允许 ASCII，页面上用它们（网页里自动生成，不用手填）
- `--look` 是英文；**不要写汉字名**，汉字会被模型画到画面上
- `--note` 是中文备注，只给人看，不进提示词
- 变种的 `--look` 是**差分**，拼在基础外貌后面；`--name` 是进提示词的英文短标，角色表显示成 `Reina (NUDE 15)`
- 变种顺序 = 默认值顺序，**第一个是默认变种**
- 角色框里的文案由你自己写在 `desc` 里；summary 末尾会自动追加 `CHARACTERS IN THIS PAGE:`（来自页面 `cast`），外貌只在那里面出现一次
- `character list` 输出四列：`id` / 名字（进提示词）/ 中文备注 / 英文外貌，变种缩进列在所属角色下面；`variant list` 同理
- 改基础外貌（`set`）不传 `--name` 时保留原来的名字，不会被打回 `id`

本页角色（`page.cast`）是页面级独立配置，**不受角色框绑定**；添加后会进入页面提示词的角色表，并在渲染时按变种自动带参考图：

```bash
manga page cast list --page 12
manga page cast add --page 12 --ref shion [--variant 15_nude] [--weight 1.2]
manga page cast weight --page 12 --ref shion [--variant 15_nude] --weight 1.2   # 或 --default 恢复默认
manga page cast remove --page 12 --ref shion
```

- 不写 `--variant` 而角色有变种时，自动用第一个
- `--weight` 是当前页的参考图权重（0–2），不填跟随默认；`page set --patch '{"fidelity":0.9}'` 可设页面级保真度
- 网页右栏「本页角色」勾选角色并选变种，hover 会显示对应参考图；有参考图时角色下方有页面级权重滑块，卡片底部有页面级 fidelity 滑块
- 角色框（`type: "character"`）仍然可用 `page add-character` 放到具体位置，但不会自动进本页角色表：

```bash
manga page add-character --page 12 --ref shion [--variant 15_nude] [--bbox 40,900,300,1240] [--desc "CHARACTER TWO - HIKARI (NUDE 15), inside PANEL ONE only, kneeling"]
```

---

## page

```bash
manga page new [--title 标题] [--blank]   # 默认给一个整页框
manga page list
manga page show --page 3 [--summary]
manga page set  --page 3 --file patch.json
manga page set  --page 3 --patch '{"title":"车厢"}'
manga page cast list|add|remove|weight --page 3 [--ref ID] [--variant V] [--weight W]   # 本页角色（独立于角色框）
manga page set  --page 3 --file patch.json    # items 按 id 合并
manga page delete --page 3
```

`--page` 接受页码（`3`）或页面 id（`p03`）。

`page delete` 会删掉这一页的所有版本、版本快照和不再被引用的图片，其余页面保持原 `id` / 文件名、`index` 按剩余顺序重排为 `1..N`（`project.pages` 与版本记录里的 `pageIndex` 同步更新）。返回 `{ ok, pageId, removedVersions, pruned: { images, snapshots }, pages }`。

`--summary` 输出紧凑大纲（每格一行），不带 `--summary` 输出完整 JSON。**给 AI 看用 `--summary`**，省上下文。

补丁规则：

- `items` 里**带 `id` 的条目按 id 覆盖**，同 id 不会被复制；不带 `id` 的新增
- `removeItems: ["pn_a", …]` 按 id 删除
- 其余页面级字段直接覆盖（`id` 不会变）
- 越权改动会报 `scope` 错误（能不能改由 `config.editable.*` 决定）：

```json
{ "ok": false, "code": "scope", "error": "这些改动超出了允许范围（版面）：~ 格 pn_a 位置 ..." }
```

---

## version

```bash
manga version list [--page 3]
manga version apply --id v004 [--page 3]
manga version delete --id v004 [--page 3]
```

- `version list` 列出所有版本（带 `--page` 只看这一页）：`id` / 页面 / 类型 / 是否能应用 / 是否当前采用。
- `version apply` 只把该版本保存的版面 `items` 恢复到页面（不改 `style`、`size`、`scene`、`cast`、`fidelity` 等页面 / 项目设置），并把这一页的当前采用图切到该版本。没有版面快照的旧版本会报错，不能应用。
- `version delete` 删除一个版本及其 `versions/<id>.json`；删掉当前版时自动回退到该页最新剩余版本，没有版本则该页无采用图；没有其它引用的图片一并清理。版本号单调递增，删除后不复用。
- 不带 `--page` 时按 `--id` 所属页面操作；带了 `--page` 而版本不属于该页会报错。

---

## compile

```bash
manga compile --page 3 [--json]
```

输出 `json`（发给 ComfyUI 的单行 Moss JSON）、`warnings`、`stats`。不落盘。`render` 会自动编译同一份结果，日常出图不需要先跑 `compile`；`compile` 用于单独查看编译产物，`render --page N --dry-run` 用于查看填好后的完整工作流。

---

## render

```bash
manga render --page 3 [--seed 123] [--steps 20] [--cfg 5] [--dry-run] [--no-ref] [--json]
```

```json
{
  "ok": true,
  "image": "/media/rainy-konbini/<sha>.png",
  "file": "<sha>.png",
  "seed": 909507867,
  "ms": 16344,
  "warnings": []
}
```

- `render` 从磁盘读取最新页面并自动编译校验；有 `error` 时一次列出全部错误，不提交 ComfyUI。
- `--dry-run` 只返回「会发给 ComfyUI 的完整图」，不提交；返回里会带 `snapref`（用了哪些参考图、模式、强度）和 `warnings`（例如同页多版本变种、角色缺参考图）。
- `--no-ref`：临时关闭人物参考，强制走普通工作流（用于对比效果）。
- 走人物参考时返回和版本记录都会带 `snapref` 快照；`versions/<id>.json` 也保留一份。
- 失败时 `{ "ok": false, "code": "render", "error": "..." }`。
- 同一页连续渲染会各存一版历史，不覆盖；每个新版本都会保存当时的页面 `items` 快照（`hasLayout: true`），可以在网页或 `manga version apply` 里应用。
- 开着预览网页时，CLI 会**在开跑前先播报**（POST /api/tasks/external），所以网页浮窗里**一开始就能看到「生成中…」**（标「外部」），出完自动变「完成 · vXXX」并刷新对应页面。
  播报是尽力而为：服务器没开、端口不通都只是静默跳过，**不影响出图**。

---

## edit

用编辑模型改**已经出好的图**：拿这一页的渲染图当参考图，一句中文指令，结果存成新版本。

```bash
manga edit --page 5 --prompt "把左上角气泡的尾巴删掉" [--dry-run] [--json]
manga edit --page 5 --prompt "把框里的气泡改成浅蓝色" --overlay marks.png --marks @marks.json
```

网页里点「修图」会打开弹窗：上面选方框 / 圆圈 / 画笔，调粗细和颜色，在图上圈出要改的地方（可撤回），
下面写指令。不圈 = 整页都能改；圈了就把标记画进参考图，靠提示词约束模型只改那块。

```json
{
  "ok": true,
  "image": "/media/rainy-konbini/<sha>.png",
  "file": "<sha>.png",
  "base": "v024",
  "prompt": "在这张漫画里把左上角气泡的尾巴删掉。没提到的部分保持原样：…",
  "ms": 32400,
  "version": { "id": "v074", "kind": "edit", "base": "v024" }
}
```

- 前提：`config.edit.name` 指向一份编辑工作流（见 `WORKFLOW.md` 的「修图工作流」，占位符由 `workflow check` 检查）；缺占位符时 `edit` 会直接拒绝，不是提醒。
- 只做**不改大布局**的修改：气泡尾巴、多余的手指、糊掉的台词、删掉画面里某个物体、整页转黑白。改机位、换人、改分镜属于重新 `render`。
- **多个改动写进同一句**：分两次修等于第二次拿改过的图再改，版式和画质会越修越偏。
- **参考图是「当前采用的版本」**：渲染版、修图版都行。尽量从渲染版开始，连续在修图版上编辑会让版式和画质慢慢偏移。
- `--overlay <png>`：直接用一张画好标记的整页图当参考图（网页弹窗就是这么提交的），涂鸦图会一起存进存档。
- `--marks`：标记清单，如 `'[{"tool":"rect","color":"red"}]'`（`tool` = `rect`/`ellipse`/`brush`，`color` = `config/manga.mjs` 里 `EDIT.swatches` 的 `value`）。
  Windows 下引号容易被吃掉，写成 `--marks @marks.json` 从文件读。
- `--dry-run` 打印最终整句提示词和填好的图，不提交。
- 失败时 `{ "ok": false, "code": "edit", "error": "..." }`。
- 修图版同样保存当时的页面 `items` 快照，可以像渲染版一样应用。

---

## serve / stop / open

```bash
manga serve [--port 5123] [--open]
manga stop
manga open [--port 5123]
```

`serve` 是后台进程（pid 写在 `data/server.pid`），不占前台，**幂等**：已经在跑时不会再起一个，
只回报地址（`预览服务已经在跑：http://127.0.0.1:5123`）。所以「检查有没有启动」不需要别的命令，直接跑 `serve` 就行。

`open` 只是把浏览器打开到该地址，不启动服务。`stop` 按端口找进程，`start.bat`、`serve` 起的都能关。

服务器自己还会写 `data/server.json`（`{ url, port, pid }`）：CLI 出图时靠它找到预览服务并播报进度
（`MOSS_SERVER` 环境变量可以覆盖地址）。排查时可以 `MOSS_NO_WATCH=1 node server.mjs` 关掉文件监听——
此时网页只靠「任务事件 + 5 秒轮询」刷新。

默认端口 5123，占用时换 `--port`。地址固定是 `http://127.0.0.1:<port>`。

---

## 退出码

| 码 | 含义 |
|---|---|
| 0 | 成功 |
| 1 | 业务错误（看 `error`） |
| 2 | 命令不存在（打印帮助） |

## 自定义占位符（任意）

工作流里的 `{{名字}}` 是**任意**的，没有白名单。除了内置那批（prompt/width/height/seed/image/steps/cfg/sampler/scheduler/ckpt/negative/denoise/lora_name/lora_strength/batch_size），你自己加的键会从 `config.params` 取值：

```bash
manga config set 'params.lora_data=<lora:moss\xxx:0.8>'
```

渲染时把它填进工作流。没配值又用了占位符，才会报「未提供的占位符」。