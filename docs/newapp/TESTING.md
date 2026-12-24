# How to test

Everything runs on made-up data in a build on your own computer. The database, sign-in, server functions and storage are all fakes (`scripts/diag/signal-studio/`). Nothing can reach the real shop. Never test against the real app.

## Once
Node 22 or 24, on Linux or a Mac.
```
npm ci
```
The browser for the tests comes with puppeteer. If a test says it cannot find Chrome:
```
npx puppeteer browsers install chrome-headless-shell
```
On a bare Linux machine Chrome may also miss system libraries. The error names the first one (for example libnss3); install it with the system's package manager.

If a script named here is not on your branch, fetch `redesign/newapp` and merge it: `git fetch origin`, then `git merge origin/redesign/newapp`.

## 1. Build
```
QA_OUT=/tmp/newapp-build-1 npx vite build --config scripts/diag/newapp/vite.qa.mjs
```
One build holds both apps: today's at `/`, the new one at `/new.html`.

| Setting | Meaning |
|---|---|
| `QA_OUT` | Where the build goes. **The folder is emptied first**: always name one of your own |
| `QA_SRC` | Take the source from another checkout |
| `QA_NAMES=1` | Keep component names, for easier errors |
| `QA_MIN=1` | Make it small, as the real one is |

## 2. Look at it
```
node scripts/diag/newapp/look.mjs /tmp/newapp-build-1 /tmp/newapp-pictures-1 iphone
```
Build folder, a **new** folder for pictures, a size, then the names of steps if you want only some (`shop`, `settings`, `hub`, `owner`). It prints things it could not find, screens that scroll sideways, what was written, and errors. Its steps are the first screens; to see your own, copy the file outside the repo or write a small script like this, saved in the repo root while you use it (do not commit it):
```js
import { launch, open, serve } from "./scripts/diag/signal-studio/drive.mjs";
const S = await serve("/tmp/newapp-build-1"), B = await launch();
const p = await open(B, S.url, { size: "iphone", as: "super", path: "/new.html", wait: 1800 });
await p.click(".nx-tab[data-tab=stock]"); await new Promise((r) => setTimeout(r, 600));
await p.click("[data-to='stock.audit']"); await new Promise((r) => setTimeout(r, 900));
await p.screenshot({ path: "/tmp/audit.png" }); console.log(p.errors);
await B.close(); S.close();
```
Sizes: `small` 320x568, `android` 360x800, `iphone` 390x844, `androidMax` 412x915, `iphoneMax` 440x956, `tablet` 820x1180, `desktop` 1440x900.

Who is signed in (`as`): `super` (the owner), `assistant`, `warehouse`, `tv`, `none`. `role` is the job the device was last in, `store` other saved values, such as `{ warehouseHub: "hub1" }`. The people and products are in `scripts/diag/signal-studio/seed.js`. If your screen needs data that is not there, say so in your hand-in; in your own test you can set it in the page with `window.__qa.set(path, value)`.

Look at the pictures yourself, at 320 and 390 at least. A passing test does not mean it looks right.

## 3. Same writes
Does a job done in the new app write exactly what it writes in the old one, and read nothing more?
```
node scripts/diag/newapp/writes.mjs /tmp/newapp-build-1 P11
```
The second word picks jobs by package or name. `--show` prints every write. `--old <build>` takes the old app from another build. Exit 0 = all the same, 1 = something differs, 2 = used wrongly.

Your jobs go in `scripts/diag/newapp/writes/<package>.mjs`, one for **every action** in your package:
```js
export const jobs = [{
  name: "mark a line as fixed",
  as: "super", size: "iphone",
  role: "stock_audit",                                    // today's app opens on this job
  old: async (p) => { await p.say("Fixed"); },
  new: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.audit']"); await p.tap("[data-act=fixed]"); },
}];
```
`old` does the job in today's app, `new` in yours. Helpers: `p.tap(css, n)`, `p.say(words, { in: css, n })`, `p.type(css, text)`, `p.sees(text)`, `p.wait(ms)`. Each waits until the app is quiet and stops the job if the thing is not there. Also `role`, `store` and `hash` to start in the right place.
- A path only the new app reads is a failure. `allowReads: ["path"]` is for the lead to agree to, with the reason beside it.
- A job where neither app writes anything fails, because it proves nothing. For a screen that only reads, set `quiet: true`; then the reads are still compared.
- Add one job with `expect: "different"` where you do something else on purpose, to show that the test catches it.
- The top of `writes.mjs` explains what is made equal before comparing (times, random keys). `writes/slice.mjs` has good examples.

## 4. Nothing jumps
```
node scripts/diag/newapp/press.mjs /tmp/newapp-build-1 iphone "locator|audit"
```
Build, size, part of a screen's name. It holds every control, taps segments and switches, opens the steps you name, types with the keyboard up, and fails with the element and the numbers if anything moves. It also checks sideways scrolling, cut words, 44px targets, and that a tap answers within 100 ms. Run it at `small`, `iphone` and `iphoneMax`, then once at `tablet` and `desktop`. `--only=press,select` runs only those checks. With the keyboard up the tab bar, cart and Message must step aside; the bar with the screen's own button (`.nx-foot`: Save, Send) stays right above the keyboard, never gone, never under it, never over the field, with at least 100 px of the page in sight above it.

Your screens go in `scripts/diag/newapp/press/<package>.mjs`:
```js
export const screens = [{
  name: "audit", as: "super",
  go: async (p) => { await p.tap(".nx-tab[data-tab=stock]"); await p.tap("[data-to='stock.audit']"); },
  steps: [{ name: "a line is fixed", do: (p) => p.tap("[data-act=fixed]"), may: "[data-glide]" }],
}];
```
`may` names what is meant to move. `allow` excuses one thing, with a `why`. Use it only for something you would defend to the owner.

## 5. The right people
```
node scripts/diag/newapp/access.mjs
```
Signs in many made-up people and checks that the new app opens exactly what today's home opens for each. Checks inside a screen ("admin only") are yours to test: do it by hand with `as: "warehouse"`, and with a same-writes job.

## 6. The old app has not changed
```
git diff --stat origin/redesign/newapp...HEAD
npx vitest run src/engine/lift.test.js
npx vitest run src/next/boot.test.js
npm test
```
- The first must list only your own files (PACKAGES.md), and for a lift what the lifter wrote.
- `lift.test.js` puts every moved piece back into App.jsx and every other lifted file, and proves each is the original, byte for byte.
- `boot.test.js` guards how the app starts.
- `npm test` runs everything. Tests that fail on `redesign/newapp` without your work are not yours: run it there too and name them.

## 7. These pages
```
node docs/newapp/check.mjs
```
Proves the package list against the lines and the code.

## By hand, before you hand in
- Every line of your map, once, in the new screen. Tick them.
- Count the taps of the main jobs in both apps. Not one more.
- No connection: `store: { "qa.offline": "1" }`. Several hundred rows in every list: `store: { "qa.long": "1" }`.
- Reduced motion: `reducedMotion: true` in `open`.
- Back: the arrow, and the browser's back button, from every sheet and screen.
- Empty, loading and error. You must have seen all three.
