# Duplicate kids' Dunk: plan (dry run, 28 Nov 2026)

Produced by `node scripts/merge-dunk-grey-kids/plan.mjs --out scripts/merge-dunk-grey-kids/out/plan.json`.
Nothing was written. The plan uses the merge's own rule
(`functions/lib/merge-disposition.cjs` `planMerge`), so it cannot disagree
with what the merge would do.

## Per location and size: duplicate qty → original (before → after)

| Location | Size | Duplicate | Original before | Original after | Action |
|---|---|---|---|---|---|
| central | 24 | 3 | 0 | 3 | transfer |
| central | 25 | 3 | 0 | 3 | transfer |
| central | 26 | 4 | 0 | 4 | transfer |
| central | 27 | 5 | 0 | 5 | transfer |
| central | 28 | 4 | 0 | 4 | transfer |
| central | 29 | 3 | 0 | 3 | transfer |
| central | 30 | 4 | 0 | 4 | transfer |
| central | 31 | 4 | 2 | 6 | transfer |
| central | 32 | 5 | 1 | 6 | transfer |
| central | 33 | 5 | 0 | 5 | transfer |
| central | 34 | 5 | 0 | 5 | transfer |
| central | 35 | 5 | 0 | 5 | transfer |
| hub3 | 24–35 | 0 each | — | unchanged | empty cell dropped (no movement) |

Stock never moves between locations: Central's pairs stay at Central.

## Total check

Original 26 + duplicate 50 = **76 before**; original 76 + duplicate 0 = **76 after**. **Unchanged.**
No cell is counted under the original, so nothing would be written off.

## Blocked: step 3 refuses

21 open refill requests name the duplicate (see INVESTIGATION.md). The merge
would delete the Central cells those requests send from. Dealing with them,
whether by re-pointing, cancelling or letting them be sent, is a refill-request
decision, and under CLAUDE.md that decision belongs to Junid. Cancelling through the
Refill Queue's "Out of Stock" is also not neutral: the engine reads a cancel
with no reason as a human refusal (cooldown and learning).

## Step 3 result (28 Nov 2026)

`apply.mjs` ran against live data and **refused**, as it should. Nothing was
written: no stock moved and the duplicate was not merged away.

**Simplest way through, with no request change:** let Central send the 21
requests as they stand. They cover the duplicate's 50 pairs size for size, so
the pairs end up at Hub 1 and Hub 3 under the duplicate. Then run
`node scripts/merge-dunk-grey-kids/apply.mjs --apply`. It re-reads everything
and joins each hub's duplicate cells into the original's cells at that same
hub, keeping the total. It refuses on its own while any request is still open.

## Applied (28 Nov 2026, 19:38 UTC)

Junid asked for the merge to go ahead and for the references to be re-pointed.
`node scripts/merge-dunk-grey-kids/apply.mjs --apply --repoint-requests` ran from main at 3147745f.

- An earlier attempt refused at the commit step (`db.ref("")`, fixed in #1031). It wrote nothing, which a re-read confirmed.
- Merge `p1795600675612__into__p1795103464793_1795894707338`: 50 pairs moved in 12 Central cells, with 24 ledger movements (`reason: product_merge`, each carrying the note). The 12 empty Hub 3 cells were dropped.
- Original after: Central 53 (24:3 25:3 26:4 27:5 28:4 29:3 30:4 31:6 32:6 33:5 34:5 35:5), Hub 1 10, Hub 3 13. **Total 76, unchanged.**
- The 21 open requests now name the original. Only the product id changed; each also gained `repointedFrom` and a stamp. None arrived late.
- 12 barcodes repointed. The duplicate is marked `mergedInto` the original and drops out of the app. The record stays because its id is on past movements. Style code 845013100 unchanged.
- Verify passed with no problems and no notes. The reversal recipe is in `/product_merges`.
