# How to build a screen

You draw a new screen. You do not write new logic. What is read, worked out and saved stays exactly the code that does it today.

## The steps

### 1. List what must exist
Take the ids of your package (PACKAGES.md). For each, read its line in `capability-map.tsv`: buttons, states, who may. That list is your checklist. Then read the old code itself, from the first line to the last. Write down every read, every write, every button, every message, every condition.

### 2. Find where the logic is
For each thing the old screen does, take the first that fits:

**A. It is already a function, store, hook or core file.** Import it. Most of `src/components/**` has files like `...Store.js`, `...Core.js`, `use....js`. This is the usual case.
```js
import { markHubRowFixed } from "../../components/stock/stockAuditStore";
```

**B. It is in the engine.** `useRoot()` gives who is signed in and the shared data: `products`, `orders`, `myShop`, `permRecord`, `stockRole`, `isSuperAdmin`, `hasPermission(...)`, `access.canOpen(key)`. `useShop()` gives everything about taking an order, `useHub()` everything about the hub's work. All three come from `src/next/engine.jsx`, and all can be `null` for a moment: show loading then. `useShop()` and `useHub()` have a value only while a shop or hub screen is open.
```js
const H = useHub();  if (!H) return <Page title="Display Refills"><SkeletonRows /></Page>;
```

**C. It is inside an old component's body.** Then step 3.

Never copy a calculation, a filter, a path or a piece of a write into your screen "because it is short". The day someone fixes the old one, yours is wrong.
Two small things may be written again, because they only draw: which segment is open, and how a line of text is put together from values.

### 3. Logic inside a component
Some old screens keep reads and writes in the component that draws them. You may not edit the file and you may not copy it out.

**In `src/App.jsx`:** the lifter moves it, word for word, into a hook in `src/engine/`, and a test proves the old app did not change by one letter. You write an entry in `scripts/diag/newapp/lift/<package>.json`, a list with one or more of:
```json
[{ "component": "ReturnsView", "hook": "useReturnsEngine", "file": "returns.jsx", "last": "submitReturn", "what": "returns" }]
```
- `component`: the function in App.jsx. `hook`, `file`: the new name and its file in src/engine/.
- `last`: the last name (a variable or function at the top level of the component) that belongs to the logic. Everything from the start of the component to there moves; the drawing after it stays.
- `what`: a few words for the top of the file.

`node scripts/diag/newapp/stmts.mjs src/App.jsx ReturnsView` lists the top-level pieces of a component, so you can choose `last`. (`submitReturn` above is only an example of the form; use a name that is really there.)

Commit your entry only. App.jsx and `src/engine/` are made again by the lead when packages are joined, because every lift changes the same file; never edit them by hand.

**In any other old file:** the same tool, with a `source`. The logic moves to `X.engine.jsx` beside the old file, and you commit the result yourself:
```
node scripts/diag/newapp/lift.mjs --look components/stock/CountSession.jsx
```
says what can be moved and which `last` to use. **LIFTING.md** has the steps, a real example, what is refused and why, and a table of all old files. First look once more for a store or core file with the same job; there often is one. If the old component takes its data and actions as props, call what its parent passes.

Guarded files are never lifted: import what they export, or copy word for word with the two tests. See "Guarded files" below.

### 4. The package file
`src/next/packages/P11-locator.js` is picked up by itself.
```js
import { screen } from "../lazy";
export default {
  screens: {
    "stock.audit": screen(() => import("../screens/P11-locator-audit.jsx"), "StockAudit"),
    "stock.locator.product": screen(() => import("../screens/P11-locator.jsx"), "LocatorProduct"),
  },
  more: { // only keys that src/next/registry.js does not have; PACKAGES.md has these lines ready
    "stock.locator.product": { title: "Product", job: "One product in every location, size by size.", card: "stock_locator", role: "stock_locator" },
  },
  hosts: [],
};
```
A package with a mistake (a key drawn twice, a key that is in no list, a missing component) is left out and named in the console; `src/next/packages.test.js` fails on it. `card` decides who may open the screen: use the one in PACKAGES.md. `icons: { name: <path …/> }` adds icon names that are not in `icons.jsx` yet (the file is then `.jsx`). A screen opened by an address is given it as `hash`.

### 5. Reads: only while the job is open
In today's app a screen that is left is gone, and its reads stop. In the new app a screen stays alive while the person is in another tab. So a read must be tied to your tab being in front:

- The hook has an "enabled" argument: `const front = useNav().tab === "stock";` and pass `front`.
- It has none: put it in a **host**.

A **host** is an unseen component that calls a hook. The app mounts it only while a screen whose key matches `for` is open in the tab in front. You also need one when several screens (a list, its detail) must share one engine hook. Do not call an engine hook in two screens: that reads twice.
```jsx
// src/next/hosts/P06-track.jsx
import { useEffect } from "react";
import { createHost } from "../engine";
import { useReturnsEngine } from "../../engine/returns";
const returns = createHost(({ app, onExit, onHeld }) => {
  const v = useReturnsEngine({ orders: app.orders, products: app.products, onExit });
  const busy = v.saving; useEffect(() => { onHeld(busy); }, [busy, onHeld]);
  return v;
});
export const ReturnsHost = returns.Host, useReturns = returns.use;
```
```js
hosts: [{ for: /^orders\.returns/, Host: screen(() => import("../hosts/P06-track.jsx"), "ReturnsHost") }],
```
The screen calls `useReturns()`, which is `null` until the host is ready. A host is given `{ app, onExit, onHeld }`: `app` is the same as `useRoot()`. Call `onHeld(true)` while leaving would lose something (a half-scanned transfer, a send on its way): the host then stays alive whatever tab is in front. Call `onHeld(false)` when it is done.

If a lifted hook can stop early with a drawing, test it with `isDrawing` (LIFTING.md) before you use its values.

### 6. Draw it, then test it (TESTING.md)

## A worked example

Today's Stock Audit is `src/components/stock/StockAuditView.jsx`. Its reads are paths from `src/config/stockAudit.js` through `usePathState`; its one write is in `stockAuditStore.js`. So nothing needs a lift. The Out of Stock half, new:

```jsx
// src/next/screens/P11-locator-audit.jsx
import React, { useMemo, useState } from "react";
import { usePathState } from "../../components/stock/useStock";
import { markHubRowFixed } from "../../components/stock/stockAuditStore";
import { AUDIT_HUBS, hubResultsPath, hubSnapshotPath, locationLabel, saDateOf } from "../../config/stockAudit";
import { formatSize } from "../../utils/sizeLabel";
import { serverNowMs } from "../../utils/serverTime";
import { useRoot } from "../engine";
import { Page, Segmented, SkeletonRows, State, showToast } from "../kit";
import { useNav } from "../nav";
import { ProductPic, useGlide } from "./shared";

export function StockAudit() {
  const app = useRoot(), front = useNav().tab === "stock", box = useGlide();
  const [hub, setHub] = useState(AUDIT_HUBS[0].id), [busy, setBusy] = useState(null);
  const day = saDateOf(serverNowMs());
  const snap = usePathState(hubSnapshotPath(hub), front), results = usePathState(hubResultsPath(hub, day), front);   // the same two reads as today
  const byId = useMemo(() => new Map((app?.products || []).map((p) => [p.id, p])), [app?.products]);
  const done = results.value || {}, rows = (snap.value?.oos?.rows || []).filter((r) => !done[r.k]);

  const fixed = async (row) => {
    setBusy(row.k);
    try {
      const r = await markHubRowFixed({ hub, row });                       // the same write as today
      if (!r?.ok) showToast({ bad: true, text: r?.reason === "not_authenticated" ? "Signed out. Sign in and try again." : "Not saved. Try again." });
    } catch { showToast({ bad: true, text: "Not saved. Try again." }); } finally { setBusy(null); }
  };

  const hubs = <Segmented label="Hub" options={AUDIT_HUBS.map((h) => [h.id, h.label])} value={hub} onChange={setHub} />;
  return (
    <Page title="Stock Audit" under={hubs}>
      {!snap.settled || !results.settled ? <SkeletonRows n={6} photo={56} />
        : snap.error ? <State icon="warning" title="This List Did Not Load" text="Check the connection. It comes back by itself." />
        : !rows.length ? <State icon="check" title={snap.value?.oos?.total ? "All Checked" : "Nothing to Check"} />
        : <div ref={box}>{rows.map((r) => (
          <div key={r.k} className="nx-item" data-glide={r.k} style={{ "--nx-ph": "56px" }}>
            <ProductPic product={byId.get(r.p)} size={56} />
            <span className="nx-row__t"><span className="nx-clip2">{r.n}</span><span className="nx-t-fn nx-l2">Size {formatSize(r.s)}, {locationLabel(r.w)} says {r.q}</span></span>
            <button type="button" className="nx-cap nx-cap--tint" data-act="fixed" disabled={busy === r.k || results.error} onClick={() => fixed(r)}>Fixed</button>
          </div>))}</div>}
    </Page>
  );
}
```
It is left short on purpose. A finished screen also has: the Audit half (shops, `auditStoresForViewer` with `app.myShop`), the answer the hub gave and how many customers, the date when the list is old, the day changing at midnight, and the warning when today's results cannot be read. All of that is in the old file and in line C156 of the map: nothing on the list may be missing.

Notice: no new path, no new write, no calculation; the photo comes from the product list already in memory; a failed read is not shown as "nothing to do".

## How the usual things are done

| Thing | How |
|---|---|
| Loading | `SkeletonRows` in the shape of what is coming. Never a blank page, never a full-page spinner. The title and segments are there at once |
| Empty | `State` with a tick or the thing's icon, two or three words, one line of help. Say if a filter is on: "No Results" is not "All Done" |
| Error | `State icon="warning"` and, if the old screen can try again, a "Try Again" button. A read that failed must never look like an empty list |
| Saving | The pressed button shows it: `<Button busy>` or a disabled capsule. Keep its width. No second tap may save twice: use the same guard as the old screen |
| Saved | The row changes or leaves; `showToast({ icon: "check", text: "Sent" })` if that alone is not clear |
| Not saved | Everything back as it was, `showToast({ bad: true, text: "Not saved. Try again." })`, and nothing the person typed is lost |
| Search | `Search` in `under`, filtering what is in memory with the old screen's own search function. For slow lists use `useDeferredValue` |
| Pick one of few | `Segmented` (2 to 4), else a `Menu` or a pushed list with a tick (`Row check`) |
| Details and small forms | `Sheet`. Main button in its `footer` |
| Camera | The old scanner component (`CameraScanner`, `TongueLabelReader`, `QrScanner`) inside a `Cover`. Close must turn the camera off, which closing the component does |
| "Are you sure?" | `Alert`, only where the old screen asks. The first button is Cancel |
| "..." | `Menu` in `trail`, or on a row |
| Long lists | `useGrow`. Over about 40 rows this is needed |
| Printing | Call the same print function with the same arguments. Never touch what is printed |
| Links to another package | `SCREENS["key"] && app.access.canOpen("key") && <NavRow to="key" />` with `SCREENS` from `../registry`. The other package may not be there yet |
| Link from an area's first screen | `homes.jsx` belongs to the lead. Name the key and the group in your hand-in |
| Something for tests to hold | `data-act="..."` on actions, `data-testid` on the few other things a test needs |

## The on-screen keyboard
The app makes room for the keyboard by itself inside Page and Sheet. Use normal `<input>` with the right `inputMode` (`numeric`, `tel`, `decimal`), text 16px or larger (the classes are), and `nx-form` / `nx-field`. Do not take the focus when a screen opens unless the old one does.

## Long lists, forms, unsaved work
`src/next/parts` has `LongList` (hundreds of rows and more), `Field`, `NumberField`, `TextArea`, `DateField`, `PickerRow`, `ChoiceList`, `CheckRow`, and `useLeaveGuard(dirty, …)` that asks before unsaved work is lost. The comment above each says how to call it; more parts arrive in the same folder. Use them, do not make your own. Something missing? Write it in your hand-in and go on with the rest.

## Guarded files
Some old files decide what is ordered, refilled or moved (`.github/scripts/junid-approved-guard.sh` has the list; LIFTING.md marks them). Junid answered on 23 Dec 2026, 22:53: **the new screens may share that logic, with the old files left unchanged.** Two ways, and no third:
1. **Call the very same code.** Import what the old file or its store already exports, with the same arguments, for the same people. Always try this first.
2. **An exact copy, word for word, in your own new file** (`src/next/hosts/<package>-*.jsx`), only where the logic is locked inside an old screen. Two tests are needed, and without both it is not ready: one that finds the copied text unchanged in the old file, and one (TESTING.md, same writes) that shows the same writes as the old screen on made-up data.

And always:
- The old file is not touched. Not even a pure move: no lift of a guarded file, never `--owner-said-yes`. The same holds for `MissingProductsScreen.jsx`, whose lines hold the same logic.
- Not one rule, target, policy number or condition for creating a request changes. Where you think the logic itself should change, add a line to `~/brain/reports/S145-logic-for-junid.txt` (file, line, one sentence) and leave it alone.
- This yes is not the GitHub label. Never add `junid-approved`, never edit or work around the guard script. A copy that names `refill_requests`, `stock_targets` and the like will trip that check: that is expected. Name your files and lines in the hand-in.

## Never
- Write to the database, call a server function or read a path that the old screen does not, or in another moment than it does.
- Change a file outside your own list, `package.json`, or anything under `src/` outside `src/next/`.
- Import `src/App.jsx`, or an old drawn component to show it in a new screen (the camera readers are the exception).
- Show a button to someone who cannot use it today, or hide one from someone who can.
- Change policy numbers, targets, or anything that makes a refill request.
- Animate size or position on press. Use `position: fixed`, `z-index`, colours or fonts of your own.
- Leave out a line of the map because it looks unimportant. If you believe it is dead, prove nobody can reach it, and say so.
