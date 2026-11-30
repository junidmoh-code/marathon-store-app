# Why website lines go unavailable after they sell — #1768 to 30 November 2026

For Junid. This follows the 24 November audit (`../web-unavailable-2026-11-24/REPORT.md`) and its eight fixes, live from 15:36 that day. It re-reads everything from #1768 to tonight and looks hardest at what still fails after those fixes.

## Bottom line

Since #1768, **439 line-products on 317 orders** were rejected, not found, damaged or routed nowhere at least once. **167 of them, on 125 orders, came after the 24 Nov fixes went live**, so the problem has not gone away, but it has moved:

- It is now mostly sneakers at the hubs. Hub 2 has 59 lines, Hub 1 45 and Hub 3 24; Marathon PE dropped to 17.
- The "sold again from a shelf that already said no" failures nearly stopped: 44 orders before, 5 after.
- 41 of the 125 orders were found at another place after a first rejection, so the customer got the item late rather than not at all.

**One cause was still open, and I fixed it.** The website counted pieces that no website order can ever be sent to. These are sneakers on shop floors (display pairs at Marathon PE, Concrete, Pine and Trophy) and, in principle, clothing at Hub 1 or Hub 3, which are not on the clothing route. Those orders were "routed nowhere" and went straight to alternatives. That happened on **31 orders, 14 of them after 24 Nov**. From now on the website count leaves those pieces out. **Of the past cases, it would have stopped 30 failed lines on 28 orders (12 after 24 Nov).** It would also have blocked 3 lines that came good by luck: a hub found a pair its count said it did not have.

## The patterns, ranked by orders

A line can show more than one pattern. The full list is in `unavailable-lines.csv`, one row per line.

| Pattern | Orders since #1768 (lines) | Orders after 24 Nov | Already covered |
|---|---|---|---|
| Shelf untouched 14+ days before the order | 208 (269) | 66 | Shelf checks, 60-day rule (24 Nov) |
| Last single piece on the system at that shelf | 185 (220) | 68 | Write-down to zero on rejection, trust-first routing (24 Nov) |
| System showed 2 or more, none found | 137 (169) | 58 | Held off the website + shelf check (24 Nov) |
| Found later at another place | 83 (95) | 41 | Chain move within ~2 min (24 Nov) |
| Proven false unavailable (the piece left that shelf later) | 50 (51) | 16 | Staff, not code |
| Sold again from a shelf that had already rejected it | 44 (54) | 5 | Fixed 24 Nov |
| **Website counted stock no route picks** | **31 (33)** | **14** | **Fixed now** |
| Till sale or transfer at that shelf in the 48 h before the order | 30 (30) | 19 | Not a cause by itself (see below) |
| A till sale, transfer or other web order took it between order and pick | 16 (17) | 4 | PIN override removed 24 Nov |
| Central-only at order time | 10 (10) | 1 | Central is the last stop (24 Nov) |
| Damaged | 8 (9) | 0 | — |
| Walk-in sale over the hold (PIN) | 6 (7) | 0 | Fixed 24 Nov |

## What each question you asked showed

- **System count at the moment of sale:** of the lines that failed, 220 were sent to a shelf showing exactly 1 piece, 169 to a shelf showing 2 or more, and 17 to a shelf showing 0. After 24 Nov the split is 78 at 1 piece and 71 at 2 or more, so "2+ none found" is now nearly as common as the last single piece.
- **Where it was requested, and who said no:** after 24 Nov, the rejections were Hub 2 (Mike 44 and Ayob 23 across the hubs), Hub 1 (Alli ibro 37), the routing itself 13 (nowhere to send), Marathon PE (Zee 12) and the packer (Yusuf 15). As on 24 Nov, the place and its count explain more than the person: the same picker rejects at different rates at different hubs.
- **Age of the piece and last touch:** 269 failed lines came from shelves untouched for 14+ days, and for 247 of them nothing had moved on that shelf since 18 Oct, which is as far back as the record goes. For 380 lines the piece itself arrived before 18 Oct.
- **Store sale or transfer just before:** 30 lines had a till sale or transfer at the same shelf in the 48 hours before the order, 19 of them after 24 Nov. Across every pick, a shelf that had just moved failed less often (10%) than one that had not (16%), so a recent sale is not a cause. The cases after 24 Nov are mostly hub "sales" to shops that left 1 piece on paper, which is the last-piece pattern again.
- **Website showing a size the hubs and shops did not have:** 33 lines on 31 orders (the routing gap above). In none of them did the website sell what the app did not hold; it sold what the app held at a place no route uses.
- **How long the website took to catch up after a rejection:** after 24 Nov, 62 lines were corrected at once (the write-down sets the shelf to 0 within minutes, and the website follows on its next sync). 61 rejected shelves still show stock today: they are 2+ shelves, which are held off the website and put on the shelf check rather than zeroed. 26 more were never zeroed because the line moved on and the shelf moved later.

## The fix

`scripts/shopify/pickableStock.mjs` `routableTree`, used by `inventorySync.mjs` `desiredFor`, now leaves out of the website count any shelf the order router (`onlineOrders/routing.mjs`) never sends to:

- **Footwear** counts only Hub 1, Hub 2, Hub 3 and Central.
- **Everything else** counts only Marathon PE, Trophy, Hub 2, Concrete, Pine and Central.
- **No count, deduction, refill, target or request changes.** The cell keeps its number; only the website quantity leaves it out, just as the router already does.
- **If the product's kind can't be read, every shelf still counts** (today's behaviour).
- **Switch:** `/config/onlineOrders/pickable/unroutableOff = true`.
- **What goes off sale:** sneaker sizes held only on shop floors. In the 451 products read for this audit that is 19 sizes on 15 products: 71 pairs on shop floors, at Concrete 31, Marathon PE 20, Pine 13 and Trophy 7. They still sell in the shops. The nightly sweep lists every hidden size, marked "unroutable".

## Not changed, and why

- **The last single piece and the old shelves are the two biggest patterns.** Your 24 Nov decisions (trust-first routing, write-down, 60-day rule, daily shelf checks) are the answer to them, and hiding more single pieces would undo the 60-day choice you made. Only correct counts fix these, so the shelf checks need to be done.
- **Sneakers at Concrete:** Concrete holds 31 sneaker pairs. If you want web orders to pick from them, footwear needs Concrete on its route. That is a routing decision for you; it is not made here.

## Data

Read once, from paged and indexed queries only (`scripts/audit/web-unavailable/collect.mjs`): 41 MB in total (online orders 6.8 MB, stock movements by day 22 MB, display checks 6.1 MB, hub orders 1.8 MB, the rest small). No database writes.

## 1 December 2026: shop-floor sneakers get a route instead

Junid's rule of 12 Nov: every location needs a route to shipping. Footwear now walks Hub 1, Hub 2 and Hub 3 first, then the shops' website strips (Marathon PE, Trophy, Concrete, Pine), then Central (`routing.mjs` FOOTWEAR_ROUTE). `routableTree` follows the router, so shop-floor sneaker sizes count on the website again: the 30 Nov hiding is undone by the route itself. A dry run of the live router on one real pair held only on each shop's floor routed each one to that shop's strip: Marathon PE (p1778144748126, size 9), Trophy (p1778241262109, size 6), Concrete (p1779610187496, size 6), Pine (p1781644631022, size 7). Stock still deducts at Pack from the routed location; refills, targets and requests are untouched.
