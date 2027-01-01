# CLI 调用规范

在仓库根目录执行，统一入口 `node manga.mjs`。这里只讲画漫画的命令怎么调、参数怎么填。
页面字段见 `FORMAT.md`；分镜与 `desc` 写法见 `TECHNIQUES.md`；安装与换工作流见 `INSTALL.md`、`WORKFLOW.md`。

## 1. 通用规则（含 `--json` 纪律）

- **定位**：多项目共存时命令加 `--project <slug>`（单项目可省）；`--page` 接受页码（`3`）或页面 id（`p03`）。
- **默认不加 `--json`**：文本输出已包含成功状态、改动摘要、图片路径、seed 和 `warnings`。
- **禁止加 `--json` 的命令**（会倒出整页 JSON 或整张 ComfyUI 工作流图，单次 10–28KB）：
  `render`（含 `--dry-run`）、`edit`、`character ref generate`、`page show`（默认文本就是紧凑大纲；要改页面直接 Read `pNN.json`）。
- `compile` 仅开发调试使用，**画漫画流程不调用**。只有 `workflow check --json`、`doctor --json` 这类轻量参数/状态查询按需用 `--json`。
- **出图前不做预检**：`render` 会读最新页面并自动编译校验，`error` 在提交 ComfyUI 前一次列全并退出（不消耗出图、不写版本）。直接 `render`，跳过 `compile` 和 `render --dry-run`。
- **退出码**：`0` 成功；`1` 业务/校验错误（非 `--json` 时看 stderr 的错误文本）；`2` 命令不存在。

### 批量省轮次：一条 shell 调用串行跑多步

参数都已知、彼此不依赖上一步 stdout 返回值的多步操作，推荐合进**同一次 Bash 调用**里顺序跑完，减少模型往返。

```bash
# 例 1：建多个角色与变种（id / name 自己指定，无需先读返回值）
node manga.mjs character add --project slug --id rin --name "CHARACTER ONE - RIN" --look "..." \
&& node manga.mjs character add --project slug --id mio --name "CHARACTER TWO - MIO" --look "..." \
&& node manga.mjs character variant set --project slug --id rin --variant school --name "SCHOOL" --look "..."

# 例 2：串行连续出多页或连出多张参考图
node manga.mjs render --project slug --page 1 && node manga.mjs render --project slug --page 2
```

- 用 `&&` 连接时前一步失败立即停下，适合「角色 → 变种 → 参考图」这类有前置顺序的链路；互不影响的查询想跑完所有条可用换行或 `;`。
- **依赖上一步输出的别盲目连**：例如 `project new` 之后要用它返回的 `slug`、或需要先确认某张参考图生成成功再决定下一步，先拿到结果再发下一批。
- **串行，不并行起多个进程改同一项目**：并发写会互相覆盖 `project.json` / `versions.json`。单页出图约 30–40 秒，连出多页时每批放 2–3 页或按张数给足 shell 超时时间，避免超时被截断。

## 2. 环境、预览与工作流参数

```bash
node manga.mjs doctor                          # 查 ComfyUI、三份工作流与版本更新（--no-update 跳过联网查版本）
node manga.mjs serve --port 5123               # 幂等启动网页：在跑就只回报地址；加 --lan（或 --host 0.0.0.0）可开放局域网访问
# 持久开放局域网：node manga.mjs config set server.host=0.0.0.0（之后 serve / start.bat 都生效；改监听地址需先 stop 再 serve，防火墙需放行）
node manga.mjs open [--port 5123]              # 打开浏览器（不代启动服务）
node manga.mjs stop [--port 5123]              # 停止指定端口上的预览服务
node manga.mjs workflow check --json           # 查普通工作流可配参数（--snapref 查人物参考工作流）
node manga.mjs workflow list --json            # 列出所有工作流及参数名
```

- `doctor` 有 `problems` 或连不上 ComfyUI → 查 `WORKFLOW.md`「报错对照」或转 `INSTALL.md`；`edit` 未配置不算故障（只是不能修图）。报 `⚠ 当前有新版本` 先问用户是否更新。
- 5123 被占时给 `serve` 换 `--port 5124`。
- 参数规则：`prompt`/`width`/`height`/`seed`/`image` 与 SnapRef 自动占位符由代码填，其余可配；优先级 **项目 `params` > 全局 `params` > 工作流默认值**（LoRA 等细节见 `WORKFLOW.md`）。

## 3. 项目

```bash
node manga.mjs project new --name "项目名" [--canvas 896x1152] [--style mono|color|sketch|real|3d] [--refs]
node manga.mjs project list | show [--project slug]
node manga.mjs project set [--project slug] [--name 名字] [--style color] [--discarded on|off] [--params '{"lora_data":"<lora:...:0.8>"}']
node manga.mjs project refs on|off [--project slug]
node manga.mjs project delete [--project slug]
```

- `project new` 记下输出里的 `slug`；`--canvas` 宽高为 16 的倍数、建项后整项目固定；`--refs` 开人物参考（不加则 `useRefs=false`）。
- `project set --params` 传 JSON 对象合并进项目 `params`，某键值写 `null` 或 `""` 清除该键覆盖（`--config` 是别名，优先用 `--params`）。`project refs on|off` 开关整项目参考图。`project set --discarded on|off` 标记/取消废案（网页项目列表默认隐藏废案）。
- `project delete` 删整个项目目录，**必须先经用户明确确认**。

## 4. 角色表、参考图与本页 `cast`

### 4.1 角色与变种（走 CLI 改，自动归一化与清理引用）

```bash
node manga.mjs character list
node manga.mjs character add --id rin --name "CHARACTER ONE - RIN" --look "<英文永久外貌>" [--note "中文备注"]
node manga.mjs character set --id rin --look "<英文永久外貌>" [--name "CHARACTER ONE - RIN"] [--note "备注"]
node manga.mjs character variant set --id rin --variant school --name "SCHOOL" --look "<英文差分>" [--note "备注"]
node manga.mjs character variant list --id rin
node manga.mjs character remove --id rin
node manga.mjs character variant remove --id rin --variant school
```

- `id`/`variant` 小写 ASCII（自动清洗为 `[a-z0-9_-]`）；`look` 与 `name` **不写汉字**（会被画进画面），中文说明写 `note`。
- 角色 `--name` 写 `CHARACTER ONE - 英文名`（`CHARACTER N` 在同项目内唯一固定；不匹配时代码只提示不拦截）。变种 `--name` 写英文短标（新建时不传会退回用 `id`），提示词里显示为 `CHARACTER ONE - RIN (SCHOOL)`。
- 基础 `--look` 只写永久特征（年龄、发型、五官、肤色、体型），衣服/内衣/裸体/状态写变种 `--look`（拼在基础 `look` 后）。`set` 不传 `--name`/`--note` 保留原值（`--note ""` 清空）；`--look` 必填。变种数组第一个为默认变种，更新已有变种保持原位。
- 删除角色/变种会同步清掉各页 `cast` 与 `character` 框的对应引用（保留框版面），执行前向用户确认。

### 4.2 参考人设图（启用人物参考时用）

```bash
node manga.mjs character ref generate --id rin [--variant school] [--seed S]
node manga.mjs character ref prompt --id rin [--variant school] --text "…" | --file prompt.txt | --clear
node manga.mjs character ref set --id rin [--variant school] --file ./ref.png
node manga.mjs character ref clear --id rin [--variant school]
node manga.mjs character ref list
```

- 基础参考图由代码自动在 `look` 后拼 `completely nude`，所以基础 `look` 不写衣服；变种图拼「基础 `look` + 变种 `look`」，已有基础图时自动参考基础图生成。
- `character ref prompt` 读写参考图生成的自定义提示词（与 `look` 分开）：不传内容参数时查看当前值；`--text` / `--file` 设置；`--clear` 清除恢复默认模板。基础图用 `character.refPrompt`，变种图用该变种的 `refPrompt`，互不继承。
- 自定义提示词非空时**整段替换**默认四视图模板，不拼接 `look`、不自动追加 `completely nude`、不做黑白颜色词替换；尺寸（1248×832）、工作流选择与变种参考基础图的 SnapRef 逻辑不变。`character ref list` 的「提示词」列显示 默认 / 自定义。
- 变种缺参考图时渲染回退基础图；`ref set` 上传现成图片；`ref clear` 清引用并清理无引用旧图。生成参考图直接跑，不用 `--dry-run` 预跑（纯文本也会打印整份提示词）。

### 4.3 本页 `page.cast`

```bash
node manga.mjs page cast list --page 12
node manga.mjs page cast add --page 12 --ref rin [--variant school] [--weight 1.2]
node manga.mjs page cast weight --page 12 --ref rin [--variant school] (--weight 1.2 | --default)
node manga.mjs page cast remove --page 12 --ref rin [--variant school]
```

- `cast` 决定角色表外貌与参考图注入；画面位置仍需配 `character` 框（见 `FORMAT.md` §3.1）。同一 `ref` 可添加多个不同 `variant`（同页多变种各占角色表一行、各自参考图各占槽位），完全相同的 `ref + variant` 只保留一条。
- `cast add` 不写 `--variant` 自动用第一个变种；`weight` 范围 `0–2`（`--default` 恢复默认）。页面保真度用 `page set --patch '{"fidelity":0.9}'`（0–1）。
- `page cast remove` 不带 `--variant` 移除该角色在 `cast` 中的全部变种条目，带 `--variant` 只移除对应那条。同一角色在本页有多个变种条目时，`weight` / `remove` 指定变体须带 `--variant`（基础角色写 `--variant ""`）。

## 5. 页面读写与 `page set` 补丁

```bash
node manga.mjs page new --title "第 1 页" [--blank]   # 默认自带一个整页框；--blank 空页
node manga.mjs page list
node manga.mjs page show --page 3                     # 紧凑文本大纲（不加 --json）
node manga.mjs page set --page 3 --file patch.json [--replace]
node manga.mjs page set --page 3 --patch '{"title":"车厢"}'
node manga.mjs page scale --page 3 --factor 2         # 当前页出图分辨率倍率设为 2×（0.5–4，只改出图尺寸，版面画布与框坐标不变）
node manga.mjs page boxes --page 3 [--out ./p03-boxes.png]   # 生成「当前页图 + 所有 item 框与 id」对照图，供 Agent 用 Read 看图核对
node manga.mjs page add-character --page 3 --ref rin [--variant school] --bbox 500,420,780,1120 --desc "CHARACTER ONE - RIN, inside PANEL ONE only, standing"
node manga.mjs page delete --page 3
```

- 整页排版优先直接写 `pages/pNN.json`；看完整 JSON 直接 Read 该文件（或 `page show` 非 JSON 模式加 `--summary=false`）。`page new` 默认框在重排时替换掉；空 `items` 过不了出图校验。
- **`page set` 补丁规则**（`--file` 与 `--patch` 二选一，Windows 长 JSON 优先用 `--file`）：
  - 顶层字段直接覆盖，`id` 忽略不改。
  - `items` 默认按 `id` 合并：带 `id` 且存在 → 浅合并字段；带 `id` 不存在 → 追加；不带 `id` → 新建并分配 id。
  - `removeItems: ["pn_a"]` 按 id 删除（先合并再删除）。`--replace` 则**整份替换 `items`**（不带 `id` 的自动补 id）；重排整页分镜用 `--replace` 并给保留项带原 `id`。
  - `scope` 错误表示被 `config.editable` 限制（`layout`/`text`/`bubbleType`/`style`），按报错处理。
- `page add-character` 只往 `items` 加角色框，**不改 `page.cast`、不注入参考图**；需要参考图另跑 `page cast add`。
- `page boxes` 拿该页当前采用版本的图片，把 `page.items` 所有合法 `bbox` 画成空心框加 `id` 标签（蓝=panel、红=character、绿=bubble、黄=其他），输出对照图路径与干净原图路径供 Agent 用 Read 核对位置偏差。默认写到 `<存档根>/previews/<slug>-pNN-boxes.png`（固定文件名覆盖），可用 `--out` 指定路径；不进历史版本。框坐标按图片实际宽高与 `page.size` 的比例自动换算，设了 `renderScale` 也能对齐。基准图须为 PNG（手动上传的 JPG/WebP 版本会报错提示换版本）。
- `page delete` 删除该页所有版本与无引用图片，其余页 `index` 重排为 `1..N`（`id`/文件名不变）；执行前先向用户确认。

## 6. 出图、修图与历史版本

```bash
node manga.mjs render --page 3 [--seed 42] [--steps 20] [--cfg 5] [--no-ref] [--box-preview]
node manga.mjs edit --page 5 --prompt "把左上角气泡的尾巴删掉" [--seed S]
node manga.mjs edit --page 5 [--box id[:颜色]]... [--rect x1,y1,x2,y2[:颜色]]... --prompt "把红色方框里的气泡删掉"
node manga.mjs version list [--page 3]
node manga.mjs version apply --id v004 [--page 3]
node manga.mjs version delete --id v004 [--page 3]
```

- **`render`**：直接跑。自动编译校验，`warn` 不拦出图、随结果返回；同页连跑各存一新版本不覆盖。`--seed` 复现构图，`--steps`/`--cfg` 需工作流有对应占位符才生效，`--no-ref` 临时关参考图走普通工作流对比。加 `--box-preview` 会在出图后额外生成一张「生成图 + 所有 item 框与 id」对照图（与 `page boxes` 相同），命令行输出其路径供 Agent 用 Read 核对框位漂移，不进历史版本。开预览时网页「任务」浮窗自动显示进度并刷新。`--dry-run` 仅供填参排障（纯文本只打几行；禁加 `--json`，开发确需完整 graph 才用 `--dry-run --json --full`）。
- **`edit`**：前提 `doctor` 里修图工作流已配好（没配就说明不能修；画框参数解析本身离线可验，出错不会提交 ComfyUI）。`--prompt` 写中文指令，多处小修合并成一句；判断 `edit` 还是 `render` 见 `TECHNIQUES.md`「修图还是重画」。
  - 画框参数：`--box <itemId>[:颜色]` 引用本页 `items` 中某个框的 `bbox`（`page show` 第二列可看各 item 的 id 与 bbox），`--rect x1,y1,x2,y2[:颜色]` 指定自定义坐标框（坐标按 `page.size` 计算，自动换算到底图实际像素）。两个参数都**可重复传多次**，可混用。
  - 颜色可写 `red/orange/green/blue/yellow/purple/black`、中文色名（如 `红`、`蓝色`）或 `#RRGGBB`；不写颜色自动分配本命令未用过的颜色。画的框只有不透明实色边框线，**框内部保持原图不动（透明）**，给模型看的图上不写 id 文字。
  - 命令行会打印每个框的「提示词颜色词」（如「红色方框」，自定义 hex 自动就近映射色名）；在 `--prompt` 里用这些颜色词描述每处要改什么。CLI 不再接收 `--overlay` / `--marks`（这两个参数会直接报错；网页涂鸦由内部通道自动处理）。
  - 画框输入基于该页当前采用版本（`sourceVersion`），只支持 PNG 基准图；结果照存历史版本，并把完整 `marks`（含 `bbox`、`hex`）和涂鸦图存入版本记录。`--dry-run` 只打基准版、包装后提示词和画框清单（也不加 `--json`）。
- **`version apply`**：只把该版快照的 `items` 恢复到页面并切当前采用图；`style`/`size`/`scene`/`cast`/`fidelity` 保持当前值。无快照旧版本报错。
- **`version delete`**：删该版与快照、清理无引用图片；删当前采用版自动回退最新剩余版本（无剩余则该页无采用图）。版本号单调递增不复用。
