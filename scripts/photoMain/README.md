# photoMain — generated studio photo becomes the main photo
Field: /products/{pid}/photoUrl (the one primary; history in photoHistory). No new field.
- `promote.mjs --manual` the 4 Dec reviewed list (decisions.json). `--auto` THE RULE, run every 30 min by com.marathon.photomain.
- Never promoted: keepOriginal (not recognisable), leftAsIs, social posters (price drawn in: allowed only if drawn price = today's website price; 4 Dec none of 105 products qualified except 2 sold-out ones, held).
- Auto colour guard is coarse (hue agreement <0.25 on two coloured products holds it); it does NOT reproduce an eye check.
- Rollback: `node scripts/photoMain/rollback.mjs --apply`.

## Website (5 Dec 2026, Junid 13:43: studio photo first, old photo second)
- `website.mjs` (census by default; `--apply` writes): for every product whose app main is a generated studio photo (not keepOriginal) that has its OWN publishing list, puts the studio photo first and the previous lead second, via the app's own mediaMutator on /shopify_publish/{pid}. The reconciler's live media phase pushes it to Shopify. Rollback file first (rollback/website-*.json).
- Rule: launchd `com.marathon.photomain.website` runs `website.mjs --apply` every 30 min. Off switch /config/photoMain/websiteOff.
- Rollback: `node scripts/photoMain/website-rollback.mjs --apply` (sets websiteOff, restores the old order only while the list is still the one we wrote).
- NOT done on purpose (architect review): live products with no own list (legacy fingerprint path) - writing a list could delete their current website photo. Listed for Junid. Products not yet published follow the app photo at first publish.
