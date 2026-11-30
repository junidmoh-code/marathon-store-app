# Concrete TV board — investigation (30 Nov 2026)

## Prerequisite
The `feat/tv-division-boards` split (`/tv/marathon`, `/tv/concrete`, online
orders excluded) was never built or merged. Junid chose to build on the
existing **#882 split** instead (9 Nov 2026):

| Board | How a TV opens it | Orders |
|---|---|---|
| Marathon (Marathon PE, Trophy) | `#tv` (no section) — `TvOnlyShell` → `useTvOrders` | shared numeric keys `0…9` **plus** the two website-code ranges `AAA–QZZ`, `RAA–ZZZ` |
| Concrete (Concrete, Pine) | `?section=1#tv` — `SectionTvShell` → `useSectionTvOrders(1)` | each Section 1 store's prefix range (`P0…P9`), plus the shared range |
| in-app DISPLAY role | `TvWithAutoCollect` with `tvSectionForShop(network, myShop)` | the shared orders list |

All three mount `TvWithAutoCollect` (App.jsx), which filters with
`boardShowsOrder(network, section, o)` (src/utils/sharedOrders.js) and draws
`TvDisplayMockup`.

## Board component and theme hooks
- `src/components/TvDisplayMockup.jsx` — one 1920×1080 stage scaled to the
  viewport (`stageScale`), Marathon sign, `BoardClock`, four glass `Column`s
  (Incoming, Ready for pickup, Out of stock, Scheduled for tomorrow), footer
  with `ConnectionStatus`, promo tape/photo, specials rail, ad overlay. There
  were **no theme hooks**: everything is in one `BOARD_CSS` string. The board
  did not know which division it was drawing.
- Connection: `useRtdbConnected()` already listens to `.info/connected`
  (with boot / reconnect grace) and `boardStatus()` combines it with the
  orders read.
- Clock: `clockText` / `dateText` in `tv/queueBoardRows.js` (server time).

## Display Workshop (TV Ad card → "TV background")
- `src/components/TvBackgroundsSection.jsx` + `src/utils/tvBackgroundOps.js`
  write `/settings/tvBackgrounds`:
  `{ photos: { <id>: { url, path, thumbUrl, thumbPath, name, days, order, enabled, uploadedAt, addedAt, addedBy } }, mode, defaultId, rotateSeconds, updatedAt, updatedBy }`.
  Photos are JPEGs under Storage `products/tv-backgrounds/` (1920 long edge +
  320 thumb); the node holds metadata only.
- **Photo cap:** there is none any more — the 12-photo cap was removed in #751
  (code comments: "There is no cap on how many"). Nothing to remove; a test
  now pins that 13+ photos are kept, for both divisions.
- One list for every TV. No division.

## How the TV rotates photos
- `useBoardBackground()` listens to `/settings/tvBackgrounds` (small node),
  `pickTvBackground(cfg, serverNow)` picks today's photo (Johannesburg weekday
  pools, rotation slot from server time), `tvBackgroundCache` (Cache Storage)
  holds the files, `BoardBackground` crossfades two layers.
- It **prefetched every photo in today's pool** on each change of the pool.
  Changed to current + next only.

## Online orders
- Website hub orders are created only by `hubOrderRecord`
  (scripts/shopify/onlineOrders/orderModel.mjs) — keyed by a three-letter
  code, with `channel: "online"`, `onlineOrderId`, `customerName: "Shopify"`.
  `channel: "online"` has been set on every one since the first (#777,
  21 Oct 2026), so no new origin flag is needed. Fallbacks for an odd older
  row: `onlineOrderId`, or a key that is a website code. Never the name alone.
- They reach the Marathon kiosk through the two code ranges, and the DISPLAY
  role through the shared list. The pickup voice already skipped
  `channel === "online"`.

## Rules
`/settings` is `.read: auth != null` (the TV's anonymous session included),
`.write` non-anonymous. Storage `products/**` is public read, staff write.
So `/settings/tvBackgroundsConcrete` and `products/tv-backgrounds/concrete/`
need **no rule and no index** (direct path reads only).
