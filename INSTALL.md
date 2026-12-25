# INSTALL

给 AI 看的安装说明。按顺序做，不要跳步，也不要提前做后面的步骤。

两条前提：

- **没拿到工作流 JSON 之前，不要问「哪些参数要做成占位符」**——你不知道里面有什么节点、哪些值值得暴露，问了用户也没法回答。
- 安装阶段不要读 `core/`、`scripts/`、`web/`、`tools/` 的代码，也不要读 `references/MOSSS_LAYOUT.md`。这些只在加功能、改 bug 时才看。

## 1. 确认项目位置

先问用户：

> 「我打算把漫画工作台放在 `/当前工作区路径`，可以吗？还是你想放到别的目录？」

- 用户说可以 → 就在当前工作区落地
- 用户给了别的路径 → 到那个目录落地，并在后续所有命令里用它
- **不要**放到技能/临时目录；这里会成为长期项目根，`data/` 里是作品

## 2. 拉取项目

```bash
git clone https://github.com/Lotus0614/moss-manga-studio.git .
# 或者把压缩包解到当前目录
```

拉完目录里应该有：`manga.mjs`、`config/`、`core/`、`scripts/`、`web/`、`references/`、`examples/`、`start.bat`。

**不要**在此时手动建 `data/`——下一步会生成。

## 3. 初始化

```bash
node manga.mjs init
# 如果手里已经有好文件，也可以一步导入：node manga.mjs init --workflow ./moss.api.json --snapref ./snapref.api.json
```

它会创建：

```
config/config.json        ComfyUI 地址、当前工作流、出图参数
config/workflows/         放工作流 JSON（普通生图 + 可选 snapref.json + 可选 edit.json）
data/                     存档（projects/ images/ state.json）
```

`config/manga.mjs` 是方言文件（词表、类型、句式），随代码一起下来，不用生成；已存在的 `config.json` 不会被覆盖。工作流 JSON 在下面第 5 步拿到后再 `workflow save`。

## 4. 配 ComfyUI

问用户：

> 「ComfyUI 跑在哪个地址？默认 `http://127.0.0.1:8188`。」

```bash
node manga.mjs config set comfy.url=http://127.0.0.1:8188
node manga.mjs doctor          # 应该显示 ComfyUI 可连
```

连不上时确认：ComfyUI 是否启动、端口是否被改、是否在另一台机器（远程要带 `http://IP:端口`）。

## 5. 选择工作流

**这一步先别问参数。** 先问用户要配置哪些工作流、用内置的还是自己提供：

> 开始配置前先确认一下：这个工作台需要 **MOSS Image**（基础生图），另外两个是可选项：
>
> - **MOSS Image SnapRef**：人物参考，跨页一致性会明显更好，但生成时间会有所增加
> - **Qwen Image 2.1**：修图，用来修复生成后图片里的小问题
>
> 你想三张都配置，还是只配置其中一部分？
>
> 另外，工作流是用项目**内置**的，还是你有自己调好的 API 工作流文件？
> 选内置的话，我会帮你检查 ComfyUI 版本和已有模型，把缺少的模型、插件和依赖装好，再导入工作流。

### 选内置

按 `references/INSTALL-BUILTIN.md` 一步步检查和安装。只处理用户选中的工作流；内置模板已经带好占位符，不用再改 JSON、也不用做第 6 步。装完直接进第 7 步。

### 选自己提供

**这一步只要 JSON，别问参数。**

> 「把 ComfyUI 里调好的工作流用『导出 (API)』存成 JSON，把文件路径或内容发我。
> 如果装了 Qwen Image 2.1 的图片编辑模型，强烈推荐把那份编辑工作流也一起发我（可选）。」

拿到之后，先自己读一遍 JSON：顶层是 `节点 id → { class_type, inputs }` 才算 API 格式（不是 `nodes` / `links` 那种界面格式）。

然后按 `references/WORKFLOW.md` 改：

- 要暴露的值写成 `{{名字:默认值}}`，例如 `"steps": "{{steps:28}}"`、`"cfg": "{{cfg:6.5}}"`
- `{{prompt}}`、`{{width}}`、`{{height}}` 保留（这三个由代码填）
- 检查点写成 `{{ckpt:D:\models\xxx.safetensors}}`

```bash
node manga.mjs workflow save ./moss.api.json
node manga.mjs workflow check
```

#### 人物参考工作流（SnapRef，可选，推荐）

人物参考要解决「同一个人跨页一致」，需要 ComfyUI 额外装：

- SnapRef 节点：`SnapRefMoss`（`custom_nodes.snapref_moss`）
- 适配器：`models/snapref_moss/snapref_moss_v4.safetensors`
- 安装说明：https://hf-mirror.com/0ppxnhximxr/SnapRef-Moss-v4

SnapRef 是**单独一份文件**，不跟普通生图工作流合并。如果用户只是想装 SnapRef、没有自己的文件，按 `references/INSTALL-BUILTIN.md` 安装内置 SnapRef 工作流和依赖；自己提供时：

```bash
node manga.mjs workflow save ./snapref.api.json --name snapref.json --as snapref
node manga.mjs workflow check --name snapref.json
node manga.mjs doctor          # 「人物参考：snapref.json ✓」；没装节点 / 适配器会提示上面的安装链接
```

没装 SnapRef 可以跳过这一节：普通文生图照常工作；只有项目里开启了人物参考、页面上有可用角色参考图并且要渲染时，才会提示安装。也可以把 `--snapref <文件>` 传给 `manga init` 一起导入。

#### 修图工作流（可选）

编辑模型（Qwen Image Edit 之类）只做一件事：**用一句话改已经出好的图**，不改大布局。它那份 JSON **只替换三处**，别的都别动（模型、尺寸、步数、超分全在工作流里）：

| 位置                           | 改成                 |
| ------------------------------ | -------------------- |
| `LoadImage` 的 `image`         | `{{image}}`          |
| 提示词那个字符串节点的 `value` | `{{prompt}}`         |
| `KSampler` 的 `seed`           | `{{seed}}`（必填）   |

`{{seed}}` 不是可选项：种子写死的话，连续修图会一直复用同一颗种子，输出会明显发糊。`workflow check` 现在会把它当缺失项报出来。

```bash
node manga.mjs workflow save ./qwen-edit.api.json --name edit.json --no-activate
node manga.mjs config set edit.name=edit.json
node manga.mjs workflow check --name edit.json    # 认作「修图工作流」，要 prompt / image / seed
```

`--no-activate` 很重要：不加会把生图工作流也切成这份。配好之后网页设置里会同时看到「生图工作流」和「修图工作流」，页面上也会出现「修图」按钮。用户没有编辑模型就跳过这一节，网页不会出现那个按钮。

## 6. 推荐可调参数

**只对自己提供的工作流做这一步**；内置模板已经带好占位符，可以跳过。

看过 JSON 之后才做这一步，因为是照着里面的节点提建议，不是让用户凭空列举。

> 「这个工作流里有：检查点 / 步数 / CFG / 采样器 / LoRA / 尺寸……我建议把 A、B、C 做成可填，其余固定在工作流里，行吗？」

按回答把对应字段改成占位符，再 `workflow check` 确认。

`config/config.json` 的 `params` 里会保存这些值，网页的设置页也能改。

## 7. 收尾：让用户选怎么开始

原样把这段发给用户：

```
装好了。

接下来你想怎么开始？
A. 就在这个对话里开始画 —— 我会读 AGENTS.md，按「构思剧情 → 分镜确认 → 出图 → 你改我重出」走
B. 新开一个对话，把这个目录当工作区 —— 那边我同样按 AGENTS.md 工作
C. 先看看界面 —— 双击 start.bat，或者我现在帮你跑 node manga.mjs serve
```

- 选 **A** → 立刻读 `AGENTS.md`，进入画漫画流程
- 选 **B** → 到此为止，不要继续
- 选 **C** → `node manga.mjs serve --open`，把 `http://127.0.0.1:5123` 给用户，并说明「你自己也能建项目、改页面，改完我重出」
