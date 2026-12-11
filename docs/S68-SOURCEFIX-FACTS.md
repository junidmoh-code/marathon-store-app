# S68-SOURCEFIX — facts (read-only, 11 Dec 2026)

All times SAST. Read from live RTDB with targeted queries only (product index,
push-key range, `stock_movements` by `ts`).

## G star raw 5221 grey — `p1796970181420`

**Saved:** 08:23:05 at Central, received 20 units: S 5, M 4, L 5, XL 3, XXL 2, XXXL 1
(`np_…` received movements).

**Intake auto-solve (S66, `functions/lib/intake-autosolve.cjs`):** decided automatically.
"G-Star pants to Marathon PE, 38 of 38". The pop-up showed two steps and staff confirmed
every size between 08:28:00 and 08:29:18:

| step | where | sizes confirmed |
|---|---|---|
| s1 | Marathon PE | S 2, M 2, L 2, XL 1, XXL 1, XXXL 1 (9) |
| s2 | Concrete | S 2, M 2, L 2, XL 1, XXL 1 (8) |

**What those confirmations wrote:** no stock movement. They wrote **11 refill requests**
(`refill_requests`, `createdFrom.intake: true`, `requestSource: "solve"`, `earlyRelease`
"goes to Source at once"), plus qty-0 seed cells at Marathon PE, Concrete and Hub 2:

- Marathon PE, by `raiseShopBatch` (one write at 08:28:27, `via: missing_products_solve`, `hub: hub2`):
  `-P8YmTqEPj6kuNxeHp6U` L2 · `…p6V` M2 · `…p6W` S2 · `-P8YmTqF7lXhW_pEGAAx` XL1 · `…AAy` XXL1 · `…AAz` XXXL1
- Concrete, by `confirmIntakeSize` (one per tap, `direct: true`):
  `-P8YmXOemOm6dBw__6uc` M2 · `-P8YmbQ_owRPhQ2ihCeM` L2 · `-P8Ymcx5xrcWzxFzW7x9` S2 · `-P8YmeGxvGCGCvX9yywr` XL1 · `-P8Ymf8D2aqJaordhgHV` XXL1

The Marathon PE rows are the card Junid saw ("New stock → Marathon PE · 6", drawn by
`src/components/stock/IntakeShopLanes.jsx`, S66). The Concrete rows sit in Source's Concrete tab.

**Stock now:** Central S 5, M 4, L 5, XL 3, XXL 2, XXXL 1 (**all 20 units, untouched**).
Marathon PE, Concrete and Hub 2 have 0 of every size (seed cells only).

**Also open:** 3 Hub 2 rows raised by the engine scan at 09:00 (`createdFrom.engine`, run
`2026-12-11T07-00`): `-P8Yu-3KQwApT6Ne1bUC` S1, `-P8Yu-3UAiuz1qDNDHxQ` L1,
`-P8Yu-3a_rXPcCr-q_Ye` XL1. These are the "Hub 2 takes what is left" share: Central's units
not already promised to the 11 rows. The scan raised them because the intake seeded Hub 2's
cells. S67's on-the-spot Hub 2 leg was merged after this product was saved.

**Was it already fulfilled to Marathon PE?** **No, not in the system.** Not one unit of
this product has moved out of Central in the ledger. The "intake distribution" for this
product consisted of the 11 Source requests and nothing else. Staff tapped "confirm" on
each size in the pop-up. If they physically carried the jeans across then, the system does
not know it yet. If someone now pressed Fulfil, the system would record the move for the
first time. Staff would then also pick a second set of jeans from Central's remaining
stock, which is the double move Junid feared.

## Every other new-stock (intake) request since 10 Dec 00:00

A push-key range sweep of `refill_requests` (2,643 rows since 10 Dec 00:00) found 26 rows
with `createdFrom.intake`:

- **11 open:** the G star rows above. These are the only open intake rows.
- **15 cancelled:** S67's live-test products `p1796975624564` (sneaker, Hub 1/Hub 3) and
  `p1796976236698` (clothing, Marathon PE/Concrete/Hub 2). All were withdrawn at 10:13 as
  `solve_undone`, and both products are gone. Nothing to do.

The only other intake record since 10 Dec is `p1796971873701` "Nike air force 1 Givenchy
blue and white", status `missing` (left for Junid). It raised no request.

The other open `missing_products_solve` (5) and `missing_sneakers` (12) rows are Junid's
own Solves (no `intake` flag), so they are genuine and stay.

## Manual t-shirt transfers ("not enough stock")

- **No reserve exists in the code.** The manual Transfer screen (`Transfer.jsx` →
  `applyMovement.js`) refuses with "not enough stock — lower qty" only when the source
  cell's own `qty` is below the scanned qty (`insufficient_stock`). Nothing subtracts open
  requests, engine locks or holds. The database rules have no such check either. Stock
  Hold (`settings/stockHold/config.enabled`) is **off**.
- **Today's manual transfers out of Central went through:** 08:44–08:50 (Lacoste, Fear of
  God, G-Star tee, Timberland), 09:49–09:50 (Karl Lagerfeld, Nike, Boss), and the 10:50 cart
  (≈50 lines of Boss / Hugo Boss / Nike t-shirts) all landed.
- **Why a line is refused:** Central's count is lower than what is physically on the
  shelf. The clearest cause in the ledger is **Source Fulfils**. Fulfil moves the units out
  of Central in the system at once, but the box physically waits at Central for the next
  batch (06:00 / 14:00). Staff then scan those same units for a hand transfer and the
  system says they are no longer at Central. T-shirt sizes where Central shows 0–1 because
  of a Fulfil earlier:
  - Karl Lagerfeld T-Shirt Black `p1782211337820`: L and M (2 each to Hub 2 yesterday
    15:07; Central now 0). XL, XXL, S (1 each to Hub 2).
  - G-star raw t shirt black W649# `p1783421975907`: XL and XXL (Hub 2 yesterday 15:06,
    Concrete today 10:02; Central now 0).
  - Nike t shirt 1972 khaki / white W686#: XL and XXL (1 each to Concrete today
    09:46–09:50).
  - T-shirts 44662 boss white XL; Boss 44547# M (Pine); Yomo golf shirt navy M (Pine).
- Failed transfers leave no record: `logs/transferFailures` is empty because its rule was
  never published (see `scripts/emulator/proposedTransferRules.mjs`). The exact refused
  lines are on the staff phone only (the Transfer draft).
