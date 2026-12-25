# R18 漫画：动作编排与提示词

本文件面向成人向页面，只包含成人向专属的动作编排、构图侧重、标签词库与提示词模板。

通用的版式设计（格子形态、破框、嵌格、同格双视角）、提示词结构、`desc` 分工、竖排与气泡规范、人物一致性与排查，见 **`TECHNIQUES.md`**。

---

## 1. 动作编排

成人场景通常按以下节奏展开，但不要求每场都套用同一流程：

**前戏 → 正戏 → 变化（换体位、换节奏或换位置）→ 反应特写**

- **每场戏有所变化**：可以更换主导方、节奏快慢、体位与事后反应，避免连续页面使用相同流程。
- **主导方与情绪**：先确定这场戏由谁主导、双方的心理状态是什么（强势、羞怯、逞强、温柔等），再据此选择动作与表情。
- **单页收束**：一页内的动作段落可以有起点、推进和收尾/悬念；信息或动作较多时拆到下一页。

---

## 2. R18 场景的格子运用

格子的基本形态、破框、嵌格、同格双视角的通用写法见 `TECHNIQUES.md`「版式」。在成人向页面里，可以这样按用途取舍：

- **主格 / 出血格**：留给正戏和情绪高潮。人物顶满画面（约 70–90%），镜头贴近脸、上半身或局部；人物格用纯白或简单背景，完整环境只放在少数交代地点的格子里。
- **小格 / 窄格**：适合前戏对白、反应特写或节奏穿插；小格用半身景别更稳。`xclose` 信息密度高，更适合放在尺寸足够大的格子，小格容易糊成一团，同页放太多也会互相稀释焦点。
- **嵌格**：当作第二个时空的窗口，而不是大格的重复特写——大格给进行中的动作或环境，嵌格给稍后的结果、另一个视角或状态变化后的局部。
- **同格双视角**：一格里同时给「表情」和「身体动作」（例如脸部特写 + 下半身局部，中间不画分割线），信息量高、省一格。
- **破框 / 人物 overlay**：用来突出女主角或高潮瞬间，压在格子之上；多了容易让画面散，少量使用更有力。
- **镜头分配**：女主角通常占主要画面；男主角可以用越肩、局部、背影或画外音来呈现。

---

## 3. 台词与拟声词

- **直白、淫荡、贴着当下写**：台词可以尽量露骨，围绕此刻正在发生的事和身体感受展开——哪里舒服、哪里受不了、想要什么、被逼到了什么地步；少写与当前场景无关的说明。
- **结合人物性格**：同样的快感，不同角色说法不同。傲娇嘴硬型可以口是心非、边骂边索求（「谁、谁要你停啊……只是、别太深……！」）；强势/小恶魔型可以挑逗、命令、说骚话（「再叫大声一点……姐姐就给你♥」）；羞怯温柔型可以断断续续、带鼻音地撒娇。语气、称呼和反应要符合角色关系。
- **写进情绪变化**：台词的露骨程度和语气随进度变化（前戏的试探/逞强 → 正戏的失控/索求 → 高潮的求饶或失神），不要每格都是同一种反应。
- 善用省略号、破折号、心号、喘息、断句和语气词表达喘不上气、语无伦次或嘴硬：「不、不要……那里……啊♥」「要坏掉了……别停——」
- 台词长度按叙事需要决定；竖排与气泡尺寸见 `TECHNIQUES.md`「文字与气泡」。文字大小由气泡 `bbox` 控制，不需要在提示词中写像素大小等文字尺寸信息。
- **拟声词**（`sfx`）作为画面图形使用：可以直接压在动作或身体部位上，允许跨格，例如喘息、水声、心跳声等。

---

## 4. 体位与动作 tags

| 体位 / 动作 | 推荐 tags | 合用 tag |
| --- | --- | --- |
| 正常位 | `missionary` | `lying` `on back` `spread legs` |
| 骑乘位 | `cowgirl position` + `girl on top` + `straddling` | `girl on top` 三个一起使用更稳定 |
| 反向骑乘 | `reverse cowgirl position` | — |
| 后入 | `sex from behind` + `doggystyle` | `all fours` `bent over` `looking back` |
| 站立 | `standing sex` | `standing` `leg up` |
| 压在床上 | `prone bone` / `mating press` | — |
| 乳交 | `paizuri` | `breasts squeezed together` |
| 口交 | `oral` + `fellatio` | `licking penis` `testicles` `cum in mouth` |
| 手交 | `handjob` / `double handjob` | — |
| 自慰 | `masturbation` + `female masturbation` + `fingering` | — |
| 舔阴 | `cunnilingus` | — |
| 潮吹 | `female ejaculation` | — |
| 内射 | `creampie` + `cum in pussy` + `cum overflow` | — |
| 多人 | `gangbang` / `group sex` / `multiple penises` | 配合 `3boys` `4boys` 等 |

本番插入需要成对使用 `sex` + `vaginal`，并配合 `uncensored`、`nude`、`completely nude` 等裸露状态 tag。

---

## 5. 体液与情绪

- **体液与皮肤**：`sweat` `shiny skin` `saliva` `drooling` `tears` `blush` `heavy breathing` 按场景需要添加；`shiny skin` 配合 `sweat` 使用能增强汗湿质感。
- **表情**：`ahegao`（翻眼 + 张嘴 + 伸舌，可替代下面几项）、`tongue out`、`half-closed eyes`、`rolling eyes`、`heart-shaped pupils`、`symbol-shaped pupils`。
- **主情绪**：一页可以以一种情绪为主（羞耻、沉溺、逞强、温柔等），表情、对白和动作围绕同一种情绪展开；多种情绪混杂时容易失焦。
- **事后状态**：可以用 `after sex`、`morning after` 等 tag 表达余韵。

---

## 6. 标签词库

### 6.1 正戏

| tag | 含义 | 搭配 |
| --- | --- | --- |
| `sex` + `vaginal` | 本番插入 | 成对出现 |
| `sex from behind` + `doggystyle` | 后入 | `all fours` `bent over` `looking back` |
| `cowgirl position` + `girl on top` + `straddling` | 女上 | 三个一起使用 |
| `standing sex` | 站立 | `standing` `leg up` |
| `oral` + `fellatio` | 口交 | `licking penis` `testicles` `cum in mouth` |
| `paizuri` | 乳交 | `breasts squeezed together` |
| `handjob` / `double handjob` | 手交 | — |
| `masturbation` + `female masturbation` + `fingering` | 自慰 | — |
| `missionary` | 正常位 | — |
| `cunnilingus` | 舔阴 | — |
| `gangbang` / `group sex` / `multiple penises` | 多人 | `3boys` `4boys` |

### 6.2 身体

| tag | 说明 |
| --- | --- |
| `breasts` + `small breasts` / `medium breasts` / `large breasts` / `huge breasts` | 胸部及大小 |
| `navel` `stomach` `collarbone` `thighs` | 有躯干的画面适合带上，避免身体画成平板 |
| `cleavage` `underboob` `breasts out` `covered nipples` `bouncing breasts` `nipple tweak` `armpits` | 胸部状态 |
| `pussy` `anus` `puckered anus` `cleft of venus` `spread pussy` `presenting` | 局部 |
| `penis` `testicles` `erection` `veiny penis` `large penis` | 局部 |
| `flat chest` `curvy` `plump` `wide hips` `thick thighs` | 体型 |
| `mole` `mole under eye` `mole on breast` | 痣（可作为角色特征） |

### 6.3 表情

| tag | 说明 |
| --- | --- |
| `blush` `nose blush` | 脸红 |
| `open mouth` `closed mouth` `parted lips` | 嘴部 |
| `tongue` `tongue out` `:o` `:d` `@_@` | 舌与表情符号 |
| `half-closed eyes` `closed eyes` `rolling eyes` `white pupils` `hollow eyes` | 眼神状态 |
| `ahegao` | 阿黑颜（翻眼、张嘴、伸舌） |
| `heart-shaped pupils` `heart in eye` `symbol-shaped pupils` | 心形瞳 / 符号瞳 |
| `heavy breathing` `moaning` | 喘息 / 呻吟 |
| `clenched teeth` `biting own lip` `wince` `trembling` | 忍耐 / 颤抖 |
| `looking at viewer` `looking down` `looking back` `looking at penis` `eye contact` | 视线方向 |

### 6.4 体液

| tag | 说明 |
| --- | --- |
| `sweat` `shiny skin` `sweaty clothes` `sweat stain` | 汗与油光 |
| `saliva` `wet` `drooling` | 口水 |
| `pussy juice` | 爱液 |
| `cum` | 精液（父 tag） |
| `cum in pussy` `cum overflow` `creampie` | 内射 / 溢出 |
| `cum in mouth` `cum on tongue` `facial` | 口内 / 舌上 / 颜射 |
| `cum on body` `cum on breasts` `cum string` | 身体上的精液 |
| `internal cumshot` + `x-ray` / `cross-section` | 透视剖面 |
| `ejaculation` `ejaculating while penetrated` | 射精瞬间 |
| `female ejaculation` | 潮吹 |
| `after sex` `morning after` | 事后状态 |

### 6.5 机位与姿势

| tag | 说明 |
| --- | --- |
| `pov` `pov hands` `pov crotch` `character pov` | 第一人称（`pov` 时男方通常只露出手与下身） |
| `from below` `from behind` `dutch angle` `backlighting` | 机位与光线 |
| `cowboy shot` `upper body` `full body` `feet out of frame` | 取景 |
| `motion lines` `blurry foreground` `see-through silhouette` | 动感与剪影 |
| `spread legs` `leg up` `bent over` `all fours` `on back` `lying` `kneeling` `squatting` | 姿势 |
| `arm grab` `arm held back` `arms behind back` `pinned` | 压制 |
| `bound wrists` | 捆绑（仅在剧情需要时使用） |

### 6.6 场景与背景

`white background` `simple background` `gradient background` `indoors` `on bed` `bed sheet` `pillow` `pillow hug` `window` `curtains` `classroom` `school desk` `tile wall` `night` `day`

---

## 7. 提示词骨架与模板

### 7.1 骨架顺序

| 顺序 | 内容 | 示例 |
| --- | --- | --- |
| 1 | 人数 | `1girl` `1boy` `2girls` `multiple boys` |
| 2 | 关系 | `hetero` `yuri` `solo` `solo focus` `faceless male` |
| 3 | 动作 | `sex` `oral` `fellatio` `paizuri` `masturbation` |
| 4 | 裸露 | `nude` `completely nude` `bottomless` `clothed sex` |
| 5 | 身体 | `breasts` `large breasts` `navel` `stomach` `collarbone` |
| 6 | 表情 | `blush` `open mouth` `half-closed eyes` `tongue out` |
| 7 | 体液 | `sweat` `saliva` `cum` `cum in pussy` |
| 8 | 机位 | `pov` `from below` `cowboy shot` `upper body` |
| 9 | 背景 | `white background` `simple background` `indoors` `on bed` |

组合示例：

```text
1girl, 1boy, hetero, sex, vaginal, completely nude,
large breasts, navel, stomach, collarbone,
blush, half-closed eyes, open mouth, tongue out,
sweat, saliva, pussy juice, cum in pussy,
pov, from below, cowboy shot,
white background, simple background
```

### 7.2 页面 `scene`

```text
<|background_setting|>{地点、时间、光线，一句话}<|/background_setting|>
<|layout|>
LAYOUT AND STORY: PANEL ONE is … PANEL TWO is …
<|/layout|>
```

角色表由编译器追加，不手写。`summaryCaption` 保持为空。

### 7.3 `panel` 示例

```text
PANEL TWO, the large panel across the BOTTOM,
1boy, 1girl, hetero, solo focus,
sex, vaginal,
completely nude,
large breasts, navel, stomach, collarbone,
blush, half-closed eyes, tongue out,
sweat, shiny skin, saliva, cum in pussy,
pov, from below,
PLAIN WHITE BACKGROUND with no background detail at all
```

### 7.4 `character` 示例

```text
CHARACTER ONE - RIN, inside PANEL TWO only, lying on her back, underneath him
CHARACTER TWO - SOUTA, inside PANEL TWO only, on top of her, facing her
```

外貌由角色表或参考图带入，`character.desc` 只写位置、姿势、动作与本格的特殊状态。

### 7.5 完整页面要点

- 角色 `character` 项的 `variant` 选择对应裸露或服装状态（如 `nude`、`lingerie`），没有专属参考图时会回退到基础角色图。
- 动作面板的 `desc` 按 §7.1 顺序写 tag 串；人物细节交给 `character` 项，避免同一属性在两处重复。
- 环境只放在少数格子，其余人物格保持纯白或简单背景。
- 气泡 `desc` 写位置与说话人；拟声词 `sfx` 可直接压在动作区域。
