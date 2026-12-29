# Online orders — website orders packed through the POS

Shopify (marathonclub.co.za) orders are pulled onto the Mac mini, held against
stock, picked by the hubs and shops, and packed by Yasmin at Marathon PE through
ONE POS sale. This file is the data contract both repos build against
(marathon-store-app and marathon-pos-app).

## The one rule

**Changed by Junid, 5 Dec 2026 — see "Reserved for online" below:** a unit SENT for an order (line `handed`)
leaves its shelf's count at once; the Pack then deducts nothing more for it. What follows describes the hold and
the Pack as before.

**Stock deducts only when the packer confirms Packed.** Order arrival creates a
RESERVATION (a hold row), which is not a stock movement. Picks and display
entries move nothing. A Shopify webhook never deducts anything (there is no
webhook). The pack step is the only writer of an `channel: "online"` sale.

## Switches

| What | Where | Default |
|---|---|---|
| Staff-visible feeds (hub orders, the Display Checks strip, walk-in guard) | `/config/onlineOrders/enabled` | absent = **off** |
| The POS Online Orders tab | `/users/{uid}/permissions` contains `online_orders` **and** `/users/{uid}/permFlags/online_orders === true` (rules read the flag) | Junid only |

Orders poll in and reserve from day one, whatever the switch says. When the
switch goes on, the poller backfills feed entries for every open line that has
none.

## Flow

```
Shopify order (paid, unfulfilled, not cancelled, created after go-live)
  └─ orders-poll.mjs (Mac mini, same launchd tick, BEFORE reconcile)
       ├─ /online_orders/{orderId}           status "new"
       ├─ /online_reservations/{pid}/{size}/{orderId}   the hold
       ├─ routeLine() per line               source {locationId, status}
       └─ when /config/onlineOrders/enabled:
            pick    → /orders/{code}[-n] (customer "Shopify", channel online) — the hub's own Warehouse queue + the TV
            display → /displayChecks_active/{store}/online__{orderId}__{i}  (shop feed)
  hub "Handed over" / shop "Handed to packer"  → line source.status "handed"
  POS Online Orders tab (marathon-pe): basket by scan / tap → Pack
       └─ ONE atomic update: pos/sales/{saleId} (channel "online", tender "online")
          + every hold row for the order → null + order status "packed"
          + fulfilState "pending"
  orders-poll.mjs next tick: bookShipment(order) (→ {skipped:true}) then
       Shopify fulfillmentCreate (notifyCustomer true, tracking if typed)
       failure → fulfilState "failed", "Packed, Shopify not updated", Retry
       live courier booking (docs/COURIER-GUY.md): the waybill is the Shopify
       tracking number, carrier "The Courier Guy", notifyCustomer true; with
       /config/shipping/live on and no waybill → fulfilState "courier_failed",
       "Packed, courier not booked", attention courier_failed (Junid emailed),
       POS Retry re-runs the booking only
```

**In-store exchange** (Junid, 19 Nov 2026): an exchange record whose `exchange.inStore = { holdUntil, acceptedAt, by }`
(a Durban customer swapping at Marathon PE; minted by Jamie, marathon-dm-agent `src/jimmy/inStoreExchange.js`) is
finished at Pack without a Courier Guy booking or any Shopify call: the Pack is the hand-over at the counter. Its
`incoming.stageText` reads "Coming in store: [name], #order, returning X, taking Y"; Confirm arrival on the returned
item first, as for any exchange. Not collected by `holdUntil`: Jamie sets `release_requested` and the poller releases it.

**Return-only exchange record** (Junid, 26 Nov 2026): a customer who takes store credit or a refund instead of a
replacement gets a collection record from Jamie's exchange page (marathon-dm-agent `src/jimmy/exchangeDesk/desk.js`
`returnRecordFor`): `exchange-<n>-<ms>` with `exchange.returnOnly === true` and its one line flagged `returnOnly: true`.
That line names the item COMING BACK. The rule is `isReturnOnlyOrder` / `isReturnOnlyLine` in `src/utils/onlineOrders.js`:
- the poller's keep pass (`keepReturnOnly`) routes nothing, mints no hub order (`/orders/{CODE}`), raises no strip entry,
  writes no hold (`holdRowsFor` gives none; `syncHolds` removes a stray one) and estimates no parcel;
- `deriveOrderStatus` keeps it `new` while the return is on its way (the status Jamie cancels from) and `closed` once
  `incoming/arrival` is done and the item is good — `incoming/check.result` `good`, or with no check Junid's own "good
  condition" through `exchangeReturn.mjs` (arrival via `jimmy` with units returned) — and no `conditionHold` stands.
  A by-hand arrival whose stock step is still open does not close it. Never `needs_attention` or `picking`. The check
  is taken as final: a hold written after the close does not reopen it (Jamie's desk reads the record either way, and
  can no longer cancel a closed one — the item is back);
- nothing ever ships: `bookShipment` refuses it (`returnOnly: true`), fast-ship ignores it, and a record packed anyway
  is flagged `courier_failed` ("this is a return-only record …") instead of booked;
- the return collection still books (`scripts/shipping/book-return.mjs`, from the line), and the unit still goes back
  into stock (POS Confirm arrival, or `exchangeReturn.mjs`, which plans from the returnOnly line, checks the ledger for
  a unit already put back by hand first, and reports no replacement); the order agent puts it with the incoming returns and takes no action on it.
Mixed records (outgoing lines plus a returnOnly line) are not written by the desk and are not supported for shipping:
the poller skips the returnOnly line in routing, entries, holds, status and the agent, but `bookShipment` and the ship
step refuse the whole record rather than count the returning item into an outbound parcel.

## `/online_orders/{orderId}`

`orderId` is the Shopify order's numeric id (`legacyResourceId`), as a string.

| Field | Meaning |
|---|---|
| `orderNumber` | the Shopify order number — **what the order is called everywhere**: `orderLabel(order)` = `#1768` (POS, Display Checks strip, Settings, courier reference, sale `onlineOrderRef`, emails). Owner decision 2026-10-21 |
| `ref` | LEGACY only (orders pulled in before 2026-10-21, e.g. LEV, QGZ): the old per-order code; a fallback for `orderLabel` |
| `codesIn/{code}` | `true` once the packer confirmed that pair at the till (Collect order by number → code) |
| `orderNumber`, `shopifyGid`, `shopifyName` | Shopify identity |
| `status` | `new` · `picking` · `ready` · `needs_attention` · `packed` · `cancelled` · `fulfilled_elsewhere` · `release_requested` (indexed) |
| `customer` | `{ name, phone, email }` |
| `shipping` | `{ address: {…}, provider, tracking }` — `provider` is null today (RTDB stores null as absent; read it as `shipping?.provider ?? null`) |
| `totals` | `{ subtotalCents, shippingCents, taxCents, totalCents, currency }` |
| `createdAt` | Shopify's createdAt, epoch ms |
| `ingestedAt`, `updatedAt` | server ms |
| `lines` | array, see below |
| `basket` | `{ [lineIndex]: true }` — POS basket confirmation |
| `attention` | `{ kind, reason, at, mailedAt? }` while something needs a person |
| `attentionOpen` | `true` while `attention` is unresolved (indexed — the Settings list) |
| `packClaim` | `{ saleId, by, at }` — the pack's single-flight claim; its saleId is reused by every retry |
| `pack` | `{ saleId, by, at }` after the sale lands |
| `fulfilState` | `pending` · `done` · `failed` · `courier_failed` (indexed). `courier_failed` = live Courier Guy booking did not happen; Shopify waits; POS Retry → `pending` re-runs the booking only |
| `fulfil` | `{ state, attempts, error?, at?, trackingNumber? }` |
| `cancelledAfterPack` | true when Shopify cancelled an order already packed (left alone, flagged) |
| `overrides/{pushId}` | walk-in overrides: `{ by, byName, at, storeId, tillId, productId, size, loc }` |
| `shopifyFulfilledAt` | Shopify shows the order fulfilled (admin) while the switch is on; its holds carry `released` |
| `handledByHand` | `{ by, at }` — Junid pressed "Rung by hand at a till" (status `release_requested` until the poller releases it) |
| `fulfilledElsewhereAt` | when the poller let the order go as handled the old way |

### Line

```
{ lineId: "l0", shopifyLineItemId, variantId, pid, size, sizeKey, qty, title,
  photoUrl, barcode, category, isFootwear, unitPriceCents,
  source: { locationId, status, entryKey?, handedAt?, handedBy? },
  unit?, units?, splitFrom?, reason? }
```

**One line = one unit** (Junid, 20 Nov 2026). `qty` is always 1: a Shopify
item of quantity N becomes N lines, each with the same `shopifyLineItemId`,
`unit` 1..N and `units` N (both absent when N = 1), and its own
`unitPriceCents` — the line's total after every discount shared out in whole
cents so the units sum back exactly (`orderModel.mjs` `buildItemLines`). Each
unit is picked, found / not found, requested, offered alternatives and credited
on its own. Anything that counts per Shopify line item sums the lines that share
its id (`partialFulfil.mjs` `packedLineItems`; Jamie's `fulfilPacked.js`), so a
left-out unit lowers that item's fulfil by one. Orders pulled in before the rule
were split by `migrate-split-units.mjs` without re-indexing: line i stayed as
unit 1 and the other units were appended (`splitFrom: i`); their hub orders were
re-pointed (`onlineLineIndex`) and the order carries `unitSplit`.

`source.status`:

| Status | Meaning |
|---|---|
| `pick` | a hub (hub1/hub2) is to pick it |
| `display` | a shop (marathon-pe/trophy) is to take it off the floor |
| `handed` | in the packer's hands |
| `no_stock` | routing found nowhere (`locationId` null) → order needs attention |
| `not_found` | the shop answered "Not found" → order needs attention |
| `needs_attention` | a walk-in sale was let through over this hold (manager PIN) |
| `unresolved` | the Shopify variant is not in `/shopify_sync` → order needs attention |
| `reroute` | Settings → Resolve sent it back; the poller routes it again |
| `cancelled` | the order was cancelled before pack |
| `resolving` | escalating (below); `locationId` is where the units are being sent |
| `unavailable` | the escalation chain ran out; the customer agent has the line |
| `resolved` | settled off the parcel: credit, refund, or Junid's "resolved by hand" |
| `moved` | came good after the order was packed; ships in follow-up `movedTo` |

`resolving`, `unavailable`, `resolved` and `moved` are PARKED: Pack does not
wait for them (no basket tick) and the order is `ready` once every other line
is handed. An order whose lines are all settled (none live, none resolving or
unavailable) is `closed` (terminal).

`entryKey` is the feed entry the poller created; its presence is what makes the
backfill idempotent.

### Order status (the poller recomputes it; `deriveOrderStatus`)

- `packed` / `cancelled` / `fulfilled_elsewhere` never change back.
- **Switch off and Shopify shows the order fulfilled** → `fulfilled_elsewhere`, hold
  released. Until Junid turns the feeds on, staff still ring web sales by hand and
  fulfil them in the Shopify admin; that sale deducted the stock, and a hold left
  standing would hide the unit a second time on every push. With the switch on,
  an admin fulfilment before the pack keeps the hold (that is the gap the hold
  closes) and the walk-in guard stops a hand-rung slip.
- any line `no_stock`/`not_found`/`needs_attention`/`unresolved` → `needs_attention`
- all lines `handed` → `ready`
- switch on and every line has its feed entry → `picking`
- otherwise `new`

POS chips: new/picking → **Waiting on picks**, ready → **Ready to pack**,
needs_attention → **Needs attention**, packed → **Packed** (or **Packed,
Shopify not updated** while `fulfilState` is `failed`).

## `/online_reservations/{pid}/{sizeKey}/{orderId}`

`{ qty, ref, locs: { [locationId]: qty }, released?, at }` — one row per order holding that
pid/size. The **count is the sum of the rows' `qty`**, so two writers never
contend on a counter, and a row is replaced (not incremented), so a re-run is
idempotent. `locs` names where the held units are routed (a `no_stock` unit
counts in `qty`, not in `locs`). Size keys use `stockSizeKey` (`5.5` → `5_5`,
one-size → `_`).

Rows exist for orders in `new`/`picking`/`ready`/`needs_attention`. They are
removed by the pack's atomic update and by cancellation.

Readers:

- **Reconciler** (`inventorySync.mjs`): pushes `on_hand = app − (released + max(0, reserved − released − committed))`.
  `released` is the part of a hold whose order Shopify has already fulfilled (the
  poller stamps it): it comes off in full, because `committed` counts EVERY
  unfulfilled order on the variant — including ones the app never pulled in.
  Shopify already holds an unfulfilled order's units as `committed`
  (`available = on_hand − committed`), so subtracting the whole reservation would
  hide each unit twice. The difference is what Shopify does NOT already hold —
  above all an order fulfilled in the Shopify admin before it was packed, which
  used to put the sold unit back on sale on the next push.
- **POS walk-in guard**: exact-path read of `{pid}/{sizeKey}`, counting the rows'
  `locs[deductingLocation]`.

## `/customer_order_holds/{pid}/{sizeKey}/{holdKey}` — store customer orders (S76, Junid 13 Dec 2026)

Why, in Junid's words: stop any customer order, website or shop-placed, from being sold to someone else after it is
placed. Website orders already hold their unit (`/online_reservations` above). This node does the same for orders a
shop places for a customer (`/orders/{id}`), in its own node so nothing that reads `/online_reservations` (the refill
engine's hub-3 pull, Pine designer) changes.

Row: `{ qty, ref: "#<orderId>", locs: { [loc]: qty }, at, kind: "store_order", orderId, createdAt, status }`.
`holdKey` = `o<orderId>_<createdAt ms>` (order ids recycle daily, so the placement time keeps two days' #042 apart).
Index: `/customer_order_holds_index/{orderId}` = `{ pid, sizeKey, holdKey }`. Server-only writer
(`functions/customerOrderHolds`, Admin SDK).

Where the unit is held (`functions/lib/customer-order-holds.cjs holdFor`):

| Order status | Held at |
|---|---|
| `incoming`, `coming_tomorrow` | the source: `placedAtHub`, else `hub` |
| `ready`, footwear (Send writes no transfer; the pair stays on the hub's books until the POS sells it) | the source |
| `ready`, clothing, `transferFailed` | the source |
| `ready`, clothing, transfer recorded | `destShop` |
| `collected`, `out_of_stock`, `cancelled`, deleted | released (row and index removed) |

A reject is `out_of_stock` (released). When the order is re-placed at another hub (`hub`/`placedAtHub` change), the
row moves there on the same write. Never held: website hub units (`channel: "online"` / `onlineOrderId`, already held
by the website row), display orders (`requestDisplay*`, `displayPairRequest`), orders with no customer, refill rows
(`R###-n`), shadow rows (`SHDW-…`), and a location that is not under `/locations` (e.g. `hubC`).

Functions: `customerOrderHold` (`onValueWritten /orders/{orderId}`; skips writes that change nothing a hold depends
on; retried by Functions if a pass fails, so an order's first hold is never lost) and `customerOrderHoldSweep` (every
15 min, re-syncs every indexed hold). Each pass
re-reads the order and writes row and index in one multi-path update. It does NOT mark the product for a Shopify push:
the website listing quantity does not read these holds (Junid, 13 Dec 2026: no change to website quantities).
Switch: `/config/onlineOrders/customerHoldsOff = true` stops new holds and releases open ones on their next pass.
Clearing the switch does NOT bring the released holds back on its own (the sweep only walks the index): run
`node scripts/audit/customer-order-holds-backfill.mjs --apply` right after clearing it, or each open order is held again
only when it is next written.

Deploy, by name only (marathon-club functions are shared with marathon-pos-app):
`firebase deploy --only functions:customerOrderHold,functions:customerOrderHoldSweep`.

Readers:

- **Website router** (`scripts/shopify/onlineOrders/poll.mjs availabilityFor`): merged with the website rows
  (`store:` key prefix), so a held unit is never routed to a website order.
- **Store app placement** (`src/components/stock/orderSubmitGuard.js heldFor`): website and store holds at the hub come
  off before a new customer order may draw from it. A `ready` store row is the same order as the ready-order promise
  the guard already nets, so the larger of the two counts. A failed hold read counts 0 here: the cell read is still the
  floor, and a missing database rule must not stop every shop placing orders.
- **POS till** (marathon-pos-app `walkinGuard`): a held unit cannot be sold; the till says "Reserved for order #X" and
  blocks with no override. The order's own collection is exempt.

Holds move no stock: `/stock/{loc}/{pid}/{size}.qty` is unchanged, so the refill scan, targets and requests see exactly
what they saw before.

Database rule (console-managed, NOT in `database.rules.json` here): the store app and the POS read single cells, so
both need read on `/customer_order_holds/{pid}/{sizeKey}`, exactly like `/online_reservations`. Nobody but the Admin SDK
writes, and the index stays unreadable (no rule = denied):

```json
"customer_order_holds": { "$pid": { "$sizeKey": { ".read": "auth != null && auth.token.firebase.sign_in_provider != 'anonymous' && root.child('users').child(auth.uid).exists()" } } }
```

Until it is added the server side works (holds are written, the website router respects them) but the till and the store
app's placement guard cannot read the cell: they fail open, as before this change, and the till logs `store_read_failed`.

Backfill: open orders placed before the deploy get their hold on their next change, or at once with
`node scripts/audit/customer-order-holds-backfill.mjs --apply` (Mac mini; reads `/orders` one shop at a time with the
`destShop` index, never the whole node).

## Routing (`routeLine`, pure) — the chains, the most trustworthy place first (Junid, 24 Nov 2026)

Live cell quantity minus units other orders already hold at that location:

```
footwear / slides → hub1 → hub2 → hub3                                      status "pick"
                  → central                                                 status "display"  (the Source strip)
anything else     → marathon-pe → trophy                                    status "display"
                  → hub2                                                    status "pick"     (a hub order, three-letter code)
                  → concrete → marathon-pine                                status "display"
                  → central                                                 status "display"  (the Source strip)
nothing           → { locationId: null, status: "no_stock" }  waits on refill
```

**Trust.** `availabilityFor` (poll.mjs) scores each shelf that shows a piece
(`shelfRisk`): one point each for *one piece free*, *untouched longer than
`staleDays`* (14) and *rejected a website pick in the last `rejectedDays`* (30,
read from `/online_cell_holds`). A shelf is **risky** at `riskyAt` points (2).
The chain is walked three times: trusted shops and hubs in chain order, then
risky ones in chain order (a risky shelf is still used when it is all there
is), then **Central — last even when trusted**, because its piece arrives the
next morning. `source.why` on the line and the poller's log say why each line
went where it did.

```
/config/onlineOrders/routing = { trustOff?, centralOff?, chainOff?, riskyAt?, staleDays?, rejectedDays?,
                                 weights?: { single, stale, rejected } }
```

Every unit is its own line (above): qty 2 with one at PE becomes two lines
(PE ×1, then the next location ×1), and qty 2 both at PE is two PE lines.

A shop whose own Display Checks switch is off is never routed to: it could
neither see nor close the entry. Central's strip is on unless
`/displayChecks_settings/central/enabled === false`.

## A rejection moves the line on at once (`chainMove.mjs`, Junid 24 Nov 2026)

A hub's Out of Stock, a shop's (or Central's) Not found, or the packer's Not
here / Damaged puts the line on the **next place on its chain that shows the
size, in the same poll tick** — not on the order agent's next round. A place
rejection stamps `source.failedAt`; the tick raises
`agentRepicks/chain_{i}_{routeGen}` (`by: "chain"`, `exclude` = every place
that already failed the line) and applies it with the agent re-pick's own
machinery (`agentRepick.mjs`: same blockers, same one-transaction move), then
raises the new pick. The hold (`/online_reservations` `locs`) follows the line
to that one place; nowhere else is held for it.

When nothing is left — Central included — the line is stamped
`lines/{i}/chain = { gen, rid, at, result: "nowhere" | "blocked", why }`.
**Jamie offers alternatives only after that stamp** (marathon-dm-agent
`src/jimmy/chainFirst.js`; a 15-minute fallback covers a poller that is down).
This replaces Jamie's "do not wait for Central" and "Hub 3 before alternatives".
Switch: `/config/onlineOrders/routing/chainOff = true`.

## A rejection corrects the count — single pieces only (Junid, 24 Nov 2026)

`functions/lib/web-writedown.cjs`, used by the Display Checks function (a
shop's or Central's Not found), the poller (a hub's Out of Stock) and the daily
shelf check (Not found).

- The rejecting shelf shows **exactly one** piece → it is written to **zero**
  as a stock movement of its own type, `web_not_found` (one unit, `from` that
  place; `web: { kind, orderId, orderNumber, line, by, rejectedAt }`; the cell's
  `lastType` is `adjustment`), and a row is kept:
  `/online_writedowns/{pid}/{sizeKey}/{loc} = { at, mvId, qty, kind, orderId, orderNumber, line, by, size }`.
- It shows **two or more** → the count is **not** changed. The shelf hold
  (below) keeps it off the website, and it is on the "count wrong by more than
  one" list of that place's daily shelf check.
- **It undoes itself.** Sold at a till or picked there (the shelf goes below
  zero) → the poller's sweep (every 10 minutes) writes `web_found` +1, so the
  shelf lands on zero and the ledger says why. Found on a shelf check, or a
  display check answered "it is on display" → `web_found` at once. Any other
  movement on the shelf (a delivery, a count) settles it: the row is closed.
- This is the one count change a website order makes before packing. Junid
  asked for it knowing the refill scan reads the corrected count. Nothing in
  it reads or writes a policy, a target or a request.
- Switch: `/config/onlineOrders/writeDown/off = true`.
- `cell-holds.mjs --write-down [--commit]` applied it to the shelves held
  since the report; `--write-down-rollback <file> --commit` puts those back.

## Central is the last stop, with its own strip (Junid, 24 Nov 2026)

The website has always counted Central's stock; now a line that reaches
Central on its chain is a `display` line at `central`, with a strip entry at
`/displayChecks_active/central/online__…` exactly like a shop's. The strip is
shown **inside Source** (`ShelfChecksPanel loc="central"`, listed through the
`webShelfList` callable, answered through `completeDisplayCheck` — anyone who
may work Source may answer it). **Found** → the line is `handed` from
`central`; the piece travels on the next morning stock run, the POS shows it
green as "On its way from Central", and it is deducted from Central's own
count, one unit per line, **at Pack**. **Not found** follows the write-down
rule above and the chain is then exhausted, so the line goes to Jamie.
Nothing holds Central's piece against the refill scan: a refill may take it
before Central pulls it, in which case Central taps Not found.

## Daily shelf checks (Junid, 24 Nov 2026)

`functions/webShelf` (rules in `lib.cjs`), `src/components/online/ShelfChecksPanel.jsx`,
`scripts/online/shelf-checks.mjs`. Each shop and hub gets a short list a day
(`/config/onlineOrders/shelfChecks = { off?, perDay?: 20 }`) on the screen it
already uses — Display Checks (shops), the Warehouse queue (hubs), Source
(Central, "wrong by more" only): first the shelves held as **count wrong by
more than one**, then the **single pieces untouched longest** that the website
lists. The list is topped up after the 02:30 stock sweep, from the cells that
sweep reads anyway; unchecked items roll over. Staff tap **Found / Not found**
(or scan the piece), or the **real number** for a shelf showing several —
nothing is typed. Found stamps the shelf touched (`updatedAt`, `checkedAt`),
lifts a hold and undoes an open write-down; Not found on a single piece is the
write-down; a number becomes an `adjustment` ("shelf check: counted N, the app
showed M"). Nodes (server-only, through the callables): `/shelf_checks/{loc}/open`,
`/done/{saDate}`, `/days/{saDate}`. Junid's progress per place: Settings →
Online orders → "Shelf checks — progress per place" (`webShelfProgress`).

## Shelf holds — a rejection takes that shelf off the website (Junid, 24 Nov 2026)

Why: docs/audits/web-unavailable-2026-11-24/REPORT.md. A hub's Out of Stock or a
shop's Not found on a website pick used to change nothing, so the app kept
showing the piece and the website kept selling it: 46 of 261 failed lines were
the same size sold again from a shelf that had already rejected it.

```
/online_cell_holds/{pid}/{sizeKey}/{locationId} =
    { at, kind: "hub_out_of_stock" | "shop_not_found" | "shelf_check", orderId, line, qty?, by? }
```

- **Written** by the poller when a hub order comes back `out_of_stock`
  (`poll.mjs holdCell`), and by the Display Checks function in the same write
  that flips the line to `not_found` (`functions/displayChecks/lib.cjs`). Both
  bump the website's dirty counters.
- **It stands** while the cell still shows a piece and the cell's own
  `updatedAt` is not later than `at`. Any stock movement on that cell (a sale,
  a delivery, a transfer, a count) ends it. Nothing has to clear it.
- **Read** by the website quantity (`desiredFor` in `inventorySync.mjs` and the
  publish path in `reconcile.mjs`: a held cell counts 0) and by the router
  (`availabilityFor`: a held cell is not a place a line can be sent). The POS
  "Order it now" reads the cells as they are: a person holding the item is the
  newer evidence.
- **No stock is touched.** The count, the refill scan and the Total Stock card
  are unchanged; the card's "online N" is the figure before holds.
- Kill switch: `/config/onlineOrders/pickable/holdsOff = true`.
- **The old single piece with nothing behind it** (same module; Junid's rule
  of 24 Nov 2026, which replaced the 14-day Marathon PE "lone stale piece"
  rule): a size is not counted for the website only when **every** place
  holding it shows a single piece, **each** untouched for 60 days or more, and
  **nothing** is at Central, a hub, a stockroom or in transit. It counts again
  the moment a shelf is touched or stock arrives.
  `/config/onlineOrders/pickable/oldSingle = { off?, days? }`. The nightly stock
  sweep (02:30) is what notices a piece crossing 60 days.
  `cell-holds.mjs --old-single [--was <old file>]` lists what the rule hides now
  (with `--commit`: a rollback file, and the website is told at once);
  `--old-single-off <file> --commit` switches it off.
- A hold row whose shelf has moved hides nothing, but stays for 45 days as the
  router's "rejected a website pick lately" note; `--prune` clears older ones.
- `scripts/shopify/onlineOrders/cell-holds.mjs`: `--list`, `--prune` (run by
  the nightly stock sweep), `--from` (back-fill, writes a rollback file),
  `--rollback`.

## Settings → Online orders: "Rung by hand at a till"

Every open order is listed with a release. It writes `status: release_requested`;
the poller closes the order's feed entries, releases its holds and sets
`fulfilled_elsewhere`. The POS refuses to pack it and the rules refuse a pack
over it. Use it for orders pulled in while staff still rang web sales by hand.

## Poller bookkeeping (`online_orders_meta`, server-only)

`goLiveAtMs` (set once, first run — older orders are never pulled in),
`cursorMs` (updated_at window, re-read 10 min behind), `retry/{orderId}` (an
order that failed is parked and fetched by id every tick; the cursor never
waits for it), `shipLocks/{orderId}` (the ship lock, fast booking above), `lastRunAt`, `attentionSweepAt` (when the all-orders attention
query last ran clean; it runs about every 10 to 12 minutes and stays due while
any attention email is unsent. Orders a tick handles are checked every tick).

## Feeds (only while the switch is on)

- **Hub orders** (`/orders/{code}`): the EXISTING store-order record the
  Assistant writes, field for field, **one per unit, each keyed by its OWN
  three-letter code** (owner decision 2026-10-21: one pair = one code; two pairs
  on one order = two codes; A–Z without I/O; letters = website, digits =
  walk-in). The code is claimed in `/online_order_refs/{code} = {orderId:
  "{orderId}:{line}:{unit}:{routeGen}", at, kind: "hub_unit"}` for 180 days and
  is DETERMINISTIC per that owner (`mintHubCode`), so a re-run adopts its own
  record and never raises a second hub order for one pair. The line lists its
  codes in `source.orderKeys`. Fields: `customerName: "Shopify"`,
  `customerPhone: null` (so no customer message of any kind), `channel:
  "online"`, `onlineOrderId`, `onlineLineIndex`, `onlineUnit`, `onlineOrderNumber`.
  Hub 1/Hub 2 Mark as Sent as usual — **no stock moves on Send for channel
  online** (`src/utils/dispatchStockPolicy.js`). The TV shows the code and never
  speaks it. The poller copies the hub's outcome onto the line (sent → handed,
  from that hub; out of stock → no_stock; other size → needs_attention) and
  marks the hub orders collected after the Pack. The POS never sells or indexes
  a channel-online order — the Pack is the one deduction.
- **Display Checks strip** ("Website orders", top of Today): the shop's
  `kind: "online_pick"` display-check records (same gate, same locks), "Pull and
  give to Till 2" (`/config/onlineOrders/handoverText`), Handed over / Not found.

## Pack (POS)

1. Every line In basket. **A pair**: at the till, the EXISTING "Collect order by
   number" → its code (QGZ) → the one pair tied to that hub order pops up
   ("WEBSITE ORDER #1768 · QGZ") → Confirm writes ONE update: `codesIn/{code}`
   (the line's `basket/{i}` once all its codes are in) + the hub order
   `collected`, exactly as a walk-in collection closes one — no sale line, no
   stock. **Clothing / perfume**: scan the barcode on the sale screen (it asks
   "Put with #1768 / Sell at the till", so a walk-in sale is never taken) or on
   the order card. The card lists each line's codes; there is no scan box.
2. Claim: transaction on `packClaim` mints the saleId once; every retry reuses it.
3. `writeSale(draft, { saleId, extraUpdates })` — the existing sale path, with
   `channel: "online"`, `tillId: "online"`, one `online` tender for the line total,
   `onlineOrderId`, `onlineOrderRef`, each line's `deductFrom` = its routed
   location. `extraUpdates` puts the hold rows (null) and the order's
   `status/pack/fulfilState/fulfil` in the SAME atomic update as the sale. The sale
   path is create-only, so a retry with the same saleId can never write a second
   sale.
4. Stock deducts afterwards through the normal durable stock queue, each line at
   its `deductFrom` (movement ids carry the location).

The pack sale never raises a display check (`onClothingSale` skips a movement
whose sale has `channel: "online"`), never reaches a cash-up or card
reconciliation (tender `online`, till `online`), and returns through the normal
return flow, which credits the cell the ledger says each line came from.

### The waybill on the card

The Mac mini books Courier Guy the moment the Pack lands (fast booking, 20 Nov
2026, below) — or, if that listener is down, on the poller's next tick — and
writes `shipping.waybill` only for a LIVE booking. The card shows that waybill LARGE
until Done; otherwise it says why there is none: `DRY RUN (the live switch was
off)` (`shipping.booking {skipped, dryRun}`), `not booked (reason)`, or
`booking…` (packed, the tick has not run yet).

### Fast booking (20 Nov 2026)

`scripts/shopify/fast-ship.mjs` (launchd `com.marathon.fastship`, all hours)
listens on `fulfilState == "pending"` — what the Pack and its Retry write — and
ships each packed order at once with the tick's own `shipOrder`
(`poll.mjs shipPendingOrder`): same booking, service choice, locker/door rule,
address, Shopify fulfilment and failure states. Before: Pack → waybill median
73 s, p90 123 s (259 orders, 6–20 Nov; the tick had to come round, then get
through PULL and KEEP). After: about 2 s (rates ~0.6 s + create ~0.4 s + a
handful of database round trips). The tick's SHIP is unchanged as the fallback.

Never twice: both shippers take `online_orders_meta/shipLocks/{orderId}`
(transaction; held while under 10 min old and, on the same machine, while its
process lives; released by its own token) and re-read the order before
shipping. Under that, `shipping/courierBooking` still refuses a second waybill.
An attention the fast path raises sets `attentionSweepAt` to 0, so the next
tick emails it (outside 07:00–19:00 that is the 06:30 catch-up; if a tick is
mid-sweep at that moment its stamp can win and the email waits for the
10-minute sweep). A lock left by a SIGKILLed holder stays as a small node
until the next ship of that order replaces it. Marathon only: Concrete orders
still ship on the Concrete tick (a second instance with SHOPIFY_STORE=concrete
would work, logging to logs/fast-ship-concrete.log, but none is installed).

**Door-to-locker (Junid, 20 Nov 2026).** The booking is door-to-locker for
every order: the Courier Guy locker nearest the customer, one shoe-sized
parcel per shipment, the locker written to `shipping/deliveryLocker` for Jamie.
No locker near the address = booked DOOR-TO-DOOR instead (Junid, 24 Nov 2026:
"Never leave an order unbooked because there's no locker"), written as
`shipping/deliveryMode: "door"` + `shipping/doorFallback { reason, kind, at }`
with no `deliveryLocker`; orders already "Packed, courier not booked" for that
reason are handed back once by the tick. Switch: `/config/shipping/deliveryMode` (`"door"` = the old
booking). docs/COURIER-GUY.md "Door-to-locker" has the rules; the bench below
prints the plan (the locker, its quotes, the door-to-door price).

`node scripts/shopify/fast-ship.mjs --bench=<orderKey>` times one real order
through the ship with nothing written (overlay database), real rates, a
simulated create and Shopify mutations refused.

## Attention and email

`attention.kind`: `unresolved`, `no_stock`, `not_found`, `walkin_override`,
`cancelled_after_pack`, `fulfil_failed`. The poller emails Junid
(junidmoh@gmail.com, the shop mailbox's SMTP — the card-recon path) once per
attention and stamps `attention.mailedAt`. Settings → Online orders lists every
`attentionOpen` order; Resolve sends bad lines back to `reroute` (or a failed
fulfil back to `pending`) and clears the attention.

## Escalation (owner spec 2026-10-21)

A line whose place cannot produce it — a shop's **Not found** on the Website
orders strip, a hub marking the line's hub order **Out of Stock** (the poller
already turns that into `no_stock` at that hub), or routing's `no_stock` —
climbs a fixed chain of the EXISTING request primitives instead of
stopping at "needs attention". Pure machine: `src/utils/onlineEscalation.js`;
IO: `scripts/shopify/onlineOrders/escalate.mjs`, run in the poll tick for every
open order before it is kept, and for packed orders that still have a resolving
line. Only while `/config/onlineOrders/enabled` is true and
`/config/onlineOrders/escalationOff` is not true (kill switch).

```
non-footwear, home = the shop it was routed to
  round 1: Hub 2 → shop (Shop Refill card)  →  Central → Hub 2 (refill row)
  round 2: the shop again, CHECK PROPERLY  →  Hub 2 → shop  →  Central → Hub 2
  → unavailable
non-footwear, home = Hub 2 (no shop had it)
  round 1: Central → Hub 2   round 2: Hub 2 CHECK PROPERLY → Central → Hub 2
footwear, home = the hub that rejected (no_stock: Hub 1)
  round 1: Central → hub
  round 2: Central sent but the hub rejected again → Central once more
           Central rejected → the hub once more, CHECK PROPERLY
  → unavailable
```

- **A request that is fulfilled** moved stock at once, but the box lands next
  morning: the line waits until **11:00 SAST the next working day (Mon–Sat)**
  and then goes back on the normal pick / display path at the place the stock
  was sent (fresh entry key, `routeGen` + 1). Handed → the escalation is done.
  Not found again → the next step.
- **Primitives.** Hub 2 → shop: a manual Shop Refill card at `/orders/R###-1`,
  the exact `placeRefillRequests` shape plus `onlineRef`, `onlineOrderKey`,
  `onlineLineIndex`, `onlineEscalationKey`; Hub 2 answers it on its Clothing
  tab (`clothingRefillStatus` available / rejected). Central → hub: a
  `/refill_requests/web_{orderId}_{i}_r{round}s{step}` row, the on-hold /
  Missing Sneakers shape with `createdFrom.via: "online_escalation"`,
  `earlyRelease` (pickable now) and `onlineRef`; Central answers it on its queue
  (fulfilled / Out of Stock). The refill scan never withdraws an
  `online_escalation` row as `already_in_stock` (refill-engine.cjs) — the
  dispute IS that the cell's count is wrong. A system withdrawal of any other
  kind counts as a rejection. Re-checks are a fresh display entry / fresh hub
  orders (`routeGen` + 1) with `checkProperly: true` — a red **CHECK PROPERLY —
  website order** banner on the Website orders strip, the display-check card
  and sheet, and the hub's Warehouse-queue order card.
- **The ref shows on every receiving feed**: Hub 2's Clothing card and
  Central's queue row carry a green **WEBSITE · {code}** badge; hub orders and
  the strip already show the code.
- **Restart-safe.** A raise writes its intent on the line
  (`escalation.pending`, deterministic `escKey`; a card's R-number is drawn
  once and kept in the intent), then create-if-absent at that key, then commits
  the transition. A crash anywhere re-runs from the intent and finds its own
  record. A recycled R-number held by another card is redrawn, never
  overwritten. Observations are re-read every tick; a repeated one is a no-op.
- **Holds** follow the line: a `resolving` line is held at the destination of
  its current request (`locs`), so the walk-in guard protects the units when
  they land. `unavailable` / `resolved` / `moved` lines hold nothing.
- **Attention.** The order's `not_found` / `no_stock` attention is cleared when
  the chain takes the line over — Junid is not emailed for a line that is
  being escalated. A hub's Out of Stock is turned into `no_stock` by the keep
  step itself, so escalation runs again right after it in the same tick,
  before the attention mailer.
- **After a partial pack** a line that comes good ships as a **follow-up order**
  `/online_orders/{orderId}f{i}` (ref `{code}-F{i+1}` — key-safe, it prefixes
  the follow-up's hub order keys; `followUpOf`, same
  `shopifyGid`, one line): its own hold, pick, pack sale and partial
  fulfilment. The parent line becomes `moved`; `followUps/{id}: true` on the
  parent. A Shopify cancellation cancels the follow-ups with the parent.

### Line fields

```
escalation: { chain: "other"|"footwear", home, round: 1|2, idx, phase,
              request?: { kind: "store_order"|"refill", key, from, to, at },
              pending?: { kind, key, escKey, from, to, at },
              waitUntil?, deliverAt?, checkProperly?, delivered?, centralRejected?,
              attempts: [{ location, action, result, key?, by?, at }] }
escalationOverride: { kind: "unavailable"|"resolved", by, at, appliedAt? }   ← Settings
```

`phase`: `raise` · `await` · `wait` · `deliver` · `unavailable` · `done` · `resolved`.

### `/online_escalations/{orderId}_{i}` (registry)

A mirror of every open escalation for Settings and for the tick (packed
orders are not in the status queries): `{ orderId, lineIndex, ref, title, size,
qty, phase, round, where, next, nextAt, updatedAt, agent? }`. Removed when the
line is found or resolved; an `unavailable` row stays until the customer agent
closes it.

## Partial pack

Pack enables when every line is In basket or PARKED. The pack sale carries only
the basket lines; `packedLines: { [i]: true }` on the order names them. Hold
rows are nulled only for pid/sizes no unpacked line still holds (the poller
re-syncs a packed order's resolving holds every tick anyway). Shopify: the
poller fulfils only the packed lines' Shopify line items
(`partialFulfil.mjs`): a baseline of units already fulfilled per line item is
recorded at `fulfil/baseline` before the first attempt, and each attempt
fulfils `baseline + packed − fulfilled-now`, so an ambiguous 5xx that applied
is never fulfilled twice, even when one Shopify line is split over a shipped
and a resolving app line. A pack that shipped every line fulfils the whole
order exactly as before.

## A customer waits for new stock (Junid, 29 Dec 2026, #3806)

One "not in stock" answer to a re-pick no longer ends the wait. The order agent asks again, through the same
`agentRepicks` request, when a place that had none has the item free: oldest waiting order first, one unit never promised
twice, at once when that shelf moved since the last answer, else after 6 h and at most 4 times. Not for an order that is
held, cancelled or refunded, or whose customer wants or got money back (Jamie's records; unreadable = no). The poller
checks that again when it applies the request, and before its own re-route of a waiting line (`waitingReroute.mjs`, which
does not sort orders by age). Off switch: `/config/onlineOrders/waitStockRepickOff = true`. No refill or request logic.

## Swap a line (Replace) — owner spec 2026-10-24

ONE implementation: `scripts/lib/swap-line.mjs` `swapOnlineOrderLine`. Callers:
Jimmy (`scripts/swap-online-order-line.mjs`, in its own process), the POS
"Replace" button (through the poller, below), and the customer agent's pick
(it builds its line with the same `swappedLine` / `swapFromRecord`).

- **POS → poller.** The till cannot mint a hub code or close a strip entry, so
  it writes `/online_orders/{id}/swapRequests/{rid}` =
  `{ lineIndex, pid, size, expectPid, expectSizeKey, priceDecision?, by: {uid, name}, at, state: "pending" }`
  (the order-level write the `online_orders` permission already has — no rule
  change). The poller's keep pass applies it FIRST (`swapRequests.mjs`), then
  the same pass raises the new hub order (routeGen + 1 → a fresh three-letter
  code) or strip entry, the hold and the parcel estimate. `state` →
  `applied {summary, creditCents, extraCents}` or `refused {why}`; the POS may
  take back a request still `pending` (`cancelled`). The POS refuses Pack while
  any request is pending, and re-reads the order after its pack claim.
- **A line closed by store credit** (Junid, 29 Dec 2026, #3933 / #3658): the swap opens it again, and the order that
  closed with it, only when `scripts/lib/credit-back.mjs` proves live that the credit was taken back (ledger AND Shopify)
  or never loaded, and no refund stands beside it. The credit's note counts too: "refunded in cash", "refund batch" = no (#3599). Otherwise refused in plain words. Trace: `reopenedLines/{i}_{gen}` on
  the order. It never takes back or gives a credit.
  Jamie and the command line use it. The POS shows no Replace button on such a line; a POS request on an order still open
  would run the same live check, and on a closed order the poller reads no request at all.
- **Atomic with the pack**: the swap is ONE transaction on the order — refused
  when a `packClaim` / `pack` exists — and clears the old item's `basket/{i}`,
  `basketBy/{i}` and `codesIn/{old codes}` in the same write. The clean-up
  (`afterSwap`) is idempotent and rebuilt from `swappedFrom` (it keeps the old
  `entryKey` and `escalation`), so a crash after the line landed is finished by
  a later tick (`swappedFrom.requestId`), never reported as refused.
- **A second swap** on a line whose first swap recorded a price difference is
  refused (one money slot per line; Junid changes it by hand). `originalPid`
  keeps the product Shopify lists on the line through any number of swaps.
- **The swap**: the line (guarded on pid/size/status/routeGen) becomes the new
  product routed by the live router against free stock; `swappedFrom = { pid,
  size, sizeKey, title, photoUrl, unitPriceCents, locationId, status,
  hubOrders?, at, by, via }`; `originalUnitPriceCents` keeps what was paid;
  `resolution.outcome = { kind: "swap", pid, size, creditCents, extraCents?,
  priceDecision?, at, by, via }`. Old hub order(s) still incoming are removed
  (the established cancel), an open strip entry is tombstoned `cancelled`, an
  open escalation request is withdrawn (untouched only), the registry row goes.
  Holds are recomputed (`holdRowsFor`) for both products at once.
- **Return to shelf**: an item already handed over (hub order `ready` /
  `collected`, a strip entry answered Handed over, a line `handed`) →
  `/online_orders/{id}/returns/{i}_{gen} = { lineIndex, pid, size, title,
  locationId, hubOrders?, entryKey?, swappedTo, at, by, via, state: "open" }`;
  the hub order gets `returnToShelf {at, by, note}` (a green RETURN TO SHELF
  banner on the hub's order card); a Trophy item gets a strip row of kind
  `online_return` ("Put back", closed through `completeDisplayCheck` with
  result `put_back`, which sets the return `done`). The POS card lists open
  returns with "Put back" (writes `state: "done"`, and the hub order's
  `returnToShelf.doneAt`). **No stock moves**: nothing was ever deducted.
- **Money** (nothing charged or credited from the POS): cheaper → the agent's
  `money()` slot with no Shopify scope (`resolution.money {kind: credit, state:
  manual, via: junid_email}`) and its "PLEASE DO THIS BY HAND" email to Junid;
  dearer → only with the second tap: `customer_pays` (Junid emailed to collect)
  or `we_absorb` (recorded).
- **Shopify** is never edited: the Pack deducts the replacement at its routed
  location and fulfils the ORIGINAL line item; after the fulfilment the poller
  marks both products dirty, so the reconciler sets the original's on_hand back
  to its app count (it was never deducted) — it is not left sold out.

## Order it now (POS) — owner spec 2026-10-25

A grey line (`resolving`, `unavailable`, `no_stock`, `not_found`,
`needs_attention`) stayed grey after the item was found and the stock fixed:
the chain waits on its open request or has given up. The POS "Order it now"
button writes ONE request per line and route generation, single-flight
(a transaction on the exact key):

```
/online_orders/{id}/orderNowRequests/{lineIndex}_{routeGen} =
  { lineIndex, expectPid, expectSizeKey, expectStatus, expectRouteGen,
    by: {uid, name}, at, state: "pending", previous?: [last 10 answers] }
  → "ordered"      { routedTo, checked, released?: {key, kind, action, before, after}, answeredAt }
  → "not_in_stock" { checked: { free: [{loc, free}], central }, answeredAt }
  → "refused"      { why, answeredAt }
```

The poller's keep pass (`orderNowRequests.mjs`, after the swap requests)
re-checks live stock with the reads a new order's routing uses
(`availabilityFor` + `routeLines`: the routed shops and hubs, minus what other
website orders hold; Central's count is reported, never routed to). Routable
in full → the line goes to `reroute` (escalation cleared,
`orderNow {rid, by, at, appliedAt}` kept on the line) and the SAME pass routes
and raises it exactly like a new Shopify line: hub order `/orders/{code}`
(routeGen + 1, a fresh code) or a shop strip entry, the hold, the parcel
estimate, the order status. Not routable → `not_in_stock`, the line untouched.

An escalation request still open (`await`: a Central refill or Hub 2 Shop
Refill card) — Junid, 25 Oct 09:52, `onlinePiece.mjs`: when the stock is found,
ONLY the online order's piece of it is released. A request raised for this
order and line (refill `createdFrom {via: "online_escalation", orderKey,
lineIndex}`, card `onlineEscalationKey`) holding exactly the line's quantity is
withdrawn; one holding more is reduced by exactly the line's quantity (Central
3 = 1 online + 2 genuine → 2). A genuine refill is never cancelled or reduced.
One being picked / part-sent / answered → refused "already ordered … being
worked on". One whose online piece cannot be told apart (no tag, another
line's tag, less than the line's quantity) → nothing changes, refused, and
Junid gets a WhatsApp (queued in Jimmy's outbox on the mini — the linked WhatsApp session; email if that is missing or fails). It is planned
before the line moves and applied by transaction after; every change is logged
with before and after quantity (the tick log, the request's `onlineReleased`,
`/online_orders/{id}/requestChanges/{at}_{i}`, and the answer's `released`).
The same rule is used wherever a line's request is withdrawn (Junid's
override, a line swap, a cancel — `escalate.mjs withdrawRequest`).

Never twice: refused on a line already on a pick (`pick` / `display`), in
`reroute`, mid-raise (`escalation.pending`), sent and waiting for the box
(`wait`), a line a hub already sent a unit of (`ready` / `collected` / a size
sent — the wrong size, or a mixed qty > 1 answer), part of it in the basket, a
replaced line (a re-route would undo the replacement), a line whose customer is
being offered alternatives, Junid's pending override or a money action on the
line, or an order being packed. Only `source.status` changes, so the re-route
cancels the line's old hub orders / strip entry exactly as Resolve does; the
order's no_stock / not_found / walk-in attention is cleared when no line needs a
person any more. A check that fails 3 times is answered "could not be checked"
so the Pack is never blocked by it. The POS hides the button in the cases the
poller would refuse. Nothing moves stock (the Pack is
the one deduction); no refill policy or target changes. The
POS refuses Pack while a request is pending.

## Second parcel — items a parcel that already went out was short (Junid, 12 Nov 2026, #1859)

A parcel that left with items missing (the pack sale SOLD and DEDUCTED them,
the customer did not get them) ships the missing items as a record of its own:

```
/online_orders/{orderId}r{n} = {
  orderNumber, shopifyGid, shopifyName (the SAME Shopify order — no new Shopify order), followUpOf: orderId,
  reship: { of: orderId, why, by, at },
  customer, shipping: { address } (copied from the parent), totals: { subtotalCents: 0 },
  status: "ready", basket: { [i]: true },
  lines: [{ …the parent line's product fields, qty: the missing units,
            source: { locationId: "marathon-pe", status: "handed" },
            reship: { saleId, receiptNumber, fromOrder, fromLine } }]   ← the sale that already sold it
}
```

- **No sale, no stock, no hold.** The POS Pack of a record whose every line is
  `reship` writes no `/pos/sales` record and moves no stock
  (`packOnlineOrder.js packReship`): status `packed`, `pack { noSale: true,
  soldOn: [{ saleId, receiptNumber }], by, at }`, `fulfilState: "pending"`.
  `buildPackDraft` refuses a `reship` line outright, so no path can sell it a
  second time. `holdRowsFor` gives a `reship` line no hold. No hub order, strip
  entry, escalation or refill request is ever raised for it (its lines are
  `handed` from the start).
- **Its own waybill.** `bookShipment` accepts the `{orderId}r{n}` key (existence
  checked on `reship/of`) and books Courier Guy like any pack.
- **Shopify.** The parent's line items are already fulfilled, so nothing is
  fulfilled: the waybill is ADDED to the order's latest live fulfilment as a
  further tracking number (existing numbers kept, each with its tracking link),
  `notifyCustomer: false` — the customer agent tells the customer on WhatsApp.
  A refusal is `fulfilState: "failed"` ("Packed, Shopify not updated", Retry).
- The parent record is never written. Its name on every screen is
  `#1859 (second parcel)`.

## Out of scope (seam left)

Courier booking and waybills. `shipping.provider` is null and
`bookShipment(order)` (`scripts/shopify/onlineOrders/shipping.mjs`) returns
`{ skipped: true }`. Waybill numbers are handwritten; the Pack step has an
optional tracking-number field.

## Decisions taken without asking (2026-10-21 go-live)

- **No Shopify "fulfilment note" carries the code.** `FulfillmentInput` has no
  note field, and writing an order note or tag needs `write_orders`, which the
  app is not granted. The code reaches the customer as the Courier Guy
  customer reference; Shopify gets the waybill as the tracking number.
- **Uniqueness by registry, not index**: `/online_order_refs/{code}` is claimed
  in one transaction — atomic, exact path, never a scan.
- **Not found takes two taps** on the Display Checks strip: it is not undone by
  the next tap and it emails Junid.
- **(Superseded 2026-10-21)** hub orders used to be keyed by the order's code
  (`KQZ-{line}-{unit}`); every unit now has its own code. LEV and QGZ were
  migrated with `scripts/shopify/onlineOrders/migrate-hub-codes.mjs`.
- **The TV never speaks a website order** (no customer at the counter), and
  **the Mac mini closes the hub orders** as collected after the Pack (a lettered
  key can never be rung at a till).
- **Remaining gap:** order edits made in Shopify after pull-in are not picked up.
- **Watch after go-live:** the TV's two code ranges also bracket any future
  lettered keys (Pine's `P001`, a Pine refill cart `RP001-…`); they are dropped
  client-side, so they cost a download. None exist today (census 2026-10-21:
  565 numeric, 2,531 `R###-…`).


## Reserved for online (Junid, 5 Dec 2026)

Why, in Junid's words: "Kids SB Dunk, policy keeps 3 pairs per size at the hub. A website order takes 3 pairs ...
they sit in the online / packing area but still count as on hand at Hub 2, so staff see none, and the refill scan
raises nothing because it thinks the hub holds 3." Refill policies, targets and the scan are untouched: the scan
simply reads the true shelf count.

| Moment | What happens | Ledger (`/stock_movements`, cell `lastType` "adjustment") |
|---|---|---|
| line becomes `handed` (hub Mark as Sent, shop Handed over, Central Found) | the unit leaves that cell at once | `online_reserve` −qty `from` the cell, id `online_reserve_{orderId}_{i}_g{gen}` |
| the packer taps Pack | just before the sale, the POS calls `onlineReservePackRelease` (keyed to the pack claim's sale id): the unit goes back on its shelf, record `released`; the pack sale then deducts it with its ordinary `sold` row — one deduction in total, and every reader of `sold` (Clothing Sold, display rows, returns' proof) sees a normal sale | `online_reserve_return` +qty, `onlineReserve.kind` "pack_release", id `online_reserve_release_{orderId}_{i}_g{gen}`; then the sale's `sold:{saleId}:…` |
| the pack sale has landed | finished: `sold`. Nothing goes back | none |
| a pack released but never landed (refused, closed tab) | after 10 min, if still sent, it leaves the shelf again (new gen) | `online_reserve` again |
| packed from a till that has not reloaded (no release) | its `sold` took the unit a second time | `online_reserve_net` +what that row took, id `online_reserve_net_{orderId}_{i}_g{gen}` |
| line or order cancelled, credited (`resolved`), re-routed, swapped, rung by hand | back to the cell it came from | `online_reserve_return` +qty `to` the cell, id `online_reserve_return_{orderId}_{i}_g{gen}` |
| packer marks the handed unit Damaged / Not here (POS `onlineLineUnavailable`) | its own movements write it off the source; that is given back so it leaves once | `online_reserve_net` +what those rows took |
| 7 days out, neither shipped nor cancelled | **nothing moves** (no auto-return); listed for a person | — |

Every row carries `actor: "system:online-reserve"`, `link.orderId` and `onlineReserve { orderId, line, kind, gen }`.
Not enough on the cell's books (two orders for the last pair, a count already wrong): nothing is deducted, the record
says `short`, and the Pack deducts that unit as it always did (never retried for the same hand-over).

Nodes (server-only, Admin SDK; no client rule):

- `/online_reserved/{orderId}/{lineIndex}` = `{ pid, size, sizeKey, loc, qty, gen, handKey, title, ref, state, at, mvId,
  endedAt?, endKind?, endWhy?, endMv?, netQty?, saleId? }`; `state` `reserving` (movement in flight; settled from the ledger next pass) · `out` (off the shelf, not shipped) ·
  `released` (back for its pack sale) · `sold` · `returned` · `short`.
- `/online_reserved_open/{orderId}` = `{ at, n, wait? }` — orders with a unit out (`wait`: the 5-min sweep follows it; a sold row that never lands keeps it here until the overdue list shows it).
- `/online_reserved_dirty/{orderId}` = ms — a trigger found the order busy; the 5-min sweep works it and clears it.
- `/online_reserved_overdue` = `{ at, n, items }` — out more than 7 days (refreshed hourly; Jamie's evening report lists it).
- `/online_orders/{orderId}/reserveOut/{i}` = `{ pid, sizeKey, loc, qty, gen, at }` — present while the unit is out; read by
  the POS Pack and by `holdRowsFor`.
- Hold rows gain `out`: units of the row already off their shelf. They are not in `locs` (the walk-in guard, the router
  and Jamie count `locs` at a shelf); `qty` still includes them (Shopify still commits them), and the website push adds
  `out` back to the pool (`inventorySync.mjs withoutForeignHolds`), so the website shows the same number as before.

**On hand** after this change = `/stock/{loc}/{pid}/{size}.qty`, as always. It no longer includes units sent for a website
order; nothing needs to be subtracted from it.

Functions (`functions/onlineReserve/`): `onlineReserveLine` (a line's `source/status` to or from `handed`),
`onlineReserveOrder` (the order's `status`), `onlineReserveSweep` (every 5 min for orders waiting on a stock row; at :50
each hour every open order, before the refill scan, and the overdue list), `onlineReservePackRelease` (callable, the
POS Pack; online-orders permission flag; refuses unless the order's `packClaim.saleId` matches). One order is worked by one invocation at a
time (60 s lease at `/online_reserved_lock/{orderId}`). Switch: `/config/onlineOrders/reserveOnSent = { on: true }`; off
stops new reservations only — open ones still finish.

Known edges, accepted (architect review, 5 Dec 2026):

- Between the release and the sale (seconds; longer only if the sale is queued offline), the unit is back on its
  shelf's count but still in the order's hold `locs`, so the walk-in guard protects it exactly as it did for every
  website unit before this change. If another order's Sent takes that count meanwhile, this order's re-reservation
  records `short` and its pack sale deducts as before.
- A Sent landing while the Pack reads the order (between the reserve movement and `reserveOut`) means the till skips
  the release: the sale and the reserve both deduct for a few minutes, then `online_reserve_net` gives one back.
- The release checks the online-orders flag and the order's claim `saleId`, not which login made the claim.

## Releasing a finished order's holds (S115-RESERVED, 18 Dec 2026)

Why: website order #3678 was cancelled but its hold row stayed, so Hub 1's only size 4 stayed "reserved" and a shop
order for it was refused at checkout. A hold row now goes when its order ends.

Rule (`onlineReservationRelease`, trigger on `/online_orders/{orderId}/status`): when the status becomes `cancelled`,
`closed` or `fulfilled_elsewhere` (never `packed`: a packed order still holds the lines it resolves), the function
re-reads the status (does nothing if it is no longer terminal), reads the order's `lines`, and for each distinct
pid/sizeKey reads the exact row `online_reservations/{pid}/{sizeKey}/{orderId}`.

- A row with `out` units is left alone: those units are off the shelf and `onlineReserveSweep` returns them.
- Any other row is removed (in a transaction, so a row that gains `out` meanwhile is kept). Before it goes, it is
  written to `/online_reservations_released/{orderId}/{pid}__{sizeKey}` = `{ row, status, releasedAt, by }` (the undo
  record: put `row` back to restore), and `shopify_inventory_dirty/{pid}` and `shopify_inventory_dirty_concrete/{pid}`
  are bumped so the website count updates.
- Order ids must match `/^[A-Za-z0-9_-]{1,120}$/`.

Deploy: `firebase deploy --only functions:onlineReservationRelease`. Holds already stale today are cleared once with
`scripts/online/release-stale-reservations.mjs` (dry run by default; `--apply --log <file>` writes a rollback file first;
`--undo <file>` restores).


## Orders that ship together (S135, Junid 21 Dec 2026)

Mark them (dry run without `--commit`; `--clear` undoes; web order numbers, never names):

    node scripts/online-orders/ship-together.mjs 3320 3335 --commit

Do this instead of a "ships with #N" courier-hold note: a held order can't be packed. The mark is `online_orders/{id}/shipGroup`.

- The packing screen shows ONE entry with every item and order number; "Pack — one parcel" packs each order (stock per line, from where it was picked).
- The mini books nothing until every live order is packed, then ONE Courier Guy shipment for all the lines. Every order gets the same waybill and its own Shopify fulfilment.
- A cancelled, refunded or collected order is left out. If it was already booked, the shared booking is never cancelled for one order; Junid is told to take those items out.

## Collected in person

"Collected in person" on a web order (or on the shared entry): stock comes off once through the Pack's sale (none if already packed), no courier, Shopify marked fulfilled with no customer notice. Jamie stays silent (`shipping/ownCourier.collected`). Refused if a courier is booked, the money was refunded, or a piece has not been picked.
