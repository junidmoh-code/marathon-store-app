# Parts and styles

The parts are in `src/next/kit.jsx`, the styles in `src/next/next.css`. **Build only from these.** If a part you need is missing, build it from the classes below inside your own screen file, and say so in your hand-in. Never import a style or a drawn component from the old app into a new screen.

The look: an iPhone app in a dark shop. Flat dark surfaces, thin lines, one amber colour. No cards with glowing borders, no wallpaper, no wall of tiles.

`node docs/newapp/check.mjs` compares this table with kit.jsx and notes any difference. The code wins.

## 1. The parts

`import { Page, Group, Row } from "../kit";`

### Screen and lists
| Part | Props | Example and notes |
|---|---|---|
| `Page` | `{ title, back, context, trail, under, stick, large, footer, children }` | `<Page title="Stock Audit" under={<Search … />}>…</Page>` Every screen is one Page. `large={false}` for a detail. `trail`: buttons top right. `under`: search or segments under the title; `stick={56}` keeps them under the bar (the number is their height). `footer`: fixed at the bottom. The back arrow comes by itself |
| `Group` | `{ header, footer, inset, children }` | `<Group header="Hubs" inset={58}>…rows…</Group>` Rounded block of rows. With no children it draws nothing. `inset={58}` when the rows have icons |
| `Row` | `{ icon, title, sub, value, count, badge, chevron, check, red, button, onClick, right, disabled }` | `<Row title="Shop" value="Trophy" chevron onClick={…} />` `count`: plain number. `badge`: red, only for something wrong. `button`: amber text, an action. `right`: any node |
| `NavRow` | `{ to, params, title, icon, value, count, badge, sub }` | `<NavRow to="stock.totals" icon="sum" />` Opens a screen. **Fails if the key does not exist**: for another package's screen write `{SCREENS["stock.product"] && <NavRow … />}` |
| `Switch` | `{ on, onChange, label, disabled }` | `<Switch on={x} onChange={setX} label="Alerts" />` |
| `SwitchRow` | `{ icon, title, sub, on, onChange, disabled }` | `<SwitchRow title="New Order Alerts" on={x} onChange={setX} />` |
| `DayHeader` | `{ label, count, open, onToggle, note }` | `<DayHeader label="Today" count={12} open={open} onToggle={flip} />` |
| `Photo` | `{ src, size, icon, children, radius }` | `<Photo src={url} size={56} />` For a product use `ProductPic` (below) |
| `SkeletonRows` | `{ n, photo }` | `<SkeletonRows n={6} photo={56} />` While loading |
| `State` | `{ icon, title, text, action, second }` | `<State icon="check" title="All Checked" text="…" action={{ text: "Try Again", onClick }} />` Empty and error |
| `Warn` | `{ text }` | `<Group footer={<Warn text="Not saved. Try again." />}>` First sentence yellow |
| `Shelf` | `{ items, size, bleed }` | `<Shelf items={[{ key, label, node, onClick }]} />` A row of pictures that scrolls sideways |
| `SplitBar` | `{ parts, thin }` | `<SplitBar parts={[[3, "amber", "waiting"], [9, null, "sent"]]} />` |

### Input and buttons
| Part | Props | Example and notes |
|---|---|---|
| `Search` | `{ value, onChange, placeholder, children, inputRef }` | `<Search value={q} onChange={setQ} placeholder="Name or code" />` `onChange` gets the text. `children`: a button inside the field, such as scan |
| `Segmented` | `{ options, value, onChange, label }` | `<Segmented label="List" options={[["oos", "Out of Stock", 4], ["rot", "Audit"]]} value={tab} onChange={setTab} />` Two to four |
| `Button` | `{ kind, busy, children, disabled }` | `<Button busy={saving} onClick={save}>Save</Button>` kind: `fill` (one per screen), `tint`, `grey`, `red`, `plain` |
| `IconButton` | `{ icon, label, size }` | `<IconButton icon="scan" label="Scan" onClick={…} />` Always give a label |
| `Stepper` | `{ onMinus, onPlus, label, minusOff, plusOff }` | `<Stepper label="size 8" onMinus={…} onPlus={…} minusOff={n === 0} />` The number is drawn by you, beside it |

### On top of the screen
| Part | Props | Example and notes |
|---|---|---|
| `Sheet` | `{ open, onClose, title, lead, detent, footer, scrimCloses, label, children }` | `<Sheet open={!!x} onClose={close} title="Size" detent="medium" footer={<Button>Send</Button>}>` detent: `medium`, `tall`, `large`, `fit`, `content` (as tall as what is in it, at least half). `scrimCloses={false}` where a tap outside does nothing today |
| `Cover` | `{ open, onClose, title, done, closeText, children }` | `<Cover open={scan} onClose={stop} title="Scan">` Cameras, long forms |
| `ActionSheet` | `{ open, onClose, title, message, items, cancel }` | `<ActionSheet open={o} onClose={c} items={[{ text: "Out of Stock", red: true, onClick }]} />` |
| `Alert` | `{ open, title, message, buttons }` | `<Alert open={o} title="Change shop?" buttons={[{ text: "Cancel", onClick: no }, { text: "Change", bold: true, onClick: yes }]} />` The FIRST button is what the phone's back button does |
| `Menu` | `{ items, label, icon, open, onOpenChange, children, className }` | `<Menu items={[{ text: "Print Again", icon: "printer", onClick }]} />` The "..." button with its list. `gap: true` puts a space above an item |

`showToast({ text: "Saved", icon: "check" })` shows a short message at the top for 3 seconds. `bad: true` for a failure, `action: { text: "Undo", onClick }` only where undo exists today. Second argument: milliseconds, 0 = stays. `showToast(null)` hides it. `Toasts` and `ToastView` are used by the frame, not by you.

`Icon({ name, size, fill })`: names are in `src/next/icons.jsx`. `cx(…)` joins class names. `RootSearch` is the search field of the first screens.

Some parts (`Warn`, `Shelf`, `SplitBar`, `RootSearch`, `count`, the `content` sheet) were added just after this page was first written. If your checkout does not have them, fetch `redesign/newapp` again.

### From `src/next/screens/shared.jsx`
| Part | Use |
|---|---|
| `ProductPic({ product, size, radius, dim, children })` | Any product photo. It uses this device's stored copy, so it costs no download |
| `OrderPic({ order, product, size, full })` | The photo on an order |
| `Photos({ photos, onClose })` | Photos full screen: `<Photos photos={open} onClose={() => setOpen(null)} />` with a list of addresses or null |
| `useGrow(length, reset, step)` | Long lists: `const [n, end] = useGrow(list.length, tab);` then draw `list.slice(0, n)` and `{end}` after it |
| `useGlide()` | `const box = useGlide();` then `<div ref={box}>` with rows that carry `data-glide={id}`: the others glide up when one leaves |
| `Avatar`, `clock(iso)`, `initials`, `personName(app)` | Small helpers |

### Moving around, from `src/next/nav.jsx`
`const nav = useNav();` then `nav.push("stock.locator.product", { productId, title: "Air Max" })`, `nav.replace(key, params)`, `nav.pop()`, `nav.popToRoot()`. The params arrive as props of the new screen, with `screenKey`. `params.title` is what the next screen's back arrow says. `useScreen()` gives `{ id, top, active, canBack }`: `active` is false while your screen is covered by another.

## 2. Classes for what the kit has no part for

| Class | What it is |
|---|---|
| `nx-item`, with `nx-item__tap` inside | A plain list row across the screen. The `__tap` button fills the row; anything else that can be pressed gets `nx-live`. Set `style={{ "--nx-ph": "56px" }}` to the photo size so the line starts at the text |
| `nx-row__t` | The text column of a row |
| `nx-prow` | Product row (photo 76) |
| `nx-order`, `nx-order__t`, `nx-order__h`, `nx-order__f` | Order row |
| `nx-cap`, `nx-cap--grey`, `nx-cap--tint` | Small round action button in a row, 32 high |
| `nx-tag` / `nx-size` | A size you only read / a size you can press |
| `nx-sizes`, `nx-sz` | Grid of sizes. `aria-pressed` marks the chosen one, `data-out` a size with none |
| `nx-form`, `nx-field`, `nx-suggest` | Text fields in a block; suggestions under one |
| `nx-dot` | Status dot |
| `nx-hero` | Large photo on a detail |
| `nx-foot`, `nx-note` | Fixed bottom area; small note |
| `nx-clip`, `nx-clip2` | One line, two lines, then "..." |
| `nx-num` | Numbers of equal width |
| `nx-sr` | Only for screen readers |

Text: `nx-t-lt` 34 bold, `nx-t-t2` 22, `nx-t-t3` 20, `nx-t-h` 17 bold, normal text 17, `nx-t-sub` 15, `nx-t-fn` 13, `nx-t-c1` 12. Colour of text: `nx-l2` (second), `nx-l3` (faint), `nx-amber`, `nx-red`, `nx-green`, `nx-yellow`.

Look at how `src/next/screens/hub.jsx` and `shop.jsx` use a class before you use it.

## 3. Colours and sizes (variables in next.css)

| Variable | Use |
|---|---|
| `--m-bg` | Page |
| `--m-s1`, `--m-s2`, `--m-s3` | Block of rows; sheet; pressed row |
| `--m-sep`, `--m-sep-strong` | Lines |
| `--m-l1` to `--m-l4` | Text, from bright to faint |
| `--m-f1` to `--m-f4` | Grey fills |
| `--m-accent`, `--m-on-accent` | Amber fill, and the text on it |
| `--m-accent-text`, `--m-accent-soft` | Amber text; soft amber background |
| `--m-green`, `--m-red`, `--m-yellow` | Status only: a dot, a word, a destructive action. Never a large area |
| `--m-side` | Side margin: 16, or 20 from 390px wide |
| `--m-font` | The phone's own font |

Never write a colour of your own. Size text with the classes; they grow with the phone's text size.

## 4. Movement

- **Pressing changes brightness only. Never size, never position.** Every pressed control goes to 60% opacity; a row gets a lighter background. The kit does it. Write no `:active` rule with a transform.
- Choosing something never changes its size: no bolder text that pushes, no border that appears.
- Only `transform` and `opacity` may be animated. Never height, width, top, margin or blur.
- Screens slide, sheets slide, alerts and menus grow in slightly. That is all in the kit. Do not animate content of your own, except rows that leave (`useGlide`).
- With "reduce motion" on, everything is instant. The kit does it.

## 5. Sizes that matter

- Anything pressed is at least 44 by 44, even if it looks smaller.
- Tab bar 50, row 44 or more, row with a second line 60, capsule 32, button 50, day header 44, size cell 56 high.
- Layers, from low to high: screens, cart bar, tab bar, sheets, covers, menus, alerts, toasts. Use the kit and never a `z-index`.
- Never put `position: fixed` inside a screen: screens slide, and it would slide too. Use `footer` of Page.

## 6. What the iPhone has and this app does not (yet)

No swipe actions on rows, no long-press menus, no pull to refresh, no large title that stretches. Put the actions in a `Menu` or on the detail. Where today's screen has pull to refresh or a Refresh button, give a refresh button with the same effect.
