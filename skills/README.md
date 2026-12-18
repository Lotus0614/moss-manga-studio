# skills/

这个目录放两份**给 AI 用的 skill**（不是给 moss-manga-studio 运行时读的）。

| 目录 | 干什么 | 什么时候被加载 |
| --- | --- | --- |
| `novel-manga-storyboard/` | 小说原文 → 逐页漫画分镜稿（ネーム）：切场、场→页、页→格、文字，带量化标尺和自检脚本 | 用户说「分镜 / 分镜稿 / ネーム / 故事板 / 小说改漫画」时 |
| `manga-doujin/` | 画技层：一页一个主格、满版、R18 体位与 tag、拟声、跨页人物一致性 | 画 R18 或叙事漫画页之前 |

两份是配套的：**先用 `novel-manga-storyboard` 定分镜，再用 `manga-doujin` 定画法**，
最后才写 `data/projects/<slug>/pages/pNN.json`。

---

## 装到 DSH 里（让别的对话也能用）

DSH 会扫几个固定目录找 skill，**只扫一层**：`<根>/<名字>/SKILL.md`。
把这个仓库里的两份用**目录链接**挂进去，改仓库里的文件就等于改已安装的 skill，不用再复制一遍。

### Windows（本机用的就是这个）

```powershell
$root = "$env:USERPROFILE\.agents\skills"
New-Item -ItemType Directory -Force -Path $root | Out-Null

# 在本仓库根目录执行
New-Item -ItemType Junction -Path "$root\novel-manga-storyboard" `
  -Target "$PWD\skills\novel-manga-storyboard"

New-Item -ItemType Junction -Path "$root\manga-doujin" `
  -Target "$PWD\skills\manga-doujin"
```

跨盘（C: → D:）的 junction 不需要管理员权限，`~/.agents/skills/tabbit` 本身就是这么挂的。

### macOS / Linux

```bash
mkdir -p ~/.agents/skills
ln -s /path/to/moss-manga-studio/skills/novel-manga-storyboard ~/.agents/skills/
ln -s /path/to/moss-manga-studio/skills/manga-doujin ~/.agents/skills/
```

### 不想用链接

直接 `cp -r` 两份进去也行，但之后每次改 skill 都要重拷一遍。

### 验证

新开一个对话，目录里应该出现 `novel-manga-storyboard`；或者直接输入 `/novel-manga-storyboard`。

---

## 目录查找顺序

| 优先级 | 路径 | 作用范围 |
| --- | --- | --- |
| 100 | `<项目根>/.dsh/skills` | 只在这个项目里 |
| 200 | `<项目根>/.agents/skills` | 只在这个项目里 |
| 300 | preset 的 `customSkillDirs` | 随 DSH 安装，升级会被覆盖 |
| 400 | `<DSH_HOME>/skills`（`~/.dsh/skills`） | 全局 |
| 500 | `<AGENTS_HOME>/skills`（`~/.agents/skills`） | 全局，**推荐** |

- 项目根 = 最近一个含 `.git` 的祖先目录，没有就用当前工作目录。
- **同名时高优先级覆盖低优先级**，所以别再往 `customSkillDirs`（也就是 DSH 安装目录里那个 preset 的 `skills/`）放副本——那份会被升级覆盖，而且容易变成旧版本。
- 只改 `references/` 里的文件**不会**触发 skill 目录刷新；改 `SKILL.md` 本身会。正文每次加载都重读，所以改完立刻生效。

## 前提：这两个 skill 只是说明书

它们**不画图**。真正出图要靠 moss-manga-studio 本体（Node 22 + ComfyUI + MOSS 工作流，见 `../INSTALL.md`），
自检脚本另外要一个装了 `numpy` + `Pillow` 的 Python：

```bash
python skills/novel-manga-storyboard/references/measure_page.py <图片或目录>
python skills/novel-manga-storyboard/references/measure_page.py --page data/projects/<slug>/pages
python skills/novel-manga-storyboard/references/measure_color.py <彩色页图片>
```

`measure_page.py` 判**黑白页**，用的是**两条线**（`references/PAGE-METRICS.md` §4.4，5310 页标定）：
**地板线** 纸白 ≥ 0.26 / 暗部 ≤ 0.22 / 亮度 ≥ 169（低于这条 = 明显跑偏，必须改）；
**好页线** 纸白 ≥ 0.34 / 暗部 ≤ 0.17 / 亮度 ≥ 183（冲着这条画 = 像印出来的本子）；
结构线 主格 ≥ 0.50 且主格 + 第二格 ≥ 0.80（不分格数）。
`measure_color.py` 判**彩色页**（L 140–210 / 亮部 ≥ 0.15 / 死黑 ≤ 0.20 / 彩度 0.10–0.45 / 冷暖两侧）。
**拿黑白标尺去量彩色页会全线误判**，别混用。

> 版面对了、画风还是「干净但平」？那是提示词管不到的部分，得挂画风 LoRA。
> 两个实测过的 MOSS LoRA 和接法见 `novel-manga-storyboard/references/STYLE-LORA.md`。
