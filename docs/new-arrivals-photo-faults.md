# New Arrivals AI photos — the white card, the creases, and the regenerate source (29 Nov 2026)

On the 28 Nov uploads Junid saw two faults, for example "Rendition pants black 9994#",
"Renato pants black 2672-1#" and "Original pants grey 9864#":

1. some photos came back as a small garment on a **white card** with jagged, pixelated edges;
2. the garments were **creased and crooked**.

Junid's follow-up rules (29 Nov): **no automatic QA gate and no automatic retries**, because he approves every
photo himself on the card; **Regenerate always starts from the original photo**; no automatic re-run of the
28 Nov batch.

## 1. The white card: where it came from

I traced the 13 garments uploaded on 28 Nov (G-0303 … G-0315, made 29 Nov 07:12–07:20 SAST). I read
`new_arrivals/items/{pid}/generations` one item at a time and downloaded every stored photo and its source.

| | Gemini's own output (every attempt) | What we stored for the 2 white cards |
|---|---|---|
| Size | 3584 × 4779 (4K) | **230 × 475** (Rendition 9994#), **214 × 426** (Renato pink 2375#) |
| Aspect | 0.750, the catalogue's own | 0.48 / 0.50 |
| Background | Junid's fence plate, edge to edge | **pure white on all four sides** |
| Generation record | `drift.first: "same"` | `driftFallback: "cutout"` |

**Gemini never made a white card. Our own code did.** It was the automatic check-and-retry in
`functions/newArrivals/studio/studio.mjs`: `driftGuard` → `cutoutResult`, added 20 Nov (#936/#944) and used
for garments since #960. The sequence:

1. Gemini's photo failed the automatic garment check. For Rendition 9994# the check said *"the waistband,
   drawstring and metal ring detail are missing"*.
2. The automatic retry also failed: *"visible horizontal fold creases across the legs"*.
3. The guard then **cut the garment out of the staff photo** (imgly background removal), padded it with 8%
   **white** and stored that as "the photo".
4. **Staff photos are only 480 × 640**, so the cut-out of a pair of pants is about 200 × 400 px. Stretched to
   fill the card, it shows as a small garment on a white rectangle. At that resolution the matte's edge is
   stair-stepped, which is the jagged, pixelated outline.

Renato pink 2375# went the same way after a false alarm: the checker said twice that the cargo pants were "a
skirt".

**Fix:** the automatic check, its retries and the cut-out fallback are removed (Junid's rule: he approves
every photo himself). One tap makes one image call, and the photo Gemini makes is the photo on the card,
always full frame on the plate. A cut-out is never stored as a photo. Two details:

- The other automatic retry, made when the model hands back the staff photo unchanged (the "echo" retry), is
  removed too. That answer is still refused and never shown as a photo, and the card says to tap Generate again.
- Black Friday's **manual** "cut-out input" option stays. It is only ever an input sent to Gemini.

Not changed: the Shopify publisher (`generateProductPhotos` in `functions/index.js`) has its own check and
cut-out fallback. It is a separate pipeline, kept untouched by the 20 Nov brief. New Arrivals and Black Friday
both go through `studio.generate`, which is fixed here.

## 2. The creases: the steam prompt

`GARMENT_FINISH` (`functions/lib/style-kit-catalogue.mjs`) is the paragraph every garment generation carries.
It now says, in Junid's words:

- **Remove random wrinkles and creases only** (packing, storage, hanger). **Keep** sewn pleats, the pressed
  crease down a trouser leg, seams, hems, darts, panel lines, stitching and the natural fabric texture.
- **Straight and symmetrical on the hanger.** Trousers are covered too: waistband level, legs parallel, hems
  level.
- **Fidelity lock, first:** never add or remove a detail (pockets, straps, logos, hardware, buttons, prints).
  Drawstrings and straps hang as in the original, and a tied drawstring stays tied. Length and cut stay the same.
- **Colour shifts are acceptable:** there is no colour lock in the finish.
- **Full frame** on the house background: never a card, border, letterbox or pasted cut-out.

`baseline.lock.json` records the new layer text sha256 and the revision.

## 3. Regenerate always starts from the original photo

Every generation reads its source through `originalUrlOf` → `sourcePhoto.currentSourceUrl`, from the product
record at tap time. **It never uses the item's last generation** (`generatedUrl` / `generations` are never
read as a source). It does skip AI photos, but until today it only recognised **New Arrivals'** own folder
(`isGeneratedPhoto`: `products/{pid}/new_arrivals/…`).

**The bug (latent):** a product whose photo had been replaced by an approved **AI Studio** photo
(`products/{pid}/photo_proposal_…`) or a **Shopify publishing** photo (`products/{pid}/shopify/…`) had no
true original kept in `photoUrlOriginal`. AI Studio's approve can even write an AI photo there. For such a
product, `currentSourceUrl` fell through to `photoUrl` and handed **that AI photo** to Gemini as the
"original". A scan of all 424 products in the New Arrivals lanes since 9 Nov found **none in that state
today**, so no live photo was affected. The path was open, though.

**Fix:** `sourcePhoto.isAiMadePhoto` recognises every generator's output (new_arrivals, shopify,
photo_proposal_). `currentSourceUrl` and `originalUrlOf` never return such a photo. With no true original
left, the tap is refused ("the product has no photo to work from") instead of working from an AI image.

**The same bug, live, in AI Studio:** `generateProductPhotos` (`functions/index.js`, the AI Studio / Shopify
publisher callable) generated from `sourceUrl || p.photoUrl`. When it had no named source, an approved AI photo
became Gemini's input. It now uses the same source rule and refuses a product with no original left. Its
proposal records that original as `originalUrl`, so approving can no longer write an AI photo into
`photoUrlOriginal`. Its own automatic check and cut-out fallback are unchanged: that publisher is a separate
pipeline that the 20 Nov brief keeps untouched.

**Proof:** a test (functions/test/studio.test.cjs) makes 3 regenerations in a row. Between taps, the product
photo moves to the New Arrivals approval and then to an AI Studio photo with no original kept. Every image call
sends the original photo's exact bytes (sha256), and nothing but the original is ever read as a source. The
same test fails on the old rule.

## 4. The 28 Nov batch

Nothing was re-run. The items are as they were, and Junid regenerates the ones he wants. The two white-card
items (Rendition pants black 9994#, Renato pants pink 2375#) still show their stored cut-out until he
regenerates them or taps Use current photo.

## 5. The steam still did not work (29 Nov 2026, afternoon)

Junid: *"Renato pants brown 9160#" — the AI photo shows the garment pixel-identical to the staff photo, every
wrinkle in place; only the background changed.*

**Which of the three possible causes:**

1. **Made before the deploy: yes, for the photo he saw.** 9160#'s card photo (G-0309) was made at 09:13 SAST.
   The new prompt went live at 10:06 SAST (`newarrivalsstudio-00013`, `generateproductphotos-00021`), and
   nothing was generated for it afterwards. The deployed source archive was downloaded and checked: it carries
   the new text and no automatic check.
2. **A step pasting the original cut-out: no.** No step in the garment path pastes anything. The plate lock
   is footwear-only and switched off, and the Split method is not used. Gemini's own image is stored after
   one resize to the master.
3. **The prompt: yes, and this is the real fault.** With the deployed prompt (v0) re-run on 9160# from its
   original photo, Gemini still reproduced every knee crease. For 2672-1# it handed back the staff photo itself
   (difference 3.9, refused as an echo). Three things made it copy:
   - the locked baseline's *"NEVER CHANGE … materials and textures … exactly as in the photo"*;
   - the condition clause's *"creasing worn in … a permanent knee break … if you cannot tell which, KEEP IT"*;
   - the steam text sitting mid-prompt as one layer among many.

   The staff photos are shot on the same fence as the plate, so copying the photo looks like "done" to Gemini.

**Fix:**

- **Steam first.** For a garment the prompt now opens with `GARMENT_STEAM` ("The garment must look freshly
  steamed and pressed: every visible wrinkle, crumple and crease from handling is removed and the fabric is
  smooth", never copy the photo's creases, never return the photo).
- Then the composition and placement, then `GARMENT_KEEP`. It lists only Junid's protections (sewn pleats,
  seams, hems, pockets, drawstrings, straps, logos, hardware; nothing added), plus full frame and light.
- The NEVER CHANGE paragraph and the condition clause are **not sent for garments**. Footwear is unchanged.
- **The garment is sent as its cut-out on white.** This is an input only, and the photo is always Gemini's own
  rendering. With the staff photo as input, Gemini echoed it in 4 of 11 runs; with the cut-out, in 0 of 18. If
  no clean cut-out can be made, the staff photo is sent; it is never a second call. The cut-out's place note no
  longer says "this exact garment" (that wording made Gemini copy the cut-out's creases).
- The same steam-first, no-condition-clause garment prompt is used by Style Kit clothing kits and by the
  Shopify publisher (`generateProductPhotos`).

**Development testing (one Gemini call per photo, from each product's original; never written to the card):**

| Product | Old prompt (v0, live until today) | Final prompt (6 runs over 2 rounds) |
|---|---|---|
| Renato pants red/brown 9160# | every crease copied | 1 fully steamed with every detail kept; 1 fully steamed but the knee-panel seams dropped; 1 steamed with invented pressed creases; 2 smoother, but knee crumples remain |
| Renato pants black 2672-1# | handed back the staff photo | 3 of 3 clearly smoother, legs straight; 1 fully clean; drawstrings and logo kept |
| Original pants grey 9864# | mostly copied | 2 of 2 smooth and straight, drawstrings and pockets kept |

Wording tried and dropped:
- Naming the knee area ("a seam across the knee") drew Gemini's attention there: 3 of 3 runs on 9160# kept
  the knee crumples.
- A shorter "keep" sentence lost details: 9864# lost its drawstring and pockets, and 9160# got an elastic waist.

The final wording is the best balance measured. One tap is still one Gemini call, and a heavily creased
cotton like 9160# can still need a second tap of Regenerate.
