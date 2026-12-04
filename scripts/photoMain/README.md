# photoMain — generated studio photo becomes the main photo
Field: /products/{pid}/photoUrl (the one primary; history in photoHistory). No new field.
- `promote.mjs --manual` the 4 Dec reviewed list (decisions.json). `--auto` THE RULE, run every 30 min by com.marathon.photomain.
- Never promoted: keepOriginal (not recognisable), leftAsIs, social posters (price drawn in: allowed only if drawn price = today's website price; 4 Dec none of 105 products qualified except 2 sold-out ones, held).
- Auto colour guard is coarse (hue agreement <0.25 on two coloured products holds it); it does NOT reproduce an eye check.
- Rollback: `node scripts/photoMain/rollback.mjs --apply`.
