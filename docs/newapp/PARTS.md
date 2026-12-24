# The shared parts beyond the kit

`import { LongList, Field } from "../parts";` The code is in `src/next/parts/`. They only draw: no data, no writes, no permissions. If this page and the code differ, the code wins.

See them on made-up data: build with `scripts/diag/newapp/vite.qa.mjs`, open `/scripts/diag/newapp/parts.html`. Pictures and checks: `scripts/diag/newapp/parts.look.mjs`.

## The table

| Part | Signature | Example |
|---|---|---|
| `LongList` | `{ items or sections, keyOf, Row, props, on, estimate, id, showKey, reset, grouped, inset, api, label }` | `<LongList items={list} keyOf={(p) => p.id} Row={ProductRow} props={(p) => ({ name: p.name, left: p.left })} on={{ open }} estimate={73} />` |
| `Field` | `{ label, value, onChange(text), prefix, suffix, clear, error, hint, clean, onEnter(text), inputMode, disabled, inputRef, ...input }` | `<Field label="Code" value={code} onChange={setCode} clean={(t) => t.toUpperCase()} error={wrong \|\| null} />` |
| `NumberField` | `{ label, value: number or null, onChange(number or null), money, min, max, step, stepper, prefix, suffix, error, hint, selectOnFocus, onEnter }` | `<NumberField label="Pairs" value={n} onChange={setN} max={30} />` |
| `TextArea` | `{ label, value, onChange(text), rows, maxRows, max, error, hint, disabled, placeholder }` | `<TextArea value={note} onChange={setNote} placeholder="Note" max={200} />` |
| `DateField` | `{ label, value: "2026-12-23" or "", onChange, type, min, max, clear, placeholder, error, hint }` | `<DateField label="Arrives" value={day} onChange={setDay} clear />` |
| `PickerRow` | `{ label, value, onChange, options: [{ value, label, sub, disabled }], multiple, empty, search, searchText, title, icon, placeholder, error, hint }` | `<PickerRow label="Shop" value={shop} onChange={setShop} options={shops} empty="Any Shop" />` |
| `ChoiceList` | the same choices without the row: `{ options, value, onChange, multiple, empty, search, placeholder, onPicked }` | `<Page title="Brand"><ChoiceList options={brands} value={b} onChange={setB} onPicked={nav.pop} /></Page>` |
| `CheckRow` | `{ title, sub, on, onChange, value, disabled }` | `<CheckRow title="Box is damaged" on={x} onChange={setX} />` |
| `SwitchRow` | the kit's own | `<SwitchRow title="On the Website" on={x} onChange={setX} />` |
| `useLeaveGuard` | `(dirty, { title, message, leaveText, onDiscard })` gives `leave` | `const leave = useLeaveGuard(changed, { title: "Discard This Product?" });` |
| `Table` | `{ columns: [{ key, label, text(row), tone(row), width }], rows, rowKey, onRow, total, label, first }` | `<Table label="Pairs by size" columns={cols} rows={rows} total={sum} onRow={open} />` |
| `BarRows` | `{ items: [{ key, label, value, text, sub, pic, lit, onClick }], max, empty }` | `<Group header="Busiest Hours"><BarRows items={hours} empty="No sales yet" /></Group>` |
| `PeriodControl` | `{ mode: "day", "week", "month", "year" or "all", onMode, text, onStep(-1 or 1), date, onDate, noNext, modes }` | `<Page title="Insights" under={<PeriodControl mode={m} onMode={setM} text={words} onStep={step} date={d} onDate={setD} />}>` |
| `ChipRow` | `{ options: [[value, text, count]] or [{ value, label, count, disabled }], value, onChange, multiple, clearable, disabled, label }` | `<ChipRow label="Category" options={cats} value={cat} onChange={setCat} />` |
| `GuideBoxes` | `{ boxes: [{ key, label, left, top, right, bottom, line }], children: the picture }` | `<GuideBoxes boxes={[{ ...spec.box, label: "Garment" }]}><img src={plate.url} alt="" /></GuideBoxes>` |
| `Message` | `{ text, icon, bad, action: { text, onClick }, onClose }` | `<Message text={saved} onClose={() => setSaved(null)} />` |
| `NewRows` | `{ count, onShow }`; `useNewRowsTap(count, onShow)` gives the tap alone | `<NewRows count={list.newCount} onShow={list.showNew} />` |
| `Progress` | `{ done, total, label, unit, tone }` | `<Progress label="Checked" done={12} total={40} />` |
| `Steps` | `{ steps: [{ key, title, state: "wait", "work", "done" or "fail", text }], onRetry(key) }` | `<Group inset={52}><Steps steps={steps} onRetry={again} /></Group>` |
| `startJob` | `(id, { title, total, onOpen })` gives `{ step, set, done, fail, end }` | `const job = startJob("photos", { title: "Sending photos", total: 40 });` |
| `SplitView` | `{ list, detail: { key: Component }, empty }` | `<SplitView list={<LocatorList />} detail={{ "stock.locator.product": LocatorProduct }} />` |
| `useSplit` | `()` gives `{ wide, selected: { key, params } }` | `const { selected } = useSplit();` |
| `CameraCover` | `{ open, onClose, title, reader: "code" or "label", onRead, onTokens, onType, typeText, hint, many, children }` | `<CameraCover open={scan} onClose={stop} onRead={found} onType={stop} />` |
| `SwipeRow` | `{ actions: [{ text, icon, onClick, red }], disabled, children }` | `<SwipeRow actions={[{ text: "Remove", red: true, onClick: drop }]}><MyRow /></SwipeRow>` |
| `ScanField` | `{ value, onChange, onScan(code), onEnter(text), onCamera, placeholder }` | `<ScanField value={q} onChange={setQ} onScan={openCode} onCamera={() => setScan(true)} />` |
| `CurrentAppRow` | `{ screen, may: [true or false for each job] }` | `<CurrentAppRow screen="orders.layby" may={JOBS.map(mayWrite)} />` |

`LeaveAlert` and `JobPill` belong to the frame. Packages do not draw them.

## What you must know

**LongList.** Use it over about 200 rows; `useGrow` is enough below that.
- `Row` is a component outside your screen. It gets what `props(item)` returns, plus `rowKey` and `on`. Return only plain values (text, numbers, true or false): then a row is drawn again only when something in it changed. Call `on.open(rowKey)`.
- Sections: `sections={[{ key, label, count, note, items, open, onToggle }]}`. Without `onToggle` the header is only a title.
- Keep `sections` and `items` in `useMemo`.
- Page needs the right `stick` number, or the section headers stop at the wrong height.
- `reset`: give it the search text or the segment. When it changes, the list starts at the top.
- `showKey`: scrolls to that row, once for each new value. A row in a closed section cannot be shown: open the section first.
- `id`: remembers the place when the list itself is taken away and comes back. A screen under another one keeps its place without it.
- `useGlide` does not work inside it.

**Fields** go in a `Group`.
- `error={null}` keeps a line free under the field, so that nothing moves when an error appears. Leaving `error` out keeps no line. `hint` uses the same line. Keep both under about 40 letters: it is one line.
- `clean` is for changing what is typed. Do not change it in your own `onChange`: the field shows what it sent until the finger leaves it.
- `NumberField`: empty gives `null`. A number outside `min` and `max` is still given to you and named under the field, so check `numberError(value, { min, max })` before you save. A point in a whole number is refused.
- The device's own keyboard comes up, on iPads too. For a screen that has none, `localStorage "nx.osk"` = `"1"` turns on the app's own keyboard on that device.

**useLeaveGuard**
- A sheet: `<Sheet onClose={leave(close)}>`. It asks, then runs `close`.
- After saving: `leave.done(); nav.pop();`. Without `done()` it asks about work that was just saved.
- On an area's first screen give `onDiscard` and empty the form there: that screen stays when the tab changes.
- An app update waits while anything is unsaved.

**Jobs.** `job.step(13)`, then `job.done("40 photos sent")` or `job.fail("3 did not go", retry)`. The job itself must live outside the screen, or it stops when the screen goes. An app update waits while it works. `retry` should call `startJob` again with the same id: the new run takes the place of the failed one.

**Table** is for numbers, up to about 200 rows. The first column names the row and stays in place. An empty value shows as a dash, 0 as 0. For a longer list of things use `LongList`.

**BarRows, PeriodControl** only draw. Which row is `lit`, what the period is called and where a step goes come from the lifted code. With pictures of 40 in the rows use `<Group inset={68}>`.

**ChipRow** is for choices of one tap when there are more than `Segmented` holds, up to about 15; more belong in a `PickerRow`. It wraps and never changes height when the choice changes. It stands in `under`, in a `Group`, in a sheet or on the page.
- One choice: `onChange(value)`. With `clearable` a tap on the chosen one gives `null`.
- `multiple`: `value` is a list and `onChange` gives a new list.

**Alert** (in `kit.jsx`). Escape does what its Cancel does: the button with the text "Cancel", or the one you mark `cancel: true` ("Keep It", "Back"). Without either, Escape does nothing. Mark only a button that changes nothing. The phone's back button still does the first button.

**Segmented** (in `kit.jsx`) can have a choice that is off: put an object where the count stands, `["set", "Set", { disabled: true }]` or `{ count: 3, disabled: true }`. It is grey, a tap does nothing, a screen reader calls it unavailable, and the Tab key passes over it. The kit's Segmented has no arrow keys, so there is nothing for them to skip. All other options work as before.

**Alert with a picture** (in `kit.jsx`). `<Alert picture={url} … />` shows it above the title, whole, in a place 120px high. The place is there before the picture is, and stays empty if it does not come, so the buttons never move. `picture=""` keeps the empty place; leaving it out keeps none. The picture is not read out: name the product in the title.

**GuideBoxes** only draws: it catches no taps and is not read out, so say in words what the boxes mean. The positions are yours: the four edges as parts of the picture from 0 to 1, exactly as today's `plate.spec.box` and `plate.spec.items` hold them. For a bag add `line: true`: a solid bottom line where it stands. The picture must be the only child and as wide as the box; give the `<img>` its `width` and `height`, or the page moves when it loads.

**Message** floats at the bottom of its own screen, while `text` is given. The order from below is fixed: the phone's edge, the tab bar, the screen's `nx-foot` or the cart, the Message, the job pill. None covers another, and lists make room. Clear `text` yourself; show one at a time, in few words. It hides while the phone's keyboard is up, so for something that must be seen while typing use `showToast`, which comes at the top and never meets the bar. Do not put your own message into `#nx-float`: it would lie behind the `nx-foot`.

**NewRows** is today's "N new, tap to show" for a list made with `useStableList`. It floats above the tabs, pushes nothing, shows only while its screen is in front, and ignores taps in its first 700 ms. A screen with its own button takes `useNewRowsTap`; never give `showNew` to a button directly.

**SplitView.** To opt in:
1. Wrap the list where the package file names it: the screen of the list key returns `<SplitView list={…} detail={{ key: Component }} />`.
2. Name only details that the same people may open as the list. Other keys open as usual.
3. The list calls `nav.push(key, params)` as on a phone. Mark the open row with `data-on` from `useSplit()`.
4. A detail beside the list is not in the app's own stack. If it needs a host, the host's `for` must also match the key of the list.

**CameraCover** wraps today's `CameraScanner` and `TongueLabelReader`; the reading is theirs. Its look depends on how those two files are built up, so look at it again if one of them changes. The light button appears only when the camera has a light.

**CurrentAppRow** is the way to today's app while a job on the screen is off. Put it once, near the top, on every screen with a writing button. `screen` is a key today's app has a place for: a sub-screen gives its parent's (`orders.refills`, not `orders.refills.detail`). It goes away by itself when every job in `may` has passed.

**SwipeRow** is a second way only. The same action must also be a button people can see.

**ScanField** hears a hand scanner while your screen is in front and nothing is open over it. A burst of at least 6 characters ending in Enter goes to `onScan`. With no field in focus it is today's `barcodeListener.js`, which takes 4 or more.
