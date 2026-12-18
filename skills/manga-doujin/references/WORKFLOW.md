# Production workflow (moss-manga-studio)

End-to-end: author a page → compile → render → inspect → iterate. Commands run from `moss-manga-studio/`.

## The loop

1. **Plan the hierarchy** (read LAYOUT.md): pick the dominant panel + support panels.
2. **Author `pages/pNN.json`** (skeleton below). Characters come from `project.json` `characters` (read CHARACTER.md); the compiler injects their `look`.
3. **Compile**: `node manga.mjs compile --page N`. Must return 0 errors. Fix any `error` before rendering (empty desc, out-of-bounds bbox, unknown type).
4. **Render**: `node manga.mjs render --page N`. Takes 2–3 min — run as a background job and collect with `job_output` (wait:true). The image lands in `data/projects/<slug>/images/<sha>.png`.
5. **Inspect**: `read_image` on the output PNG. Check: is the dominant panel dominant? Are bodies large/filling the frame? Are SFX present and legible? Are faces expressive? Did characters drift?
6. **Iterate**: fix the `desc`/`bbox`/`kind` and re-render. Expect 2–4 iterations to reach 本子 quality.

## page.json skeleton (exact schema)

```json
{
  "id": "pNN", "index": N, "title": "…", "rev": 1, "version": 1,
  "size": [768, 1088], "style": "color", "vertical": true,
  "scene": "<|background_setting|>\n<dim bedroom, nightlight, rumpled sheets…>\n<|/background_setting|>\n<|layout|>\nLAYOUT AND STORY: PANEL ONE is the DOMINANT panel filling four fifths of the page, bleeding off the top edge… PANEL TWO is a small inset at upper right… PANEL THREE is a thin sliver at the bottom…\n<|/layout|>",
  "note": "中文一句话：这页画什么（给人看的，不进提示词）",
  "items": [
    { "type": "panel", "id": "pn1", "bbox": [0,0,768,1004], "shape": "bleed-top",
      "frame": "none", "camera": "high angle",
      "desc": "PANEL ONE, the DOMINANT panel…, full-bleed explicit illustration, 1boy 1girl hetero, <pose>, BOTH BODIES CRAMMED EDGE TO EDGE…, PLAIN WHITE BACKGROUND…, no text other than the given lettering",
      "note": "大格：…" },

    { "type": "character", "id": "ch1", "ref": "suwan", "variant": "nude",
      "bbox": [80,20,700,560],
      "desc": "CHARACTER ONE - SU WAN (NUDE), inside PANEL ONE, <pose/expression/sweet detail>, her body filling the panel edge to edge",
      "note": "苏晚：…" },

    { "type": "character", "id": "ch2", "ref": "chenmo", "variant": "nude",
      "bbox": [150,400,680,990],
      "desc": "CHARACTER TWO - CHEN MO (NUDE), inside PANEL ONE, <pose/expression>, his body filling the panel",
      "note": "陈默：…" },

    { "type": "bubble", "id": "fx1", "bbox": [290,470,430,560], "text": "咕啾", "kind": "sfx",
      "desc": "PANEL ONE, big hand-lettered SFX at the point of joining, brush strokes", "note": "拟声词" },

    { "type": "bubble", "id": "tb1", "bbox": [40,770,220,990], "text": "我陪着你疼。", "kind": "speech",
      "desc": "PANEL ONE, SPOKEN BY CHARACTER TWO - CHEN MO, tall narrow speech bubble", "note": "台词" }
  ]
}
```

### Field rules
- `bbox` = `[x1,y1,x2,y2]` pixel coords, canvas 768×1088. Must be in-bounds and non-degenerate.
- `type:"panel"` → `shape` (`bleed-top` = bleeds off an edge, `rect`), `frame` (`none`/`thick`/`border`), `camera` (`high angle`/`xclose`/`close`/etc.), `desc`, `note`.
- `type:"character"` → `ref` (character id from project.json), `variant` (e.g. `nude`/`night`/`home`/`shirtless`), `bbox`, `desc`, `note`. The compiler injects the look; the `desc` adds pose/expression only.
- `type:"bubble"` → `text`, `kind` (`sfx`/`speech`/`tremble`), `bbox`, `desc`, `note`. The `desc` must name the panel and (for speech) the speaker: `SPOKEN BY CHARACTER ONE - SU WAN`.
- Every item needs a Chinese `note` (human-readable, not sent to the model).
- `scene` `<|layout|>` section must describe the panel hierarchy in prose — it drives the overall composition.

## Prompt recipes that reliably produce explicit 本子 art

- **Force scale**: `BOTH BODIES CRAMMED EDGE TO EDGE filling nearly the entire panel with no margin`, `character fills the frame`, `顶满画面`.
- **Pin the age as adult**: `adult woman` / `mature female` / `adult man` / `mature male`. Every character on the page is an adult — never render a minor.
- **Force explicitness**: `completely nude uncensored`, `explicit`, `1boy 1girl hetero`, then name the act + body parts (`sex vaginal cowgirl`, `pussy penis joined deep`).
- **Force dynamics**: `high dynamic angle`, `dynamic foreshortening`, `her whole torso raised and back arched`, `thrusting`.
- **Kill background noise**: `PLAIN WHITE BACKGROUND with no background detail at all` (or `PLAIN DARK BACKGROUND`) so the model spends tokens on bodies, not scenery.
- **Control text**: end panel descs with `no text other than the given lettering` so the model doesn't invent garbled text; put all text in `bubble`/`sfx` items.
- **Expression**: `breathless torokao expression`, `rolling eyes half visible, tongue tip out, tears spilling, drooling slightly, blushing hard` (ahegao); `jaw clenched eyes half shut, sweat shining` (his).

## Common failure modes → fixes

| Symptom | Cause | Fix |
|---|---|---|
| Page looks like flat, tame webcomic | No dominant panel; equal strips; timid desc | Re-read LAYOUT.md; make one panel 60–80%; add `CRAMMED EDGE TO EDGE`, `dynamic angle`, `explicit uncensored` |
| Bodies small / distant | desc lacks scale words | Add `character fills the frame`, `顶满画面`, `high angle`, `xclose` camera |
| Characters drift (wrong hair, wrong build, extra clothes) | base look not injected / variant wrong | Use `ref`+`variant` from project.json; add `adult woman` / `adult man` / `no clothing`; re-render |
| Garbled / invented text on art | model writing its own text | Add `no text other than the given lettering`; keep all text in items; use common 拟声词 |
| SFX has a speech tail | used `kind:"speech"` instead of `sfx` | Set `kind:"sfx"` |
| Compile error | empty desc / out-of-bounds bbox / unknown type | Fix the reported field; bbox in [0,768]×[0,1280], x2>x1, y2>y1 |
| Render tame despite explicit desc | too many competing tokens | Simplify scene desc; `PLAIN BACKGROUND`; put explicit detail in the character/panel desc, not the scene |

## Style LoRA: when the page is right but flat

If the layout and the whites are correct and the render still looks like clean digital flatting
rather than printed 本子, the gap is **style, and style lives in the weights, not in the prompt**.
Measured on one fixed `p01.json`: no LoRA gives `mid 0.550` (washed grey, 0.02 over the ceiling),
`Anime-seinen s=1.3` gives `mid 0.532 / dark 0.117 / mean 201.7` — the closest of the four variants
to the target band (paper still 0.008 short, so treat it as "closest", not "passing").

Setup (ComfyUI node graph, then `workflow save`) and how to pick strength:
`novel-manga-storyboard/references/STYLE-LORA.md`.
A LoRA does **not** fix layout — panel geometry comes from `bbox`, so fix the seven rules first.

## Where the project reference docs live

- `moss-manga-studio/references/FORMAT.md` — full page.json field reference + validation invariants.
- `moss-manga-studio/references/TECHNIQUES.md` — scene/desc/版式/文字 how-to.
- `moss-manga-studio/references/R18-MANGA.md` — the canonical R18 tag library (poses, expressions, body parts, SFX).
- `moss-manga-studio/references/CLI.md` — command flags, `--json`, exit codes.

This skill's references (LAYOUT / R18-CODES / CHARACTER / WORKFLOW) are the art-direction layer on top of those.
