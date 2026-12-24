# Photo Replacement — investigation (29 Nov 2026)

Measured from origin/main 1946e5f7, the live RTDB/Storage rules, and the
8 newest products on the live database.

## 1. The upload path (what exists)

| Flow | Code | What it writes |
|---|---|---|
| Add Product (new product) | `src/App.jsx` `applyProductPhotoFile` → `prepareProductPhoto` (`src/utils/productPhotoEncode.js`), then the save handler (~L6795) | `products/{id}/photo.jpg` (app copy) + `products/{id}/thumb_300.webp` (`writeProductThumb`) + `products/{id}/source_photo.jpg` (the "AI source copy") → `photoUrl`, `photoSourceUrl`, `photoUpdatedAt`, `createdBy {uid, deviceId, at}` |
| Product edit re-shoot | `src/App.jsx` `handlePhotoFile` (~L7866) | own copy of the 800px/200KB loop → `setPrimaryPhotoInApp` (overwrites photo.jpg after archiving it to `products/{pid}/history/{at}.jpg`) |
| Every other photo change | `src/utils/setPrimaryPhoto.js` + `primaryPhotoBrowser.js` (THE one write, #794) | archive → produce → thumb → one `update()` → `after` (Shopify follow) |

The capture itself: the guided camera (`src/components/admin/GuidedPhotoCamera.jsx`)
opens `getUserMedia({ video: { facingMode: "environment" } })` with **no
resolution constraint** and draws a video frame to a canvas (capped 2400px,
JPEG q0.95). "Choose from photos" is a plain `<input type=file accept=image/*>`.

## 2. Resize / compression behaviour — MEASURED

`prepareProductPhoto`:
- app copy: canvas-scaled so the long side ≤ 800px, JPEG quality stepped down
  from 0.85 until ≤ 200 KB;
- "source" copy: canvas-scaled ≤ 2400px, JPEG q0.9.

The 8 newest products on the live database (p1795872164000 … p1795873880324,
all saved 28 Nov from device dca2c759…, guided camera):

| | pixels | bytes |
|---|---|---|
| `photo.jpg` (app copy) | **480 × 640** | 172,802 – 192,882 |
| `source_photo.jpg` ("high-res source") | **480 × 640** | 177,827 – 216,011 |
| `photoMeta.sourceHeight` (Meta-ready trigger) | 640 | — |

So the "≤2400px source copy" is **0.3 megapixels** in practice: the guided
camera's video stream defaults to 640×480 (no `width`/`height` constraint),
and every frame it grabs is that size before any encoder sees it. The phone's
12 MP sensor never reaches the app. Nothing downstream can recover it.

## 3. Readers of the main photo field

THE field is `/products/{pid}/photoUrl` (legacy fallback `photo`), per #794:
- **Store app** — `primaryPhotoUrl` / `primaryThumbUrl` (`src/utils/primaryPhoto.js`)
  and `<PrimaryPhoto>` (`src/components/shared/PrimaryPhoto.jsx`), 52 files
  including the assistant wall (`components/assistant/OrderLinesPanel.jsx`,
  `components/stock/AlternativesStrip.jsx`), the offline mirror
  (`photoContentMarker` is the cache key; `thumb_300.webp` for lists).
- **POS** — `readPhotoUrl` (`marathon-pos-app/src/products/productReaders.js`),
  same photoUrl → photo precedence; tills use `thumb_300.webp` via its mirror.
- **Website / Shopify** — `setPrimaryPhoto`'s `after` leg
  (`primaryPhotoBrowser.js`): since 28 Oct a photoUrl change is pushed to the
  product's own publishing list through `commitPublishMedia`; the
  `primaryPhotoMetaReady` function reacts to the photoUrl change.
- Every device learns of a `/products/{pid}` write through the offline
  mirror's change feed (`src/offline/changeFeed.js`) — no new listener needed.

## 4. The home card grid

`RoleSelector` in `src/App.jsx` (~L3592) builds `groups` → Operations /
Insights & Display / Administration, rendered as the desktop tile grid and the
mobile RoleCard list. Stock Audit / Barcodes / Print Labels are ungated (every
signed-in staff member). Hash-routed screens (`#bf-sale-list`, `#new-arrivals`)
are mounted in the main `view` chain (~L21915). `products` (the mirrored
catalogue) is already held app-wide by `useProducts()`.

## 5. Rules (read live, not changed)

- RTDB `/products/$pid`: any staff account with a `/users` record may write any
  child; only the styleCode* children validate. New children
  `photoMaster` / `photoReplaced` need **no rule change**.
- Storage (live ruleset 139cdff9…, identical to repo `storage.rules`):
  `products/{allPaths=**}` public read, staff write, no size limit. Masters at
  `products/{pid}/master/{at}.{ext}` need **no rule change**.
- `/users` is readable by staff, so `users/{uid}/displayName` resolves names
  (one tiny child read per uploader, never the node).
