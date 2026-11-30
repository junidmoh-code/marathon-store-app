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

Clothing only. A footwear or other product with Concrete chosen is refused in plain words, and nothing is
generated.

## Making a plate (once, on House Style)

**Where:** Shopify Publishing → **Concrete** tab → **House Style** → **Concrete plates**.

**Making it.** Choose *Add reference photo → make plate* and pick Junid's photo.
- One Gemini call removes the garment and keeps the stand and hanger(s). The prompt is in `platePrompt()`.
- The photo is cropped to the reference's exact shape and stored lossless as
  `products/concrete-plates/{single|set}/plate-<ts>.png`. Junid's photo is stored beside it as `source-<ts>.jpg`.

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
- `/config/concrete_plates/{single|set}` = `{ approved, draft, previous, making }`. It is written only by the
  `concretePlates` callable through the Admin SDK, so **no database rule is needed** and
  `database.rules.json` is untouched.
- Making, approving or discarding a plate: the owners only (Junid / Jafer, verified email — `lib/super-admins.cjs`).
- Approve names the plate version Junid looked at: a remake that finished meanwhile is never approved unseen.
- Only one make runs at a time per plate, so a double tap never pays twice. The generation pause switch is
  respected.

## The house style chooser: Marathon | Concrete (asked at every tap)

Every Generate / Regenerate opens a small sheet, "Marathon" / "Concrete" (`src/components/shared/LookAsk.jsx`):
- the Black Friday card: the row button, Failed-retry, the long-press sheet, and bulk Generate (asked once per batch);
- the New Arrivals card; AI Studio on the Shopify product page; the Shopify Publisher's AI Photo Studio (batch and
  Regenerate); the BF Candidates card.

It opens on the product's division (`defaultLookFor`: Concrete-only products → Concrete, all others → Marathon);
Junid always picks, and Cancel generates nothing. Nothing is remembered between taps. With no approved plate the
Concrete button says "Upload Concrete references first" and links to House Styles (`#house-styles/concrete`).
Every photo is saved with `houseStyle` ("marathon" | "concrete"), shown as a small label on the card.

## House Styles page (`#house-styles`, owners only)

Per house (Marathon, Concrete) and group (Clothing now; Bags, Caps, Accessories, Footwear for later): upload,
view, delete reference photos and a short scene note. Storage `houseStyles/<house>/<group>/`, records in
`/config/house_styles`, all through the `houseStyles` callable (Admin SDK, no rule). Marathon's photos are kept for
reference only — the Marathon generator is unchanged. On Concrete › Clothing, open a photo and tap
"Make PLATE-SINGLE / PLATE-SET from this" (`concretePlates` make with `refPath`); both plates show below with
Approve / Remake plate.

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
