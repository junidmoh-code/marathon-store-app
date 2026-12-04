# Concrete fixed plates (Junid, 30 Nov 2026)

> The background is never touched or regenerated. Only the product changes.

## What a Concrete photo is

1. **One Gemini call** steams and cleans the garment onto plain white. The prompt is the live garment
   steam prompt (`GARMENT_STEAM` in `functions/lib/style-kit-catalogue.mjs`), word for word, followed only by
   where to put the garment: on white, with no hanger or stand.
2. **Code** does everything else (`functions/newArrivals/studio/concrete.mjs`):
   - It cuts the garment out of Gemini's white photo. It uses the background-removal matte, or a flood of the
     white background if the matte fails.
   - It scales the garment **uniformly**. Nothing is stretched, so the width:length ratio is kept.
   - It hangs the garment from the plate's hanger. The garment's top goes where the reference garment met its
     hanger, and the garment stays inside the hang box.
   - It adds a soft drop shadow.
3. **The background is the approved plate's own pixels.** Only the soft shadow next to the garment darkens
   them. The file is JPEG q95 with 4:4:4 chroma; in the tests the background differs from the plate only by
   that encoding, a mean of under 2.5 levels out of 255.
4. **No automatic check and no retry.** Junid approves every photo himself, as for Marathon photos. If the
   garment cannot be cut out, for example when a set's two pieces came back touching, the call is reported as
   paid and failed. Gemini's white photo is never stored as the product photo. It is kept only as a side
   thumbnail (`gen_<ts>-steamed-white.jpg`).

| Plate | Stand | Made from | Used for |
|---|---|---|---|
| **PLATE-SINGLE** | single vertical post, one wooden hanger | the pink pants photo | one-piece items |
| **PLATE-SET** | T-bar, two wooden hangers | the black tracksuit photo | two-piece sets (tracksuits, co-ords): the top on the left hanger, the bottom on the right, at one common scale |
| **PLATE-BAG** | raw concrete cube plinth in front of the grey concrete wall | the bag on the plinth photo | bags, and — until they have their own plate — caps, beanies and every other accessory: the product stands centred on the plinth top |

Footwear (and any category with no plate) with Concrete chosen is refused in plain words, and nothing is generated.

## Bags, caps and accessories: PLATE-BAG (Junid, 30 Nov 2026)

> "The bag sits centred on a raw concrete cube plinth in front of the same grey concrete wall, soft even light.
> The background is a FIXED plate. Only the product changes."

- **Which plate** — `concretePlateFor(product)` in `concrete.mjs`: clothing → `single` / `set` as before; the
  accessory category keys (`bags`, `caps-beanies`, `fitted-caps`, `visors`, `sunglasses`, `belts`, `wallets`,
  `perfumes`, `watches`, `chains-bracelets`, `gloves`, `accessories`) → `bag`; footwear and the rest → a refusal.
- **Own plates later** — each standing key belongs to a House Styles group (`bags`, `caps`, `accessories`,
  `STANDING_GROUP`). Adding e.g. `PLATES.caps = { …, stand: true, groups: ["caps"] }` is all it takes: the loader
  (`plateCandidates`) then tries the product's own group plate first and falls back to PLATE-BAG when it is not
  approved. Only PLATE-BAG exists today.
- **The product photo** — one Gemini call with `PRODUCT_CLEAN`: the exact product (shape, colour, material, logos,
  hardware, straps) cleaned of dust, lint and creases, front view, upright, standing as on a shelf, whole and
  centred on pure white (aspect 1:1). Then code: the same cut-out as clothing (white flood, the matte as fallback),
  trimmed, and `composeOnPlate` kind `"standing"` — **uniform** scale to fit the plate's box, centred across, its
  **bottom on the box bottom (the plinth top)**, a contact shadow on the plinth and a faint drop shadow. Every other
  pixel is the plate's own.
- **The plate** — `platePrompt("bag")`: the same photograph with the bag (and its tag and shadow) removed, the
  empty plinth top and the wall continued, everything else unchanged. `measureSpec` finds where the bag stood; the
  box's bottom is the plinth top. The default (unmeasurable photo) is box left .27 right .73 top .33 bottom .69.
- The record is the same as for clothing: `style: "concrete"`, `plate: "bag"`, `plateVersion`, `kind: "standing"`.

## Making a plate (once, on House Styles) — upload = plate + one test photo

**Where:** House Styles (`#house-styles/concrete`, from the iPhone) → **Concrete**:
- **Clothing** — two buttons: **Single piece (pink pants on the post)** and **Two-piece set (black tracksuit on the T-bar)**;
- **Bags** — one button: **Bag on the plinth**.

(The same plate cards also show on Shopify Publishing → Concrete → House Style.)

**Uploading through one of these buttons is the intent — no extra tap:**
1. the photo is stored on House Styles (`houseStyles` add, Concrete › Clothing / Bags);
2. `concretePlates` **make** runs for that plate (`refPath` = the stored photo). One Gemini call removes the product
   and keeps the stand / hanger(s) / plinth (`platePrompt()`); the result is cropped to the reference's exact shape
   and stored lossless as `products/concrete-plates/{single|set|bag}/plate-<ts>.png`, Junid's photo beside it as
   `source-<ts>.jpg`;
3. `concretePlates` **test** makes ONE test photo on the new **draft** plate: the real Concrete pipeline for a sample
   product (one paid Gemini call; its cost is shown). The sample is picked from the Black Friday campaign's own node
   (`bf_campaign_2026/items/main`, then `picks`; real bags first for PLATE-BAG) — a product whose category routes to
   that plate and that has a photo; only that product's own record is read. The result is stored **only** on the
   plate record, `/config/concrete_plates/{which}/draft/test = { url, path, whiteUrl, pid, name, at, costZar }`, and
   under `products/concrete-plates/{which}/test-<ts>.jpg` — never on the product, the BF card, New Arrivals or Shopify;
4. the page shows the draft plate and its test photo side by side, with **Approve plate** / **Remake** (Remake
   also makes a new test photo) / Discard, and *Make test photo* if the test failed.

**Measuring where the garment hung.** The code compares the reference with the plate: they are the same
photograph, with and without the garment. The difference is where the garment hung. That box is drawn
dashed over the plate on the page (on screen only), labelled *garment* or *top* / *bottom*. If the photo
cannot be measured, a default place is used and the page says so.

**Approving.** The new plate waits until Junid taps **Approve plate**. Only the approved plate is ever used.
Before he approves one, Concrete photos of that kind are refused.

**Remaking.** **Remake plate** makes a new plate from the same photo; *New reference photo…* makes one from a
new photo. Either way the new plate waits for approval, and the approved plate stays in use until then. The
previous approved plate is kept under `previous`.

**Data and functions**
- `/config/concrete_plates/{single|set|bag}` = `{ approved, draft (with its test), previous, making }`. It is written only by the
  `concretePlates` callable through the Admin SDK, so **no database rule is needed** and
  `database.rules.json` is untouched.
- Making, approving or discarding a plate: the owners only (Junid / Jafer, verified email — `lib/super-admins.cjs`).
- Approve names the plate version Junid looked at: a remake that finished meanwhile is never approved unseen.
- Only one make or test runs at a time per plate (`making.what` = "plate" | "test"), so a double tap never pays
  twice. The generation pause switch is respected by make and test.
- Discard of a draft that was the record's only field now succeeds (the empty record is removed by RTDB, which used
  to read as "nothing to discard").

## The house style chooser: Marathon | Concrete (asked at every tap)

Every Generate / Regenerate opens a small sheet, "Marathon" / "Concrete" (`src/components/shared/LookAsk.jsx`):
- the Black Friday card: the row button, Failed-retry, the long-press sheet, and bulk Generate (asked once per batch);
- the New Arrivals card; AI Studio on the Shopify product page; the Shopify Publisher's AI Photo Studio (batch and
  Regenerate); the BF Candidates card.

It opens on the product's division (`defaultLookFor`: Concrete-only products → Concrete, all others → Marathon);
Junid always picks, and Cancel generates nothing. Nothing is remembered between taps. With no approved plate at all the
Concrete button says "Upload Concrete references first" and links to House Styles (`#house-styles/concrete`). For one
product the chooser also knows the plate it needs (`concretePlateNeed`: category key, else the BF row's kind): a bag
with an approved PLATE-BAG may choose Concrete; a bag with none is blocked with "PLATE-BAG is not approved yet —
upload the bag on the plinth photo…"; footwear says there is no footwear plate.
Every photo is saved with `houseStyle` ("marathon" | "concrete"), shown as a small label on the card.

## House Styles page (`#house-styles`, owners only)

Per house (Marathon, Concrete) and group (Clothing, Concrete Bags now; Caps, Accessories, Footwear for later):
upload, view, delete reference photos and a short scene note. Storage `houseStyles/<house>/<group>/`, records in
`/config/house_styles`, all through the `houseStyles` callable (Admin SDK, no rule). Marathon's photos are kept for
reference only — the Marathon generator is unchanged. Concrete › Clothing shows PLATE-SINGLE and PLATE-SET with their
upload buttons, Concrete › Bags shows PLATE-BAG; opening a stored photo also offers "Make PLATE-… from this" (make +
test). Concrete Caps and Accessories photos are kept for their own plates later; until then they stand on PLATE-BAG.

**Marathon** is the house style exactly as it is now. The request is byte for byte what it was: no `style`
field is sent.

**Concrete** sends `style: "concrete"` to:
- `bfGenerate` and `newArrivalsStudio`, which both go through the shared generator, `studio.generate` →
  `concreteGenerate`;
- `generateProductPhotos`, which goes through `concretePlates/forProduct.cjs`. Its files go to
  `products/{pid}/concrete/`, and its proposal is marked `style: "concrete"`.

The older Concrete House Style worker on the same page (full AI photos on white) is unchanged.

## Deploy

**Functions** (by name; never a bare deploy):
```
firebase deploy --only functions:concretePlates,functions:newArrivalsStudio,functions:bfGenerate,functions:generateProductPhotos
```
(PLATE-BAG, 30 Nov 2026: the same four — `houseStyles` is unchanged.)

**Order: functions first, then hosting.** An app that sends `style: "concrete"` to an older function gets a Marathon photo (the old functions ignore the field). Every Concrete result is stored with `style: "concrete"`, its plate and the plate version.

**Hosting:** the app (House Style page and the choosers).

## Live check (30 Nov 2026, one Gemini call)

**The call.** Brown 9160# went through `concreteGenerate` with the real engine: the real matte, the real
Gemini call and the live steam prompt. Junid's Concrete reference photos are not on the Mac mini yet, so the
Marathon single fence plate stood in for PLATE-SINGLE (with the default hang box).

**What Gemini returned.** The garment steamed on white (`docs/concrete-plates/9160-brown-steamed-white.jpg`):
smooth, the wide leg kept, both buttoned flap pockets correct, the drawstrings kept.

**What the code made.** The composite is `docs/concrete-plates/9160-brown-on-standin-plate.jpg`. The garment's
width:length is **0.570** in Gemini's photo and **0.570** on the plate, so the code adds no scaling. Gemini drew
it wider than the staff photo (0.51), as it did in the 30 Nov bake-off (docs/steam-live-path.md).

**A bug this run caught, now fixed.** The first composite lost the lower legs. The background-removal matte
returns a *cropped* cut-out of at most 2048 px, which was being stretched back over the whole frame. Gemini's
white photo is now cut at full resolution by flooding away the white. The matte's own cut-out is the fallback,
for a white garment on white, and is never stretched.
