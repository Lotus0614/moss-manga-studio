---
name: manga-doujin
description: Use when creating, refining, or art-directing manga / 本子 / doujinshi pages with the moss-manga-studio pipeline (page.json → compile → render), or when the user asks about manga panel layout, R18 pose & expression codes, onomatopoeia (SFX/拟声词), character consistency across pages, or how to make a manga page feel like a printed 本子 instead of a flat webcomic. Load before authoring any R18 or narrative manga page.
---

# Manga / 本子 art direction

Make rendered manga pages read like printed 本子 (doujinshi): one dominant panel, full-bleed explicit art, dynamic poses, dense hand-lettered SFX, and expressive faces — not flat, evenly-divided, static webcomic strips.

This skill covers the moss-manga-studio R18 manga pipeline. For the project's own field reference (compile/render commands, page.json fields, the existing tag library), read `moss-manga-studio/references/R18-MANGA.md`, `FORMAT.md`, `TECHNIQUES.md` first — this skill adds the art-direction layer on top.

## The six rules (from studying real 本子)

These are the differences between a flat page and a 本子 page. Apply all six to every R18/narrative page:

1. **One panel dominates.** A single "money-shot" panel fills 60–80% of the page. The other panels are small (reaction shots, close-ups, after). Never three equal strips.
2. **Characters fill the frame, drawn large and dynamic.** Big bodies, dramatic foreshortening, twisted/arched poses (骑乘 cowgirl, 后入 doggy, 床上 arched-back). Not a small static distant figure.
3. **Dedicated close-up panels.** An 下体特写 (genital close-up) and/or 脸特写 (トロ顔 ahegao face) get their own small panel. These are the money shots — give them space.
4. **SFX everywhere.** 3–6 big hand-lettered 拟声词 per page (嘿咻 / 啪嗒啪嗒 / 滴 / 咕鸡 / 哈啊), integrated into the art as `sfx` items, not tucked in corners.
5. **Dense irregular paneling.** Multiple panels with tight gutters, mixed sizes, reaction panels between the action. Not a clean 3-row grid.
6. **Dialogue in most panels.** 台词 bubbles + 画外音 narration drive the scene. A silent page reads flat.

## How to build a page (workflow)

1. **Pick the page's spine**: what is the dominant panel? (the penetration, the climax, the undressing reveal). Everything else supports it.
2. **Read the layout patterns** in `references/LAYOUT.md` and choose a composition.
3. **Write `desc` with body-position + camera + fill** for every panel: `full-body <pose>, <camera angle>, character fills the frame, dynamic foreshortening`. Read `references/R18-CODES.md` for pose/expression/SFX vocabulary.
4. **Keep characters consistent** — read `references/CHARACTER.md` for the look strings and the nude/expression variants.
5. **Add SFX as `type:"bubble"` items with `kind:"sfx"`** (the `kind` field makes it render as bare hand-lettered text with no tail; `kind:"speech"`/`"tremble"` draw a speech bubble). See `references/R18-CODES.md`.
6. **Compile, then render**: `node manga.mjs compile --page N` (must be 0 errors), then `node manga.mjs render --page N`. Renders take 2–3 min; run in background and collect with `job_output`.
7. **Inspect the result** with `read_image` and iterate. See `references/WORKFLOW.md` for prompt recipes that reliably produce explicit art.

## Reference files (read on demand)

- `references/LAYOUT.md` — panel composition patterns, page archetypes, gutter/size rules, the page.json skeleton.
- `references/R18-CODES.md` — pose codes, expression codes (トロ顔/のろのろ), SFX/拟声词 library, body-part & 结合部 codes, explicit-desc phrasing that defeats the model's cENSORSHIP drift.
- `references/CHARACTER.md` — the two adult characters' look strings, dress-state + expression variants, cross-page consistency rules.
- `references/WORKFLOW.md` — end-to-end production, compile/render commands, prompt recipes, common failure modes and fixes.