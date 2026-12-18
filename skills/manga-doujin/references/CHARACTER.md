# Character consistency

Characters are defined centrally in `data/projects/<slug>/project.json` under `characters`. The compiler injects each character's `look` (+ variant `look`) when a page references them. Keep these strings stable across pages so the same person reads as the same person on every page.

> The two characters below are **adults (26 / 29)** and **not related**. Use them as a template: two adults, a stable look string, a small set of dress-state variants. Swap names/features for your own project — but keep every character an adult, and keep the look string short enough that the model does not drift.

## 苏晚 (suwan) — 26, the point-of-view character

Base look (do not alter):
```
26 years old, 1girl, mature female, long wavy black hair, side-swept bangs,
dark brown eyes, fair skin, mole under left eye, slim waist, soft curves,
long legs, adult woman
```
Signature detail: **mole under the left eye** (左眼下痣) — keep it; it's her identifier.

Variants:
- `home` (HOME): `a loose oversized gray T-shirt, the collar stretched out showing her collarbones, bare legs, barefoot` — her everyday at-home look.
- `night` (NIGHT): `a thin black slip dress, straps slipping off one shoulder, barefoot` — the evening / intimacy look.
- `nude` (NUDE): `completely naked, hair down, blushing, barefoot` — the R18 look.

R18 scene additions (write in the page `desc`, not the variant): long black hair fanned out / swinging, トロ顔 or ahegao expression, sweat on collarbone/stomach/thighs, tears, breathless parted mouth.

## 陈默 (chenmo) — 29, her partner

Base look (do not alter):
```
29 years old, 1boy, mature male, short black hair, sharp dark eyes, fair skin,
tall, broad shoulders, slim athletic build, handsome, sharp jawline, adult man
```

Variants:
- `home` (HOME): `a loose T-shirt, shorts, barefoot` — at-home look.
- `shirtless` (SHIRTLESS): `shirtless, shorts` — the bedroom look.
- `nude` (NUDE): `completely naked, short black hair` — full R18 look.

R18 scene additions: jaw clenched / gritting teeth, veins, sweat on chest/arms/stomach, eyes half-shut, hands gripping her hips / the sheet.

## Consistency rules

1. **Reference characters by id** (`suwan`, `chenmo`) + the right variant. Don't re-describe their base look from scratch each page — the compiler injects it. Only add scene-specific detail (pose, expression, sweat, hair motion) in the page `desc`.
2. **Use the variant that matches the scene's state of dress.** Intimate / R18 pages use `night` → `nude` (and `shirtless` for him before full undressing). Domestic pages use `home`.
3. **Keep signature identifiers stable**: her left-eye mole + long wavy black hair + side-swept bangs; his short black hair + sharp jawline + tall broad-shouldered build.
4. **Age/build stay fixed**: she is 26 and an adult woman, he is 29 and an adult man. If a render drifts young or slim, re-render with the variant explicitly named and reinforce with `adult woman` / `mature female` / `adult man` in the `desc` — **do not** push the model toward youth with age-narrowing phrasing.
5. **Expressions vary, features don't.** You can (and should) change expression/pose/sweat per panel; the facial features, hair, and build must not drift.
6. If a render drifts (wrong hair, wrong build, extra clothing), re-render with the variant explicitly named and add `no clothing` / `adult woman` / `adult man` to the `desc`.

## Adding a new character or variant

Edit `project.json` → `characters` (add an object with `id`, `name`, `look`, `note`, `variants`). The `name` should follow the `CHARACTER N - <NAME>` convention the compiler matches. New variants go in that character's `variants` array with their own `look`.

**Every character in a page must be an adult.** If a source novel has a minor character, age them up in the adaptation (state the change in the page `note`) or drop the character — do not render them.
