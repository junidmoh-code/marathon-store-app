# AF1 White / Yellow Logo: correction from Junid's Central count (29 Nov 2026)

## What had been applied before this

Nothing. #1028 (28 Nov) was read-only: its plan was blocked and no apply step
existed. The Claude Code session that day applied only the duplicate kids' Dunk
merge (#1029–#1032), an unrelated product. A read of both products' ledger
since 28 Nov shows only staff activity on White:
- sales;
- auto-refills from Central;
- Jafer's two Concrete receives (5×6, 9×6, 11:12 UTC);
- 2POS's five recount adds (Hub 3 5:+5, 5:+1, 3:+2, 9:+7; Hub 1 5:+1 = 16).

Yellow Logo had no movement since 28 Nov.

## Ground truth (Junid, 29 Nov)

Central: White (315122-111) **121**, Yellow Logo (DD1525-100) **0**.

## Central

| | White | Yellow Logo | Together |
|---|---|---|---|
| System, 29 Nov before the correction | 44 | 183 | 227 |
| Physical count | 121 | 0 | 121 |

After Yellow Logo's 183 move onto White, White at Central holds 227: **106 over** the count.
That is not 0 and not 12, so **branch (c)** applies. No size is guessed. White
at Central has no counted record in the open Central count session (opened
3 Aug), so all its cells are on the warehouse's count card to confirm. Jafer's
12 at Concrete were booked as receives, but branch (b) applies only to a gap of
exactly 12, so **his receive stands as real new stock**.

## Yellow Logo's genuine pairs

The ledger was read by the `ts` index one day at a time from the product's
creation (5 May 2026), keeping only the two product ids: 157,867 rows scanned
and 1,101 kept.
- **2 Jul:** received at Marathon PE, 4×1 and 5×2. This is the only real
  Yellow Logo delivery.
- **4 Jul:** PE sold a size 6 that was never received. The cell went to −1 and
  was healed on 29 Jul, so this sale is not of these pairs.
- **7 Jul:** PE transferred 4×1 and 5×2 to Hub 1.
- **18 Oct onwards:** every receive onto Yellow Logo (Central 18 Oct, 20 Oct,
  28 Oct, 21 Nov, 23 Nov; Hub 3 7 Nov) was AF1 White. Junid's rule: Yellow Logo
  sales after the wrong receives count as White sales.

So the genuine pairs are **Hub 1 4×1, 5×2 (3 pairs)**. They stay on Yellow
Logo, and every other Yellow Logo pair moves to White in the same size.

## The correction (scripts/af1-central-count/apply.mjs)

All writes go through `functions/lib/admin-movement.cjs` `applyMovementAdmin`,
as adjustments with a reason and deterministic ids. Each move is a pair:
1. Yellow Logo −q, fenced: the cell must still hold its planned count.
2. White +q.

Then the 2POS reversal (−16 on White) runs. The network total of the two
products changes by **−16** only.

Moves (dry run, 29 Nov, before applying):

```
  central       3      9   YL 9→0   White 11→20
  central       4     12   YL 12→0   White 2→14
  central       5     13   YL 13→0   White 6→19
  central       6     35   YL 35→0   White 0→35
  central       7     34   YL 34→0   White 0→34
  central       8     41   YL 41→0   White 0→41
  central       9     32   YL 32→0   White 0→32
  central       10     2   YL 2→0   White 20→22
  central       5.5    5   YL 5→0   White 2→7
  hub1          3      2   YL 2→0   White 2→4
  hub1          4      1   YL 2→1   White 2→3
  hub1          6      2   YL 2→0   White 0→2
  hub1          7      3   YL 3→0   White 0→3
  hub1          8      3   YL 3→0   White 0→3
  hub1          9      2   YL 2→0   White 1→3
  hub1          10     2   YL 2→0   White 2→4
  hub1          5.5    2   YL 2→0   White 2→4
  hub3          3      3   YL 3→0   White 5→8
  hub3          4      3   YL 3→0   White 3→6
  hub3          5      3   YL 3→0   White 3→6
  hub3          6      2   YL 2→0   White 0→2
  hub3          7      7   YL 7→0   White 0→7
  hub3          8      2   YL 2→0   White 0→2
  hub3          9      7   YL 7→0   White 3→10
  hub3          10     4   YL 4→0   White 3→7
  hub3          11     4   YL 4→0   White 2→6
  hub3          5.5    3   YL 3→0   White 1→4
```

2POS reversal: Hub 3 5 −5, 5 −1, 3 −2, 9 −7; Hub 1 5 −1.
