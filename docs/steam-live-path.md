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
