# moss-manga-studio

- 使用 MOSS Image 创作生成漫画的工作台，可以由 Agent 生成漫画并手动调整生成的内容。
- 项目未添加任何依赖，所有都通过原生JS实现，方便 Agent 对项目进行修改。
- 项目目前在探索阶段，一些文档和提示词编辑方式完全由作者总结而出，有些地方可能不够理想，欢迎实践后提交 PR 让生图体验更好更稳定。有任何关于项目的问题、想要的功能、经验分享可以加群：1082160486
- 介绍视频：https://www.bilibili.com/video/BV1UExE6AEoQ
## 特点

- **分镜即数据**：一页是一份 JSON，面板、气泡、原生元素共用一个 `items` 数组，坐标直接对应画面
- **提示词可改**：形状、机位、画风、气泡措辞、句式都在 `config/` 里，改文件即生效，不用动代码
- **出图前自动编译校验**：越界、空描述、尺寸不合法、类型不认识会在出图前报错或提示
- **历史可回看**：每次渲染 / 修图存一个版本，带 seed、prompt 与版面快照；可以切版本、应用版本版面或删除版本
- **网页可编辑**：拖版面、改台词、调透明度、缩放平移
- **瑕疵可修**：另配一份编辑模型（Qwen Image Edit 之类）后，一句话改已经出好的图（气泡尾巴、多出来的手、糊掉的台词），结果存成新版本

## 更新

- **2026-12-31** **移动端与窄屏适配**：编辑器在窄屏切换为「画布 + 底部导航 + 底部抽屉」，页面 / 历史 / 添加 / 提示词 / 属性一按滑出；画布支持双指捏合缩放平移、抓手模式、触屏手柄放大与多选操作条；修图弹窗支持双指缩放和触屏涂鸦；弹窗在手机上自动变为底部抽屉，新增通用 `BottomNav` / `Segmented` 组件与按钮窄屏图标化能力。修图弹窗同步增强：取色吸色后自动切画笔、不走模型「直接应用涂鸦」、画布上方上传同尺寸图片（前后端双重校验）、画布放大平移；修复导出弹窗横向溢出。
- **2026-12-25** 新增 **SnapRef 人物参考**：角色 / 变种可生成参考人设图（半身 + 三视图），页面用独立的「本页角色」配置按角色 / 变种自动注入参考图，跨页保持同一人物；角色表弹窗改版（参考图可点击放大、外貌与参考图同排、移除 tag / body 字段）。项目设置支持工作流参数覆盖；扩充多种气泡类型与提示词。安装流程支持内置工作流：按需选择 MOSS Image / SnapRef / Qwen Image 2.1，内置模式检查环境并安装缺失的模型、插件与依赖。
- **2026-10-25** 支持用 **Qwen Image 2.1** 编辑已出的漫画：编辑器里「生成」旁边多一个「修图」，写一句话就能改掉气泡尾巴、多出来的手指、糊掉的台词，结果存成新版本；命令行对应 `manga edit`。修图只做**不改大布局**的小修，改机位、换人、改分镜仍然重新生成。

## 快速开始

把 `INSTALL.md` 发给 AI，它会按流程完成安装与配置。

也可以手动起：

```bash
node manga.mjs init
```

Windows 双击 `start.bat` 即可启动网页。

## 目录

```
manga.mjs        入口
config/          配置：类型、词表、句式、工作流、生图参数
data/            作品：项目、页面、图片
core/            引擎：坐标换算、编译、校验、占位符
scripts/         命令行
web/             网页编辑器
references/      格式、命令、工作流、漫画技巧
INSTALL.md       安装步骤（可整份交给 AI 执行）
AGENTS.md        入口：项目怎么运作、文档分工、画一页的流程
```

## 文档

| 需要什么                                             | 看哪里                     |
| ---------------------------------------------------- | -------------------------- |
| **入口**：项目怎么运作、文档分工、画一页的流程       | `AGENTS.md`                |
| 页面 JSON 格式、字段可用值、坐标、尺寸               | `references/FORMAT.md`     |
| 分镜版式、提示词写法、角色外貌、文字、排查           | `references/TECHNIQUES.md` |
| 发型 tag 词库（人物一致性的锚点）                    | `references/HAIR.md`       |
| 成人向页面：构图、体位、**tag 词库**                 | `references/R18-MANGA.md`  |
| CLI 命令调用规范、参数与补丁规则                     | `references/CLI.md`        |
| ComfyUI 工作流与占位符                               | `references/WORKFLOW.md`   |
| 存储层底层格式（`project.json`、版本、编译产物）     | `references/ARCHIVE.md`    |
| 目录结构、模块职责、数据流、方言与代码扩展规范       | `references/DEV.md`        |
| 安装                                                 | `INSTALL.md`               |
| MOSS 官方 Layout JSON 规范（一般情况不用读这个文档） | `references/MOSSS_LAYOUT.md` |

## 常用命令

```bash
node manga.mjs doctor                 # 检查配置与 ComfyUI 连通性
node manga.mjs project new --name "雨夜"
node manga.mjs page new --title "第 1 页"
node manga.mjs render --page 1        # 出图（自动编译校验，有 error 自动拦下）
node manga.mjs edit --page 1 --prompt "把左上角气泡的尾巴删掉"   # 修图（要先配编辑工作流）
node manga.mjs serve                  # 网页预览
node manga.mjs stop
```

## 要求

- Node 22 或更高
- 运行中的 ComfyUI（默认 `http://127.0.0.1:8188`）
- MOSS 工作流（可用内置模板自动安装，也可用你自己「导出 (API)」的工作流）
- （可选，推荐）SnapRef 人物参考工作流，用于跨页保持同一角色
- （可选）Qwen Image 2.1 修图工作流，用于修复已生成图片的小问题
- 安装流程见 `INSTALL.md`；内置工作流依赖见 `references/INSTALL-BUILTIN.md`

## License

MIT
