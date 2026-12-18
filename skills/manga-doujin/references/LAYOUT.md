# Layout & panel composition

How to arrange a 本子 page so it reads like printed doujinshi, not a flat webcomic.

## The page is a hierarchy, not a grid

A 本子 page has ONE dominant panel and several small support panels. Decide the hierarchy before writing any `desc`:

1. **The money shot** (dominant, 60–80% of the page): the penetration, the climax, the undressing reveal, the核心 action. This panel's `desc` gets the most detail: full body, dynamic pose, camera angle, "character fills the frame."
2. **Reaction / close-up panels** (small, 10–20% each): a トロ顔 face, an 下体特写, a hand grip, his gritted teeth. These punctuate the money shot.
3. **Beat / narration panels** (optional, small): a 画外音 line, a quiet moment, a page-turn setup.

Never make three equal strips. If every panel is the same size, the page has no focus and reads flat.

## Page archetypes (pick one per page)

- **A. Single dominant + inset close-ups** — one full-page-ish action panel, 2–3 small inset panels (face特写 / 结合部特写) overlaid or stacked at the edge. Best for the climax of a scene. *This is the reference 本子 pattern.*
- **B. Big panel + reaction strip** — dominant action panel on top 65%, a horizontal strip of 2–3 small reaction/close-up panels along the bottom. Best for build-up pages.
- **C. Diagonal escalation** — 3–4 panels of growing size/intensity arranged diagonally, largest at bottom-right (the money shot). Best for a sequence (foreplay → penetration → climax).
- **D. Full-bleed + speech** — one full-page illustration with 台词/画外音 bubbles placed over the art, no panel divisions. Best for a single iconic image (cover page, the "first time" reveal).

For the moss-manga-studio `page.json`, panels are `type:"panel"` items with a `bbox` of `[x1,y1,x2,y2]` in pixel space (canvas **768×1088**, ratio 0.706 — see `PAGE-METRICS.md` §4.6), plus `shape` (`bleed-top`/`slant-top`/`rect`), `frame` (`none`/`thick`/`border`), and `camera` (`high angle`/`medium`/`close`/`xclose`). A dominant panel = a `type:"panel"` item whose bbox covers ~60–80% of the canvas; support panels = small `type:"panel"` items at the edges. Characters and text are separate `type:"character"` / `type:"bubble"` items placed by their own `bbox`. See WORKFLOW.md for the full skeleton.

## Panel size & gutter rules

- Dominant panel: at least 600×600 (in 0–1000 space) — ideally 700×800+.
- Support panels: 200–350 wide. Small enough to read as "inserts."
- Gutters: tight. Real 本子 use narrow white gutters (the frame border). Don't leave huge gaps.
- Overlap is allowed and encouraged: a close-up inset can overlap the dominant panel's corner (use a higher `z` or place it after in the frames array).

## The money-shot `desc` formula

For the dominant panel, write `desc` as:

```
full-body <character(s)>, <body position/pose>, <camera angle>,
<what's exposed>, explicit nude, character fills the frame,
dynamic foreshortening, <expression>, detailed <body-part focus>
```

Example (cowgirl penetration, the reference pattern — two adults):
```
full-body adult woman on top of adult man, cowgirl position, her hands on his chest,
his hands on her hips, low camera angle from the foot of the bed,
both fully nude, her hair messy, トロ顔 half-lidded blown eyes, parted mouth,
he is gritting his teeth, character fills the frame, dynamic foreshortening,
detailed close view of the joined bodies at the center
```

Key phrases that defeat the model's drift toward tame/flat art:
- `character fills the frame` / `顶满画面` — forces large bodies.
- `dynamic foreshortening` / `dramatic angle` — forces a dynamic pose, not a static side view.
- `explicit nude` / `fully nude` / `uncensored` — counters censorship drift.
- `detailed close view of <body part>` — forces the close-up detail.

## SFX placement

SFX are `sfx` items (not `bubbles` — bubbles draw a tail; `sfx` renders bare hand-lettered text). Place 3–6 per page, sized large, angled to follow the motion. Put them in the dominant panel and overlapping panel edges. See R18-CODES.md for the 拟声词 library.

## Dialogue

Most panels carry a `bubble` (台词) or `narration`/画外音. Dialogue drives the scene and fills the page like a real 本子. A page with no text reads as a stock illustration; a page with 台词 + 画外音 + SFX reads as a story.