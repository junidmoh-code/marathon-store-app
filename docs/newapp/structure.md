# Structure: areas, screens, navigation

The app is organised by the job a person is doing. Every screen has a key, such as `stock.locator`. The keys, titles and permission cards are in `src/next/registry.js`; where this page and the code differ, the code is right.

## 1. Five areas

| Tab | Key | Opens on | The job |
|---|---|---|---|
| Shop | shop | shop.browse | Serve a customer: take an order, check displays, card slip |
| Orders | orders | orders.home | What happens to an order after it is placed: hub queue, refills, layby, track, returns |
| Stock | stock | stock.home | Where stock is and moving it: find, restock, transfer, count, displays, labels, health |
| Products | products | products.home | The catalogue: products, prices, categories, photos, publishing, promotions |
| You | you | you.home | Account and this device; for those allowed also insights, customers, marketing, money, team |

The You tab is called "Manage" for a person who can open a business or organisation screen. There is no Home tab and no wall of tiles.

A tab is there only if the person may open at least one screen in it. You is always there. New permissions add rows, never a new kind of tab.

**Who may open what.** `src/next/access.js` works out today's home cards with today's checks. A screen names one card, and is open to exactly the people who have that card. Some old screens check more inside themselves (for example "admin only" tabs in Stock). Those checks are not in access.js: your screen must keep them. PACKAGES.md names the ones we found.

**Where the app opens.** The last tab is remembered on the device (`nx.place`). A hub worker opens on the queue of the last hub with that hub's page behind it. A shop assistant opens on shop.browse. Only the tab is remembered, not the screens on top of it.

**Badge.** Only the Orders tab has one: the number of incoming orders.

## 2. Layout words

- **list**: rows that scroll. **grouped list**: rows in rounded blocks, like iPhone Settings.
- **detail**: one thing, in grouped sections.
- **sheet**: slides up over the bottom part. **cover**: slides over the whole screen, has its own Close.
- **action sheet**: a short list of choices from the bottom. **alert**: a small question in the middle.

Sheets, covers, action sheets and alerts are **not screens**. They have no key in the registry; they are parts drawn inside the screen that opens them.

## 3. Every screen

"Built" = drawn on this branch already. Otherwise the package that draws it. "add" = not in the registry yet; the package adds it under `more`.

### Shop
| Key | Layout | Who builds |
|---|---|---|
| shop.browse | List of products, segments Sneakers and Clothing, cart bar. Size sheet and checkout sheet inside | built |
| shop.pick, shop.settings | Grouped lists | built |
| shop.label | Cover-like screen: photograph a tongue label, see the matches | P01 |
| shop.retag | List: what this shop must re-tag for the sale | P01 |
| shop.checks | List, segments Today, Availability, Analytics. Check sheet and camera cover inside | P02 |
| shop.checks.settings | Grouped settings, for people who manage checks | P02, add |
| shop.cardslip | Form: card slip for a till | P03 |

### Orders
| Key | Layout | Who builds |
|---|---|---|
| orders.home | Grouped list: today, hubs, customers, screens | built |
| orders.hub | Grouped list: one row per list of this hub | built |
| orders.queue | List, segments Incoming, Ready, No Stock, All, with day headers | built |
| orders.detail | Detail of one order | built |
| orders.refills | List, segments Open and History | P04 |
| orders.refills.detail | Detail: sizes, send | P04, add |
| orders.display | List: display refills. Size question as a sheet | P04 |
| orders.layby | List, segments Receiving and Exceptions | P05 |
| orders.layby.scan | Cover: read a parcel's code | P05, add |
| orders.pulls | List: pairs Hub 3 sends to Marathon | P05 |
| orders.concrete | List: pairs Concrete asked for | P05 |
| orders.track | Search first, then the order with its timeline | P06 |
| orders.returns | List, failed returns on top | P06 |
| orders.online | Grouped list: website orders switch and what needs a person | P30 |
| orders.tv | Opens today's customer screen. Never redrawn | built |
| orders.settings | Grouped settings | the lead |

### Stock
| Key | Layout | Who builds |
|---|---|---|
| stock.home | Grouped list: Find, Send, Receive, Count, Labels, Watch | built |
| stock.locator, stock.locator.product | Search list; detail with sizes per location | P11, the second is an add |
| stock.totals | List: one total per product | P11 |
| stock.audit | List, segments Out of Stock and Audit | P11 |
| stock.restock | List of requests; destination in a menu, segments Sneakers and Clothing. Supply sheet inside | P07 |
| stock.restock.sold | List: clothing sold, refill sheet | P07, add |
| stock.restock.history | List with day headers | P07 |
| stock.transfer | Scan and cart, confirm, draft kept | P08 |
| stock.setqty | Form: set quantity; adjust for admins | P08 |
| stock.intake | Pop-up flow today; ask the lead (see P09) | P09 |
| stock.introduce | List: products never placed | P09, add |
| stock.transit, stock.excess, stock.shipment, stock.movements | Lists; shipment is a detail | P10 |
| stock.shelfchecks | List: look on the shelf for website orders | P10, add |
| stock.count | List: hub count, segments List and History | P12 |
| stock.count.session, stock.count.review | Stock take; differences to post | P12, add |
| stock.cleanup | Choose a hub, then segments Register, Count, Leftovers | P13, add |
| stock.duplicates, stock.duplicates.merge | List; merge in steps | P13, add |
| stock.displays | Wall of photos (a grid is right here) | P14 |
| stock.displays.records, stock.displays.labels | Lists | P14, add |
| stock.health, stock.health.detail | One row per check with its count; one list for all checks | P15, the second is an add |
| stock.decisions | List: products with no target | P15, add |
| stock.attention | List, segments Low, Over, Dead | P15 |
| stock.missing, stock.missing.solve | List, segments Missing, Not Listed, Hidden, History; detail | P16, the second is an add |
| stock.settings | Grouped list | the lead |
| stock.settings.engine, stock.settings.engine.category, stock.settings.seating | List, detail, segments Arming and Seating | P17, add |
| stock.product | Detail: one product's targets | P17, add |
| stock.barcodes, stock.labels | Lists; print sheet inside | P18 |
| stock.settings.printers | Grouped settings | P18, add |
| stock.sendhub | Nobody. Not a Stock job today | - |

### Products
| Key | Layout | Who builds |
|---|---|---|
| products.home | Grouped list of jobs | built |
| products.list | List with search and filter menu | P19 |
| products.detail | Detail in grouped sections | P19, add |
| products.names | List of suggested names | P19, add |
| products.add, products.add.saving, products.distribute | Steps; list; steps | P20, the last two are adds |
| products.prices, products.categories, products.pricing, products.specials, products.marketing | Lists and one form; price sheet and preview sheet inside | P21 |
| products.settings.taxonomy | Segments Categories and Sizes | P21, add |
| products.photos, products.photos.replace, products.arrivals, products.concrete | Lists for review | P22 |
| products.concrete.all, products.settings.styles, products.settings.stylekit, products.settings.spend | List; settings | P22, add |
| products.publish, products.publish.detail | List, segments Marathon and Concrete; detail | P23, the second is an add |
| products.bf, products.bf.candidates | Lists with a selection bar | P24 |
| products.settings | Grouped list | the lead |

### You / Manage
| Key | Layout | Who builds |
|---|---|---|
| you.home, you.account, you.device | Grouped lists | built |
| you.team, you.team.person, you.devices, you.alerts | Lists; detail with switches | P25, person is an add |
| you.insights, you.insights.report, you.insights.audit | List of reports; one page for all reports; audit | P26, the last two are adds |
| you.customers, you.customers.detail, you.broadcast | Segments List, Insights, Broadcast; detail; compose | P27, detail is an add |
| you.social, you.social.settings | Segments Queue, Album, Generate, Styles; settings | P28, settings is an add |
| you.cards, you.cards.terminals, you.cost | Capture list; settings; report | P29, terminals is an add |
| you.network, you.shipping, you.mirror, you.screens | Grouped settings | P30 |

## 4. Going back

- Back arrow top left with the previous screen's title. Swiping from the left edge (within 26px) also goes back.
- The phone's own back button closes, in this order: alert, action sheet or menu, sheet, cover, then one screen, then goes to the first tab. The kit does this; you write nothing.
- Tapping the open tab goes to its first screen; tapping again scrolls to the top.
- Each tab keeps its own stack while the person is elsewhere.
- If closing a cover would lose work, ask first, but only where today's app asks.

## 5. Search

A search field sits under the title, always visible. The first screens search what the app already holds. Your own list filters what you already have in memory. Never add a read for a search that today's screen does not make.

## 6. Settings

Each area has one settings screen, a grouped list. A row is a switch, a value that opens a list of choices, or a plain action. A row exists only if the app keeps that value today. Never invent a stored value.

## 7. Tablet and computer

- Under 768px wide: one column, tabs at the bottom.
- 768 to 1099: the same, with wider margins; sheets become a 540px wide panel in the middle.
- 1100 and up: the tabs become a list down the left side.
- There is no two-column list-and-detail view yet. Build one column that looks right at all widths. Do not build your own split view.

## 8. Not built yet

A registry key that no package draws opens a page that says so and offers "Open in the Current App", which goes to the same job there. Nothing you do can leave a dead end, as long as the key exists.
