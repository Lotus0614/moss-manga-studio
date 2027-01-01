# 开发指南

给要改代码、加功能的 Agent 看。画漫画的流程看 `AGENTS.md`，页面创作格式看 `FORMAT.md` / `TECHNIQUES.md`，落盘存储格式（`project.json` 全字段、参考图元数据、级联清理、`versions.json`、编译产物）看 `ARCHIVE.md`。这份文档只讲项目怎么组织、数据怎么流动、改动落在哪个文件，以及 `config/manga.mjs` 方言怎么扩展。

## 0. 项目速览

- Node >= 22，纯 ESM（`.mjs`），零 npm 依赖；ComfyUI 客户端用内置 `fetch` + `WebSocket`。
- 前端是 Preact + htm，由浏览器直接加载 ES 模块，没有打包步骤。`web/vendor/` 放本地副本；目录缺失时服务器把 importmap 指向 esm.sh。
- 分层：
  - `config/manga.mjs`：漫画方言的唯一出处（词表、字段声明、item 类型与 `compile` 钩子、句子模板、summary 拼装、修图句式）。内核、CLI、网页都直接 import。
  - `core/`：纯逻辑引擎，不读写文件、不连网络。
  - `scripts/lib/`：文件、存档、工作流、ComfyUI、渲染/修图、参考图等运行时；`scripts/manga.mjs` 是 CLI。
  - `server.mjs` + `web/`：预览服务器与网页编辑器。
- 配置树与存档树分离：
  - 配置树默认 `config/`，可用 `MOSS_CONFIG` 或 CLI `--config` 覆盖；包含 `config.json`、`workflows/`（两者都在 `.gitignore` 里）和随仓库固定的 `manga.mjs`。
  - 存档树默认 `data/`，可用 `config.json` 的 `archive`、`MOSS_ARCHIVE`、CLI `--dir` / `--archive` 覆盖。

常用命令：

```bash
node manga.mjs doctor          # 配置 / ComfyUI / 工作流 / 版本检查
node manga.mjs serve --port 5123
node tools/check.mjs           # 全仓 .mjs 语法 + 方言配置校验
npm test                       # 自动化测试（假 ComfyUI，不要求本地服务）
npm run vendor                 # 重新抓取 web/vendor 的前端依赖
```

## 1. 目录结构

```text
manga.mjs                 根入口，转发到 scripts/manga.mjs
server.mjs                预览服务器：静态站点 + JSON API + SSE + 存档监听 + 任务队列
package.json              版本号（doctor 更新检查读取）与 scripts（test / check / vendor）
start.bat                 Windows 双击启动
AGENTS.md                 Agent 入口：文档分工、画一页的流程
INSTALL.md                安装步骤
README.md                 项目介绍与更新日志

config/
  manga.mjs               漫画方言唯一出处
  config.json             全局配置（本机生成）：comfy / workflow / snapref / edit / defaults / params / archive / update
  workflows/              ComfyUI 工作流（本机生成）：default.json / snapref.json / edit.json

data/                     存档（.gitignore）
  server.json             server.mjs 启动时写，CLI 播报器用它找服务
  server.pid              manga serve 写
  projects/<slug>/
    project.json          项目、角色表、页序、项目级 params
    pages/pNN.json        每页一份页面文档
    versions.json         版本列表 + currentByPage + nextId
    versions/<id>.json    该版提示词快照（渲染 promptJson / 修图 editPrompt + prompt）与页面 items 快照
    images/<sha256>.<ext> 生成图、参考图、涂鸦图，按内容哈希命名，无引用才清理

examples/workflows/       内置 ComfyUI 工作流模板：MOSS_IMAGE_API / MOSS_IMAGE_SNAPREF_API / QEWN_MANGA_API

core/
  manga-doc.mjs           页面文档模型：工厂、归一化与旧格式迁移、bbox 坐标换算、schema 版本
  compile.mjs             compilePage：item.compile → buildSummary → validate → Moss Layout JSON
  validate.mjs            校验：error 阻止渲染，warn 仅提示
  characters.mjs          角色表 / 变种 / 本页 cast 的归一化与合并查询
  references.mjs          SnapRef 参考图计划（纯函数）：选图、权重、fidelity、自动占位符值
  refsheet.mjs            角色参考人设图的 Layout JSON 生成（半身 + 三视图）
  placeholders.mjs        {{占位符}} 扫描、类型推断、填充、默认值收集
  decompile.mjs           Moss Layout JSON → 页面文档（导入历史 / 恢复用）
  self-test.mjs           核心逻辑自测（npm test 第一项）

scripts/
  manga.mjs               CLI：doctor/init/config/workflow/project/character/page/compile/render/edit/serve/stop/open
  lib/
    config.mjs            配置根/存档根解析、config.json 原子读写、路径工具
    archive.mjs           项目/页面/版本/图片的全部文件读写
    workflow.mjs          工作流读写、占位符校验、自动值组装（buildValues）
    comfy.mjs             ComfyUI HTTP + WebSocket 客户端（stats/object_info/prompt/history/view/upload/queue/interrupt）
    render.mjs            渲染：prepareRender（编译 + 工作流 + 参考图规划 + 填参）与 renderPage
    edit.mjs              修图：prepareEdit（选基准版 + 包提示词）与 editPage
    refsheet.mjs          参考人设图：生成、上传、清除，写回 project.json
    reporter.mjs          CLI → 服务器的任务播报（尽力而为、不污染 stdout）
    tasks.mjs             任务表与单并发队列（网页任务与外部任务共用状态机）
    diff.mjs              页面前后差异 → 语义 ops（CLI 保存反馈）
    format.mjs            终端文本输出（大纲、表格、警告、diff）
    update.mjs            比较远端 package.json 版本、缓存与多地址探测
  dev/                    行为测试：test-archive / test-edit / test-snapref / test-tasks / test-reporter

tools/
  check.mjs               语法检查 + 方言配置校验
  recover.mjs             用 versions/<id>.json 的 promptJson 反编译恢复页面
  test-export.mjs         PDF / ZIP / 页码范围测试
  test-update.mjs         版本比较与更新检查测试
  vendor.mjs              下载 preact / preact-hooks / htm / jspdf 到 web/vendor

web/
  index.html              页面壳，服务端注入 importmap
  app.mjs                 根组件：顶栏、hash 路由、全局弹窗、toast
  lib.mjs                 Preact + htm 导出、api 封装、SSE 流解析、路由、toast、useApp
  realtime.mjs            useLivePage：统一协调页面 / 版本 / 项目的自动刷新
  tasks.mjs               全局任务 store：SSE 镜像、快照拉取、队列辅助
  pages/
    projects.mjs          项目列表页：新建、删除、封面与页数
    editor.mjs            编辑页：左页序列 + 工作台、中画布、右属性栏；撤销/复制粘贴/自动保存/导出/生成/修图
  components/
    canvas.mjs            画布：item 框、拖拽缩放吸附、多选、竖排/横排文字预览
    page-panel.mjs        右栏页面属性 + 本页角色（cast）/权重/fidelity
    item-form.mjs         按 config 字段声明生成 item 属性表单
    advanced.mjs          高级字段折叠块
    characters-modal.mjs  角色表弹窗：角色/变种/参考图生成与上传
    project-settings.mjs  项目设置：默认画风/竖排/画布/useRefs + 项目级 params
    settings-modal.mjs    全局设置：ComfyUI、三份工作流、全局 params
    edit-modal.mjs        修图弹窗：在原图上框选/涂鸦 + 指令
    export.mjs            浏览器端导出：长图 PNG / PDF / ZIP
    task-dock.mjs         右上角任务浮窗
    workbench.mjs         左侧工作台：提示词 / 历史
    ui.mjs                图标、按钮、弹窗、字段、参数控件与参数名映射
  styles/storyboard.css   全站样式与主题变量
  vendor/                 preact / preact-hooks / htm / jspdf 本地副本

references/               给 Agent 的指导文档（FORMAT / TECHNIQUES / HAIR / R18-MANGA / CLI / WORKFLOW / ARCHIVE / INSTALL-BUILTIN / MOSSS_LAYOUT / DEV）
```

## 2. 核心链路

### 2.1 页面文档与编译

- 页面 JSON 由 `core/manga-doc.mjs` 的 `normalizePage()` 归一化：合并旧版 `panels` / `bubbles` 数组，迁移旧版 `caption → desc`，补齐默认字段，输出统一的 `items` 数组。
- 坐标：页面 JSON 使用左上原点绝对像素 `[x1,y1,x2,y2]`；只有 `compilePage` 调 `toMoss()` 转成 MOSS 的中心原点 `yxyx`。
- `compilePage(page, project)`（`core/compile.mjs`）：
  1. 遍历 `page.items`，按 `item.type` 调 `config/manga.mjs` 里的 `TYPES[].compile({ item, page, resolveCharacter })`；返回空值的项（例如没选角色或没写 `desc` 的角色框）跳过。
  2. 合并输出：`label = item.label || compiled.label`，`caption = item.caption || compiled.caption`（`caption` 是整段覆盖），`bbox` 用 `toMoss()` 转换。
  3. `buildSummary({ page, items, resolveCharacter })` 拼 summary：画风 `phrase` → 格数 → `page.scene` → 角色表（`page.cast` 与页面级 `character` 框按 `ref|variant` 去重）→ 尊重 `summaryMeta` / `summaryCaption` 覆盖。
  4. `validatePage(page, doc)` 返回 `error` / `warn`；`blocking()` 取 `error` 阻止渲染。`compilePage` 另外追加角色引用缺失、变种缺失等 warning。
- 产物固定为 `{ summary: { meta, canvas, caption }, items: [{ label, caption, bbox, text?, tags?, palette? }], bbox_coord_space: 'abs_centralized', bbox_format: 'yxyx' }`。

### 2.2 渲染

- 入口：CLI `renderPage()` 或服务器 `POST /api/projects/:slug/pages/:pageId/render`（服务器入任务队列）。
- `prepareRender()`（`scripts/lib/render.mjs`）：
  1. 编译并拦截 `error`：返回 `errors` 数组，`error` 文本列出全部阻断错误。
  2. `planPageReferences({ page, project, opts })`（`core/references.mjs`）：只读 `page.cast` 与项目角色表；变种参考图优先、缺失回退基础图；`opts.noRef` 或 `project.useRefs === false` 时关闭；最多 8 张；产出 `reference_1..8` / `weight_1..8` / `enable_snapref` / `multi_character` / `mix_roles` 以及页面级 `fidelity`。
  3. 选工作流：有参考图 → `config.snapref.name`（未单配时要求当前工作流自带 SnapRef 占位符）；无参考图 → `config.workflow.name`。修图工作流（含 `{{image}}`）会被识别出来并拒绝用于渲染。
  4. 填参优先级：代码自动值（`prompt`、`width`、`height`、`seed` 与 SnapRef 自动项）> `project.params` > `config.params` > 工作流占位符默认值。
- `renderPage()`：把参考图上传到 ComfyUI `input/moss_ref/<sha 文件名>` → `ComfyClient.run()` → 取第一张输出图 → 按 sha256 存 `images/` → `addVersion(kind: 'render', items, promptJson, seed, width, height, params, snapref, workflow, comfyPromptId, ms)`。保存前会确认页面仍存在（被删则清理无引用图片后报错，不给已删页面写版本）。

### 2.3 修图

- 入口：CLI `editPage()` 或服务器 `POST /api/projects/:slug/pages/:pageId/edit`（服务器入任务队列）。
- `prepareEdit()`（`scripts/lib/edit.mjs`）：读 `config.edit.name`；基准版 = 该页当前采用版本（`sourceVersion()`，没有采用记录时取最后一版）；提示词由 `buildEditPrompt({ request, marks })` 按 `config/manga.mjs` 的 `EDIT` 模板包装；编辑工作流需要 `{{prompt}}`、`{{image}}`、`{{seed}}`。
- `editPage()`：把涂鸦合成图（`opts.overlay`，网页弹窗用 canvas 合成、CLI 画框由 `box-overlay.mjs` 合成）或基准版原图上传 ComfyUI；取输出图存 `images/`；`addVersion(kind: 'edit', items, base, editPrompt, prompt, overlay, marks, ...)`。涂鸦图同样按内容哈希存进 `images/`。和渲染一样，保存前确认页面仍存在。
- CLI 画框参数只有 `--box <itemId>[:color]` 与 `--rect x1,y1,x2,y2[:color]`（同名 flag 在 `parseArgs` 中聚合为数组），旧的 CLI `--overlay`/`--marks` 已移除（`opts.overlay`/`opts.marks` 字段本身仍供网页弹窗与内部合成使用）。`scripts/lib/box-overlay.mjs` 纯 Node + `zlib` 解码/编码 8-bit PNG 并画空心实色边框（不写文字标签）；坐标按 `图片宽高 / page.size` 比例换算到底图像素。
- 版面框对照图（只给 Agent 看，不进历史版本、不发 ComfyUI）：`page boxes` 或 `render --box-preview` 调用同一模块的 `drawPageBoxesOverlay()`（空心框 + 实底 id 标签，按 item 类型配色），默认写到 `<存档根>/previews/<slug>-pNN-boxes.png`（可用 `--out` 覆盖路径）；该目录不在 `images/` 内，`pruneUnusedAssets` 不处理也不误删。

### 2.4 角色参考人设图

- `core/refsheet.mjs` 的 `buildReferenceSheet()` 用 `config/manga.mjs` 的 `REFERENCE_SHEET` 生成 1248×832 的四视图 Layout JSON；基础图自动追加 `completely nude`，变种图拼「基础 `look` + 变种 `look`」；黑白 / 线稿画风用 `monoColorWords` 把颜色词换成明度词。若目标（`character.refPrompt` 或 `variant.refPrompt`）填了自定义参考图提示词，则整段覆盖默认模板（不拼 `look`、不追加 `completely nude`、不做颜色词替换），只替换提示词，尺寸与工作流逻辑不变。
- `scripts/lib/refsheet.mjs`：
  - 基础图：普通生图工作流。
  - 变种图且角色已有基础参考图：SnapRef 工作流，带基础图作参考。
  - 生成结果保存到 `images/`，并把 `{ file, source: 'generated', seed, workflow, createdAt }` 写进 `character.ref` 或 `variant.ref`；上传的图标记 `source: 'uploaded'`。
  - 返回 `promptMode: 'custom' | 'template'` 供 CLI / 网页 / API 提示本次用的提示词来源。
- 渲染时由 `core/references.mjs` 读取这些元数据决定是否带参考图。

### 2.5 存档、版本

- 存档读写集中在 `scripts/lib/archive.mjs`。每次 `savePage()`：归一化 → 用 `diffPage()` 生成语义 ops → 有差异时写 `pages/pNN.json`；没有差异不写。
- 读取页面时 `--page 3` 与 `--page p03` 都解析到同一页；文件名固定 `pNN.json`，页序存在 `project.pages`。删除页面（`removePage()`）保持剩余页面 `id` / 文件名不变，`index` 重排为 `1..N`，同步 `project.pages` 与 `versions.json` 的 `pageIndex`，删掉该页版本、版本快照并用 `pruneUnusedAssets()` 清掉无引用图片；`reorderPages()` 也同步 `pageIndex`。
- 版本：`versions.json` 存 `{ currentByPage, items, nextId }`；`addVersion()` 按 `nextId` 追加 `vNNN`（删版本后不复用）并把该页当前版切到新版本；带 `items` 的版本在摘要里标 `hasLayout: true`，并在 `versions/<id>.json` 保存提示词快照（渲染 `promptJson`，修图 `editPrompt` + `prompt`，以及 `snapref` 快照）和当时的页面 `items`。`setCurrentVersion()` 只切采用版本；`applyVersion()` 只把快照 `items` 写回页面并切采用版本（不改页面 / 项目设置，无快照报错）；`removeVersion()` 删除版本与快照，当前版被删时回退到该页最新剩余版本。
- 资源清理：`pruneUnusedAssets()` 删除 `images/` 里无引用的图片和 `versions/` 里无对应版本的孤立快照；引用来自角色基础 / 变种 `ref.file` 与每个版本的 `file` / `image` / `overlay` 文件名。删除页面、删除版本、清除参考图、替换参考图与角色表保存后都会调用。
- 角色级联：`cascadeCharacterChanges(before, after)` 对比角色表前后差异，清理页面 `cast` 与 `character` 框引用（删角色清 `ref` / `variant` 保留版面；删变种把 `cast` 退回基础角色、清 character 框 `variant`）。CLI 与服务器保存角色表时调用。
- 图片：`saveImage()` 按内容 sha256 命名，通过 `/media/<slug>/<file>` 访问，同内容不重复写。

### 2.6 服务器、任务与实时刷新

- `server.mjs` 启动时解析配置根 / 存档根、读取配置、挂存档监听，并写 `data/server.json` 供 CLI 播报器发现端口。
- 路由分组：
  - 配置与工作流：`/api/config`、`/api/comfy/models`、`/api/workflows`、`/api/workflows/:name`（GET 带占位符检查，PUT 保存）。
  - 项目与页面：`/api/projects`、`/api/projects/:slug`（PUT 带 `characters` 时归一化保存并执行角色级联与资源清理；DELETE 清理该项目任务与内存会话并递归删目录）、`/api/projects/:slug/pages`、`/api/projects/:slug/pages/:pageId`（GET / PUT / DELETE；PUT 默认按 item id 合并，`replaceItems: true` 整体替换；DELETE 取消该页排队任务、返回重排后的页面与清理数量）、`.../compile|render|edit`、`.../refs/generate|upload`、`.../versions/current`、`.../versions/apply`（POST `{ pageId, id }`）、`.../versions/:id`（DELETE）。
  - 状态与同步：`/api/tasks`（`/api/jobs` 别名）、`/api/tasks/external`（CLI 播报）、`/api/revision`（存档指纹）、`/api/stream`（SSE）。
  - 静态资源：`web/`、`/media/<slug>/<file>`、`/config/*`、`/core/*`（后两者把 config 与 core 模块直接供给浏览器 import）。
- 任务队列：`scripts/lib/tasks.mjs` 单并发。网页的生成 / 修图在服务器入队执行；CLI 的 `render` / `edit` 通过 `scripts/lib/reporter.mjs` 向 `/api/tasks/external` 播报 `start` / `beat` / `done` / `fail`（服务器不可达时静默跳过）；文件监听会把新出现的版本补成 `source: 'agent'` 的完成任务。`cancelFor(project, page?)` 把排队中的任务标为失败（页面 / 项目已删除），`dropProject(project)` 清掉该项目的排队与历史任务；在跑的任务由 `renderPage` / `editPage` 在落盘前检查目标页面是否仍存在。
- 实时刷新：`server.mjs` 递归监听存档（去抖 300ms），变化时通过 SSE 推 `archive`；`web/tasks.mjs` 接收 `snapshot` / `task` / `archive` / `resync` 事件；`web/realtime.mjs` 的 `useLivePage` 综合 task 事件、archive 事件（比较页面 `mtime`）、断线重连和每 5 秒的 `/api/revision` 轮询，避开用户正在编辑或保存的页面，保存完成后补拉。
- 编辑器自动保存：`mutate()` 后 600ms 防抖 `PUT` 整页（`replaceItems: true`）；Canvas 拖拽过程中只更新局部 bbox，松手保存。网页直接 import `config/manga.mjs` 与 `core/*` 本地计算编译预览；改后端模块或 `config/manga.mjs` 后重启预览服务，改纯前端静态文件刷新页面即可。

### 2.7 网页结构

- 路由（`web/lib.mjs`）：`#/projects`、`#/p/<projectId>/p/<pageId>`。
- `web/app.mjs`：顶栏（项目列表 / 角色表 / 项目设置 / 主题 / 设置）、全局弹窗、`TaskDock`，并连接全站共享的任务 SSE。
- `web/pages/editor.mjs`：持有 `project` / `pages` / `page` / `versions` / `current` / `editBase` / `selection`；负责加载、本地撤销历史、复制粘贴、自动保存、生成 / 修图提交、切历史版本、应用版本（只恢复 `items`，入撤销栈）、删除版本、删除页面（跳到原位置后一页，没有则前一页）、导出、左侧工作台，并把数据传给 `Canvas`、`ItemForm`、`PagePanel`、`Workbench`。
- 属性表单由字段声明驱动：`item-form.mjs` 渲染 item 字段，`page-panel.mjs` 渲染 `PAGE` 字段与「本页角色」，`settings-modal.mjs` / `project-settings.mjs` 按工作流占位符生成参数表单。

## 3. 改动入口

| 要改什么 | 改哪里 | 说明 |
| --- | --- | --- |
| 画风、机位、形状、边框、气泡措辞 | `config/manga.mjs` 的 `STYLES` / `CAMERAS` / `SHAPES` / `FRAMES` / `BUBBLES` | 改 `phrase` 或 `meta`；加选项就加一项 `{ value, label, phrase }` |
| 提示词骨架、角色表格式 | `config/manga.mjs` 的 `SNIPPETS` / `buildSummary` | 句子模板保留 `{n}` / `{panels}` 占位符 |
| item 的编译规则 | `config/manga.mjs` 的 `TYPES[].compile` | 返回 `{ label, caption, text?, tags?, palette? }`；bbox 由 `core/compile.mjs` 补 |
| 页面 / item 字段与默认值 | `config/manga.mjs` 的 `PAGE` / `TYPES[].fields` | 字段类型与声明格式见本文 §4.9；`tools/check.mjs` 会校验配置 |
| 编译流水线与输出结构 | `core/compile.mjs` | 遍历 item、覆盖 `caption` / `label`、组装 summary；产物结构见 `ARCHIVE.md` §5 |
| 校验规则 | `core/validate.mjs` | `level: 'error'` 阻止渲染，`'warn'` 只提示 |
| 页面 schema、归一化、旧数据迁移、坐标换算 | `core/manga-doc.mjs` | 新增持久化页面字段要在这里保留；改字段同步 `FORMAT.md`，改存储归一化同步 `ARCHIVE.md` |
| 角色表、变种、本页 cast 的清洗与合并 | `core/characters.mjs` | 基础 `look` + 变种 `look` 在这里合并；存储字段见 `ARCHIVE.md`，角色写法见 `TECHNIQUES.md` §10 |
| SnapRef 选图、权重、fidelity、自动占位符 | `core/references.mjs` | 纯函数，渲染 / CLI / 测试共用；渲染调用点在 `scripts/lib/render.mjs` |
| 参考人设图版式与提示词 | `config/manga.mjs` 的 `REFERENCE_SHEET` | 生成流程在 `core/refsheet.mjs` + `scripts/lib/refsheet.mjs` |
| 参考图生成 / 上传 / 清除 | `scripts/lib/refsheet.mjs`、`scripts/manga.mjs` 的 `cmdCharacter`、`server.mjs` 的 `refs/*` | 网页入口在 `web/components/characters-modal.mjs` |
| 工作流占位符解析、填充与类型推断 | `core/placeholders.mjs` | 工作流识别与必需占位符在 `scripts/lib/workflow.mjs` |
| ComfyUI 请求、上传、进度的 WebSocket | `scripts/lib/comfy.mjs` | 端点：`system_stats` / `object_info` / `prompt` / `history` / `view` / `upload/image` / `ws` |
| 渲染流水线 | `scripts/lib/render.mjs` | 编译 → 选工作流 → 参考图计划 → 填参 → 上传 → 出图 → 存版本 |
| 修图流水线与标记提示词 | `scripts/lib/edit.mjs` + `config/manga.mjs` 的 `EDIT` | 工作流、基准版、涂鸦合成、`{{prompt}}` / `{{image}}` / `{{seed}}` |
| 存档读写、版本、图片 | `scripts/lib/archive.mjs`、`scripts/lib/diff.mjs` | 所有写入都走这里，CLI 与服务器共用 |
| CLI 命令、参数、输出 | `scripts/manga.mjs`、`scripts/lib/format.mjs` | 文档同步 `references/CLI.md`、`AGENTS.md` |
| 服务器 API / SSE / 静态托管 / 存档监听 | `server.mjs` | 静态文件在 `web/`；`/config`、`/core` 映射到仓库目录 |
| 网页路由与整体布局 | `web/app.mjs`、`web/pages/*.mjs` | 编辑页逻辑集中在 `web/pages/editor.mjs` |
| 画布交互与外观 | `web/components/canvas.mjs`、`web/styles/storyboard.css` | 拖拽、缩放、吸附、多选、文字预览 |
| 右栏属性表单 / 本页角色 | `web/components/item-form.mjs`、`page-panel.mjs`、`advanced.mjs` | 通常只改 `config/manga.mjs` 字段声明即可自动出现控件 |
| 角色表弹窗 / 项目设置 / 全局设置 | `web/components/characters-modal.mjs`、`project-settings.mjs`、`settings-modal.mjs` | 参数表单由工作流占位符生成 |
| 修图弹窗（框选 / 涂鸦 / 撤回） | `web/components/edit-modal.mjs` | 工具与色板来自 `EDIT.tools` / `EDIT.swatches` |
| 导出长图 / PDF / ZIP | `web/components/export.mjs` + `editor.mjs` 的导出弹窗 | 纯浏览器实现；测试在 `tools/test-export.mjs` |
| 任务队列、任务浮窗、自动刷新 | `scripts/lib/tasks.mjs`、`scripts/lib/reporter.mjs`、`server.mjs`、`web/tasks.mjs`、`web/realtime.mjs`、`web/components/task-dock.mjs` | 状态机在服务器，前端只做镜像与协调刷新 |
| 更新检查与版本号 | `scripts/lib/update.mjs`、`scripts/manga.mjs` 的 `cmdDoctor`、`package.json` | 发版时改 `package.json` 的 `version`；流程见 `AGENTS.md` 第 8 节 |
| 安装与内置工作流 | `INSTALL.md`、`references/INSTALL-BUILTIN.md`、`examples/workflows/` | 模板占位符约定见 `references/WORKFLOW.md` |
| 测试与检查 | `core/self-test.mjs`、`scripts/dev/*`、`tools/*`、`tools/check.mjs` | 下表列出各自覆盖范围 |

## 4. 常见扩展步骤

### 4.1 改 / 加词表选项

1. 在 `config/manga.mjs` 对应数组加一项或改 `phrase`。普通选项结构是 `{ value, label, phrase }`；`STYLES` 另有 `meta` 与整段 `phrase`，`SHAPES` 可用 `bleed: true` 标记允许超出画布。
2. `node tools/check.mjs` 校验枚举值不重复、默认值落在选项内；`npm test` 会发现依赖旧措辞的断言（`core/self-test.mjs` 里对形状、画风等有字面断言，改措辞时同步更新）。
3. 需要写进用户文档的字段变化同步到 `references/FORMAT.md`。

### 4.2 加页面字段

1. 在 `config/manga.mjs` 的 `PAGE` 加字段声明（`key` / `type` / `label`，可带 `default` / `placeholder` / `tooltip` / `advanced`）。
2. `core/manga-doc.mjs` 的 `createPage()` 补默认值，`normalizePage()` 里显式保留该字段（它构造固定对象，未列出的字段会在保存时丢失）。
3. 若字段参与提示词，在 `config/manga.mjs` 的 `buildSummary()` 或相关 `compile()` 中读取它。
4. 右栏「页面属性」由 `PAGE` 自动生成控件，一般无需改 `web/`。
5. 补 `core/self-test.mjs` 用例与 `references/FORMAT.md`。

### 4.3 加 item 字段

1. 在 `config/manga.mjs` 对应类型的 `fields`（或 `BASE_FIELDS`）加声明。
2. 在 `core/manga-doc.mjs` 的归一化里保留它：`panel`、`bubble`、`native` 有各自的显式字段列表（`normalizeItem` / `normalizeBubbleItem`）；除这三类外的注册类型（如 `character`）走 `fieldsOf(type)` 自动保留。`createItem` / 工厂函数按需补默认值。
3. 在 `TYPES[].compile` 里把它拼进提示词或输出；在 `core/validate.mjs` 补校验（如有不变量）。
4. `web/components/item-form.mjs`、画布标签（`canvas: true`）自动跟随字段声明；`advanced: true` 自动收进高级选项。
5. 补测试与 `references/FORMAT.md`。

### 4.4 加 item 类型

1. 在 `config/manga.mjs` 的 `TYPES` 加一项：`key`、`label`、`fields`、`compile({ item, page, resolveCharacter })`；需要计入分镜格数时写 `role: 'panel'`。
2. 在 `core/manga-doc.mjs` 加工厂函数并让 `createItem()` 分发到它；若需要特殊归一化 / 迁移，在 `normalizeItem()` 加分支（注册过的非 panel 类型默认按 `fieldsOf(type)` 保留字段）。
3. 编辑器底部的新增按钮直接遍历 `TYPES`；属性表单读取 `fieldsOf(type)`；编译、校验、画布标签也按类型注册表工作。
4. 在 `core/self-test.mjs` 补编译用例，并更新 `references/FORMAT.md`。

### 4.5 加工作流占位符参数

- 在 `config/workflows/` 的工作流 JSON 里写 `"参数名": "{{参数名:默认值}}"`，用 `node manga.mjs workflow save ...` 保存即可。`core/placeholders.mjs` 自动扫描，设置弹窗 / 项目设置自动生成输入框，取值优先级是项目 `params` > 全局 `params` > 占位符默认值。
- 自动参数（由代码填、不进表单）集中在几处：`scripts/lib/workflow.mjs` 的 `AUTO_PARAMS`、`web/components/settings-modal.mjs` 与 `project-settings.mjs` 的 `AUTO`，以及 SnapRef 自动项判断 `core/references.mjs` 的 `isSnaprefAutoParam`。新增自动参数时同步这些位置，并在 `scripts/lib/workflow.mjs` 的 `buildValues()`、`scripts/lib/edit.mjs` 的 `buildEditValues()` 或 `scripts/lib/render.mjs` 的 `prepareRender()` 里填值。
- 工作流必需占位符与类型识别在 `scripts/lib/workflow.mjs` 的 `checkWorkflow()`；内置工作流模板放在 `examples/workflows/`。

### 4.6 加 API 与界面功能

1. 接口加在 `server.mjs` 的 `route()`；读取最新配置用 `readConfig(CONFIG_DIR)`，读写存档走 `scripts/lib/archive.mjs`，失败用 `fail(res, status, message)`，成功用 `json(res, status, data)`。
2. 新增存档文件类型时，在 `server.mjs` 的 `classifyPath()` 加分类，文件监听才能把变化推给网页。
3. 前端请求统一用 `web/lib.mjs` 的 `api` / `apiPost` / `apiPut` / `apiDelete`；页面级刷新接到 `web/realtime.mjs` 的 `useLivePage`，全局任务状态接 `web/tasks.mjs`。
4. 界面组件放 `web/components/`，样式加在 `web/styles/storyboard.css`。

### 4.7 改存档或版本逻辑

- 存档格式的事实来源是 `scripts/lib/archive.mjs`（文件布局、目录命名）与 `core/manga-doc.mjs`（页面对象形状）。
- 旧数据必须能在 `normalizePage()` / `normalizeItem()` 里读进来；破坏性格式变更时提升 `SCHEMA_VERSION` 并写迁移分支，同时更新 `references/FORMAT.md`（创作字段）或 `references/ARCHIVE.md`（存储结构）与 `core/self-test.mjs`。
- 版本记录里的字段由 `scripts/lib/render.mjs` / `edit.mjs` 组装，`archive.mjs` 的 `addVersion()` 落盘；改字段时同步 `web/components/workbench.mjs`（历史展示）与 `server.mjs` 的 `pageState()` 返回。
- 删除资产一律经 `pruneUnusedAssets()` 判定引用：不要直接 `rm` 单张图片，共享图片可能还被其它页面版本或参考图引用。

### 4.8 改提示词方言

- 所有进入提示词的固定英文都在 `config/manga.mjs`：`STYLES` / `CAMERAS` / `SHAPES` / `FRAMES` / `BUBBLES` 的 `phrase`，`SNIPPETS`，`REFERENCE_SHEET`，`buildSummary()`，`EDIT` 与 `buildEditPrompt()`。
- 改完运行 `node tools/check.mjs` 和 `npm test`；`core/self-test.mjs`、`scripts/dev/test-edit.mjs` 对部分措辞有字面断言。
- 改提示词行为后，`references/TECHNIQUES.md` / `R18-MANGA.md` / `WORKFLOW.md` 里对应说明按需同步。

### 4.9 方言声明格式与编译钩子（`config/manga.mjs`）

方言集中在 `config/manga.mjs`：词表、页面/item 字段声明、item 类型与 `compile()`、`SNIPPETS`、`buildSummary`、参考图模板与修图句式。`core/`、CLI 和网页直接 import 它；编译、校验、右栏表单、画布标签都从这里取配置。

#### 词表（`STYLES` / `SHAPES` / `FRAMES` / `CAMERAS` / `BUBBLES`）

普通词表项结构：

```js
{ value: 'eye', label: '平视', phrase: 'eye-level shot' }
```

- `value`：存进 `page.json` 的值；`label`：右栏下拉/画布标签显示的字；`phrase`：拼进提示词的英文。
- 扩展键：`STYLES` 另有 `meta`（进 `summary.meta`）和长 `phrase`（画风总起句，只进 summary 开头一次，item caption 不会自动追加画风）；`SHAPES` 的 `bleed: true` 表示出血格：`panel.compile` 因此跳过拼边框，`validate` 允许它超出画布。

#### 字段声明（`PAGE` 与 `TYPES[].fields` 同构）

```js
{ key: 'camera', type: 'enum', label: '机位', options: CAMERAS, default: 'medium', canvas: true }
```

| 键 | 作用 |
| --- | --- |
| `key` / `type` | 存进 JSON 的键名；类型 `text` / `longtext` / `number` / `enum` / `bool` / `tags` / `palette` |
| `label` | 右栏表单与画布显示名 |
| `options` | `enum` 的选项数组，或函数 `(ctx) => 选项数组`；`ctx` 由调用方（网页/画布）传入，含 `{ item, page, characters }` 等，角色 `ref` 与 `variant` 下拉靠它动态拼选项 |
| `default` | 新建 item 初值；`enum` 的 `default` 必须在 `options` 里 |
| `required` | 右栏表单标星；是否阻断编译由 `compile()` 与 `core/validate.mjs` 决定 |
| `hint` / `tooltip` / `placeholder` | 辅助文案；`hint` / `tooltip` 可以是字符串或 `(ctx) => 字符串`（空串不显示），`hint` 显示在字段下方、`tooltip` 显示在悬停问号里 |
| `canvas` | 为 `true` 时该字段值出现在画布左上角标签 |
| `advanced` | 为 `true` 时默认收进右栏「高级选项」折叠块（有值时自动展开并显示「已填 n」）；`summaryMeta` / `summaryCaption` / `caption` / `tags` / `palette` 默认走这里 |

注意：`normalizePage` / `normalizeItem`（`core/manga-doc.mjs`）对注册字段有保留规则——`panel` 与 `bubble` 是显式列字段，`native` 只保留 `label/text` + 公共字段，其它注册类型（如 `character`）按 `fieldsOf(type)` 保留。加字段时按 §4.2–4.3 同步改归一化。

#### item 类型声明（`TYPES[]`）

```js
{
  key: 'panel',
  label: '面板',
  role: 'panel',            // 可选：计入 summary 的分格数与 canvas 档位（PANEL_KEYS 来自 role === 'panel'）
  fields: [ /* … */ ],      // 表单与归一化保留字段；note/caption/tags/palette 从 BASE_FIELDS 展开
  compile({ item, page, resolveCharacter }) {
    return { label: 'object', caption: '…', text: undefined, tags: undefined, palette: undefined };
  },
}
```

- `compile` 返回 `{ label, caption, text?, tags?, palette? }` 或 `null`（例如 `character` 缺 `ref` 或 `desc` 时返回 `null`，该项被编译跳过）。
- `bbox` 不在 `compile` 里处理：由 `core/compile.mjs` 统一用 `toMoss(item.bbox, size)` 转换；`item.label` / `item.caption` 非空时覆盖编译结果的同名字段；`tags` / `palette` 由 `compilePage` 从原 item 非空数组透传。
- `resolveCharacter(ref, variant)`：返回合并好基础 + 变种的影子角色 `{ name, look, … }`（变种名拼成 `${name} (${variant.name})`、`look` 拼成 `基础, 差分`）；找不到角色返回 `null`，找不到变种返回基础角色并挂 `missingVariant`（`compilePage` 会补 `character.variant` warning）。
- 辅助函数：`textLayoutOf(page, item)` 决定横竖排措辞，`panelsOf(page)` 按 `role: 'panel'` 的 key 数格。**编号、方位、九宫格一概不自动计算**，全由作者写在 `desc` 里。

#### `SNIPPETS` 与 `buildSummary`

- `SNIPPETS` 目前是 `{ panelCount: 'The page is divided into {n} {panels}.' }`；`{xxx}` 占位符由内部 `fill` 替换，改句子时保留用到的占位符。
- `buildSummary({ page, items, resolveCharacter })` 返回 `{ meta, canvas, caption }`：
  - `caption` 自动拼装（`parts.filter(Boolean).join('\n\n')`）：画风 `phrase` → `panels` 非空时的 `panelCount`（`{n}` 面板数、`{panels}` 取 `'panel'` / `'panels'`）→ 非空 `page.scene` → 角色表块。
  - 角色表块格式：`<|character_list|>\nCHARACTERS IN THIS PAGE (each one appears only inside its own box):\n- <name>: <look>\n…\n<|/character_list|>`。来源 = `page.cast` 条目 + `castAt !== 'item'` 且有 `ref` 的 `character` 框，按 `ref|variant` 去重；`look` 为空时只输出 `- <name>`。`page.note` 不进这里。
  - 页面 `summaryCaption` 非空时**整段覆盖 `caption`**（含角色表块）；`summaryMeta` 非空数组时覆盖 `style.meta`。
  - `canvas`：编译后 `panels`（`role: 'panel'` 页面项）数 > 1 或传入的编译结果 `items` 中 `label === 'text'` 的项数 > 1 时为 `'multi_panel'`，否则 `'single'`。注意判断 `texts` 用的是传入的编译后 `items`（`bubble` 未写 `text` 时 `compiled.text` 为空，不产出 `text` 字段但 `label` 仍是 `'text'`）。

#### 画布标签规则

左上角标签 = 类型名（`panel` 按序号显示为「面板N」）+ 各 `canvas: true` 非空字段的值（枚举取 `label`），字段间用 ` / `、类型与字段间用 ` · ` 连接（例：`面板3 · 中景 / 矩形`）。

---

## 5. 数据模型速查

完整落盘字段与存储结构（含 `ref` 元数据、`versions.json` 与编译产物）见 `references/ARCHIVE.md`，页面创作字段与可用值见 `references/FORMAT.md`；这里是代码里会用到的对象形状速查。

| 对象 | 位置 | 关键字段 |
| --- | --- | --- |
| Project | `data/projects/<slug>/project.json` | `id`、`slug`、`name`、`size`、`canvas`、`defaults{style,vertical}`、`useRefs`、`params?`、`characters[]`、`pages[]`、`createdAt` |
| Character | `project.characters[]` | `id`、`name`、`look`、`note?`、`ref?`、`variants[{id,name,look,note?,ref?}]`；参考图元数据 `{file, source, seed?, workflow?, weight?, note?, createdAt?}` |
| Page | `pages/pNN.json` | `id`、`index`、`title`、`version`、`size`、`style`、`vertical`、`scene`、`note`、`summaryMeta`、`summaryCaption`、`fidelity?`、`cast[{ref,variant?,weight?}]`、`items[]` |
| Panel item | `page.items[]` | `type: 'panel'`、`bbox`、`shape`、`frame`、`camera`、`desc` + 公共字段 |
| Character item | `page.items[]` | `type: 'character'`、`bbox`、`ref`、`variant?`、`desc`、`castAt: 'summary' \| 'item'` + 公共字段 |
| Bubble item | `page.items[]` | `type: 'bubble'`、`bbox`、`kind`、`text`、`desc`、`vertical?`（内部还保留 `size` 字号）+ 公共字段 |
| Native item | `page.items[]` | `type: 'native'`、`bbox`、`label: 'object' \| 'character' \| 'text'`、`text?`、`caption?` + 公共字段 |
| 公共 item 字段 | 所有 item | `id`、`note?`、`caption?`、`tags?`、`palette?` |
| Version | `versions.json` 的 `items[]` | `id: 'vNNN'`、`at`、`kind: 'render' \| 'edit'`、`page`、`pageIndex`、`image`、`file`、`hash`、`seed`、`width`、`height`、`params`、`workflow`、`ms`、`hasLayout?`、`snapref?`；修图另有 `base`、`editPrompt`、`prompt`、`overlay?`、`marks?`。`versions.json` 顶层另有 `currentByPage` 与单调递增的 `nextId` |

## 6. 测试与自检

| 命令 / 文件 | 覆盖范围 |
| --- | --- |
| `node tools/check.mjs` | 全仓 `.mjs` 语法检查；`config/manga.mjs` 方言校验（字段 key / type / enum 选项与默认值、`TYPES[].compile` 存在、`EDIT.wrapper` 保留 `{request}` 等） |
| `core/self-test.mjs` | 坐标换算、编译与 summary、校验、角色 / cast / 变种、占位符引擎、反编译、修图提示词等 |
| `tools/test-export.mjs` | PDF 结构、ZIP 打包、页码范围等导出辅助函数 |
| `tools/test-update.mjs` | 版本比较与 `checkUpdate()` 的远程 / 离线 / 缓存分支 |
| `scripts/dev/test-archive.mjs` | 存档读写、版本、diff、删除页面重排、版本应用 / 删除、资源清理、角色级联（不连 ComfyUI） |
| `scripts/dev/test-edit.mjs` | 修图预检、基准版、标记提示词、上传 / 排队 / 取图（假 ComfyUI） |
| `scripts/dev/test-snapref.mjs` | SnapRef 参考图计划、权重 / fidelity、参考人设图 |
| `scripts/dev/test-tasks.mjs` | 任务表与队列状态流转、按页 / 项目取消与清理 |
| `scripts/dev/test-reporter.mjs` | CLI 播报器与假服务器（可单独运行，未包含在 `npm test`） |
| `node manga.mjs doctor --json` | 运行环境与配置体检（ComfyUI 连通、工作流占位符、SnapRef 节点 / 适配器、更新检查） |

辅助脚本：

- `node tools/recover.mjs <存档目录> <slug> [pageId]`：取该页最近一条带 `promptJson` 的版本，经 `core/decompile.mjs` 反编译后写回页面文件。
- `node tools/vendor.mjs`：从 unpkg 重新下载前端依赖到 `web/vendor/`（preact、preact-hooks、htm、jsPDF）。

## 7. 约定

- **方言集中在 `config/manga.mjs`**：词表、字段、类型、提示词句式、summary 拼装都改这里；`core/` 与 `web/` 只按字段声明和类型注册表工作。
- **`core/` 保持纯函数**：不读写文件、不连网络；所有 IO 在 `scripts/lib/`。这样核心逻辑可以同时在 CLI、服务器和浏览器里运行。
- **新增持久化字段必须经过归一化**：`normalizePage()` / `normalizeItem()` 决定哪些字段能被保存和保留；页面渲染、版本都依赖它。
- **文档同步**：改页面创作字段同步 `references/FORMAT.md`，改落盘存储结构（`project.json`、角色 `ref`、版本与编译产物）同步 `references/ARCHIVE.md`；改角色/气泡/修图写法同步 `references/TECHNIQUES.md`；改 CLI 参数同步 `references/CLI.md` 与 `AGENTS.md`；改工作流占位符约定同步 `references/WORKFLOW.md`。`references/` 下的文档按 `AGENTS.md` 第 2 节的规则维护。
- **验证**：提交前运行 `node tools/check.mjs` 与 `npm test`；涉及 ComfyUI 或配置的改动再跑一次 `node manga.mjs doctor`。改后端代码 / `config/manga.mjs` / `server.mjs` 后重启预览服务，再在网页里验证。
- **发版**：改 `package.json` 的 `version`；`doctor` 的更新检查只比较这个版本号（流程见 `AGENTS.md` 第 8 节）。
