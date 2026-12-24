# The store app, read from a local copy

**Status:** BUILT, behind a flag that is off. Measurements taken live on
**2026-09-19**.
**Purpose:** cut this app's Firebase read bandwidth to near zero by giving every
device one full download at setup and nothing but small change records
afterwards.

This document is the map. It names every read site that costs money, says which
local store answers it, which change feed keeps that store current, what the one
download costs, and what a device should cost per trading day once it is done.

Everything here that is a number was **measured**, not estimated, unless it says
"estimate" in the line.

---

## 1. Why

The app reads whole RTDB nodes on every screen mount. The nodes are no longer
small. Measured against the live database on 2026-09-19 (RTDB REST, which does
**not** gzip — see `reference_rtdb_read_costs_measured`):

| node | bytes | children |
| --- | ---: | ---: |
| `/insights_log` | 35,800,960 | 112,968 |
| `/stock_movements` | 31,808,870 | 90,922 |
| `/refill_requests` | 9,029,369 | 27,456 |
| `/restock_log` | 8,002,748 | — |
| `/stock` (10 locations) | 6,888,454 | 10 |
| `/products` | 4,679,403 | 4,945 |
| `/orders` | 2,647,522 | 3,016 |
| `/customers` | 1,808,403 | 9,662 |
| `/restock_requests` | 1,388,860 | — |
| `/settings/stockHold` | 2,044,835 | — |
| — of which `config`, the only part read | 149 | — |
| `/settings/hubSneakerCount` | 1,158,028 | — |
| — of which `register`, the only part read whole | 353,404 | — |
| `/returns_log` | 750,814 | — |
| `/settings/displayRows` | 333,910 | — |
| `/settings/displaySlots` | 138,896 | — |
| `/settings/productTaxonomy` | 19,346 | — |
| `/users` | 12,746 | — |
| `/locations` | 927 | — |

Per-location `/stock` (the six active locations; `base`, `studio`, `trophy` and
`in_transit` make up the remainder of the 6.89 MB total):

| location | bytes |
| --- | ---: |
| `marathon-pe` | 1,612,823 |
| `hub2` | 1,546,902 |
| `central` | 1,416,349 |
| `hub1` | 547,179 |
| `marathon-pine` | 304,062 |
| `hub3` | 128,731 |

Product imagery in Cloud Storage:

| object | count | bytes |
| --- | ---: | ---: |
| `products/*/thumb_300.webp` | 5,292 | 111,346,582 |
| `products/*/photo.jpg` | 5,345 | 674,239,666 |

A tablet that opens Insights, then Customers, then the Source screen pays
`/insights_log` once per provider lifetime and `/stock_movements`,
`/refill_requests` and `/products` again on each mount that is not already
subscribed. A parked stale bundle once cost about **$400/month** on its own.

---

## 2. The shape of the answer

```
            ┌───────────────────────── one time, at setup ────────────────────┐
  RTDB  ───▶│ full read of each mirrored node ──▶ IndexedDB  (marathon-store-mirror) │
            │ thumbnails ──────────────────────▶ Cache Storage (no service worker)   │
            └────────────────────────────────────────────────────────────────┘

            ┌───────────────────────── every pass, afterwards ───────────────┐
  RTDB  ───▶│ ranged reads from a stored cursor ──▶ the same stores          │
            └────────────────────────────────────────────────────────────────┘

  screens ──▶ local store  ⊕  outbox (this device's unsent writes)
  writes  ──▶ outbox ──▶ RTDB          (orders, fulfil, transfer, receive, count,
                                        display confirm — unchanged semantics)
```

Two rules hold the whole thing up, and both are lessons paid for on the POS
mirror:

1. **Empty is never success.** A leg that reads zero rows from a node that
   cannot legitimately be empty records a *failure*, keeps the rows it already
   has, and throws. A short page never deletes local data and never stamps
   itself healthy. (The POS mirror once shrank from 4,654 products to 799 and
   reported both legs `ok: true`.)
2. **A local read must include this device's own outbox.** Otherwise a user
   sees a stale number immediately after their own action.

---

## 3. Every read site that costs money

"Local store" is the IndexedDB object store (or meta key) that answers it after
the switch. "Feed" is what keeps that store current — see §4.

### 3.1 The five chokepoints

Almost all of the cost funnels through five functions. Switching these five
switches most of the app.

| # | chokepoint | node(s) read today | local store | feed |
| --- | --- | --- | --- | --- |
| 1 | `useProducts()` — `src/App.jsx:579` | `/products` whole | `products` | `changes` |
| 2 | `useOrders(scopeShop)` — `src/App.jsx:911` | `/orders` whole or `destShop`-scoped | `orders` | `changes` |
| 3 | `useCustomersDb()` — `src/App.jsx:1788` | `/customers` whole | `customers` | `changes` |
| 4 | `usePath(path)` / `usePathState(path)` — `src/components/stock/useStock.js` | `/stock`, `/stock/{loc}`, `/stock_movements`, `/refill_requests`, `/transfers`*, `/stock_alerts`*, `/locations`, `/settings/displaySlots`, `/settings/displayRows`, `/settings/hubSneakerCount/register/{hub}`, `/settings/missingProductsHidden`, `/settings/stockHold`, `/config/transit` | `stock`, `movements`, `refills`, `displaySlots`, `displayRows`, `displayRegister`, `docs` | `changes` + `movements` |

**A leg is scoped to what is actually read whole.** `/settings/hubSneakerCount`
is 1.15 MB, but the only part any mirrored read touches is `register/{hub}` at
353 KB — `counted` and `sessions` are reached by one-shot `get()`s and always
will be. Mirroring the parent would have put 800 KB on every device for ever to
serve nothing. The mirrored leg is `/settings/hubSneakerCount/register`, and a
read of a sibling returns MISS and goes live, which is correct.

Two nodes carry **base64 images inline**: `/restock_requests` and
`/restock_log`. That is real weight in the setup download (8.0 MB and 1.4 MB),
and it is weight the app pays on every whole-node read today.
| 5 | `InsightsLogProvider` — `src/insights/InsightsLogProvider.jsx:41` | `/insights_log` whole | `insights` | `insights` |

### 3.2 The rest, by node

| read site | node | local store | feed |
| --- | --- | --- | --- |
| `useTvOrders()` — the always-on kiosk | `/orders` key range `001…999` | `orders`, with the SAME key bound applied locally | `changes` |
| `useInsightsLogRecentDays(days)` `src/App.jsx:1078` | `/insights_log` key range | `insights` (range applied locally) | `insights` |
| `useAllSourceResponses()` | `/restock_requests` whole (1.4 MB, base64 photos inline) | `restockRequests` | `changes` |
| `useClothingOos()` | `/clothing_sold_refills` whole (4 B live) | `docs` | `changes` |
| `useClothingSoldMovements(from)` `src/App.jsx:1586` | `/stock_movements` `orderByChild(ts)` range | `movements` (range applied locally) | `movements` |
| `useRestockLogRaw(date)` | `/restock_log/{date}` | `restockLog` | `changes` |
| `useRestockLogAll()` `src/App.jsx:1732` | `/restock_log` whole | `restockLog` | `changes` |
| `useReturnsLog()` `src/App.jsx:1751` | `/returns_log` whole | `returnsLog` | `changes` |
| `useCustomerIndex()` `src/App.jsx:1822` | derived from `/insights_log` | `insights` | `insights` |
| `useBroadcastHistory()` `src/App.jsx:1892` | `/broadcastHistory` (1.8 KB) | not mirrored — live, trivially small | — |
| `useGroupBroadcastHistory()` `src/App.jsx:1917` | `/broadcasts` (4 B) | not mirrored | — |
| `useNameProposals()` / `usePhotoProposals()` `src/App.jsx:3364,3379` | `/aiAssistant/*` | not mirrored — admin-only, small | — |
| `useTaxonomy()` `src/components/admin/useTaxonomy.js` | `/settings/productTaxonomy` (19 KB) | `docs` | `changes` |
| `RefillHistory` / `MissingFootwear` — one-shot `get()` on a button press | `/refill_requests` whole (9.0 MB) | `refills`, via `readPathOnce` | `changes` |
| `useStyleCodeConfig()` `src/components/admin/useStyleCodeConfig.js:34` | `/settings/styleCodeConfig` | not mirrored — small, admin | — |
| `useLayby()` `src/components/layby/useLayby.js:38` | `/laybys` | not mirrored — POS-owned | — |
| `CardReconScreen` `src/components/cardrecon/CardReconScreen.jsx:187,196` | `/card_batches` | not mirrored — owner-only screen | — |
| Social / Shopify / admin `get()` call sites | per-record | not mirrored — occasional, per-record | — |
| `ensureBarcode()` `src/components/stock/barcodeStore.js` | `/products/{id}/barcodes/{size}`, `/barcodes/{code}` per record | not mirrored — the store app never reads `/barcodes` whole | — |

\* `/transfers` (2.2 KB) and `/stock_alerts` (4 B) go through that chokepoint
but are **not legs**, so `legFor` returns MISS and they stay live. That is
correct — both are smaller than the change record that would track them — and
it is listed here because the chokepoint's name would otherwise imply
otherwise.

**Still live, and named rather than left out.** These render product photos or
read small nodes on occasional, admin-or-owner-only screens and were not
switched: `src/components/admin/*` (the bulk-pricing, specials, style-code and
new-product surfaces), `src/components/social/*`, `src/components/shopify/*`,
`src/pages/DisplayChecks/*`, `MarketingView`, `useDisplayChecks`,
`useAttentionLists`, and `armingStore`'s per-hub `get(stock/{hub})`. They are a
real remaining cost on those screens and a short list rather than a silence.

**Not mirrored, and why.** Anything read one record at a time, anything under a
kilobyte, and anything on an owner-only or admin-only screen stays live. The
mirror is for what is read *whole*, *often*, by *staff*. Adding a node to the
mirror costs setup bytes on every device forever; adding a live per-record read
costs a few hundred bytes when someone presses something.

### 3.3 Photos

| surface | object | held where |
| --- | --- | --- |
| every grid, list, picker, order card, refill row | `products/{id}/thumb_300.webp` | Cache Storage, pre-downloaded at setup (trickled, non-blocking), rendered via `<MirroredImg>` |
| product detail, label print, re-shoot compare | `products/{id}/photo.jpg` | Cache Storage, **fetched on demand once** and kept — never pre-downloaded |

**THE ONE PLACE A SCREEN CAN DIFFER FROM TODAY, stated rather than buried.**
An order, batch or refill card renders `productPhotoUrl` — a copy of the
product's photo url taken AT THE TIME THE ORDER WAS PLACED. The photo cache is
keyed by product id, so on a mirrored device such a card shows the product's
CURRENT thumbnail, not the one captured then. It only diverges for a product
that has been re-shot since, and when it does it shows the picker the shoe as
it is now rather than as it was — which is the more useful of the two. It is
recorded here because "exactly what it displays today" is the constraint this
work is held to, and this is the single exception. The POS mirror made the same
trade.

**31 render sites are wired**: App.jsx's shared `ProductPhoto` helper (and all
17 of its call sites), its seven grid `<img>`s, and six staff-facing stock
components. A browse screen showing forty products goes from 4.4 MB to nothing.
The admin, social and display-check surfaces are still on the network — see
"Still live" in §3.2.

674 MB of full-size originals is not a thing to put on a phone. The thumbnail
set is 111 MB and is what every browsing surface actually renders. A full-size
photo is fetched the first time a person opens that one product and never
again.

### 3.4 How a screen actually switches

One function answers every screen:

```js
readMirroredPath(db, path)   // exactly what get(ref(database, path)).val() would return
```

The same tree, entered at any height; `null` — never `{}` — for an empty node,
because RTDB cannot store an empty object and every `if (!data)` in this app
depends on that; and `MISS` for a path no leg covers, which is a *different*
answer from null and is what makes a live fallback possible.

Every switched hook keeps its own shaping function and uses it for **both**
sources, so what a screen holds cannot depend on where the rows came from. The
one deliberate exception is the legacy `{items:[…]}` products migration, which
WRITES — a mirrored read must never write to the database it is a copy of.

**The decision is synchronous.** A hook decides on its first render whether to
open a live `onValue`, and opening one costs the whole node. So "is this device
serving locally" cannot be an answer that arrives later: it is a hint in
`localStorage` (`src/offline/serving.js`), refreshed after every pass. It is a
hint and not data — every hook falls back to a live read the moment the local
copy cannot actually answer, so a stale hint costs one check and never a blank
screen.

`src/offline/__tests__/servingSkipsTheSubscription.test.jsx` counts `onValue`
calls, including on the first render. A version of this work that read locally
*and* subscribed would pass every other test and save nothing.

### 3.5 A person never sees their own action undone

On a mirrored device the path from "I pressed Send" to "the screen shows it" is
RTDB → trigger → change record → this device's feed, which is a second or two.
That is long enough to press a button, see the old number, and press it again.

`src/offline/pendingWrites.js` echoes the paths just written until the feed
carries the same fact back round. It is an **echo, not a queue**:

- writes are completely unchanged — orders and the five warehouse actions go
  straight to RTDB with the same transactions and the same failure behaviour;
- it is recorded *after* RTDB accepts, so it echoes what the database took,
  never what we hoped it would;
- it expires, so it can never pin a value on screen after somebody else has
  changed it.

It is fed at `applyMovement.js`, which every fulfil, transfer, receive, count
and adjust in this app goes through, rather than at all fifty-odd write sites.

---

## 4. The change feeds

Three mechanisms, chosen per node by what the node *is*. No feed is a
whole-node read, and every feed resumes from a cursor persisted in `meta`.

### 4.1 `insights` — append-only, push keys, no index

`/insights_log` keys are Firebase push keys, which encode write time.
`orderByKey().startAfter(<last key held>)` is therefore a complete forward feed
and needs **no `.indexOn`**. `src/insights/insightsLogRange.js` already owns the
key arithmetic and the measured ±48 h skew padding; callers keep filtering on
`timestamp`, exactly as they do today, so the range can change what is
downloaded and never what is rendered.

### 4.2 `movements` — append-only, indexed on `ts`

`/stock_movements` rows are immutable once written and carry an ISO `ts`.
`orderByChild("ts").startAt(<last ts held>)` is a complete forward feed. The
index **already exists live**: `/stock_movements` `.indexOn: ["ts"]`. No paste
needed.

### 4.3 `changes` — everything mutable, via one change log

The mutable nodes (`/products`, `/stock`, `/customers`, `/orders`,
`/refill_requests`, `/restock_log`, `/restock_requests`, `/returns_log`,
`/settings/*`) have no field that reliably moves on every write, so there is
nothing to range over. Rather than add an `updatedAt` to dozens of write sites
in two repos — and trust that none is ever missed — one Cloud Function trigger
per node appends a tiny record to a single log:

```
/mirror_changes/{pushKey} = { n: "<node>", k: "<child key>", t: <serverNowMs> }
```

Push keys again, so the client reads `orderByKey().startAfter(cursor)` and needs
**no `.indexOn`**. For each record the client re-reads that one child
(`/products/p123…` is about 950 bytes) and upserts it; a child that reads back
`null` was deleted and is removed locally. Deletes therefore propagate, which a
timestamp cursor could never do.

**Retention and the honest failure.** A sweeper keeps 30 days of
`/mirror_changes`. A device whose cursor is older than the oldest record kept
**cannot** catch up, and must not pretend to: it records the leg failed with
reason `cursor-expired` and runs that leg's setup download again. This is the
only path back to a full read after setup, it is deliberate, and it is visible
on the status dot. **The new cursor — the head of the log — is taken in the
same step, before any leg is re-read** (`sync.js resetFeedCursor`); a device
with no cursor at all is treated the same way. See §12a for the trap that
leaving it "for the next setup run" was.

**Cost of the feed itself.** One small RTDB write and one function invocation
per mutation. Measured mutation volume over the 7 days to 2026-09-19:
`/stock_movements` +1,868,227 bytes and `/insights_log` +2,024,392 bytes, which
bound the mutation rate at roughly 6,000 rows/week on the two busiest nodes.
A `/mirror_changes` record is about 60 bytes.

### 4.3a How fast it is

A cadence alone makes every screen as stale as the cadence, and a minute
between one device's write and another's screen is not "what it displays
today". So the 60-second pass is a **floor**, and on top of it sits an
`onChildAdded` over `/mirror_changes` that is **one record wide**
(`orderByKey().limitToLast(1)`) — it streams each new record as it is written,
about 85 bytes, never a node and never a backlog. (It used to be opened *from
the cursor*: a device with an old cursor was sent the whole backlog by the
listener and then read it again as pages, and a device with no cursor
subscribed to the whole 30-day log — §12a.)

It is a **signal, not a source**: the callback does not carry the record into
the mirror, it asks the engine to run a pass, which reads the page properly and
commits it with its cursor. One path applies changes and it is the tested one.
A burst is debounced, so a refill run costs one pass rather than hundreds.

### 4.3b The `/stock_movements` cursor is a PAIR

`ts` is not unique — one transfer writes several movements with an identical
ISO string — so the bound must be inclusive or every movement of a multi-size
transfer but one is lost. Inclusive on `ts` alone, though, means every pass
re-reads every row sharing the newest timestamp, for ever: fifty movements at
one timestamp × 1,440 passes a day is about 25 MB per device per day, against
a budget of 267 KB.

RTDB's two-argument `startAt(value, key)` is the answer. The cursor carries
`{ ts, key }`, resumes at the exact row last consumed, and re-reads **one** row
instead of a timestamp's worth. The duplicate is an upsert and costs nothing.

**Verified against the live database, 2026-09-19** (read-only, from the Mac
mini, since node on the laptop cannot reach Google):

- `/stock_movements` under `orderByChild("ts")` is ordered by **(ts, key)** —
  confirmed over a live page.
- `startAt(ts, key)` is **inclusive of that exact pair**: resuming at the last
  row consumed returns that row first.
- a row sharing the cursor's `ts` but sorting before its key is **excluded**.

And the hazard is not theoretical. In that one eight-row live page, three
movements share `2026-09-15T07:35:13.608Z` and two share
`2026-09-15T07:21:12.205Z` — a single sale writing several lines at one
instant. An exclusive bound would have lost two of the first three.

### 4.4 What is NOT a feed

Nothing re-reads a whole node after setup. Nothing polls. There is no
"re-sync everything every four hours" cadence, which is what the POS mirror does
for `/products` and which would defeat the purpose here.

---

### 4.5 `/orders` on a shop-bound tablet: one shop's part, through the shop's own query

Added 3 Dec 2026 (cost watch of 2 Dec).

**The problem.** An account with `users/{uid}/destShop` is refused `/orders`
whole; the read rule answers it only for `orderByChild("destShop")` bounded to
its own shop. The mirror used to read that as "this account may not read
`/orders`", marked the leg not-permitted, and the tablet held its shop's whole
order book as a live query — every order the shop has ever had, sent again in
full whenever the tablet reconnected and one order had changed. On 2 Dec that
one query was the largest single client cause on the bill (about 1.1 GB of a
4.8 GB client day), from about sixteen devices that reported "20 of 21 legs".

**What the rule answers.** Tried read-only against the LIVE rules on
3 Dec 2026, as two different shop-bound accounts (two different shops). No
rule was changed for this and none needs to be.

| Read, as a shop-bound account | Answer |
|---|---|
| `orderByChild("destShop").equalTo(shop)` (the old live query) | answered |
| `orderByChild("destShop").startAt(shop).endAt(shop).limitToFirst(n)` | answered — the shop's first `n` rows, in key order |
| `orderByChild("destShop").startAt(shop, afterKey).endAt(shop).limitToFirst(n)` | answered — inclusive of `afterKey`, then the rows after it |
| `orderByChild("destShop").startAt(shop, key).endAt(shop, key)` (also `equalTo(shop, key)`) | answered — that one row; `null`, not an error, if the row is another shop's or does not exist |
| `orderByChild("destShop").equalTo(otherShop)` | **refused** |
| `orderByChild("destShop").startAt(shop, key)` with no `endAt` | **refused** |
| `orderByChild("destShop").startAt(shop, key).endAt(<anything past the shop>)` | **refused** |
| `orderByKey()` pages, `/orders/{id}` by path, `/orders` whole | **refused** |

So the query SHAPE is the permission. `rtdbAdapter.scopedKeyPageConstraints`
and `scopedRowConstraints` build the two answered shapes and
`adapterQueryShapes.test.js` pins them.

**What the mirror does with it.** For a shop-bound account the adapter the
engine holds is wrapped (`legScope.createScopedAdapter`): its key pages and
row reads of `/orders` become the shop's. The engine then does what it does
for every snapshot leg — a staged forward walk to set up, one row read per
change record to stay current. The copy:

- records what it holds (`legScope.orders` in the meta store), and is emptied
  when an account with a different scope signs in on the same tablet;
- is served as `orders@<shop>`, never as `orders`. Only `useOrders(shop)` for
  that same shop reads it; a reader of the whole node, another shop or a hub
  reads live exactly as before;
- is never judged against the census or the key list (both describe the whole
  node), and so is **walked again once a day** instead (`SCOPED_REWALK_MS`,
  plus up to six hours of per-device jitter, only while the app is in use,
  within the daily download bound). The new rows replace the old in one
  transaction; a walk that fails or comes back implausibly short changes
  nothing. Cost: one shop's orders per tablet per day — about 4.9 MB for the
  largest shop on 2 Dec, against roughly 335 MB a day for one tablet on the
  live query;
- may be empty: a shop with no orders is a finished download.

**What a walk may commit.** A walk captures the account's scope once and
names it on every page and row read; the adapter does not ask "who is signed
in now?" in the middle of one. Before anything is written the scope is asked
again and every row is checked to carry that shop's `destShop`; a mismatch
clears the staged pages and writes nothing. A change-feed page does the same:
a row that is not the shop's is treated as "not there", and a page whose
account changed while it was being read is abandoned with the cursor unmoved.

**When the daily walk fails.** The copy is left as it was and goes on being
served. The back-off is kept in the meta store (`scopedState.orders`), so a
reload does not reset it: an hour after a first failure; a day only after a
second in a row of the same DATA verdict (an unconfirmed shrink, a row outside
the shop) — timeouts and dropped lines stay at an hour however many in a row; a failing walk spends at most one slot of the daily download bound
per day. A walk the shrink guard refuses is recorded in the leg's health as
`rewalk-failed` (visible in the device's `guard`, still served), and if the
next walk reads the very same count it is believed — a shop whose orders
really dropped is not held to the old number.

**A copy that holds rows is never replaced by nothing.** The shrink guard
allows a small absolute drop, so for a shop with twenty orders "zero" would be
inside its allowance — and zero is what a dead line reads. So the daily walk
requires the connection to be up before the first page and after every page
(one "no" and nothing is written), and a walk that reads no rows where the
copy holds some always fails, however many times it repeats. A missed
change-feed row is owed one walk whatever back-off is running; timeouts never
lengthen the wait beyond an hour; a short count can confirm the next one only
within 48 hours.

**A refusal is not believed the first time.** The database answers
`permission_denied` to a request made while signing out, with an expired
token or rejected by App Check, exactly as it does for a rule that says no.
One refused row or page changes nothing. It is treated as real only when the
account is still the one the walk began for, a one-row probe is refused too,
and the next walk, an hour later, meets the same. Then the copy stops being
served — and every six hours one row is asked for again; when it is answered
the copy is downloaded and served again without a reload.

**Recovering a refused copy, and a walk's replay.** A copy that was refused
and is not served is downloaded again when the rule answers. A smaller count
is believed on a second complete download that reads about the same count
(within 3 rows or 2%, from 50 rows up; 2% below that); an EMPTY shop is
believed only on a second online, complete read at least ten minutes after
the first, and never over a copy that is served. After a daily walk's swap the
change log since the walk began is replayed over it, each row only if the
store still holds what the swap wrote; the swap records, in its own
transaction, that the replay is owed, and the record goes only when it lands.

**If the rule ever stops answering.** A change to the `/orders` read rule that
refuses the shapes above would send every shop tablet back to the live query,
and — as long as the live `equalTo(shop)` query is still answered — the app
would go on working, which is exactly why it must be visible. (A change that
refused the live query too would leave no fallback at all: that is an outage,
not a quiet cost.) A
refused SCOPED read is recorded with the leg's health detail beginning
`scoped-read-refused`, and the device reports it in its `/mirror_devices`
record in the `scopedRefused` array (the legs whose scoped read is refused,
e.g. `["orders"]`) and, when it is the first guard by rank, as
`guard: { leg: "orders", reason: "scoped-read-refused" }` (an ordinary
whole-node refusal trips neither). `guard` names only ONE guard, so a tablet
with another guard ranked first would be missed by it. Anyone changing the
`/orders` rule should re-run the table above first; count `scopedRefused`
containing `orders` across the fleet — a record without the field is not
refused — and a count above zero means the saving has gone.

## 5. Setup download, per device

Measured, 2026-09-19.

### 5.1 Data — in the background, behind a working app

| node | bytes |
| --- | ---: |
| `/insights_log` | 35,800,960 |
| `/stock_movements` | 31,808,870 |
| `/refill_requests` | 9,029,369 |
| `/restock_log` | 8,002,748 |
| `/stock` | 6,888,454 |
| `/products` | 4,679,403 |
| `/orders` | 2,647,522 |
| `/customers` | 1,808,403 |
| `/restock_requests` | 1,388,860 |
| `/returns_log` | 750,814 |
| `/settings/hubSneakerCount/register` | 353,404 |
| `/settings/displayRows` | 333,910 |
| `/settings/displaySlots` | 138,896 |
| `/settings/productTaxonomy` | 19,346 |
| `/users` | 12,746 |
| `/settings/missingProductsHidden` | 9,991 |
| `/locations` | 927 |
| `/settings/stockHold/config` | 149 |
| `/config/transit` | 99 |
| `/settings/stockHold/held` | 4 |
| `/clothing_sold_refills` | 4 |
| **total** | **103,674,879 (≈ 103.7 MB)** |

Twenty-one legs. The same table drives the progress line
(`MirrorDownloadGate.LEG_BYTES`), because a bar weighted by legs-done rather
than bytes would show 18 of 21 at under 40% of the download — `/insights_log`
and `/stock_movements` are 65% of it between them — and then sit still for
minutes. `downloadGate.test.js` asserts the two agree and that every leg in the
registry has a size, so a leg added without one cannot leave the bar short of
100% for ever.

**It does not block, since PR #624.** The first open shows one card with one
button, Download. Tapping it records the consent, opens the app on the spot and
runs the download underneath — the device is asked once, and every open after
that resumes it by itself until the copy is complete. Until it IS complete,
`refreshServing` has written nothing, so every screen reads live exactly as it
does today. The progress moves to the status dot.

**And it can be abandoned.** `runSetup` takes a `keepGoing` callback and asks
it between legs, so a kill switch arriving in the middle of 104 MB stops the
download as well as the reads. Between legs, so a leg is never half-swapped.

**A short FIRST download is refused by the census, not by the shrink guard.**
The shrink guard protects a copy that already exists; on a fresh device `held`
is 0, so a catalogue truncated to a fifth of itself reads as "more than I had".
So `/mirror_counts` is asked, FORCED, at the end of the download and before
anything is served. A copy that is still SHORT of the census after its one
repair is not served and not downloaded again for that census (§12a).

### 5.2 Photos — background, non-blocking

| | count | bytes |
| --- | ---: | ---: |
| thumbnails | 5,292 | 111,346,582 (≈ 111.3 MB) |

The setup screen blocks on the data legs only. Thumbnails trickle afterwards, a
few per pass, and a missing thumbnail degrades to the placeholder the app
already shows — it never blocks a screen. A device is *usable* after ≈ 103.7 MB
and *complete* after ≈ 215 MB.

### 5.3 What that replaces

A single staff tablet that opens Insights, Customers, the Source screen and the
Refill Queue during a shift pays, today, on the order of
35.8 + 1.8 + 31.8 + 9.0 + 4.7 + 2.6 MB ≈ **86 MB per cold pass**, and pays it
again on each reload, each forced update and each provider release. The setup
download is paid **once, ever, per device**.

---

## 6. Steady state, per device per day

Derived from the measured 7-day mutation volume above, divided by 7:

| feed | bytes/day |
| --- | ---: |
| `insights` (`/insights_log` deltas) | ≈ 289,000 |
| `movements` (`/stock_movements` deltas) | ≈ 267,000 |
| `changes` log itself (≈ 60 B × mutations) | ≈ 60,000 (estimate) |
| re-read of changed children (products/stock/orders/refills) | ≈ 400,000 (estimate) |
| version poll (`/version.json`, 1 × 5 min) | ≈ 15,000 |
| the pass itself (3 bounded reads a minute, mostly empty) | ≈ 120,000 (estimate) |
| the live change signal (`onChildAdded`, ≈ 60 B a record) | ≈ 60,000 (estimate) |
| **total** | **≈ 1.15 MB per device per day** |

Against ≈ 86 MB per cold pass today, several times a day, per device.

These are the numbers to hold the rollout to: **the flag goes on for one device,
a trading day is measured with the RTDB profiler, and the measured figure
replaces the estimate in this table before the flag goes on for everyone.**

---

## 7. Two id namespaces

The same shop has two ids and they are not interchangeable:

| meaning | POS / shift header | `/stock` and `/orders.destShop` |
| --- | --- | --- |
| Marathon PE | `pe` | `marathon-pe` |
| Marathon Pine | `pine` | `marathon-pine` |

The mirror maps this **explicitly**, in one place, and refuses an id it does not
know rather than guessing a path. A guessed path is exactly how the POS mirror
came to read `/stock/pe`, get zero rows, and stamp itself healthy.

The hub locations (`central`, `hub1`, `hub2`, `hub3`) have one id each.

---

## 8. Writes

Writes do not change semantics. Orders and the five warehouse actions — fulfil,
transfer, receive, count, display confirm — keep working exactly as they do
today. What changes is that they go through an **outbox**: the write is recorded
locally, applied to the local stores immediately so the screen shows the truth
the person just created, and sent to RTDB. The local read path is
`store ⊕ outbox`, so a number can never regress between pressing a button and
the write landing.

Timestamps on fields the rules validate use `serverNowMs()`, never `Date.now()`.

---

## 9. Forced update

A parked stale bundle once cost about $400/month, and a mirrored device makes
that worse rather than better: it has no whole-node subscriptions to make a
wrong bundle obvious, so it can sit on an old build for days reading a schema
the new build has moved on from.

So on a device serving from its local copy the reload is **forced** rather than
advisory: no three-minute idle requirement, and no once-per-version latch —
that latch would mean "busy at that moment" equals "never takes this build at
all".

Forced never means rude. Two things hold it off, and the first is absolute:

- **busy** — the same registry the cart and the count screens already use, plus
  "there are unsent writes", which the mirror registers;
- **a 30-second grace** after the update is first seen, so nobody is reloaded
  mid-sentence.

A device not serving from the mirror keeps exactly the old behaviour.

## 9a. The photo cache had to be spared by name

`main.jsx` cleared Cache Storage wholesale on every boot. That line predates the
photo mirror and would have deleted 111 MB of thumbnails on each load, which the
photos leg would then re-download for ever — the exact opposite of the point.

It now spares the photo cache by name, with a literal fallback so a failed
dynamic import cannot mean "spare nothing", and `photoCacheName.pin.test.js`
pins the two together. This restores nothing of the 2026-05-09 service-worker
rollback: that was a fetch-intercepting worker; this is a cache the page fills
and reads by hand.

---

## 10. Rules and indexes to paste

**`database.rules.json` is not edited by this work.** These are printed for the
owner to paste in the console.

### 10.1 New nodes `/mirror_changes` and `/mirror_counts`

There is **no live block for either** — neither node exists yet, so there is
nothing to place beside the new ones. Both inherit the database root, which
denies read and write.

`/mirror_counts` is as load-bearing as `/mirror_changes`: it is the daily
census, and it is the ONLY check this design has against a change record that
was never written. Without its read rule every census attempt is
permission-denied and the completeness backstop never runs at all.

Add, as siblings of `"insights_log"`:

```json
"mirror_changes": {
  ".read": "auth != null && auth.token.firebase.sign_in_provider != 'anonymous'",
  ".write": "false"
},
"mirror_counts": {
  ".read": "auth != null && auth.token.firebase.sign_in_provider != 'anonymous'",
  ".write": "false"
}
```

`.write: "false"` is deliberate: only the Cloud Function (admin SDK, which
bypasses rules) appends to this log. No client may.

For comparison, the live block for the node it sits beside, unchanged:

```json
"insights_log": {
  ".read": "auth != null && auth.token.firebase.sign_in_provider != 'anonymous'",
  ".write": "auth != null && auth.token.firebase.sign_in_provider != 'anonymous'"
}
```

### 10.2 Indexes

**None needed.** Every feed avoids an index by construction:

| feed | query | index |
| --- | --- | --- |
| `insights` | `orderByKey().startAfter(k)` | key order — never needs `.indexOn` |
| `changes` | `orderByKey().startAfter(k)` | key order — never needs `.indexOn` |
| `movements` | `orderByChild("ts").startAt(iso)` | `.indexOn: ["ts"]` — **already live** |

The live `/stock_movements` block, for the record:

```json
"stock_movements": {
  ".indexOn": ["ts"]
}
```

---

## 10a. What the switch being off actually costs

**Measured on the real bundle, 2026-09-19.**

| | raw | gzipped |
| --- | ---: | ---: |
| before this work (`41edf2a8`) | 2,910.04 kB | 824.12 kB |
| with the mirror merged, switch off | 2,951.16 kB | 835.44 kB |
| **difference** | **+41.12 kB** | **+11.32 kB (+1.37%)** |

The **engine** — the sync, the change feed, the database, the bootstrap — is
behind a dynamic import that never runs with the switch off, and is verifiably
absent from the served main chunk. What IS in it is the part a render path
cannot make async: the gate, the switch, the serving hint, the read hooks and
the photo hook. 11 KB gzipped, stated rather than waved at, because "imports
nothing else" was the claim and it was not quite true.

**Nothing in it RUNS with the switch off.** Every entry point checks the switch
first, including — since a review of the served bundle — the photo hook, which
was opening Cache Storage and running a `match()` on every product image
rendered. The output was always right, because a miss falls through to the
network url, but it is work that did not happen before, on a device that is
not using the mirror.

## 11. The fleet switch, the rollout, and the fleet screen

### 11.1 One value decides it, for every device

`/mirror_switch/enabled`. Every device watches it with one `onValue` on a
five-byte path and obeys it **live — no reload, no deploy**. Set it to `false`
and every open device drops to live reads within a second; set it back and they
serve from the copies they still hold, at no further download.

It is wired at `offlineMirrorEnabled()` in `src/offline/killSwitch.js`, the one
function the hook gate, the serving hint, the one-shot read, the pending-write
echo, the photo hook and the engine all already call — one conjunct rather than
six that can drift apart. A flip reaches React because `subscribeServing` also
subscribes to the switch, so every mirror-reading hook re-renders onto its live
subscription the moment the answer changes.

**Only a value somebody wrote is ON.** `true`, or a string saying so.
Everything else is off, including ABSENT — so pasting the read rule changes
nothing by itself, and clearing the node is a kill rather than a start. A
device that cannot read the switch at all reads live, which is what this app
did for two years. A device that HAS heard an answer keeps it in
`localStorage` across a reload and across a dead line, so the tablet in the
back room goes on serving its copy: a failed re-read is not a kill.

**Nothing reads the database before somebody taps Download.** The consent is a
fact on the device (`setup.consented`), and the engine refuses every path
without it: the pass loop, `start()`, and — the one that was actually
happening — the pass loop's repair step, which re-downloads any leg missing a
setup marker and on a fresh device would quietly download the whole shop and
stamp it complete. `engineReadsNothingUnasked.test.js` drives the real
`startOfflineMirror` against a counting fake adapter and asserts a zero.

**The per-device flag is gone** (PR #624). There is no per-device opinion about
whether to mirror, because that is how half a shop ends up on one code path and
half on the other with nobody able to say which.

### 11.2 What each device reports

`/mirror_devices/{deviceId}`, written by the device itself
(`src/offline/deviceHealth.js`): is the copy complete, when did it last sync,
bytes spent today (measured, at the adapter, rolled over at the SAST
boundary), which build, which guard has tripped if any. Written only when
something a person would act on changes, and never more than once every ten
minutes — except a guard tripping, which reports at once. About 300 bytes, a
handful of times a day.

**Mirror Fleet** — super-admin tile, `#admin/mirror` — lists them all, newest
first, and carries the kill switch behind one confirmation. It reads
`/mirror_devices` ONCE with `get()` and subscribes only to the switch: a screen
about the cost of the database must not re-download every device's record each
time any device reports.

A device that has not reported for six hours reads as **silent**, never as
healthy. The failure that hides is the one where nothing arrives.

### 11.3 The rollout itself

1. Build behind the switch — off for everyone. **Done.**
2. Paste the `/mirror_changes` and `/mirror_counts` rules. Deploy the
   change-log functions, scoped by name. **Done 2026-09-19.**
3. Paste the `/mirror_switch` and `/mirror_devices` rules
   (`node scripts/print-mirror-deploy.mjs` prints them).
4. Set `/mirror_switch/enabled = true`. Every device asks its one question on
   its next open and downloads behind a working app.
5. Watch Mirror Fleet. Replace the estimates in §6 with the `bytesToday`
   figures once devices have traded a full day on their copies.

## 12. Failure patterns this design is built against

Each of these happened on the POS mirror. Each has a named guard here.

| failure | guard |
| --- | --- |
| a short page read as end-of-node shrank the mirror and stamped itself healthy | every snapshot leg counts its rows against the server's count, refuses a shrink beyond 2% / 25 rows, keeps the last good copy, and records `shrank` |
| a leg that could not run wrote nothing, and looked identical to a leg not yet due | every leg leaves a verdict in `mirror.health.<leg>`, including "blocked" |
| an empty read wiped a good snapshot | `EmptyMirrorReadError` — empty is a failure on any node that cannot be empty |
| a failed refresh took a complete on-disk copy out of service | health carries `vouched`: what the last *accepted swap* put on disk, separate from whether the last *read* succeeded |
| `pe` vs `marathon-pe` | one explicit map, strict, returns null rather than guessing |
| a price change never reached a mirrored till | price is a field like any other, it arrives on the `changes` feed, and the end-to-end test asserts a price edit lands in the local store |
| a user saw a stale number right after their own action | every local read is `store ⊕ outbox` |
| a day-old census told every device its healthy legs were wrong, and the repair could never satisfy it | §12a: journal-widened allowance, one repair per leg per census, key-diff repair, 3 whole downloads per leg per day |
| an expired cursor expired again on every pass | §12a: the cursor is replaced by the log head, never dropped |

## 12a. The re-download storms of Oct–Nov 2026, and what bounds a download now

**What was measured.** The devices' own byte counters (`/mirror_devices`),
fleet total per day: ordinary days 0.1–0.7 GB; **28 Oct 1.5 GB, 29 Oct 3.2 GB,
30 Oct 21.4 GB, 5 Nov 2.9 GB, 9 Nov 1.7 GB, 10 Nov 6.5 GB.** One phone
(`015a0b02`, a healthy device on a healthy line) read 2.0–4.3 MB on ordinary
days, 2,003 MB on 30 Oct and 698 MB on 10 Nov. The profiler capture of 10 Nov
shows that phone starting the walk of `/settings/displaySlots`,
`/settings/displayRows` and `/settings/hubSneakerCount/register` 76–77 times
each between 13:50 and 22:30 — 313 MB — with a `/mirror_counts` read between
every lap.

**The mechanism, in order.**

1. **The census is a day old and the device is not.** `mirrorCensus` counts
   each node once, at 04:15. A device's own count follows the database all day
   through the change feed. They were compared with a tolerance of
   max(25 rows, 2%). On 10 Nov a display re-check wrote 700 `displaySlots`
   rows, 448 `displayRows` and 272 register rows (`/mirror_changes`, counted by
   node) against tolerances of 35, 43 and 31; on 30 Oct it was 616 `/products`
   rows and 808 `/stock` rows. Every device was told healthy legs were wrong.
   None of them had drifted.
2. **The repair could not satisfy the census.** A re-downloaded leg matches the
   *database*, so it still disagrees with the morning's count — and the pass
   forced a census the moment the device was whole again, which dropped the
   same legs again. One lap per repair, every 1–4 minutes, until the next
   census at 04:15 (the phone's 9 Nov storm ended at 04:16 on the 10th).
3. **Nothing counted it.** Every bound in the engine counted *failures*
   (`LEG_MAX_ATTEMPTS`, the backoff), in memory. These downloads *succeeded*.
4. **An unserved leg is read live.** A leg waiting for its repair is not
   served (`servingDecision.js`), so any screen that needs it opens its
   whole-node listener for as long as that lasts.

Two smaller leaks rode along, both found in the 11 Nov captures:

- **The expired-cursor trap.** An expired cursor was *dropped*, to be re-taken
  "by the next setup run" — but the pass loop repairs legs itself and never
  runs that setup. So the next pass read the log from its first record, stored
  that page's last key as the cursor (thirty days old, inside the one-day
  safety margin by construction), found it "expired" again on the pass after,
  and marked every leg again. One handset (`57070bab`) did this for two weeks
  at 60–140 MB a day, never whole; and with no cursor its live signal
  subscribed to the entire log, 9.7 MB a subscribe.
- **Deletes the feed applied made a leg look emptied.** `legVerdict` refuses a
  leg holding fewer rows than its record claims, and nothing lowered the claim
  when the *feed* deleted a row. A day with more deletes than writes took a
  current leg out of service; the census storm re-stamping it was what hid
  this.

`/mirror_changes` volume was **not** the cause: 2,000–6,300 records a day
across the whole month (14,272 on 3 Nov), retention never close.

**What stands in the way now** (all in `src/offline/`, no function redeploy):

| | what | where |
| --- | --- | --- |
| a fair comparison | the allowance is widened by the rows the feed has **added to or removed from** the leg since the census was taken (an edit of a row already held changes no count and widens nothing), filed by the hour each change was *recorded*, and **never by more than 10% of the census's own count**; a device with no journal that far back rebuilds it from the change log's keys (pointer records only); a copy *just downloaded* with no journal to be had is still checked, at the plain tolerance; the two histories subtract the rows they hold that are newer than the census, exactly | `censusJournal.js`, `changeFeed.js`, `sync.js checkCensus` |
| not before it has caught up | a scheduled census waits for a pass that read the feed (and each history) to its end | `sync.js runPass` |
| one repair per leg per census | the census taken at 04:15 can send a leg for repair once; a copy that still disagrees with *that* census is not sent again — served if it holds more than the census, parked unserved if it holds fewer (the truncated-download shape) until a census agrees | `setup.censusActed`, `censusRefused` on the leg's marker |
| repaired by its keys | a count that disagrees is repaired by a keys-only REST read (`?shallow=true`, same rules, the signed-in user's token) and a fetch of the rows that differ; a row is deleted only when its own read answers null; 20 rows both sides hold are re-read at random and compared, and more than 2 stale sends the leg to the walk. **Never** used for the two histories or for a leg holding more than 20,000 rows (their key lists are megabytes); falls back to the walk when the leg is too deep (more than 60 key reads), too different (more than 25% / 2,000 rows) or the key read is unavailable | `sync.js reconcileLegKeys`, `rtdbAdapter.shallowKeys` |
| a daily bound that survives a reload | a leg may start from its first page 3 times in any 24 hours per device, whatever asks; kept in localStorage, which survived the IndexedDB wipes we have seen. A refused leg is reported as `download-budget` and its screens read live | `downloadLedger.js` |
| the cursor is never dropped | an expired or missing cursor is replaced by the head of the log in the same step that marks every change-fed leg holding rows — including one already waiting for a count repair, which then takes the walk and not a key repair | `sync.js resetFeedCursor` |
| a signal pass is for the change feed | a pass the live signal asked for walks the two histories at once if its feed applied a `/stock` row (a sale or a transfer: its movement and insights row are waiting), within 60 s if the feed has applied anything since the last walk, and every five minutes regardless; the 60-second floor pass walks them every time | `sync.js runPass`, `SIGNAL_RANGE_FLOOR_MS`, `SIGNAL_RANGE_EVERY_MS` |
| the signal is one record wide | `limitToLast(1)` | `rtdbAdapter.changeSignalConstraints` |
| a delete lowers the claim | in the delete's own transaction, and only for a leg that was backed by its rows | `health.claimLoweredBy`, `changeFeed.js` |

**The same days, simulated on this build**
(`src/offline/__tests__/simulatedDay.test.js`: the real engine, a fake database
at the live node sizes, a pass a minute 08:00–18:00, one reload; run with
`MIRROR_SIM_FULL=1`). These are simulated, not measured:

| day | passes | bytes | whole-leg walks |
| --- | ---: | ---: | --- |
| 8 Nov's traffic (2,730 changes) | 600 | 2.99 MB | none |
| 10 Nov's traffic (6,188 changes) + 200 products the feed never reported | 600 | 5.51 MB | none — the products, and the mass-edited `displaySlots` (once), are repaired by keys: 0.12 MB of key lists |
| the same day, signal-driven | 4,972 | 5.61 MB | none |
| *the same 4,972 passes with both histories walked on every one (as before)* | 4,972 | *8.07 MB* | none |
| the 10 Nov day with the change cursor expiring at 15:00 | 600 | 64.5 MB | each held leg once (58.7 MB — one copy of the change-fed legs) |

A day's bytes are now the day's traffic: every changed row fetched once
(≈ 0.5 KB a change), every new history row once, the change record itself
twice (the signal, then the page), and the cursor's own row on each read —
≈ 85 bytes a signal pass, ≈ 0.6 KB a floor pass. The
build before this one, given the same 10 Nov day in the same simulation at
full size, read **1,295 MB**: from its 14:00 census check to 18:00 it walked
`displaySlots`, `displayRows`, `displayRegister` and the refill-request leg 60
times each — the same four legs, and the same shape, the fleet showed.

**What is caught, and what is not.**

| fault | caught by |
| --- | --- |
| rows missing or extra beyond 2% / 25 rows (plus at most 10% for adds and deletes the feed itself reported) | the census, within a day; repaired by keys or, failing that, one budgeted walk |
| a first download that stopped short | the forced census after the download, journal or no; a copy still short after one repair is not served |
| a few rows missing, inside the tolerance | **not caught** by the census (it never was). A key repair of that leg for any other reason puts them back |
| a lost *edit* (the row is there, its value is stale) | **only by sampling**: each key repair re-reads 20 random rows. A leg with widespread stale values (more than 2 of 20) is downloaded; an isolated stale row in a leg nothing else is wrong with is **not caught** until that row is next written. Before this change the only thing that fixed it was the re-download storm itself |
| stale values in the two histories or a leg over 20,000 rows | not sampled (no key repair); append-only rows are never edited, and the big legs keep the walk |

**What a screen sees.** Clothing Sold ("sold, refill it"), Movement History
and Insights read the two histories. A sale's own change record (its `/stock`
row) makes the pass that carries it walk both, so a sale reaches those screens
as fast as it did. A history row written with no `/stock` change beside it
arrives within 60 seconds, as on the floor cadence. Only a signal pass whose
feed applied nothing at all leaves the histories for the five-minute rule.

A key repair is made only on a pass whose feed has caught up, and a key read
that *throws* is asked again on the next pass (three times, then the walk);
only "not possible" — too deep, too big, too different, refused by the rules —
goes straight to the budgeted walk.

**What a rule could add, and is not needed.** Nothing here needs a rules or
index change. `shallow=true` reads are authorised by the same `.read` rules as
the SDK reads of the same paths.

## Device quarantine and storage health (PR #640)

**Quarantine one handset.** Mirror Fleet → a device row → *Quarantine this
device*. That device (and only it) shows a full-screen "Show this screen to
Junid" with its device id, on every signed-in open, until *Release*. The flag
is `/mirror_switch/quarantine/{deviceId}` — the same id as
`/mirror_devices/{deviceId}` — and needs **no rules change**: `/mirror_switch`
is already readable by every signed-in non-anonymous user and writable only by
the owner. **Never write the whole `/mirror_switch` node** (e.g. setting it to
`{enabled: true}`): that would erase every quarantine flag. Write
`/mirror_switch/enabled` alone.

It waits for any registered job (cart, counts, transfers, pending mirror
writes) and 15 s without a touch; it is never drawn over a signed-out session
(which could not hear the release); a cached flag is trusted for 3 days
offline; every doubt means no message. Code: `src/device/quarantine.js`.

**Storage health.** Each device reports `storagePersisted` and
`storage: { persisted, wipes, wipesToday, lastWipeAt, usageMB, quotaMB }`. A
wipe is the mirror database opening without its schema stamp on a device whose
localStorage ledger says it held one. Code: `src/offline/storageHealth.js`.
