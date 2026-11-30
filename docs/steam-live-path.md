# Garment steam on the live card: what actually runs (29 Nov 2026, evening)

Junid: regenerates on the live New Arrivals card still came back creased, although the steam-first prompt
(#1036, merged 11:09 SAST) produced smooth garments in its tests.

## 1. The trace: one real regenerate of "Renato pants brown 9160#"

One tap through the card's own path. The card's Regenerate button calls `newArrivalsApi.generate` →
`streamCallable` → `POST https://europe-west1-marathon-club.cloudfunctions.net/newArrivalsStudio` (SSE). The
trace used that endpoint, signed in as Junid's account.

| | |
|---|---|
| Product | `p1795869557297` "Renato pants brown 9160#" (categoryKey `pants`, Clothing) |
| Generation | **G-0321**, `g1795972487915`, 29 Nov 18:54 SAST, 45.9 s, R4.25 |
| Code that ran | Cloud Function `newArrivalsStudio` revision `newarrivalsstudio-00015-dek`, deployed **13:17 SAST** |
| Transport (genlog) | `streamGenerateContent (Cloud Function)`: no Mac mini worker is involved |
| Model / request | `gemini-3-pro-image`, 4K, 3:4, **`temperature: 0.5`**, thoughts on |
| Prompt version | `baseline-2026-10-02+garmentFinish (studio-2026-11-29.fidelity)` |
| Inputs sent | 1. `fence-single.png` (Junid's plate, sha256 `c04832d0…`, 1086×1448); 2. **the garment cut out of `products/p1795869557297/source_photo.jpg`** (the original staff photo, 480×640), on white: **249×468**, sha256 `b1f89aeb…` |
| After the image | **"Checking it is the same product…"**: the automatic fidelity check ran (gemini-3.7-flash) and passed it |
| Result | **Every crease still there**: the knee crumples and the leg folds are copied, some stronger than the staff photo |

The full record, with the exact prompt, is in Storage at
`products/p1795869557297/new_arrivals/g1795972487915.genlog.json`. The prompt Gemini received opened like this:

> THE FIRST RULE — THE SAME GARMENT. The result shows exactly the garment in the GARMENT PHOTO … the identical cut
> and silhouette … ONLY FOUR THINGS MAY CHANGE: (1) the background … (2) the lighting … (3) steaming — the
> wrinkles, crumples and creases from packing and handling are removed so the fabric is smooth; (4) the hang …

The garment photo's label said *"reproduce its cut, silhouette, width, length, pockets, closures, drawstrings,
seams, details and colour exactly; only its handling wrinkles go"*.

| Original staff photo | Live regenerate (G-0321, before the fix) |
|---|---|
| ![](steam-live-path/9160-brown-original.jpg) | ![](steam-live-path/9160-brown-trace-G-0321.jpg) |

## 2. What was stale or overriding

**The live functions were not stale.** The deployed source of `newArrivalsStudio`, `bfGenerate` and
`generateProductPhotos` (downloaded from `gcf-v2-sources-…/function-source.zip`) is byte-identical to main for
every file in the path: `lib/style-kit-catalogue.mjs`, `newArrivals/studio/{studio,prompt}.mjs`,
`config/generation.json`, `lib/photo-prompt.cjs`, `index.js`, `newArrivals/studio.js`.

**Main itself had moved on from the tested steam prompt.** #1037 ("fidelity gate", merged 13:14, deployed 13:17)
landed two hours after the steam merge and replaced three things the steam tests depended on:

1. **The prompt.** `GARMENT_STEAM` ("THE MAIN JOB — STEAM THE GARMENT …") was deleted and replaced by
   `GARMENT_FIDELITY` ("THE FIRST RULE — THE SAME GARMENT … reproduce … exactly"). Steaming became point 3 of
   "four things that may change". The garment label and the cut-out place note were reworded the same way
   ("reproduce … exactly", "as THE FIRST RULE above says"). This is the same "copy it exactly" pressure that made
   the 28 Nov photos copy every crease (docs/new-arrivals-photo-faults.md §5).
2. **Temperature 0.5.** The steam tests ran at Gemini's default. 0.5 makes Gemini stay closer to the input,
   creases included.
3. **An automatic check plus one automatic retry** (`studio.fidelityGate`), on every New Arrivals and Black
   Friday photo. It compares the result with the staff photo, so **a creased copy passes and a steamed
   re-rendering is the photo most at risk of failing**. A failed photo was regenerated automatically, and a
   second failure threw the photo away. That breaks Junid's rule: one tap = one Gemini call, and he approves
   by hand.

**Nothing stored overrides the code.** `aiAssistant/styleKit` has no saved `clothing` prompt (refs only) and no
`pants` kit, so the card path used the code prompt (`kind: single`, not a Style Kit). Neither item has a
per-item `method`/`provider`, so it ran Full, Gemini.

**Mac mini workers do not make New Arrivals photos.** The card's generation is the Cloud Function alone.
`~/msa-runtime` (launchd `com.marathon.newarrivals.learning` and the Shopify chain's `chainCore`) was at
`dc7a7e08` (#1035). It is behind main, but it never generates. The only file it lacks is the manual
`scripts/newArrivals/fidelityRecheck.mjs`. The group poster's old generate queue is not loaded in launchd (the
studio claim takes such requests over), and `marathon-photo-studio` / `marathon-photo-service` never touch
`new_arrivals`.

## 3. The fix (PR #1038)

- **The steam-first garment prompt is back, word for word as merged in #1036.** `GARMENT_STEAM` comes first,
  then the composition and placement, then `GARMENT_KEEP` (sewn pleats, seams, hems, pockets, drawstrings,
  straps, logos and hardware stay; nothing added; full frame; light). The #1036 garment photo label and cut-out
  place note are restored with it. The Style Kit clothing kits and the Shopify publisher get the same text.
- **One tap = one Gemini call from the original photo.** `studio.generate` no longer runs the fidelity check or
  its retry, and `studioKitDeps` no longer wires a check into generation. The check stays only for the manual
  `scripts/newArrivals/fidelityRecheck.mjs`. (One image call, `deps.image`, per tap. At transport level
  `streamImage` resends that same request once, without the thoughts setting, only if Gemini rejects that
  setting. That is an API-error fallback, not a quality retry, and it has been there since before this change.)
- **No temperature** (Gemini's default, as in the steam tests).
- Deployed by name: `newArrivalsStudio` (revision `00016`, 19:31 SAST), `bfGenerate`, `generateProductPhotos`.
  The deployed source was downloaded again and matches the branch file for file.
- `~/msa-runtime` never generates photos, and no launchd job or process runs from it any more. It was moved to
  main after the merge, so nothing needed restarting.

## 4. Proof on the live card (29 Nov 2026, 19:33–19:35 SAST)

Three regenerates went through the card's own endpoint, one tap each. These were the only Gemini calls made for
the proof. Every record says `studio-2026-11-29.steam`, a request with no temperature, `retries: 0`, and the
garment cut out of the product's original `source_photo.jpg` as input. The stream showed no check step.

Each panel shows: original staff photo | the photo the card showed before | the new live photo.

**Renato pants brown 9160#: G-0322** (before = G-0321, the trace above)
![](steam-live-path/9160-orig-before-after.jpg)
Fully steamed: every crease and knee crumple is gone, it hangs straight, and the button-flap pockets and
drawstring are kept. The colour is lighter (an acceptable shift). Two details drifted, so Junid should check
them: a centre-front fly line was added, and the knee-panel seams are gone.

**Renato pants black 2672-1#: G-0323** (before = G-0310, 28 Nov batch)
![](steam-live-path/2672-orig-before-after.jpg)
Clearly smoother than before: the big leg folds are gone and the legs hang straight. Light creasing is left
low on the legs. The drawstrings, their tips and the chest logo are kept.

**Original pants grey 9864#: G-0324** (before = G-0303, 28 Nov batch)
![](steam-live-path/9864-orig-before-after.jpg)
Smooth and straight, with the drawstring belt and pockets kept. The faint knee seam is softened.

The steam now runs on the live card. Gemini still varies from tap to tap (see
docs/new-arrivals-photo-faults.md §5), so a detail can drift. Junid approves each photo, and another tap of
Regenerate makes a fresh attempt from the original.

---

# Part 2: still creased, plus fit, pocket and proportion faults (30 Nov 2026)

Junid reported that regenerates on the live card still come back creased. He also found three new faults:
**fit** (the baggy, wide-leg 9160# pants came back as slimmer straight-cut trousers), **detail** (the green 9160#'s
buttoned flap pockets became plain slanted pockets) and **proportions** (the wide, fairly short pink 2375# came
back long and narrow).

## 5. The trace: one real regenerate of "Renato pants brown 9160#" (30 Nov, 12:16 SAST)

The regenerate went through the card's own endpoint (`POST …/newArrivalsStudio`, SSE), signed in as Junid's
account. This was one tap.

| | |
|---|---|
| Generation | **G-0330**, `g1796033744092`, 52.3 s, R4.26 |
| Code that ran | Cloud Function `newArrivalsStudio` revision `newarrivalsstudio-00016-noz` (deployed 29 Nov 19:31 SAST). That is main as of #1038; no function file has changed on main since |
| Transport | `streamGenerateContent (Cloud Function)`. No Mac mini worker or launchd job is involved |
| Request | `gemini-3-pro-image`, 4K, 3:4, no temperature, thoughts on, `retries: 0`. No check step ran |
| Prompt | `studio-2026-11-29.steam` (the steam-first prompt from #1038). The exact text is in the genlog at `products/p1795869557297/new_arrivals/g1796033744092.genlog.json` |
| Inputs | 1. `fence-single.png` (sha256 `c04832d0…`, 1086×1448); 2. the garment cut out of `source_photo.jpg` on white, **249×468, sha256 `b1f89aeb…`**: the same bytes as yesterday's G-0321/G-0322 |
| Result | **Creased again**: crumples at the knees and the shins. The fit is wide and the button-flap pockets were kept |

Gemini's own thoughts claim the opposite: *"I've confirmed the steaming of the garment is precisely executed, and
it's free of wrinkles."*

Each panel shows: the original staff photo | the cut-out Gemini is sent | the live result G-0330.
![](steam-live-path/30nov-9160-brown-trace-G-0330.jpg)

And Junid's own regenerate of the green 9160# this morning (G-0326, 11:55 SAST, the same prompt). It is smooth,
but the **button-flap pockets became plain slanted pockets** and the legs were redrawn as parallel straight tubes:
![](steam-live-path/30nov-9160-green-G-0326.jpg)

## 6. What is stopping it

**Nothing on the live path is stale or overridden.** It is the same function revision, the same prompt and the
same input bytes as the smooth G-0322 of yesterday evening. `aiAssistant/styleKit` still has no saved `clothing`
prompt and no `pants` kit, and neither item has a per-item method or provider. `~/msa-runtime` is on main
(`0275d42e`) and runs nothing that generates.

**The same request gives a smooth photo one time (G-0322) and a creased one the next (G-0330).** The current
prompt does not hold the steam reliably. It is long (≈ 4,200 characters), and its "steam" demand sits beside
many "keep exactly" demands. Gemini resolves that tension differently from tap to tap. The bake-off (§7) tests
a shorter, clearer prompt against it.

**The prompt itself pushes toward the fit and proportion faults:**

1. *"The garment hangs straight and symmetrical on the hanger … legs or sleeves falling straight down and
   parallel"* (GARMENT_STEAM). Gemini reads this as a straight-leg cut. A wide leg falls and flares; it does not
   run "parallel".
2. *"full length, centred, filling the LAYOUT DIAGRAM's box"* (the locked baseline's garment sentence) plus *"as
   large as possible, touching the box's sides or its bottom … full length, hanging straight"* (PLACEMENT). The
   framing box is 92% of the canvas wide and 66% tall. These lines tell Gemini to enlarge the garment to fill a
   box, and they mention a LAYOUT DIAGRAM that is **not sent** for garments (21 Nov). That leaves "fill the frame"
   as the only size cue, and it rewards a long garment.
3. *"pockets … stay as they are"* (GARMENT_KEEP) never names a pocket's **type, shape or position**. So a button
   flap pocket can come back as "a pocket", and Gemini drew a slanted one.

**The code does not stretch the garment.** Every step from the staff photo to the stored photo was checked:

| Step | What it does to the garment's shape |
|---|---|
| `lookbook-render.cutout` | resize `fit: inside` to ≤ 2048 px (a no-op for a 480×640 photo), matte, trim |
| `cleanCutout` | removes whole rows only (the stand under the hem), with no scaling |
| `sourceFor` | the same 6% white pad on all four sides, then `forModel` (`fit: inside` ≤ 2048, again a no-op) |
| Gemini | asked for 3:4, the plate's own shape (1086×1448 = 3:4) |
| `toMaster` | crops to the plate's shape, `fit: cover`: Gemini's 3584×4800 is already 3:4, so nothing is cropped |

So the garment Gemini receives is the original photo's own pixels at 1:1 scale, and its width:length is the
original's. The faults come from Gemini's rendering, steered by the prompt.

**The cut-out is not perfect, though.** The five test products' inputs show it:
![](steam-live-path/30nov-inputs.jpg)
- the black stand pole under the hem is kept when it is solid (grey 9864#, black 2672-1#). It hangs below the
  hem like a strap and adds false length;
- the dark stand wedge between the legs is kept at the hem (brown and green 9160#);
- the mesh between the hanger clips is kept (every one).

None of these narrows the garment. The pole is fixed in §8, because it reads as extra garment length.

**Width:length, measured.** The measure works on the garment alone: hanger, clips and stand are excluded. It
runs waistband to hem, and width is the widest the garment gets.

| Product | Original | Live result |
|---|---|---|
| Brown 9160# | 0.510 | G-0322 0.533 · G-0330 0.522 |
| Green 9160# | 0.470 | G-0326 0.517 |
| Pink 2375# | 0.432 | G-0316 0.425 (29 Nov, older prompt) |

The overall outline ratio held within about 10% (the green even came back wider). What changed is the **shape
inside the outline**. The pink's waist narrowed from 0.354 to 0.306 of its length (−14%). The legs became
straight tubes with a gap between them, where the originals have full, baggy legs. And the garment fills
three-quarters of the frame's height, so it reads as long. These are what the prompt fixes target.

## 7. The bake-off on the live card (30 Nov, 12:28–12:34 SAST): 6 Gemini calls

Both candidates had the fit, pocket and proportion rules and the new garment placement (§8). Each ran on the
real path: `newArrivalsStudio` was deployed by name with `garmentPrompt: "house"`, 3 regenerates were made
through the card's endpoint, then the same with `"master"`. Every record says the right prompt version
(`studio-2026-11-30.house` / `.master`), `retries: 0`, and the cut-out of the original `source_photo.jpg` as
input. The products were brown 9160# (the trace), green 9160# (fit and pockets) and pink 2375# (proportions).
That is within the 6-call limit, so 2672-1# and 9864# were left out.

- **house**: the 29 Nov steam-first prompt, now with "hanging naturally" and Junid's three rules.
- **master**: Junid's master prompt (1 fabric, 2 details, 3 the house presentation, 4 the result) with the same rules.

Each panel shows: original | what the card showed before | **house** | **master**.

**Brown 9160#** (before = G-0330, the trace): house G-0333, master G-0336
![](steam-live-path/30nov-bake-brown.jpg)

**Green 9160#** (before = G-0326, Junid's): house G-0331, master G-0334
![](steam-live-path/30nov-bake-green.jpg)

**Pink 2375#** (before = G-0316, 29 Nov): house G-0332, master G-0335
![](steam-live-path/30nov-bake-pink.jpg)

**Pockets, close up** (original | before | house | master):
![](steam-live-path/30nov-pockets-green.jpg)
![](steam-live-path/30nov-pockets-brown.jpg)

**Width:length** (garment only, waistband to hem; the measure is described in §6). "Waist" is the waistband's
width as a share of the length:

| Product | | Original | Before | house | master |
|---|---|---|---|---|---|
| Brown 9160# | width:length | 0.510 | 0.522 | **0.508** | 0.634 |
| | waist | 0.421 | 0.412 | 0.419 | 0.423 |
| Green 9160# | width:length | 0.470 | 0.517 | **0.460** | **0.460** |
| | waist | 0.411 | 0.405 | 0.401 | 0.402 |
| Pink 2375# | width:length | 0.432 | 0.425 | **0.425** | 0.498 |
| | waist | 0.354 | 0.306 | 0.346 | 0.367 |

(Brown master's top edge is measured just under its waistband, which inflates its ratio by about 5%. Its real
figure is nearer 0.60.)

**Verdict, garment by garment:**

| | house | master |
|---|---|---|
| Brown: creases | ✗ knee and shin crumples still there | ✓ smooth, steamed |
| Brown: fit / pockets | ✓ wide; flap pockets with buttons | ✓ wide; flap pockets with buttons. ✗ added belt loops, a front button and an elastic-look waistband |
| Green: creases | ~ smoother, knee seams still puckered | ~ smoother, crinkle texture and knee puckers remain |
| Green: fit / pockets | ✓ wide. ✗ the left flap pocket drawn slanted | ✓ wide; **both buttoned flap pockets right** |
| Pink: creases | ✓ smooth | ✓ smooth |
| Pink: details | ✗✗ **the leopard print is gone**: solid pink | ✓ print, cargo pockets, D-rings, knee tucks all kept |
| Proportions | ✓ within 2% on all three | green exact; brown and pink came out **wider and shorter** (+15–20%), the opposite of the old stretch |

**Winner: master.** Junid asked for the prompt that removes creases best while keeping every detail. Master
steamed brown and pink smooth where house left brown creased. And master kept every detail that decides a
sale, while house lost the pink's whole print and reshaped a green pocket. House's one clear win is
proportions. Neither candidate stretched anything long and narrow any more. Master's brown and pink came out
somewhat wider than the originals, so Junid should look at the width when he approves. Master also added
belt loops and a front button to the brown pair, which Junid rejects on sight.

**The hanger.** In both pink results the hanger came out black. The pink cut-out loses the staff photo's
hanger (the matte drops it), so Gemini has no hanger to copy. The shipped prompt now names the house hanger:
"a light natural-wood hanger". That one phrase is the only wording not tested in the bake-off, because the
6-call limit was used up.

## 8. What shipped

- **The live garment prompt is master** (`GARMENT_PROMPT_LIVE = "master"`, generation.json
  `garmentPrompt: "master"`). The Style Kit clothing kits and the Shopify publisher send the same words. The
  house candidate stays in code, so switching back is a one-word config change plus a deploy.
- **The garment PLACEMENT** (`garmentPlacementText`, both candidates) keeps the same framing box, now as a
  limit. The garment is scaled uniformly at its own proportions, with natural space around it. Gone: "as large
  as possible, touching the box", the LAYOUT DIAGRAM that is never sent, and "hanging straight". The locked
  baseline's `placementText` is unchanged.
- **The cut-out** drops the display stand's dark, narrow pole under the hem (whole rows only; nothing is
  scaled).
- Review fixes (#1042): the pole rule counts a pale garment's half-transparent panels, so a white hem is never
  taken for a pole. Item 2 says "add or remove no product detail" rather than "nothing", so it doesn't clash with
  removing lint and tags. The Style Kit and publisher tail is unnumbered and names no hanger, because there the
  kit's references decide the hanger.
- The garment's size is no longer anchored ("as large as possible" is gone, by Junid's "leave natural space"),
  so its scale in the frame can vary a little from item to item.
- One tap is still one Gemini call from the original photo, with no check and no retry. Junid approves by hand.
