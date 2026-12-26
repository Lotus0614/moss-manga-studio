# 漫画生成技巧

**「怎么画、为什么这样画、画出来不对怎么救」**：分镜、版式、提示词写法与排查。

格式与字段值查 `FORMAT.md`，命令查 `CLI.md`，成人向内容另读 `R18-MANGA.md`。
本文件只讲方法与原理，不规定页面的格数、气泡数或固定风格；具体取舍按叙事需要和项目约定决定。

---

## 1. 叙事与台词

> **写完一页的台词后，用「第一次看到这段的人」的视角重新读一遍，确认不会看不懂。**
>
> 如果用户反复提出剧情逻辑问题：当前上下文里往往已经装着剧情设定，容易下意识替角色补全逻辑漏洞。为了避免这种先入为主，可以**另开一个子 Agent**，只给它这一页（或相关页面）的分镜、台词和必要前情，让它以第一次阅读的读者视角检查：
>
> - 前因后果是否交代清楚，有没有跳跃
> - 规则、惩罚、动机、关键道具的来源是否提前说明
> - 人物的反应是否符合处境，有没有读者会误解的地方

- **台词把剧情讲清楚**：前因后果、规则、动机、关键道具的来源，尽量在发生之前或当格交代，避免依赖读者自行猜测的跳跃。发现逻辑缺口时，优先用画面或角色台词补上，而不是在页面外解释。
- **贴合现实心理**：角色按自己的处境、性格和关系说话行事；口是心非、嘴硬、自我辩解都是常见且真实的反应。
- **小吐槽与幽默**：允许角色内心吐槽、互相拆台、反差萌（例如表面冷淡、内心慌乱），让幽默服务于性格和情境，而不是压过因果逻辑。
- **表情漫画化**：可以适度使用瞪圆眼、井字青筋、蒸汽、冷汗、O 型嘴、心形瞳等漫画符号强化情绪；夸张程度随场景的严肃或搞笑程度调整。

---

## 2. 尺寸

- **画布尺寸是项目级设置**：创建项目时确定（`--canvas WxH`，宽高均为 16 的倍数），同一项目的所有页面共用，不随单页内容变化。
- **默认尺寸为 896×1152**（竖版）。需要更大画布时在建项目时指定（例如 1152×1920），或在项目设置中统一调整。
- 画布越大，竖排文字和细碎细节越清晰，但生成时间和显存占用也越高；文字较多或细节密集的项目适合更大的画布。
- 四边通常预留 8–16px 安全边；出血格可以越出画布，其余形状越界会被裁切并在 `compile` 时提示。
- 跨页、长条页建议另开页面处理，不依赖极端加长单个画布。

---

## 3. 阅读顺序与排版方向

- 阅读顺序由项目设定，常见两种：
  - **日本漫画风格**：右 → 左、竖排（`reading: "rtl"`、`vertical: true`）
  - **普通漫画分格**：左 → 右、横排（`reading: "ltr"`、`vertical: false`）
- 由用户在开工时选定（见 `AGENTS.md` 第 0 步），页面字段与项目默认值按所选方向填写。
- 编写 `scene` 的 `layout` 和给 `PANEL` 编号时，按所选阅读方向安排先后；summary 会按页面设置写入阅读顺序。
- 左右并排的两格，建议在 `desc` 里写明「哪格在右、哪格在左」以及对应内容，可降低模型把两格先后画反的概率。

---

## 4. 页面提示词的结构（`scene`）

`scene` 是带结构标签的两段，模型按标签读取：

```
<|background_setting|>
没有背景就直接说明：the whole page is plain white paper, no scenery, no walls, no floor.
有背景就写地点、时间、光线。
<|/background_setting|>
<|layout|>
LAYOUT AND STORY: 每格一句话，只写「第几格、在页面什么位置、这一格表现什么」。
<|/layout|>
```

角色表由编译器自动追加，不需要手写：

```
<|character_list|>
CHARACTERS IN THIS PAGE (each one appears only inside its own box):
- CHARACTER ONE - RIN: …
- CHARACTER TWO - SOUTA: …
<|/character_list|>
```

### 简单示例

```jsonc
// scene：两段标签
"scene": "<|background_setting|>A quiet classroom in the afternoon, warm sunlight through the windows.<|/background_setting|>\n<|layout|>\nLAYOUT AND STORY: PANEL ONE is the large panel across the page showing a girl standing by the window.\n<|/layout|>"

// panel：位置 + 环境
{ "type": "panel", "id": "pn_one", "bbox": [8, 8, 888, 1144],
  "desc": "PANEL ONE, the large panel across the page, a quiet classroom in the afternoon, warm sunlight through the windows, medium shot" }

// character：只写位置与姿势
{ "type": "character", "id": "ch_one", "ref": "rin", "bbox": [180, 200, 720, 1120],
  "desc": "CHARACTER ONE - RIN, inside PANEL ONE only, waist-up, standing by the window" }

// bubble：位置 + 谁说的
{ "type": "bubble", "id": "bb_one", "bbox": [760, 60, 860, 340], "kind": "speech",
  "text": "……又在发呆。",
  "desc": "in the RIGHT EDGE of PANEL ONE, SPOKEN BY CHARACTER ONE - RIN" }
```

### 黑白页：避免出现颜色词

`style` 为 `mono` 时，`scene`、`desc` 和角色 `look` 中避免颜色词，改用明暗描述：

| 不写 | 改写 |
| --- | --- |
| `red armband`、`gold buttons` | `dark armband`、`bright buttons` |
| `golden afternoon light`、`warm sunset` | `strong backlight`、`steep shadows` |
| `chestnut hair`、`blue eyes` | `dark hair`、`dark eyes` |

`black ink`、`white lather` 这类本身描述明暗的词可以保留。

---

## 5. `desc` 三段分工

| 写在 | 写什么 | 不写 |
| --- | --- | --- |
| `panel.desc` | `PANEL n` + 方位 + 房间、道具、光线、机位、景别、danbooru tag | 人物长相、衣服、表情（纯道具/局部特写格除外） |
| `character.desc` | `CHARACTER ONE - NAME, inside PANEL ONE only, 位置与姿势` | 外貌（已在角色表中）、解释性句子 |
| `bubble.desc` | 位置 + 谁说的：`in the TOP LEFT of PANEL ONE, SPOKEN BY CHARACTER TWO - NAME` | 不重复气泡形状（`kind` 已决定） |

要点：

1. **同一属性尽量只写在一处**：`panel.desc` 和 `character.desc` 重复描述人物特征，容易让模型多画一个人。
2. **文字方位与 `bbox` 保持一致**：`desc` 写 `at the LEFT`，`bbox` 就应位于左半边。
3. 人物 `bbox` 收紧到 150–300px 宽通常更利于控制画面，过宽时模型可能往空处再补一个人。

---

## 6. 编号与方位

编译器不参与版式设计：不排面板名次、不判断文字落在哪一格，也不推导方位关系，全部写在 `desc` 里。

### 编号

- 编号使用英文单词：`PANEL ONE`、`PANEL TWO`
- 同一页内连续、不重复；增删格子后同步重排
- 编号后接方位与形状，再写画面内容

```
PANEL ONE, the tall panel across the FULL WIDTH at the TOP of the page — a dark study at night…
PANEL TWO, the RIGHT panel of the middle row, to the RIGHT of PANEL THREE — close-up of her face…
PANEL THREE, a small inset at the BOTTOM LEFT corner of PANEL ONE — the corridor outside…
```

### 方位

位置写法不必固定套路，`the tall panel across the full width`、`the RIGHT panel of the middle row`、`a small inset at the TOP LEFT corner of PANEL ONE` 都可以；关键是**第几格、在哪、与其他格的关系**一眼可辨。

### 多视角的左右

同一格内放多个视角时，优先用两个 `character` 框各自的 `bbox` 区分左右；在文字里混用 `left` / `right` 容易与页面方位或破框方向混淆。位置主要由 `bbox` 决定，文字描述框内是什么。

---

## 7. 版式

### 格子形态与用途

| 形态 | 值 / 写法 | 作用 | 提示词示例 |
| --- | --- | --- | --- |
| 普通矩形 | `rect` | 叙事主力 | `rectangular panel with straight edges` |
| 出血 | `bleed` | 冲击、满版、人物顶到纸边 | `panel bleeding off the edge of the page, no border` |
| 斜切 | `slant` | 速度、错落 | `panel with a slanted edge` |
| 无边框 | `frame: none` | 画面自己分割，靠构图和留白分格 | `no border, artwork fills the panel edge to edge` |
| 破框（人物越界） | 见下 | 突出人物、打破格线 | 见下 |
| 人物 overlay | 人物不在任何格子中，直接压在所有格子上层 | 全页视觉中心 | `One LARGE figure of S is drawn ON TOP of the panels, overlapping their borders.` |

### 版式设计

- **大小对比**：大格与小格并置比等大方格更有节奏；大格承载主视觉或关键动作，小格承载对白、反应或过渡。
- **不对称与错落**：横带、窄竖格、偏置分栏、斜切、出血可以打破规整感；一页里用几种元素即可，过多会显乱。
- **结构变化**：相似的版式骨架连续多页使用容易显得单调，可以按情节和情绪更换结构（例如主格位置、分栏方向、横竖对比）。
- **情绪匹配**：抒情、紧张或高潮场景可用大格、留白或满版；信息密集的对话段适合拆成多个中小格。

### 标题与招牌：只给方向，不规定细节

漫画标题、店铺招牌、海报字、logo 这类需要设计感的画面文字，**不要把字体、字号、字距、排版方式全部写死**——规定得越细，模型越容易把字画糊。给一句方向性的英文，让模型自由发挥设计即可：

- `Ornate stylized japanese manga title logo in bold typography`
- `charming hand-painted cafe signboard with decorative lettering`
- `retro neon shop sign, clean stylized lettering`

### 出血

出血格可以超出画布，人物或背景顶满边缘，是制造「一页一张大图」效果的主要手段；整页满版用 `bleed`。它和相邻格之间不必留死板的空隙：

- `bbox` 可以稍微压过相邻格 12–40px，让大格「压」在小格上，版面更有层次。
- 压过去的那一边要在 `desc` 里写明渐变，哪边需要渐变就写哪边，例如 `soft bottom gradient`、`soft left gradient`；只写 `gradient` 即可，不要指定颜色。

### 破框

破框指**人物压到相邻那一格**：不是格子出血，也不是冲到空白纸上（那块纸本来就没内容）。

写成独立的 `character` 项，`bbox` 故意越过格线约 100–220px，`desc` 写 `in the PANEL TWO and broken out to the PANEL ONE` 之类的短语，模型就会把他的身体画在邻格之上、格线从他身后过。

前提：相邻那格是**同一个场景**。头发、腿、手臂、肩背都行；破框太多容易让画面分散，通常作为点缀。

```jsonc
// 上格从 y=8 开始，人物框从 y=548 起 → 越过格线进入上一格
{ "type": "character", "id": "ch_souta", "ref": "souta", "bbox": [412, 548, 880, 1120],
  "desc": "in the PANEL TWO and broken out to the PANEL ONE" }
```

### 嵌格（inset）

嵌格是叠在主格之上的小格，作为**第二个时空的窗口**，而不是放大镜——大图里已经有的东西（脸、手、身体局部）不必再开嵌格去特写，那一格等于白占地方。

两个常见用途：

- 大图展示进行中的动作，嵌格展示稍后的状态或另一个视角（例如大格是背影，嵌格给正面视角）。
- 大格承担环境或主视觉，嵌格负责交代剧情；也可以有一连串两到四个嵌格讲故事。

写法与要点：

- 在 `panel` 的 `desc` 中说明 `a small inset panel lying on top of PANEL ONE at its upper right, framed by a thin black border`。
- 尺寸不要太小气：约 256×350 起较清晰，可以更大；嵌格同样可以放台词气泡，跟普通格一样。

```jsonc
{ "type": "panel", "id": "pn_inset", "bbox": [624, 120, 880, 520], "frame": "border",
  "desc": "PANEL TWO, a small inset panel lying on top of PANEL ONE at its upper right, framed by a thin black border." }
```

- 嵌格与主格配合时，可以通过破框让大格的角色伸进嵌格，避免大格人物被遮住。

### 同格双视角

同一格内同时呈现两个机位，共用一个画框、中间不画分割线。常见用法是一格同时给「脸」和「动作/局部」，信息量更高：

```
shown in TWO views that share one single frame, no dividing line between them:
the FIRST view is a close-up on her face;
the SECOND view is a close-up on her hands holding the object, no face in it.
```

### 构图：人物与背景

- **人物占比**：主格中人物占画面比例较高（约 70–90%）时更有冲击力，镜头贴近脸、上半身或局部；全身远中景更适合交代地点或关系。
- **镜头**：

| 情形 | 写法 |
| --- | --- |
| 双人动作 | `camera: medium`，`desc` 写 `side view, full body` |
| 单人表情 | `camera: close`，`desc` 写 `upper body` |
| 局部/器官特写 | `camera: xclose`，适合放在尺寸足够大的格子，`desc` 写 `no faces`；小格中使用容易糊成一团 |

**补充 tag 与构图对应**：

| 想要的效果 | 加什么 tag |
| --- | --- |
| 更近、更压人 | `upper body`、`feet out of frame` |
| 七分身 | `cowboy shot` |
| 低角度压迫感 | `from below` |
| 摇晃、不稳 | `dutch angle` |
| 逆光剪影 | `backlighting`、`see-through silhouette` |

### 背景分层：完整环境只留给少数格

不必每个分格都画复杂背景。**一页里挑少数几个真正需要环境的格子**写完整背景就够了——交代地点、用背景渲染情绪或气氛（如温馨、紧张、孤寂）、背景特写都可以；如果每一格都要求同一套复杂背景，模型反而容易画花，或者前后对不上。

- **多个格子都要画背景**：在提示词里把要出现的背景元素写明确，并注明各格保持一致，例如 `the same cream sofa and large window, consistent room layout across PANEL ONE and PANEL TWO`。
- **其余人物格不画远处背景**：直接用一句简单背景描述，把背景交给模型自由发挥。
- **只画人物和必要的近景物体**：角色坐在椅子/沙发上、从包里或抽屉里拿东西时，只画角色加上那把椅子、那个包或抽屉等必要物体。
- **纯白也可以**：需要完全突出角色或做夸张反应时，写成 `PLAIN WHITE BACKGROUND with no background detail at all`。

### 多格页面的实用经验

- **局部特写用 `native`**：眼睛、嘴唇、手、衣褶等放大格写成 `native`（`label: text` 或 `label: object`），`caption` 以 `Extreme close-up inset showing ONLY the …` 开头，可避免被当成「要画一个人」而多出人物。
- **同格双人拆两个 `character` 框**：两个 `bbox` 的 X 之间留约 30–140px 空档，`desc` 写 `standing far apart on opposite ends of the panel`，比挤在一个框里更可控。
- **并排小格对齐上边界**：左右并列的两格让 `bbox` 的 `y1` 取同一值，可减少其中一格的人物跨进邻格。
- **小格用半身景别**：小格写 `waist-up medium shot` 或 `thigh-up medium shot` 比 `full body` 更稳定，后者容易被压成四头身。

---

## 8. 文字与气泡

### 台词

- 口语化，使用省略号、心号、断句传达情绪：「不行了……别再顶那里了……」
- 一句话交代一个信息；句子较长时用 `\n` 分成短列，有利于竖排生成和排版。
- 情绪主要通过标点和断句表达，而不是堆砌形容词。
- 文字大小由气泡 `bbox` 决定，不需要在提示词里写像素大小等文字尺寸信息。

### 竖排与横排

- 竖排是默认排版（页面 `vertical: true`），由页面或项目的阅读方向决定。
- 竖排里数字写成汉字（如「三十」「一百二十」），人名中间不加半角空格。
- 只有画面内的手机屏幕、书页等才用横排，并通过 `native` 写明 `HORIZONTAL lettering`。

### 气泡的形状与大小

- 竖排气泡通常**窄而高**更利于排版与生成（宽约 80–100、高约 150–300 是常见范围，按实际文字量调整）；横向铺开的气泡容易压住画面主体。
- 气泡形态由 `kind` 决定（对话、喊叫、内心、旁白、拟声词等，见 `FORMAT.md`）。
- 拟声词（`sfx`）作为图形元素处理，可以直接压在动作部位上，允许跨格。

---

## 9. 中文备注（`note`）

- 每个 item 的 `note` 使用中文，一句话说明「这一格在做什么」：谁在做什么、这格的作用、关键道具。
- `note` 不进入提示词，只给人看；网页画布上优先显示它，方便用户理解。
- 用户提修改意见时，可以先更新 `note` 让意图清楚，再调整 `desc` 里的具体画面。
- 只有需要完全接管某一格提示词时才填写 `caption`（填写后其他字段全部让位，边框和画风也需要自行写清，见 `FORMAT.md`）。

---

## 10. 人物一致性

通常只需要给主要角色建角色表（`manga character add`）；路人和背景人物可以直接写在各自格子的 `desc` 里。

### 没写死的属性容易漂移

未被固定的属性容易每次重新生成：没写瞳色时颜色可能变化，只写 `long` 可能忽长忽短，衣服没写清版型会每次不同。遇到「同一个人画得不一样」，先逐项检查哪些可变量没有写清，再补充描述。

### tag 与自然语言

模型对 danbooru 类 tag 的响应通常更稳定；**不要求纯 tag**，tag 与简短自然语言结合也可以。把度量类的长句换成常见 tag 通常更可靠：

| 想表达 | 可改写为 |
| --- | --- |
| 头发到腰 | `long hair` / `very long hair` |
| 齐肩短发 | `bob cut` |
| 眼睛颜色 | `grey eyes` |
| 磨边裤脚 | `frayed hem` |

### 角色表写法：基础 look + 变种

- **基础 `look`**：只放永久不变的特征——年龄、发型与刘海、瞳色、肤色、体型等。
- **变种 look**：每套服装或状态做一个变种，只写差分（衣服名称与状态、裸体、制服、睡衣等）。
- 把衣服放进基础 `look` 会导致每换一次装就要改整个角色或复制新角色，进而造成脸和头发不一致；使用变种可以让基础设定始终唯一。

示例：

```text
基础 look：
Hair: long hair, straight hair, silver hair, blunt bangs, past the waist.
Eyes: narrow eyes, grey eyes.
Skin: pale skin, mole under eye.
Body: slim waist, large breasts, long legs.

变种 look：
Clothes: grey zip hoodie worn open, white ribbed camisole, denim shorts, barefoot.
```

### 辨识标记（可选）

痣、`ahoge`、固定发饰、眼镜、耳环、疤痕等标记可以帮助模型在不同页面锁定同一个人，但并非必需；需要加强一致性的角色可以按需选 1–2 个。分格 `character.desc` 只写位置与姿势，外貌由角色表带入，不必重复。

### 人物参考（SnapRef）

项目开启 `useRefs` 后，可以给角色或变种生成参考人设图，渲染时根据页面 `cast`（右栏「本页角色」）自动注入：

- **基础图**：`manga character ref generate --id 角色`，生成放大半身 + 三视图；`look` 只写永久外貌。
- **变种图**：`manga character ref generate --id 角色 --variant 变种`，角色已有基础图时会参考基础图生成。
- **按需生成**：跨页复用、复杂服装、容易画错的小配饰适合生成参考图；普通的一次性换装可以只用 `look` 文本即可。
- **页面选择**：`page.cast` 选择 `ref` + `variant`；变种没有参考图时会回退到角色基础图；同页同一角色出现多个变种时只取第一次出现的变种。
- **每页微调**：网页右栏「本页角色」里，每张用到的参考图有独立的权重滑块（0–2，存 `cast[].weight`）；底部有页面级 `fidelity` 滑块（0–1，存 `page.fidelity`）。两者都只影响当前页，不填/点重置时跟随参考图默认权重（1）、项目 / 全局设置或工作流默认；切换变种时该角色的页面权重会恢复默认。
- `manga render --no-ref` 可临时关闭参考图。

细节与参数见 `FORMAT.md`、`CLI.md`。

### 发型

发型是跨页识别同一角色的重要锚点：在 `look` 里固定写准确的 tag（长度 + 造型 + 刘海或发饰），并保持同一串字面。

完整的发型词库、分组与别名对照见 **`references/HAIR.md`**。

### 其他注意事项

- **否定式服装描述容易反效果**：写 `NO white collar` 可能反而画出白领；要排除某样东西，正面写它应该是什么，或把区分特征放进对应 `character` 项。
- **提示词里的名字写罗马音**：汉字可能被模型当作画面上的文字；台词里称呼角色仍用中文。

---

## 11. 修图还是重画

配置了编辑模型时，页面上的小问题可以用 `manga edit` 处理。编辑模型会参照原图重画，适合**不改大布局**的修改；涉及构图变化时建议重新 `render`。

| 适合修图 | 适合重画 |
| --- | --- |
| 气泡尾巴指错人、多了尾巴 | 改机位、视角、景别 |
| 多一根手指、多一只手 | 换人、换脸、换装成另一个人 |
| 台词模糊、错字 | 改分镜格数、移动格子、改构图 |
| 删除画面中的某个物体 | 大改姿势、增加角色 |
| 彩色转黑白 | 整页重画 |

```bash
node manga.mjs edit --page 1 --prompt "把左上角气泡的尾巴删掉"
```

- 一次把需要修改的地方写进同一句提示词。
- 在网页里可以用方框、圆圈或画笔圈出要改的区域，模型只改圈内；不圈时整页都可能被改动。
- 尽量从渲染版修改：反复在修图版上继续修会逐渐偏移格线和画质；界面会提示推荐使用的版本。
- 位置描述准确：「左上角的气泡」「第三格右边那只手」「第二格她的外套」。
- 改歪时可以从历史换回上一版，或重新 `render`。

---

## 12. 排查

| 症状 | 可能原因 | 处理方向 |
| --- | --- | --- |
| 一格画成三个人 / 多出一个人 | 同一人物在 `panel.desc` 和 `character.desc` 重复出现 | 人物只留 `character` 项，`panel` 只写环境 |
| 多人参考时人物生成不对（串人 / 特征错位 / 漏特征） | 多个参考图同时注入时，单靠参考图不够稳定 | 在角色框的 `desc` 里也写一下人物特征，注意只写画面里出现的内容（比如只出现上半身，就不要写裙子、裤子等未出镜特征）；如果是全身，可以尝试把「角色提示词位置」设为「当前」 |
| 气泡尾巴连到别人 | 气泡贴近别人头部，或说话人不在画面却用带尾气泡 | 拉开距离；画外音改 `speech-notail` |
| 画面出现无关文字 | `desc` 中有解释性句子，或海报允许文字 | 删掉解释性文字 |
| 提示词越写越长仍画不对 | 一个框承担了太多控制目标，相比于给提示词打补丁，多拆一些 item 来确定位置才是更好的选择 | 拆成多个 items 项，各自固定位置与动作 |
| 黑白页出现彩色 | `scene`、`desc` 或角色 `look` 混入颜色词 | 全部换成明暗词（§4「黑白页」） |
