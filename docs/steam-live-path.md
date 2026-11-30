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
