# AGENTS

在这个工作区干活的 AI 的**入口**。
这里只有导航：这个项目怎么运作、每份文档管什么、画一页走哪几步。
**怎么写提示词、字段怎么填，不在这里**——顺着下面的指路去对应文档。

---

## 1. 这个项目在做什么

一页漫画就是一份 JSON。你把分镜写成 `pages/p01.json`，`render` 会先把它自动编译成 MOSS Layout
JSON（拼提示词、注入角色表、校验），再发给 ComfyUI 出图；出完可以在网页里拖、在历史里换版本、用编辑模型小修。

```
写 JSON ──→ render（自动编译 + 校验 + ComfyUI 生图）──→ PNG ──→ 历史里一个新版本
   │
   └─────→ edit（编辑模型小修）──→ PNG ──→ 历史里一个新版本
```

## 2. 文档分工

| 文档 | 管什么 | 什么时候读 |
| --- | --- | --- |
| `references/FORMAT.md` | **页面格式**：`page.json` 字段、四种 item、枚举可用值、坐标画布规则、出图自检清单 | 写或改页面 JSON 之前读 |
| `references/TECHNIQUES.md` | **生成技巧**：`scene` 与 `desc` 怎么写、角色 `look` 与变种、版式构图、叙事台词、气泡、修图判断与排查 | 想分镜、写提示词、写角色外貌时（主力文档） |
| `references/CLI.md` | **命令调用规范**：命令参数、补丁合并规则、`--json` 使用纪律、退出码 | 首次建项目完整走 CLI 前读；之后查不熟命令时读 |
| `references/HAIR.md` | **发型 tag 词库**：131 个发型词分组 + A–Z + 别名 | 定角色发型 `look` 或发型跨页漂移时查 |
| `references/R18-MANGA.md` | 成人向专章：动作编排、构图侧重、体位与 tag 词库、模板 | 画 R18 页面时读 |
| `references/WORKFLOW.md` | 接入/更换 ComfyUI 工作流、占位符与参数优先级、报错对照 | 换工作流、调自定义参数、工作流报错时读 |
| `INSTALL.md` | 从零安装与内置环境配置（含 `references/INSTALL-BUILTIN.md`） | 首次配置、`doctor` 未配置时读 |
| `references/DEV.md` | 开发指南：目录结构、模块职责、数据流、方言与扩展规范 | **仅改代码时读** |
| `references/ARCHIVE.md` | 存储层底层格式：`project.json` 全字段、角色 `ref` 元数据、级联清理、`versions.json`、编译产物 | **仅开发/存储排障时读，画漫画不读** |
| `references/MOSSS_LAYOUT.md` | MOSS 官方 Layout 规范 | 日常不读，`render` 编译时已生成 |

一句话：**「页面格式对不对」查 FORMAT，「画得好不好」查 TECHNIQUES，「命令怎么调」查 CLI。**
本环境通常已自动注入本文件，不需要再手动通读一遍。画漫画不读 `DEV.md`、`ARCHIVE.md` 和 `core/`、`scripts/`、`web/` 源码。

> **`references/` 里的文档是写给所有后续 Agent 看的指导文档，只能写正确、确定、可直接执行的内容。**
> 它不是草稿本，也不是迭代过程记录：不写没验证过的猜测、不留 TODO 或试错痕迹。
> 拿不准就先问用户，确认后用干净的一句话写进去；修改时整句替换旧句。

## 3. 目录职责

| 路径 | 是什么 | 能不能改 |
| --- | --- | --- |
| `config/` | 配置：类型、词表、句式、工作流、出图参数 | ✅ 可自由修改 |
| `data/` | 作品：项目、页面、图片（默认存档根） | 通过 CLI / 网页维护；页面 JSON 可直接修改 |
| `references/` | 文档（见上一节），按需读 | 📖 只读 |
| `core/` | 引擎：坐标换算、编译、校验 | ⚠️ 只在修 bug 时修改 |
| `web/`、`scripts/`、`tools/`、`server.mjs` | 网页编辑器、命令行、工具、预览服务器 | ⚠️ 只在修 bug 时修改 |

所有提示词方言都在 `config/manga.mjs` 一个文件里（词表、类型、句式、`buildSummary`）；要调整内置措辞或扩展字段，读 `references/DEV.md` 的扩展指南。

## 4. 画一页的流程

### 第 0 步：开工前——先把网页跑起来，再问用户

开工前确认 `node manga.mjs doctor`（ComfyUI 是否可用，未配置就转 `INSTALL.md`）和网页都能用。
`doctor` 还会检查有没有新版本；出现 `⚠ 当前有新版本` 时先问用户，见第 8 节。

启动预览命令是幂等的，已经在跑会直接返回地址：

```bash
node manga.mjs serve --port 5123
```

- 返回「预览已启动」或「预览服务已经在跑」→ 记下 `http://127.0.0.1:5123`
- 启动失败（端口被占等）→ 换 `--port 5124` 重试；仍失败先解决启动问题

**拿到地址之后，一次性把要问的问掉：**

> 1. （新项目才问）画风：黑白网点 / 彩色 / 线稿 / 真实 / 3D？画布默认 896×1152，要换别的尺寸也行（宽高需为 16 的倍数，建项后整本项目固定）？
> 2. （新项目才问）排版用**日本漫画风格**（右→左、竖排）还是**普通漫画分格**（左→右、横排）？
> 3. （新项目才问）要不要启用**人物参考（SnapRef）**来提高跨页一致性？需要的话我会先建角色表、生成参考图，再写页面。
> 4. 怎么开始：**我直接开始构思**，还是**你先在网页里看看、自己排**？

- 用户选「我先看看」→ 运行 `node manga.mjs open` 打开浏览器，然后**停在这里等待回复**，不自己构思分镜、不提前建项目。
- 用户选「直接构思」→ 进第 1 步。

**没得到回答就停住——不要建项目、不要写页面、不要开始想分镜。** 画布尺寸说明见 `TECHNIQUES.md`「尺寸」。

### 第 1 步：构思

定人物、场景、这页要推进什么。先把「分几格、每格画什么、谁说什么」写成一句话清单**给用户确认**，确认后再开画。
排版方向与叙事规则见 `TECHNIQUES.md`「阅读顺序与排版方向」「叙事与台词」「版式」；开工选定日漫右→左还是普通左→右后，在页面 `vertical`（日漫 `true`、横排 `false`）和 `scene` 的 `<|layout|>` 里保持对应一致（项目和页面都没有单独的 `reading` 字段）。

**剧情档案（20P+ 长篇建议用）**：20 页及以上的长篇连载建议维护 `data/projects/<slug>/story.md` 记录剧情走向、已发生事件和后续打算（20P 以下一般不用建；纯 Markdown，引擎不读写，自由格式，说明见 `TECHNIQUES.md`「剧情档案」）。
- 写新页分镜前先读它；隔会话或上下文压缩后配合 `node manga.mjs page list` 核对实际画到哪了。老项目补建时读已有页面总结即可。

### 第 2–3 步：建项目和页

本项目第一次画时执行：

```bash
node manga.mjs project new --name "项目名" --canvas <宽>x<高> --style <mono|color|sketch|real|3d> [--refs]
node manga.mjs page new --title "第 1 页"
```

- 记下 `project new` 输出的 `slug`；仓库里已有其它项目时，后续命令都加 `--project <slug>` 指定项目。
- `page new` 默认给一个整页框（`--blank` 为空页），重排时替换或清掉默认框。
- 要覆盖 LoRA 等工作流参数（如 `lora_data`）：在网页「项目设置 → 模型设置」填，或 `project set --params`；可配参数先用 `node manga.mjs workflow check --json` 查，规则见 `WORKFLOW.md`。

### 第 3.5 步：角色与参考图（启用人物参考时写页面前做；不开参考也建议建角色表锁外貌）

命令与参数细节查 `CLI.md` §4，`look` 与变种的完整写法查 `TECHNIQUES.md`「人物一致性」：

```bash
node manga.mjs character add --id rin --name "CHARACTER ONE - RIN" --look "<英文永久外貌：发型/眼/肤色/体型>"
node manga.mjs character ref generate --id rin
node manga.mjs character variant set --id rin --variant school --name "SCHOOL" --look "<英文服装/状态差分>"
node manga.mjs character ref generate --id rin --variant school
node manga.mjs page cast add --page 1 --ref rin --variant school
```

- 基础 `look` 只写永久外貌（基础参考图会自动拼 `completely nude`），衣服/裸体/状态写变种 `look`；`name` 用 `CHARACTER ONE - 英文名`，变种 `--name` 用英文短标。
- 页面 `cast` 与 `character` 框独立且缺一不可：写页时给本页出场的角色配好 `page.cast`（带参考图注入和角色表外貌），同时在 `items` 里放对应 `ref`/`variant` 的 `character` 框指定位置和姿势。

### 第 4 步：写页面 JSON

直接改 `data/projects/<slug>/pages/pNN.json`（整页排版优先直接编辑此文件；局部改动可用 `page set`）。

- **字段、可用值、坐标、自检** → `FORMAT.md`
- **`scene` / `desc` / 气泡 / 版式怎么写** → `TECHNIQUES.md`
- **成人向页面** → 再读 `R18-MANGA.md`
- 每个 item 写中文 `note`（一句话说明这一格在做什么，不进提示词）。
- 角色框 `castAt` 保持默认 `"summary"`（外貌统一进整页角色表去重；特例见 `FORMAT.md` §3.1）。
- 格数、气泡密度、背景详略按用户偏好和叙事需要决定，不确定时先问用户。

### 第 5 步：直接出图（render 自带编译与校验）

```bash
node manga.mjs render --page 1          # 多项目时加 --project <slug>
```

- **不要先跑 `compile` 或 `render --dry-run` 预检，也不要给 `render` 加 `--json`**：直接 `render` 就会从磁盘读最新 JSON 自动编译并校验。
- 有 `error` 时 `render` 会在提交 ComfyUI 前一次列出全部错误并退出，不消耗出图、不写历史版本——按报错改完 `page.json` 后直接重跑 `render`。
- `warn` 不阻止出图，生成后会随结果返回。默认文本输出已包含图片路径、seed 和 warnings，不需要 `--json`。

### 第 6 步：让用户在网页里看

**优先说「网页里可以看了」**，把地址发给用户：`http://127.0.0.1:5123`；图片文件路径 `data/projects/<slug>/images/<文件名>` 作为备选补充。

- 网页会自动刷新页面内容、历史和左栏缩略图（用户有未保存改动时会等保存后再刷），没有手动刷新按钮。
- 网页里的「生成」在右上角「任务」浮窗排队执行（并发 1）；CLI 出的图也会出现在浮窗里（标「外部」），渲染中就能看到进度。
- 用户可以在网页里拖版面、改台词、切/应用/删除历史版本（应用版本只恢复 `items`，规则见 `CLI.md`），改动会存回页面 JSON。
- 需要时运行 `node manga.mjs open` 打开浏览器。出图一页 30–40 秒正常；同一页连续渲染各存一版历史。
- **剧情档案顺手同步**：如果项目维护了 `story.md`，当某页剧情定稿、重画改了情节或用户调整后续走向时，顺手把里面的总结更新成当前事实即可，格式不限。

## 5. 出图之后

### 用户提意见时

1. 先读页面文件 `data/projects/<slug>/pages/pNN.json`（看概要也可 `node manga.mjs page show --page N`，不加 `--json`）。
2. 想让用户看懂改了哪儿，先改中文 `note`，再改英文 `desc`。
3. 改完直接 `node manga.mjs render --page N`。

### 修图还是重画

```bash
node manga.mjs edit --page 1 --prompt "把左上角气泡的尾巴删掉"
node manga.mjs edit --page 1 --box bb_01:red --rect 120,300,260,460:blue --prompt "把红色方框里的气泡删掉，蓝色方框里补一扇窗"
node manga.mjs page boxes --page 1          # 或对 render 加 --box-preview：生成「页面图 + 所有 item 框和 id」对照图供 Read 核对
```

- `edit` 只做不改大布局的小修（气泡尾巴、多手指、糊台词、删小物体等）；改机位、换人、改分镜一律重新 `render`。
- 想精准指位置时用 `--box <itemId>[:颜色]` / `--rect x1,y1,x2,y2[:颜色]`（可重复传，颜色可省略自动分配）画空心透明框，`--prompt` 里用输出提示的颜色词指代对应框。框位是否贴合实际生成画面，先用 `page boxes`（或 `render --box-preview`）的对照图核对。
- 完整判断表、画框与颜色写法、从渲染版改的规则见 `TECHNIQUES.md`「修图还是重画」与 `CLI.md` §6。
- `doctor` 显示修图未配置时，直接说明当前不能 `edit`（但 `page boxes` 对照图仍可生成）。

## 6. 常用命令

**批量省轮次**：参数已知、互不依赖返回值的多个操作（如一次建多个角色/变种、串行连出几页）优先放进**同一次 shell 调用**用 `&&` 串行执行；依赖上一步返回值的步骤拿到结果再跑下一批。详细规则见 `CLI.md`「批量省轮次」。

**`--json` 纪律**：日常命令默认不加 `--json`（`render`/`edit`/`page show` 等加了会倒出 10KB 以上的大 JSON）；只有 `workflow check --json` 这类参数查询需要结构化输出时用。多项目加 `--project <slug>`。

```bash
node manga.mjs doctor                                # 检查配置、ComfyUI、工作流与新版本
node manga.mjs workflow check --json                 # 查当前工作流可配占位符参数
node manga.mjs project list
node manga.mjs page list
node manga.mjs page show --page 1                    # 紧凑文本大纲（不要加 --json）
node manga.mjs page set --page 1 --file patch.json   # 局部补丁；整页重排加 --replace
node manga.mjs character list
node manga.mjs character ref list
node manga.mjs render --page 1 [--seed 42] [--no-ref] [--box-preview]
node manga.mjs page boxes --page 1                  # 生成「当前页图 + item 框和 id」对照图，路径直接输出
node manga.mjs edit --page 1 --prompt "…" [--box id:颜色] [--rect x1,y1,x2,y2:颜色]
node manga.mjs version list --page 1
node manga.mjs version apply --id v001 --page 1
node manga.mjs serve --port 5123
node manga.mjs open --port 5123
```

完整参数、补丁合并规则和退出码见 `references/CLI.md`。

## 7. 出问题去哪查

| 症状 | 去哪 |
| --- | --- |
| `render` 报 `error` 或 `warn` 看不懂 | 报错文字本身 + `FORMAT.md`「出图前自检」（改完直接重跑 `render`） |
| 画面不对：多一个人、格位错、尾巴指错人、人物跨格 | `TECHNIQUES.md`「排查」 |
| 字糊了、竖排乱码、气泡位置不对 | `TECHNIQUES.md`「文字与气泡」 |
| 角色不一致、参考图串人、想调整权重/回退 | `TECHNIQUES.md`「人物一致性」+ `CLI.md` §4 |
| 版式没想法或画出来平庸 | `TECHNIQUES.md`「版式」「叙事与台词」 |
| 成人向画面怎么排、tag 怎么写 | `R18-MANGA.md` |
| 连不上 ComfyUI、渲染/工作流报错 | `CLI.md` §2 + `WORKFLOW.md`「报错对照」 |
| 没装好 | `INSTALL.md` |

## 8. 更新

`doctor` 输出里会报版本，并读取远端 `package.json` 与本地比较（只读，不改任何文件）：

| 输出 | 意思 |
|---|---|
| `版本：2.1.0 · 已是最新` | 没事 |
| `版本：2.1.0 · ⚠ 当前有新版本（2.2.0）！推荐先询问用户是否更新到最新` | 询问用户是否更新 |
| `版本：2.1.0 · 更新：查不了（超时）` | 连不上 GitHub，跳过即可，不算故障 |

看到 `⚠` 时先问用户；用户同意后执行更新，遇到冲突或本地改动先和用户确认。CLI 不会自己 pull。
