# R18 codes: poses, expressions, SFX, body parts

Vocabulary for writing `desc` and `sfx` that produces explicit, dynamic, 本子-style art. Cross-reference the project's own tag library in `moss-manga-studio/references/R18-MANGA.md` (it has the full canonical tag list); this file is the art-direction quick reference.

## Pose codes (体位)

Write the pose explicitly in `desc`. The model responds to the Chinese/English pose name plus the physical contact description.

| 位 | English | desc phrasing |
|---|---|---|
| 传教士 | missionary | `on her back, legs open, him on top covering her, chest to chest` |
| 后入 | doggy | `on her hands and knees, arching back, from behind, him thrusting from behind` |
| 骑乘 | cowgirl | `she straddles him on top, her hands on his chest, sitting up, facing him` |
| 侧入 | spoon | `lying on their sides, spooning, him behind her` |
| 站立 | standing | `standing, her leg lifted around him, pressed against wall` |
| 六九 | 69 | `mutual oral, intertwined, upside down relative to each other` |
| 床上扭曲 | arched | `on the bed, back arched, waist lifted, hair spread` |

Always add the physical contact + camera angle. A pose name alone gives a static figure; `pose + contact + camera + fills the frame` gives a dynamic 本子 panel.

## Expression codes (表情)

The face is half the page. The two money-shot expressions:

- **トロ顔** (toro-gao, "melted face"): `half-lidded blown eyes, unfocused, parted mouth, flushed cheeks, tongue slightly out, sweat`. This is the default climax/pleasure face.
- **のろのろ / 阿嘿颜** (ahegao): `rolled-back eyes showing whites, tongue out, blushing hard, drool`. More extreme; use at the peak.
- **Gritted teeth (his)**: `gritting teeth, veins, sweat, strained eyes` — for him holding back.
- **Tearful / emotional**: `teary eyes, a tear rolling, trembling lip` — for emotional beats (the "I want to come home" vulnerability).
- **Dazed / after**: `bedroom eyes, melted, half-conscious, breathless`.

Put the expression in the dominant panel's `desc` AND in any dedicated face-close-up panel.

## SFX / 拟声词 library (as `sfx` items)

`SFX are `sfx` items, never `bubbles` (bubbles draw a tail). Write them as bare hand-lettered text. 3–6 per page, large, angled along the motion.

| SFX | meaning | use for |
|---|---|---|
| 嘿咻 / 嘿嗤 | thrusting | the penetration rhythm |
| 啪嗒啪嗒 / 啪 | slapping | skin-on-skin, impact |
| 咕鸡 / 咕啾 | squishing/wet | wet sounds, 结合部 |
| 滴 | drip | fluids, sweat, tears |
| 哈啊 / 哈 | breathing | her pants, his breath |
| 嗯啊 / 呜 | moaning | her voice |
| 心跳 / 扑通 | heartbeat | tension, closeness |
| 笃、笃、笃 | knocking | the door (non-R18 beats) |
| 窸窸窣窣 | rustling | clothes, sheets |
| 哗 | tear/undo | rushing, undressing |

Format in page.json — SFX are `type:"bubble"` items with `kind:"sfx"` (the `kind` makes it render as bare hand-lettered text, no tail). `bbox` is `[x1,y1,x2,y2]` in pixel space (canvas 768×1280):
```json
{ "type": "bubble", "id": "fx1", "bbox": [290, 470, 430, 560], "text": "嘿咻",
  "kind": "sfx",
  "desc": "PANEL ONE, big hand-lettered SFX at the point where their bodies join, wet sound, brush strokes",
  "note": "拟声词「嘿咻」大字压在结合部位上" }
```
`kind` values: `sfx` (bare lettering, no tail) · `speech` (normal bubble) · `tremble` (trembling-voice bubble) · also `thought` / `narration` where supported.

## Body-part & 结合部 codes

For close-up panels and detail focus:
- **结合部** (the joined point): `detailed close view of the joined bodies, the point of connection, emphasis on union`.
- **下体特写**: `close-up of her hips/genitals, explicit, wet`.
- **脸特写**: `extreme close-up of her face, トロ顔, sweat, flushed`.
- **手** (hands): `her fingers gripping his chest / his hand gripping her hip / sheets balled in a fist`.
- **腿** (legs): `her legs wrapped around him / tangled legs`.

Use `detailed close view of <part>` to force the model to render the detail rather than skipping it.

## Defeating censorship / tame drift

The model drifts toward tame, flat, distant art unless you push. Add these to every explicit `desc`:
- `explicit nude` / `fully nude` / `uncensored` / `no clothing`
- `character fills the frame` / `顶满画面` (large bodies)
- `dynamic foreshortening` / `dramatic angle` / `extreme close-up` (dynamic, not static)
- `detailed <body part>` (forces detail rendering)
- If a panel still comes out tame, strengthen: add `explicit`, `uncensored`, `detailed`, and name the body part + the contact explicitly.

## Text rendering notes

- Chinese text in bubbles/sfx renders, but the model may garble rare characters. Use common 拟声词 and short phrases. Verify with `read_image` after render.
- Vertical text (竖排) can garble; prefer horizontal or let the model place SFX freely.
- Bubble tails: `bubble` draws a tail pointing at a character; `sfx` does not. Use `sfx` for all 拟声词.