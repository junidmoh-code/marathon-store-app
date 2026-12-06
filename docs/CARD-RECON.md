# Card Recon — capturing the FNB batch slip as evidence

Every till has an FNB card terminal. At settlement the terminal prints a Batch
Report: header (MID, TID, batch number `#494`, Opened/Closed/Printed, the
transaction count), a detail roll (one line per transaction: date, time, UTI,
RRN, auth code, TSN, masked PAN, amount) and the totals (purchases, refunds,
TOTAL). This feature photographs that slip, OCRs it server-side, computes what
the POS says the card takings for that till **over the slip's own Opened→Closed
window** should have been, and records both — the variance is the finding.

**The batch window is not a calendar day.** It runs roughly 18:50 → 18:50.
Everything reconciles against the slip's Opened/Closed timestamps.

**Nobody types the card total.** The figure comes from OCR of the terminal's
own printout. There is no input field for it anywhere, by design — a
human-entered total is worthless as evidence.

## Data model

### `/config/cardTerminals/{TID}`

The TID→till registry. The TID printed on the slip is the join key: a slip shot
against the wrong till rejects itself because its TID maps elsewhere, and no
cashier name is ever selected anywhere in the feature.

```json
{ "mid": "000000004977890", "storeId": "pe", "tillId": "till-2",
  "label": "Marathon Till 2", "activeFrom": 1789689600000 }
```

Seed with `node scripts/seed-card-terminals.mjs --tid <TID> [--mid <MID>] --store <pe|pine|trophy> --till <till-N> --label "<label>" --execute`.

**All six terminals, live as of 2026-09-18** (applied by
`scripts/apply-terminal-registry-20260918.mjs`):

| TID | MID | store · till | label | prints | change |
|---|---|---|---|---|---|
| `67325636` | `100000002453164` | pe · till-1 | Marathon Till 1 | — | **new**, arrived on batch 57 |
| `0000HP1X` | `000000004977890` | pe · till-2 | Marathon Till 2 | THE MARATHON | was pe · till-1, "PE Till 1" |
| `67365901` | `100000001178101` | pe · till-3 | Marathon Till 3 | OMARS FASHION | was pe · till-2, "PE Till 2" |
| `67377843` | `100000002816030` | trophy · till-1 | Trophy Till 1 | Marathon Club | MID now registered |
| `0000Z4M6` | `000000004977890` | trophy · till-2 | Trophy Till 2 | — | **new**, arrived on batch 480 |
| `67364485` | `100000001178101` | pine · till-1 | Pine Till 1 | OMARS FASHION | unchanged |

**The store key is `pe`, and the shop is called Marathon.** That is not a
contradiction, it is the distinction the whole estate rests on. `storeId` is a
**join key**: `/pos/paymentEvents` rows carry `storeId: "pe"`, and the
expected-card calculator joins the registry's `storeId` + `tillId` against them
verbatim — a registry saying `marathon` would compute R0 expected for every
Marathon till and report every batch as a 100% variance. The same id keys
`/pos/sales`, `/pos/cashups`, the credit ledger and `/card_batches` itself (30
records live under `/card_batches/pe`). The **trading name lives in `label`**,
which is exactly what this change moved. The precedent is the owner's own: POS
PR #26 renamed the shops to "Marathon PE / Marathon Pine / Trophy" and kept the
ids `pe / pine / trophy`, explicitly to avoid a data migration; POS #357
(17 Sep 2026) reverted a reader that followed a terminal's *store-mapping
history*, on the owner's instruction. Nothing migrated in this change and
nothing was orphaned.

**A till move is safe where a store move would not be.** Two rows changed
`tillId` — a batch record stamps its own `storeId`, `tillId` and
`terminalLabel` at capture, so the twelve batches already filed under
`0000HP1X` still read `pe · till-1 · "PE Till 1"`, which is where that money was
actually rung. Only new captures join on the new till. A **store** change would
move where future batches are *filed*, leaving the past ones under a node no
reader subscribes to — `seed-card-terminals.mjs` refuses one outright while
records exist under the old path, and prints what would have to be migrated.

**A TID mapping is never deleted; a machine that leaves is retired.**

```
node scripts/seed-card-terminals.mjs --tid <TID> --retire --reason "..." --execute
node scripts/seed-card-terminals.mjs --tid <TID> --reinstate --execute
```

`retiredAt` — the stamp itself, never a boolean beside it — is the flag. The row
stays, its history keeps resolving, the capture screen stops drawing its card
and the callable refuses a hand capture against it. **An emailed batch report
from a retired terminal is still recorded**, with the retirement said out loud
on the record: a late final settlement is money that still has to reconcile, and
refusing it to make a point about tidiness is the worse answer. Nothing is
retired today — the 2026-09-18 change added two machines and removed none — and
the mechanism exists now because the next swap will need it.

**A till move is stamped, and the first batch after it says it cannot be
trusted.** `tillChangedAt` is written whenever a row's `tillId` changes. The
expected-card figure joins the terminal's **current** `storeId`+`tillId` against
`/pos/paymentEvents` over the slip's **own** Opened→Closed window — and a batch
settles at ~18:50, so the first window after a move *opened before the move*.
Across that part of the evening the machine's real card legs are tagged with the
old till (excluded — a false shortfall) while whatever worked the new till is
included (a contaminated total). The variance that comes out is confident and
wrong, on exactly the slip somebody will look at hardest.

There is no fix that computes the right figure — the registry holds a terminal's
current mapping and no history of it, deliberately (POS #357 reverted a reader
that followed a terminal's mapping history, on the owner's instruction). So the
capture **refuses to be confident** instead: a slip whose window opened before
the stamp carries a warning on its own record, where the owner reads the
variance, on all three paths (photo extract, PDF extract, submit — the last
recomputed against the registry as it stands at the moment of record). It
expires by itself: the next batch opens after the stamp.

**A machine carried to another till is a PLACEMENT, with the time it moved**
(Junid, 17 Sep: "configuration with effective-from dates, not hardcoded";
built 5 Oct 2026 for the PE Till 1 ↔ Trophy Till 1 swap at 12:46 SAST).

```
/config/cardTerminals/{TID}/placements/at-{effectiveFrom}
  → { storeId, tillId, effectiveFrom, label, setAt, setBy?, note? }
```

The placement whose `effectiveFrom` is the latest one not after a moment is
where the machine stood then. The row's own `storeId` stays the **filing key**
— batches keep landing in `/card_batches/{storeId}/{tid}` wherever the machine
goes, so nothing is stranded and nothing migrates. The owner's Card Recon
(marathon-pos-app `src/reports/cardrecon/placements.js` + `dayRows.placeSegments`)
reconciles **each transaction on the till its machine stood on at that
transaction's time**: a batch that spans a move is split by its own line
times, and a summary-only batch that spans one is reconciled together with the
other half of the swap, as one row labelled *terminal swapped mid-batch,
combined*. Before a terminal's first placement, readers use the till each batch
record stamped at capture — history reads as it always did.

**Entering a move — no code:** Card machines → ⚙ settings → the terminal →
**Moved** → store, till, *Moved at (SAST)*, label → Save the move. That is the
`cardTerminalAdmin` callable's `move` action (`planMove` in
`lib/card-terminal-admin.cjs`); a swap is two moves at the same minute. The
first move of a row also writes where it stood before (`seedPlacement`). The
capture card's label follows the till the machine stands on now. The batch
record's own `expected`/`varianceCents` are still computed against the row's
registry till at capture and are NOT what the owner reads — the POS report is.

**Live since 5 Oct 2026** (`scripts/cardrecon/apply-terminal-placements-20261005.mjs`):
all six terminals seeded with their layout since their last recorded move, and

| TID | until 12:46 SAST 5 Oct | from 12:46 SAST 5 Oct |
|---|---|---|
| `67325636` | pe · till-1 (Marathon Till 1) | **trophy · till-1** (Trophy Till 1) |
| `67377843` | trophy · till-1 (Trophy Till 1) | **pe · till-1** (Marathon Till 1) |

`activeFrom` is when a machine entered **this estate**, which is neither when it
was made nor batch 1: two of the six arrived second-hand, mid-life, on batches 57
and 480. It bounds the outstanding-slip report, which would otherwise report a
terminal registered today as having missed every evening in the range. A row
seeded before the field existed (the four from 2026-08-29) has **always** been
active — a missing `activeFrom` is not "not yet arrived".

**Four things that table makes unsafe.** Each is the kind of assumption a later
change makes by accident, so each is pinned by
`functions/test/card-terminal-identity.test.cjs`:

- **A MID is not unique to a store.** `pe/till-3` and `pine/till-1` share
  `100000001178101` — two different *stores* on one merchant account — and since
  2026-09-18 `pe/till-2` and `trophy/till-2` share `000000004977890`, the same
  trap across two *shops*. Resolving a store from a MID would put Pine's takings
  on a Marathon till.
- **A MID may not exist.** `trophy/till-1` was registered with **no `mid` key**
  — not an empty string, not a placeholder — because its merchant number was not
  known. It is known now (all 15 of its emailed reports print
  `100000002816030`), but a machine can be mapped before its merchant number is,
  so the MID-less path is still live code and is still tested. `mid` is absent
  from `KEY_FIELDS`, so an unreadable MID cannot fail a capture either.
- **The trading name identifies nothing.** Three names across six terminals in
  three stores, one of them shared by two stores. It is not in the OCR schema at
  all, and the test refuses to let it in.
- **The TID format is not one thing.** Two alphanumeric (`0000HP1X`,
  `0000Z4M6`), four 8-digit numeric. `normaliseTid` accepts `[A-Z0-9]{4,16}`;
  nothing narrower.

**Store identity comes from the TID→store map and from nowhere else.** The test
asserts the registry is only ever indexed by a TID, and that no code reads a MID
*off the registry* — which is what any comparison against a slip's MID would
need.

`mid` was already optional in the live rule (`.validate` requires only
`storeId` + `tillId`), so no rule change was needed — verified against the real
rules engine rather than by reading: a MID-less terminal is accepted, a numeric
TID is accepted, a terminal missing `storeId` is still refused, and a non-admin
still cannot write the registry at all.

### Which name a row shows

**A row that has a RECORD shows the name the terminal had WHEN THE SLIP WAS
CAPTURED. A row with no record shows the current name, because that is the only
name there is.**

The record carries its own `storeId`, `tillId` and `terminalLabel`, stamped by
`buildBatchRecord` and never re-read from the registry; the intake row on
`/card_batch_intake` carries `terminalLabel` for the same reason, stamped by the
poller from the capture response. Rows written before 2026-09-18 carry none and
fall back to the **TID** — the right fallback precisely because a TID is the one
thing about a terminal that never changes.

| surface | what it shows | why |
|---|---|---|
| Card recon tab, batch row | `b.terminalLabel \|\| b.tid` + `tillLabel(b.storeId, b.tillId)` | has a record |
| Card recon tab, NO SLIP row | `info.label` off `/config/cardTerminals` | no record exists |
| Emailed slips tab | `a.terminalLabel \|\| TID a.tid` | has a record |
| EFT settlement row | `storeLabel(used.storeId) · tillLabel(used.storeId, used.tillId)` | ids stamped at settle; only the NAME is looked up |
| Store app capture screen | `t.label` off the registry | nothing captured yet |

This stopped being theoretical on 2026-09-18: three of six terminals were
renamed and two also moved till. Without it the twelve batches filed under
`0000HP1X` as "PE Till 1" at `pe/till-1` would have retitled themselves
"Marathon Till 2" at `pe/till-2` — a report describing money as rung at a till
it was not rung at.

### `/card_batches/{storeId}/{tid}/{batchKey}`  ·  TOP-LEVEL, owner-only

Append-only: the `cardBatchCapture` callable (Admin SDK) is the only writer,
and its submit transaction refuses to touch an existing key.

**It moved out from under `/pos` on 2026-08-28, and that is the whole point.**
Under `/pos` it inherited that block's `.read` — *any signed-in, non-anonymous
staff member*. These records are investigation material about named staff:
masked PANs, auth codes, RRNs and a per-till variance. Withholding them from
inside `/pos` would have meant rewriting that block's read grant child by child,
which is a shop-stopping risk on a path three shops trade through. At the **top
level no parent grant reaches them at all** — the root carries no `.read`/
`.write`, which the merge script asserts before it will write, because without
that the move would achieve nothing.

The live rule is **owner-only read and write**. The Admin SDK bypasses rules, so
the owner-only `.write` is a belt: the callable is still the only writer.

The old `/pos/card_batches` and `/pos/card_batch_drafts` rules were deliberately
**left in place**, carrying `".write": "false"`. Nothing under `/pos` changed.
Anything still running an old bundle is refused rather than quietly creating a
shadow record under the abandoned path.

#### CLOSED 2026-08-29 — /pos's blanket read was pushed down to its children

Those two entries used to inherit `/pos`'s `.read` — *any signed-in,
non-anonymous staff member* — and no rule under `/pos` could stop it. **RTDB read
and write grants cascade downward and cannot be revoked by a deeper rule**, so
adding `".read": "false"` beside the `".write": "false"` did nothing at all
(verified against the real engine before it was ever applied; the `.write`
denial works only because `/pos` has no `.write` of its own to override).

The fix was to remove the grant rather than try to revoke it: **each child that
needs it now carries the predicate verbatim, `$other` included, and `/pos`'s own
`.read` is gone.** `$other` is what made it safe — one entry covers every
present and future *unnamed* child, so nothing depended on remembering a reader.
The card nodes are explicitly named, so `$other` does not reach them, and they
are dark.

Applied in three stages by `scripts/narrow-pos-read.mjs`, each with the same
fetch → backup → merge → diff → write → re-fetch → verify → restore-on-surprise
method, and each verified before the next:

| stage | what | effect at the time |
|---|---|---|
| 1 | add the six child `.read` grants | **none** — `/pos` still granted; provably inert |
| 2 | delete `/pos`'s `.read` | the behaviour change, one line, revertible |
| 3 | drop the `card_batch_overrides` deep write grant | staff can no longer create an override |

Stage 2 **refuses to run** unless every child that needs a grant already has
one, `$other` included.

**`$other` was doing more work than the six named grants.** Enumerating every
`"pos/<child>"` literal across both repos turns up 14 first-level nodes, and
four of them — `cashups`, `config`, `creditLedger`, `pinAttempts` — have **no
rule of their own at all**. They read entirely through `$other`. Without a
`.read` on it, this change would have taken out the cash-up, the POS config, the
credit ledger behind store credit and on-account, and the PIN throttle, all at
once and only on the shop floor. They are now asserted by name in the probe
rather than trusted to a wildcard nobody checked.

The only referenced node that went dark is `pos/card_batches`, and its remaining
references are two rules-test canaries that *expect* the denial, one comment and
one regex — the real reader moved to top-level `/card_batches` in
marathon-pos-app #272.

#### The third path, also closed

`/pos/card_batch_overrides` had no `.write` of its own; its
`$storeId/$dayYmd/$tillId` rule granted create to any signed-in staff member,
gated only by naming an **active manager** as authoriser. Measured before the
change: a cashier could not self-authorise, but **could** create one naming any
real active manager, **with no approval from that manager**. The gate that
consumed these was deleted in marathon-pos-app #269, so nothing acted on them —
but the path took data.

The deep rule is now removed and the node left named with `".write": "false"`.
Named matters: deleting it outright would drop it back under `/pos/$other`,
which grants write. And the fix could not have been a `".write": "false"`
layered *above* the deep rule — write grants cascade downward too, so a
shallower `false` cannot revoke a deeper grant.

#### And a rule that had never worked now does

`/pos/noReceiptReturns` carried a manager-or-owner `.read` that had never once
applied, masked by the same blanket grant. It applies now. **Nothing broke**,
and that is checked rather than asserted
(`scripts/verify-no-receipt-return-access.mjs`, 6/6 against the live rules):

- the **write** was always manager-or-owner only — a cashier never could, and
  still cannot. Who can *make* a no-receipt return did not move.
- the **read** now matches the write, which is what its author intended.
- the marker still commits inside the multi-path update it rides in.
- and nothing anywhere in either app *reads* that node — it is a write-only
  marker (grepped both repos, including the Cloud Functions).

### How it was measured before it was done

`scripts/probe-pos-read-narrowing.mjs` measured the risk rather than estimating
it, and still runs — now against the live state rather than a candidate. **It
applies nothing.**

It is what turned "re-grant child by child across a block three shops trade
through" into a change with a known blast radius: 14 first-level `/pos` nodes,
enumerated by grepping both repos rather than read off the rules document (which
only lists what somebody thought to name), and every one of them checked. Four
had no rule of their own and read purely through `$other`; one node went dark
and nothing real reads it.

The staged shape is what made it safe to apply at all: stage 1 was provably
inert — both suites came back byte-identical to baseline — so the only step that
could break anything was a single line, with the stage before it already
verified and a backup one PUT away.

**The residual risk that remains**: a child grant does not authorise a read *at*
`/pos` itself, or a listener attached there. Nothing in either repo does that —
both `src/` trees were grepped and the probe asserts the denial — but a caller
outside these two repos would break. There is no such caller today.

### `/card_batches/{storeId}/{tid}/{batchKey}`  ·  TOP-LEVEL, owner-only

Append-only: the `cardBatchCapture` callable (Admin SDK) is the only writer,
and its submit transaction refuses to touch an existing key.

**It moved out from under `/pos` on 2026-08-28, and that is the whole point.**
Under `/pos` it inherited that block's `.read` — *any signed-in, non-anonymous
staff member*. These records are investigation material about named staff:
masked PANs, auth codes, RRNs and a per-till variance. Withholding them from
inside `/pos` would have meant rewriting that block's read grant child by child,
which is a shop-stopping risk on a path three shops trade through. At the **top
level no parent grant reaches them at all** — the root carries no `.read`/
`.write`, which the merge script asserts before it will write, because without
that the move would achieve nothing.

The live rule is **owner-only read and write**. The Admin SDK bypasses rules, so
the owner-only `.write` is a belt: the callable is still the only writer.

The old `/pos/card_batches` and `/pos/card_batch_drafts` rules were deliberately
**left in place**, carrying `".write": "false"`. Nothing under `/pos` changed.
Anything still running an old bundle is refused rather than quietly creating a
shadow record under the abandoned path.

#### CLOSED 2026-08-29 — /pos's blanket read was pushed down to its children

Those two entries used to inherit `/pos`'s `.read` — *any signed-in,
non-anonymous staff member* — and no rule under `/pos` could stop it. **RTDB read
and write grants cascade downward and cannot be revoked by a deeper rule**, so
adding `".read": "false"` beside the `".write": "false"` did nothing at all
(verified against the real engine before it was ever applied; the `.write`
denial works only because `/pos` has no `.write` of its own to override).

The fix was to remove the grant rather than try to revoke it: **each child that
needs it now carries the predicate verbatim, `$other` included, and `/pos`'s own
`.read` is gone.** `$other` is what made it safe — one entry covers every
present and future *unnamed* child, so nothing depended on remembering a reader.
The card nodes are explicitly named, so `$other` does not reach them, and they
are dark.

Applied in three stages by `scripts/narrow-pos-read.mjs`, each with the same
fetch → backup → merge → diff → write → re-fetch → verify → restore-on-surprise
method, and each verified before the next:

| stage | what | effect at the time |
|---|---|---|
| 1 | add the six child `.read` grants | **none** — `/pos` still granted; provably inert |
| 2 | delete `/pos`'s `.read` | the behaviour change, one line, revertible |
| 3 | drop the `card_batch_overrides` deep write grant | staff can no longer create an override |

Stage 2 **refuses to run** unless every child that needs a grant already has
one, `$other` included.

**`$other` was doing more work than the six named grants.** Enumerating every
`"pos/<child>"` literal across both repos turns up 14 first-level nodes, and
four of them — `cashups`, `config`, `creditLedger`, `pinAttempts` — have **no
rule of their own at all**. They read entirely through `$other`. Without a
`.read` on it, this change would have taken out the cash-up, the POS config, the
credit ledger behind store credit and on-account, and the PIN throttle, all at
once and only on the shop floor. They are now asserted by name in the probe
rather than trusted to a wildcard nobody checked.

The only referenced node that went dark is `pos/card_batches`, and its remaining
references are two rules-test canaries that *expect* the denial, one comment and
one regex — the real reader moved to top-level `/card_batches` in
marathon-pos-app #272.

#### The third path, also closed

`/pos/card_batch_overrides` had no `.write` of its own; its
`$storeId/$dayYmd/$tillId` rule granted create to any signed-in staff member,
gated only by naming an **active manager** as authoriser. Measured before the
change: a cashier could not self-authorise, but **could** create one naming any
real active manager, **with no approval from that manager**. The gate that
consumed these was deleted in marathon-pos-app #269, so nothing acted on them —
but the path took data.

The deep rule is now removed and the node left named with `".write": "false"`.
Named matters: deleting it outright would drop it back under `/pos/$other`,
which grants write. And the fix could not have been a `".write": "false"`
layered *above* the deep rule — write grants cascade downward too, so a
shallower `false` cannot revoke a deeper grant.

#### And a rule that had never worked now does

`/pos/noReceiptReturns` carried a manager-or-owner `.read` that had never once
applied, masked by the same blanket grant. It applies now. **Nothing broke**,
and that is checked rather than asserted
(`scripts/verify-no-receipt-return-access.mjs`, 6/6 against the live rules):

- the **write** was always manager-or-owner only — a cashier never could, and
  still cannot. Who can *make* a no-receipt return did not move.
- the **read** now matches the write, which is what its author intended.
- the marker still commits inside the multi-path update it rides in.
- and nothing anywhere in either app *reads* that node — it is a write-only
  marker (grepped both repos, including the Cloud Functions).

### How it was measured before it was done

`scripts/probe-pos-read-narrowing.mjs` measured the risk instead of estimating
it, and still runs — now against the live state rather than a candidate. **It
applies nothing.**

It is smaller than it sounds. `/pos` has 12 children; three already carry their
own `.read`. Six need one added — `sales`, `paymentEvents`, `storeCredits`,
`storeCreditQueue`, `audit`, and **`$other`**. That last one is what removes the
fear: a wildcard can carry a `.read`, so every present and future *unnamed*
child keeps its access from one entry rather than from somebody remembering it.
The three card nodes are explicitly named, so `$other` does not reach them and
they go dark. Verified: 14/14, including a read of an invented future `/pos`
child.

It can also be done in two steps, the first with no effect at all: add the six
`.read` entries (nothing changes, `/pos` still grants), confirm, then delete
`/pos`'s `.read` as a single revertible line.

**One caveat the child-path checks cannot see**: a child `.read` does not
authorise a read *at* `/pos` itself, or a listener attached there. Neither repo
does that today — both `src/` trees were grepped, and the probe asserts the
denial explicitly — but a caller outside these two repos, or a future
whole-block subscription, would break. That is the residual risk in this option,
and it is why the probe stays a probe.

**It has exactly one behavioural consequence beyond closing the residual, and it
is not a break.** `/pos/noReceiptReturns` carries its own `.read` restricting it
to the owner or an **active manager** — and that rule has never done anything.
`/pos`'s broader grant lets every staff member read straight past it, for exactly
the same reason `".read": "false"` on the card nodes would do nothing. Removing
the parent grant makes the restriction its author intended finally apply.

Whether that is wanted is an owner decision, not a technical one — but it should
be a decision rather than a surprise on the day. It is the reason this is still
written down as an option rather than done.

- `batchKey` is the batch number (`"494"`); a **duplicate batch number for the
  same TID is rejected** (same slip shot twice, or a re-print). **Scoped to the
  terminal, and that is not academic:** 67325636 joined the estate on batch 57
  while 67365901 — at the same store, `pe` — was live on 59–77 and had filed its
  own 57 weeks earlier. A refusal scoped to the STORE would have refused the new
  machine's first slips as "already captured", and would look perfectly correct
  in any test that used one terminal. The scoping is structural (a batch number
  is a key under a terminal) and the probe that reads it is pinned by
  `functions/test/card-batch-numbers.test.cjs`, which asserts the exact paths it
  touches.
- **No terminal starts at 1.** Two of the six arrived second-hand, mid-life, on
  batches 57 and 480; a third is past 509. Nothing anywhere compares a batch
  number to a previous one, expects a sequence or bounds it by size — only its
  SHAPE is checked (1–8 digits). TSN contiguity is a different question and is
  still checked, because those run inside one batch and a gap there is a missing
  line.
- A **correction** is a deliberate re-capture: it lands beside the original at
  `494-r2` (`-r3`, …) carrying `supersedes: "494"`. Both records are kept;
  readers take the highest revision.
- `slip.*` is what the printout said (all integer cents, epoch-ms times, the
  original printed strings kept beside them).
- `lines/{tsn}` is the detail roll — validated for **TSN contiguity** and for
  **line count == the printed Transactions figure** before anything is written.
  A summary-only capture is permitted as a fallback but is flagged
  (`linesCaptured: false`, `lines: null`) so downstream can never imply a
  line-level match ran.
- `expected.*` is computed server-side from `/pos/paymentEvents` (card-method
  legs only, signed, over `[openedAt, closedAt)`) — see
  `functions/lib/card-expected.cjs`. `varianceCents = slip.totalCents −
  expected.cardCents`.
- `cashiers` is derived, read-only: everyone who transacted on that till inside
  the window, with first/last activity times. It comes from the payment-event
  ledger, not from a picker.

### `/card_batch_drafts/{uid}/{draftId}`  ·  TOP-LEVEL, owner-only

The two-phase handshake: `extract` reads the slip (OCR on the photo path,
direct text extraction on the PDF path), validates, and parks the
parsed slip here (2h TTL, server-written, keyed under the submitting uid so
ownership is structural and the per-user expired-draft sweep stays bounded);
`submit` promotes the draft verbatim into `/card_batches`. The review step
between the two shows what the OCR read — it offers **no way to edit a
figure**.

## Concrete's Standard Bank machines (31 Oct 2026)

Concrete (two tills) runs two **Standard Bank PAX A8900** machines — the first
non-FNB terminals in the estate. Registered by
`scripts/cardrecon/apply-terminal-registry-concrete-20261031.mjs`:

| Till | TID | MID | Serial |
|---|---|---|---|
| Concrete Till 1 | `00000F2Y` | `0005377331` | 3210628181 |
| Concrete Till 2 | `00000F1Y` | `0005377331` | 3210628183 |

* **`bank: "standard-bank"`** on the registry row. Absent is FNB, so no FNB
  row, slip or report reads any differently.
* **TIDs are matched forgivingly for Standard Bank rows only** (O/0, I/1,
  leading zeros — `resolveRegisteredTid`), exact for FNB. The Till 2 photo
  read "0000OF1Y"; it is registered with five zeros like its twin.
* **Which machine is on which till** is as labelled, and the label may be
  backwards. `node scripts/cardrecon/check-terminal-assignment.mjs` lays out
  the evidence (the TID each slip photo printed; each slip total against both
  tills' POS card legs) and gives a verdict. A swap is entered as a **Move**
  in Card machines → settings, from when it took effect.
* **Superseded 7 Nov 2026 — see the next section.** Until then no Standard
  Bank report reader existed and capture was `typed` (the typed total was the
  record, the photo only a check). Now the photographed end-of-day report is
  read and IS the record; the stored `capture: "typed"` on these rows is
  ignored (the bank decides). An emailed Standard Bank PDF is still recognised
  and refused as *"Standard Bank report — reader not built yet"* with evidence
  kept — SimplyBLU does not email these reports, so none is expected.

## Standard Bank tills are photographed — the read report is the record (from 7 Nov 2026)

> **Concrete is photographed too — from the evening of 7 Nov 2026.** Junid:
> "If SimplyBlu only offers a portal (no email) … make the in-app photo/typed
> path the primary route for Concrete until an automated export exists." It
> does: no Standard Bank/SimplyBLU batch report has ever reached marathon6631@,
> SimplyBLU has no scheduled email of reports, and the portal's list holds only
> payments started in the SimplyBLU app — on 7 Nov it showed **no transaction**
> for Concrete while the POS took R19,890.00 by card on Concrete Till 1.
> `scripts/cardrecon/apply-concrete-photo-primary-20261107.mjs` took
> `record: "portal"` off both rows; the portal pull is a cross-check for them
> now, as for Marathon and Trophy. The note below is history.
>
> **A TID line printed too faintly to read (7 Nov 2026, reader v2).** PE Till
> 2's #564 (R71,015.00) was refused six times: the PAX left the MID/TID lines
> almost blank. For a photo-primary Standard Bank till ONLY, and only when no
> TID was read at all, the till is proven by its own chain
> (`sequenceTidProof`, `lib/card-sb-photo.cjs`): a REAL report on that till
> printed #N−1 and closed within 5 minutes of this one opening. The record
> says so. Anything less refuses by name; a different TID is still the wrong
> slip; FNB is never asked. Unread photos of the week were read again by
> `scripts/cardrecon/reread-sb-unread-20261107.mjs`.
>
> *(History, morning of 7 Nov:)* **Concrete stays on the SimplyBLU portal** (Junid, 7 Nov 2026: "Concrete is
> fine with SimplyBLU — only Marathon and Trophy"). A Standard Bank row with
> `record: "portal"` (`isPortalRecordTerminal`) keeps the 3 Nov behaviour
> exactly: the portal's day is the record, Amanda's slip (photo + typed total)
> is held/kept beside it, and its stored `capture: "typed"` applies. Concrete
> Till 1/2 carry it (`scripts/cardrecon/apply-concrete-portal-record-20261107.mjs`).
> Everything below applies to Marathon PE Till 2 and Trophy Till 2.

Junid, 7 Nov 2026: SimplyBLU does not email the Standard Bank machines' batch
reports, and the portal's transaction list was not the till's money — merchant
4977890 (Marathon PE Till 2, Trophy Till 2) showed **no rows at all** from 3
Nov, so PE Till 2 was recorded R0.00 against R33,440 of card sales on 3 Nov,
and Concrete fell short of the till on 3 and 6 Nov. So for **every till whose
terminal's registry row says `bank: "standard-bank"`** (`isPhotoPrimary`,
`lib/card-terminals.cjs` — the bank decides, never a list of tills; a stored
`capture` is ignored):

* **Staff (Card Slip screen):** "Photograph the end-of-day report" — one photo,
  or up to six for a long roll — and an **optional** card total. "Sent — thank
  you" only with the server's receipt; otherwise "Not sent — try again". No
  figure or verdict is ever shown back.
* **The read:** the photos are stored at once and read in the background
  (`cardBatchReadJob`/`cardBatchReadRetry`) with the Standard Bank prompt, built
  from Yasmin's real photos of 0000HP1X #556–#561 (the PAX prints the same
  "Batch Report (#N)" blocks as an FNB speedpoint). The TID must be the till's
  (O/0 and padding forgiven, another machine refused by name), the arithmetic
  must add up (purchases + cash − refunds = TOTAL), and the record is
  `capturedVia: "photo"` with `photoReport { bank, readerVersion, filing }`.
* **A typed total** is a cross-check: `typedCheck { typedCents, readCents,
  differs }` on the record and a warning when it differs — Junid's eyes only.
* **The read fails:** with a typed total, that total is recorded (staff-typed)
  with `photoRead.status: "unread"` and a `PHOTO NOT READ` warning; with none,
  the day is Unread with `photoReceived: true` — "photo received — total
  unreadable", never "awaiting a slip".
* **Filing (`lib/card-sb-photo.cjs planSbFiling`) keeps the printed number.**
  The portal numbered 3–6 Nov on from the last real batch, but PE Till 2 did
  not settle on 4 Nov: its real #561 = 3 Nov, #562 = 3→5 Nov, #563 = 5→6 Nov,
  against the portal's 561/562/563 = 3/4/5 Nov. A report takes over the
  synthetic record (portal day, staff-typed total) holding **its own printed
  number** when that day lies in its window (or the record is already
  displaced), as a revision of that chain. Every **other** synthetic record of a
  day the report covers (closed after the day the batch opened, up to the day
  it closed) gets `displacedBy` — kept unchanged, skipped by every reader. A
  printed number held by a synthetic record of a day **outside** the window is
  never touched: the report is filed under the next free number with
  `printedBatchNo`. A second photo of the same report is a duplicate.
* **The typed fallback never doubles a day**: when the day already has a
  record, the typed total is not recorded again.
* **The portal becomes a cross-check** (`planPortalWrite` → `check`): a pull
  never creates a record and never replaces one; it writes `portalCheck
  { totalCents, txnCount, differsCents }` onto the record in force, and a day
  with no record is "awaiting-photo" in `portal/days`. Portal records already
  written (3–6 Nov) stay, and are revised by a later pull of their own day
  until a photo takes the day over.
* **FNB is untouched:** FNB tills keep the emailed path and the FNB prompt; the
  real FNB corpus gives identical results.

## Where a till's day comes from is per terminal (`source`, Junid, 8 Nov 2026)

`source` on the `/config/cardTerminals` row decides, never the bank
(`lib/card-terminals.cjs reportSource`; the POS and the store-app client mirror
it):

| `source` | Tills | Record | Asked of staff |
|---|---|---|---|
| `portal` | Concrete Till 1, Till 2 | The SimplyBLU pull (18:00 / 18:20 SAST) | Nothing. The slip screen says so and offers an optional backup. |
| `photo` | Marathon PE Till 2, Trophy Till 2 | The photographed end-of-day report; the portal is only `portalCheck` | The report photo |
| `email` (or absent on an FNB row) | FNB tills | The emailed report, unchanged | As before |

A till's merchant being linked in SimplyBLU changes one field: `source` becomes
`portal` on its row. A row with no `source` keeps its older meaning (FNB is
email; Standard Bank is photo unless `record: "portal"`). `source` never moves
an FNB row. Set by `scripts/cardrecon/apply-terminal-source-20261108.mjs`, which
supersedes `apply-concrete-photo-primary-20261107.mjs` for Concrete.

**A portal till shows "awaiting portal data" until the 18:20 pull, then the
figure.** It also leaves the manager's capture screen: nothing is waited for there. If SimplyBLU lists nothing for a day the POS took card money, the
record is R0.00, SHORT, and says in its warnings how much the POS took and that
SimplyBLU lists none of it. **The portal's list can be incomplete**: it held no
Concrete rows on 7 Nov against POS card sales, and 3 Nov fell R3,850 short. A
short on a portal till may be SimplyBLU's list and not missing money, so check
the printed report.

## SimplyBLU stopped, and the per-till 18:00 report (5 Dec 2026, S26-SIMPLYBLU)

**Why it stopped.** (1) From 9 Nov the portal's redesign moved the store
switcher into the sidebar ("CONCRETE / 2 stores"), so the reader could not
switch stores and read CONCRETE only: THE MARATHON (PE Till 2, Trophy Till 2)
was never read again. Fixed: `switcher()` accepts the sidebar card,
`switcherName()` reads the name, the menu is read from menuitem/option roles,
and stores listed by name only are selected by name. (2) On 4 Dec 18:01 the
saved password was refused (the login page was unchanged), so the pulls
stopped and Junid was emailed once. Fix: Junid saves the new password.
(3) THE MARATHON merchant (0004977890) has never listed these machines'
payments in the portal (0 rows on every read from 3 to 8 Nov). That is
SimplyBLU's side; their photographed slip is the record and works.

**The password lives in the login Keychain only.** `save-login.sh` no longer
falls back to a file. A Background-session launchd job cannot open the
Keychain (`security` exits 36), so when the pull needs the password it hands
the whole run to its desktop twin `com.marathon.sbportalrecon.desktop` (Aqua
session, `launchctl kickstart`, `SB_PORTAL_DESKTOP=1`). The mini logs in
automatically after a restart. If the twin cannot be started, the run fails
with an error (and the 18:20 failure email). Login is not blocked for this.

**Per-till report** (`scripts/cardrecon/till-daily-report.mjs`,
`lib/card-till-daily.cjs`, launchd `com.marathon.tillreport`):
- 18:00: one email covering every active till. It says whether the till
  reported today (a record whose batch closed today), the count and total its
  report printed, the POS card takings and the last report time.
- 18:45 and 21:00: one email naming each till that took card money and has not
  reported. Each till is named once a day.
- Read-only, bounded reads. Sent through `~/brain/bin/mail.mjs note`.

## The SimplyBLU portal was the record for Standard Bank tills (3–6 Nov 2026; a cross-check from 7 Nov)

Junid, 2 Nov 2026: from **3 Nov 2026** the Standard Bank tills take every card
payment through the SimplyBLU app on the machine, so the **SimplyBLU portal**
(www.simplyblu.co.za) is their record. FNB tills are untouched.

| Till | MID | TID (registry) | TID as the portal prints it |
|---|---|---|---|
| Marathon PE Till 2 | 0004977890 (THE MARATHON) | `0000HP1X` | `0000HP1X` |
| Trophy Till 2 | 0004977890 (THE MARATHON) | `0000Z4M6` | `0000Z4M6` |
| Concrete Till 1 | 0005377331 (CONCRETE) | `00000F2Y` | `0000OF2Y` |
| Concrete Till 2 | 0005377331 (CONCRETE) | `00000F1Y` | `0000OF1Y` |

Concrete is as labelled (2 Nov 2026: 47 of the 49 POS card legs at Concrete
30 Oct–2 Nov match `0000OF2Y` transactions, all rung on Till 1).

**From when is per terminal** (Junid, 2 Nov 2026): `portalFrom: "YYYY-MM-DD"`
on the registry row (`lib/card-portal.cjs portalFromOf`). Concrete Till 1 and
Till 2 are `2026-10-30` (they traded through the SimplyBLU app from their first
day). Marathon PE Till 2 and Trophy Till 2 are `2026-11-03`: before that,
0004977890's portal held only app-initiated payments (29 ever, Sep 2025 to 25
Mar 2026). A Standard Bank row without `portalFrom` defaults to 2026-11-03, and
nothing is ever taken from the portal before the 2026-10-30 floor.
(`scripts/cardrecon/apply-portal-from-20261102.mjs`.)

* **What is read.** The portal's Analytics → *Monthly Card POS - Terminal Batch
  Report* is an embedded Metabase dashboard (47). The portal hands the page a
  signed embed link (~1 h, locked to the selected store); Metabase's embed API
  answers it as JSON: the Terminal ID list, and per day the *Card POS
  Transactions* rows (time to the minute, TID, type, status, amount, trace id,
  auth code — no card number). Successful purchases and refunds only.
* **Who reads it.** `tools/sb-portal-recon/run.mjs` on the Mac mini (launchd
  `com.marathon.sbportalrecon`, 18:00 and 18:20 SAST — 18:20 only if 18:00 did
  not finish; log `~/marathon-store-app/logs/sb-portal-recon.log`). A persistent
  browser profile (`~/.marathon/sb-portal/profile`) keeps the sign-in; it walks
  every store in the header switcher (a newly linked merchant appears by
  itself). Signed out: it signs in with the password saved in the Keychain
  (service `marathon-simplyblu`) if there is one; a PIN prompt or no saved
  password **stops** the run and emails Junid once ("SimplyBLU needs a fresh
  login on the Mac mini") — fix: `node tools/sb-portal-recon/run.mjs --login`
  on the mini. Raw answers: `logs/sb-portal-recon/` (gitignored).
* **What is recorded** — `cardBatchCapture` action `portalDay`
  (`functions/cardRecon/cardPortal.js`, `lib/card-portal.cjs`), as the mailbox
  poller's identity: one ordinary `/card_batches` record per terminal per
  **SAST calendar day**, window 00:00 → 23:59:59.999 (`windowSource:
  "portal-day"`), `capturedVia: "simplyblu-portal"`, the portal's transactions
  as lines (refunds negative). The terminal's next filing number; a re-pull
  with the same figures writes nothing; changed figures (a late transaction) are
  a revision `-rN`. A record already on file for that day (a staff slip, Junid's
  entry) is replaced as a revision of its batch and kept.
* **A day is recorded only once the machine is in the portal at all** (its TID
  in the report's Terminal ID list). Then a day with **no transactions** is
  recorded R0.00, so POS card legs that day are **SHORT**, never clean. Until
  then there is no record, and the POS shows the till's money as **AWAITING
  PORTAL DATA** (red after 2 days: *NO PORTAL DATA FOR 2+ DAYS*). A portal
  layout the parser cannot read records nothing — never zero.
* **Staff slips are evidence only** for these tills from 3 Nov: a slip (or a
  manager's photo) before the day's portal record is HELD at
  `card_batch_overrides/portal/held/{store}/{tid}/{day}` and moved onto the
  record as a supporting slip when it is written; one after it is attached as
  usual. Junid's manual entry is refused for a day the portal already recorded
  (a correction of that record is still his to make).
* **A TID the portal shows that no registry row takes** is kept at
  `card_batch_overrides/portal/unassigned/{canonical TID}` with its money per
  day — never dropped, never guessed. The POS Card Recon shows it with
  **Assign to a till**, which opens the store app's Card machines → settings on
  the Add form prefilled (TID, Standard Bank, merchant) via `#card-assign=<TID>`.
* **Guards (review, #837):** a status or type the parser does not recognise
  refuses that store's day (never a silent R0.00); a zero day for TODAY is
  written only if the merchant shows any activity today (else awaiting — the
  portal may be behind); Junid's correction of a portal day stands against
  later pulls; one store that cannot be read never stops the others; only the
  columns the record reads leave the mini; the run is bounded (15 min) and a
  failed 18:20 catch-up emails Junid once.
* **The two THE MARATHON rows carry `bank: "standard-bank"`** from 2 Nov 2026
  (`scripts/cardrecon/apply-terminal-bank-sb-20261102.mjs`): they were
  registered before `bank` existed, and absent is FNB.
* **The portal ends every session within about an hour** (by Dec 2026, within ~20 minutes) (seen 2 Nov 2026: the
  tool's profile AND Junid's own Chrome were signed out ~1 h after sign-in), so
  each pull signs in again with the **saved email + password** — the portal's
  login has no PIN step (its OTP is only in "Link Store"). Saved once by Junid:
  `ssh -t marathonclub@100.64.186.78 'bash ~/marathon-store-app/tools/sb-portal-recon/save-login.sh'`
  (login Keychain `marathon-simplyblu` when unlocked, else
  `~/.marathon/sb-portal/credentials`, chmod 600, outside the repo). Without it,
  a pull stops and emails Junid once; a refused password or a PIN demanded is
  never retried by later runs until the login is saved again or `--login` is
  run.
* **The Terminal ID list is not date-bound**: it lists every TID the store has
  ever had (2 Nov 2026: `0000HP1X`/`0000Z4M6` listed with their last
  transaction in March), so a till with no payment all month is still "in the
  portal" and its zero day is recorded (short against POS legs).
* **One record per terminal per day; WHERE the money was rung** is the POS
  report's job as for every capture (`placeSegments` places each transaction by
  the machine's placement at its own time) — the capture-time expected figure
  uses the till the machine stood on for the day and says so if it moved.
* **Backfill** (e.g. a TID assigned more than two days after it first
  appeared): `node tools/sb-portal-recon/run.mjs --days 2026-11-03,2026-11-04`
  on the mini.
* Run status: `card_batch_overrides/portal/status` and `…/portal/days/{day}`.

## Received, then read — the background reader (7 Oct 2026)

**The manager submits, sees "Received", and leaves.** Junid, 7 Oct 2026, after
Marathon Till 2 lost sixteen batches to reader outages
(`docs/CARD-RECON-TILL2-2026-10-07.md`): the old photo path read the slip while
the manager waited, and a failed read threw the photo away.

```
phone ──receive──▶ cardBatchCapture { action: "receive", pickedTid, photos }
                    · same setup gates as the photo extract (one registry row)
                    · photos STORED FIRST at cardRecon/jobs/{jobId}/photo-N.jpg
                    · job at /card_batch_jobs/{jobId}, queue entry at
                      /card_batch_jobs_due/{13-digit due ms}_{jobId}
                    · answers { ok: true, received: true } — nothing else
cardBatchReadJob   (RTDB onValueCreated) — the read, on arrival
cardBatchReadRetry (every 5 min)         — what is due: retries, dead runs
   └─ handleExtract → handleSubmit, as the submitter, with the stored photos
```

- **Nothing about reading or filing is new**: the job runs the phone's own
  `handleExtract` and `handleSubmit`. `lib/card-read-jobs.cjs` only decides
  what an outcome means.
- **Retries**: a reader outage (402, 429, 503, a timeout) is retried at
  2/5/10/20/40/60/120/240 min (~8 h). A read that comes back REFUSED (low
  confidence, wrong TID, sums that do not add) is tried 3 times. "Already
  captured" is a duplicate, done quietly.
- **A lease** (10 min) stops two runs of one job; a run that dies is taken
  over by the sweep when its lease lapses. The queue is keyed by due time, so
  the sweep is an `orderByKey().endAt(now)` read — no `.indexOn`, no rules.
- **When it gives up**: that till/day becomes **Unread – needs manual entry**
  at `/card_batch_overrides/unread/{filed store}/{tid}/{day}` (owner-only by
  the live rules, which already existed — no paste), with the reason, the
  kept photos and the jobs. One email notice is queued at
  `/card_batch_overrides/notices/{store~tid~day}`.
- **The live rule the markers rely on** (read from `.settings/rules.json`,
  7 Oct 2026 — the repo's `database.rules.json` is stale and was not touched):
  `"card_batch_overrides": { ".read": "auth != null && auth.token.email === 'gunidmoh@gmail.com'", ".write": "auth != null && auth.token.email === 'gunidmoh@gmail.com'" }`.
  `/card_batch_jobs`, `/card_batch_jobs_due` and `/card_batch_jobs_count` are
  not named in the rules at all, so no client can read or write them.
- **On the Mac mini** after a poller change: `git pull` in
  `~/marathon-store-app`, then `npm install --omit=dev` in `scripts/cardrecon`
  (nodemailer). The notice round runs every tick, before the mailbox.
- **The email** goes from the shop mailbox (marathon6631@) to
  **junidmoh@gmail.com**: the mailbox poller collects notices through the
  callable (`notices` / `noticeSent`, email-channel identity only), sends over
  Gmail SMTP with the same app password, and reports back. A notice is leased
  while out; a failed send is offered again next tick. `scripts/cardrecon/noticeCore.mjs`.
- **A later read that records the batch** resolves that day's Unread marker.
- Junid's typed total beside a photo stays on the synchronous `extract` path
  (he checks it while holding the phone). The typed-only machine route is
  **Junid's alone again** ("Staff never type numbers", 7 Oct 2026; supersedes #658).

## Manual entry — Junid, any till, any day (7 Oct 2026)

`cardBatchManualEntry` (callable; Junid's verified Google login only) writes an
**ordinary `/card_batches` record** — same `buildBatchRecord`, same duplicate
guard, same append-only transaction — marked `capturedVia: "manual"`,
`slip.format: "manual"`, `declaredTotal` (who/when) and
`manual { reason, note, dayYmd, original, unreadPath, typed }`. The POS report
reads it like any capture, so **a zero variance is clean** whatever the source.

- **No slip / unread**: a new batch number (the POS suggests the next in
  sequence). The close is the typed time, else 18:00 SAST that day (or now);
  the open is the typed time ("manual-times", his window) else the previous
  settlement ("manual", an estimate).
- **Wrong**: a correction `{batchNo}-rN` of the batch he opened — refused
  unless it is the latest revision. The original record is never touched;
  its figures are copied into `manual.original`.
- **Audit**: every entry also lands in `/card_batch_overrides/manual_audit`
  with `before` and `after`.
- Before a terminal's first placement the record stamps the till the machine
  stood on then (0000HP1X was PE Till 1 until 18 Sep), because that stamp is
  what the report reads there.
- `action: "reread"` sends an Unread day's kept photo back to the reader (for
  a credit or overload outage that has passed).

## Two ways in: the PDF and the photos

An FNB terminal can email its batch report as a **PDF**, and that is the fast
path. **Photographing the printed slip remains available for every till, and no
till is hardcoded as the one that needs it.** A machine that does not email, one
whose email failed tonight, one nobody has tested yet — the card is tapped and
the slip is photographed. Which machines email is answered by what turns up in
`/card_batch_intake`, never by a name in the source: PE Till 1 (`0000HP1X`) was
the estate's one manual-only terminal until 18 Sep 2026, when it was replaced
with a PAX A920Pro — the same hardware as the terminals that email themselves —
and renamed Marathon Till 2. Whether the new machine actually emails is a
question for the mailbox. Nothing in either app asks it in advance, and
`functions/test/card-terminal-identity.test.cjs` pins that no TID appears in a
capability decision anywhere in the feature.
A submission is **one or the other, never both** — the callable refuses a
request carrying a PDF and photos together, and the screen enforces the same
rule by disabling whichever input the other has claimed.

`chooseCaptureSource()` in `lib/card-recon.cjs` makes that decision once. Its
answer routes the extract **and** stamps `capturedVia` on the batch record, so
the field the owner reads to tell a PDF batch from a photographed one cannot
drift from the path that actually ran.

### Two PDF formats, not one

A terminal produces its batch figures in two different documents, and both are
now read:

| | terminal's printed slip | bank's emailed banking report |
|---|---|---|
| identity | `TERMINAL ID 0000HP1X`, `Batch Report (#494)` | `Banking Report for Batch 59 of Terminal 67365901`, plus `Merchant:` / `Terminal:` / `Batch:` rows |
| count | `Transactions  2` | `APPROVED TRANSACTIONS` then `Items: 40` |
| amounts | `R50,355.00` | `ZAR 900.00` |
| window | `Opened` / `Closed` printed | **none printed** |
| TSNs | run unbroken | **have gaps, by design** |
| totals | Payment Type Summary | `TOTALS SUMMARY` + `CARD TOTALS`, no PTS |
| rows | date, time, UTI, RRN, auth, TSN, PAN, amount | …TSN, **Batch**, PAN, amount, type |

`detectReportFormat()` decides which before either is read, so a file that is
neither is refused by name rather than by a pile of missing fields.

#### The two checks that had to change

**TSN contiguity is meaningless on a banking report.** The printed roll lists
every attempt, so a gap there means a line was missed — the exact thing this
feature exists to catch. The emailed report lists *approved* transactions only,
so declines and voids leave gaps by design; the real example runs 2, 3, 4, 6, 7,
8 and skips 21–24, 30–31, 33–34 and 43. Applying contiguity would refuse every
emailed report ever sent, so it is skipped for that format and the gaps are
recorded as a warning instead. **Duplicate TSNs are still refused in both** — a
repeat is a mis-parse whatever the format, and means something quite different
from a gap.

**There is no printed window on a banking report.** It carries a print
timestamp and the transaction times, nothing else. The window is therefore
derived — first transaction to last, plus one millisecond so the half-open
`[start, end)` interval contains the last transaction — and `slip.windowSource`
records `"transactions"` rather than `"printed"` so nobody later mistakes a
derived window for a declared one. Nothing is invented: with no transactions
there is no window and the report is refused.

#### The window edge

A printed window has natural slack (the terminal opens the batch before the
first sale and closes it after the last). A derived one has none, so a till leg
written a few seconds either side of the terminal's clock falls outside a window
it plainly belongs to. **The window is not widened to compensate — a fabricated
window is a fabricated variance.** Instead `computeExpectedCard` takes an
`edgeMs`, widens only its *fetch*, and reports card legs for that till sitting
just outside as `expected.nearEdgeLegs` / `nearEdgeCents` plus a warning. They
are never counted in `cardCents`; the reconciled figure is identical whether or
not edge reporting is on, which is pinned by test.

#### A transaction is a BLOCK, not a row

This is what the real file actually looks like — one transaction over eight or
nine lines:

```
29-08-2026 09:07:23          ← the block opens on a bare timestamp
UTI:70db11a9-13f2-4980-8fcd-
97cbf50222c5                 ← …which WRAPS onto the next line
RRN: 04Yewn059002
Auth Code: 932966
TSN:2 Batch:59               ← both numbers, on one line
518103******4436
Total: ZAR 900.00            ← the amount
Purchase ZAR 900.00          ← the type, and the amount again
```

Consequences that are easy to get wrong:

- **Dates are `DD-MM-YYYY`**, which the printed slip's parser does not read.
  `parseEmailedStamp` is separate rather than a widening of
  `parseSlipTimestamp`, because a function accepting both would have to guess
  which way round `01-02-2026` is. The photo path is untouched by it.
- **The header carries a bare timestamp too** — the moment the report was
  printed, *after* the last transaction. A slice with no TSN line is that
  header, and it is skipped; that same timestamp becomes `printedAt`.
- **Each block states its own batch number**, which is cross-checked against
  the report's.
- **Each block prints its amount twice** (`Total:` then the type line). They
  must agree, or the report is refused.
- **Every block prints a `Total:` of its own**, which is why scoping the figure
  search to the totals region matters: forty per-transaction totals must never
  become the batch total.
- **Page furniture lands *inside* blocks.** In the real file a `Page 6 of 7`
  footer sits between one transaction's timestamp and its UTI. Reading a block
  means scanning its slice for the fields it carries, so anything else in it is
  ignored for free.

#### Page furniture, and the totals region

The real emailed report (`Till2FNB-Txn-Notification.pdf` — batch 59, terminal
67365901, 40 items, ZAR 30 120.00) is **seven pages**, with FNB's address block
and page footers interleaved *between* the transactions rather than confined to
the top and bottom. That furniture is full of money labels followed by digits,
and it broke the first version of this reader in two separate ways:

1. **The figure search used to widen to the whole document** when a field was
   not in the totals block. A footer reading `Refunds enquiries 0860 12 34 56`
   was then read as the refunds *figure*, failed to parse, and refused the whole
   report. The search is now confined to the **totals region** — from whichever
   of `TOTALS SUMMARY` / `CARD TOTALS` comes first, to the end — and does not
   widen. Absent from that region means absent. Starting at the *first* block
   puts both in scope, so if the two ever disagree the report is refused rather
   than one being silently preferred.

2. **"A remainder containing a digit is a figure row"** was right about headings
   and wrong about prose. `Total pages 7` is not a mangled total. The rule is
   now whether the remainder *begins* like an amount — optional sign or bracket,
   optional currency mark, then a digit (`looksLikeAmount`). A figure so mangled
   it starts with a letter is skipped as prose and the field ends up missing,
   which is still a refusal — just a differently worded one. `R5O,307.00` and
   `ZAR 5O0.00` both still begin like amounts, so both still refuse.

There is **no purchases figure distinct from the total** on this report: both
blocks print `Purchase` and `Total` as the same value and there is no Payment
Type Summary, so the arithmetic holds with refunds and cash absent.

> **The real PDF is committed** at
> `functions/test/fixtures/Till2FNB-Txn-Notification.pdf` — the actual
> seven-page report, 67 KB. Its extracted text sits beside it as
> `real-report-lines.json` so line-level tests need no pdfjs; one test
> re-extracts the PDF and asserts the two are identical, so the copy cannot
> drift. `emailedLines()` generates the same shape for the cases one file
> cannot cover (refunds, a terminal that omits a column, a corrupted figure).
>
> Everything before this was a reconstruction from a description, and the
> description was wrong in the way that mattered: it described one transaction
> per row. The real format is blocks. Note also that a refused capture is still
> never stored, which is why this file had to be sent by hand.

#### The Batch column trap

The emailed row order is `… TSN, Batch, PAN …`. The printed reader takes "the
last bare integer before the PAN" as the TSN, which here would take the *batch
number* off every row — forty identical TSNs and a duplicate refusal. The
layout is therefore settled once for the whole report from evidence, not
position: a real Batch column carries the report's own batch number on **every**
row. One row whose TSN merely coincides with the batch number does not make a
column.

## The reconciliation follows the machine, not the till map

`/config/cardTerminals` maps a terminal ID to a store and till. **The machines
move.** A speedpoint spent a morning at Trophy while its terminal ID points at
PE Till 2, so four of that day's sales were rung on Trophy's till. The old
reconciliation — the report's total minus every card leg on the mapped till —
called R3,500 of perfectly good takings missing, and said nothing about which
R3,500.

`lib/card-match.cjs` pairs each transaction with a card leg instead:

1. **Pass one, the till the machine stood at.** Each transaction is matched on
   the till the machine stood at when it took it (its placement then, `tillAt`)
   — so a machine moved to another shop, even mid-batch, matches here. A leg
   rung where it should have been is never taken by a cross-till candidate of
   the same amount.
2. **Pass two, another till in the same store, close in time.** From 5 minutes
   before to 15 minutes after the transaction. This is where a machine handed
   across the shop shows up. It never reaches into another shop.

### The summary settles it first

**If the terminal's total and the till's card total agree, the batch is done.**
Not "probably done" — done. Every rand the machine took is in the ledger, and a
transaction-by-transaction walk cannot add to that. So it is not walked: the
catalogue is only opened when the summary disagrees.

That saves a cross-till ledger query on every clean batch, and — more to the
point — leaves the matcher no opportunity to invent a finding on a batch where
the money already balances. `reconciledBy` records which way it went:
`"totals"` (the summaries agreed, nothing further read) or `"match"` (they did
not, so the transactions were walked to find out why).

> **Known limit, accepted deliberately.** Two totals can agree while their
> composition differs — a missing R100 transaction against surplus R60 and R40
> legs sums the same. That is not investigated. The money is all present; which
> sale is which is a different question from whether any is missing.

### The money decides. The clock only suggests.

**A speedpoint's report is not a reliable clock.** It delays timestamps and it
prints transactions out of order. An earlier version of this matcher used time
as an *eligibility* gate — a leg outside a fifteen-minute tolerance could not
answer a transaction — and it reported R351 as missing that was sitting in the
ledger the whole time. A person was accused over it.

> **If the terminal says R351.00 and the till says R351.00, there is no issue** —
> whatever the two clocks say about when.

So **on the till the machine stood at, amount equality is the only thing that
makes a leg eligible.** Time is used there solely to choose between legs *of the
same amount*, so the pairing a person is shown is the sensible one; it can never
turn a leg into a non-candidate and so can never manufacture a discrepancy.
(Pass two, on *another* till, is time-bounded — see below. A claim on a
different till is weaker, and an unbounded one hid a R700 card sale rung as
cash on 2 Nov 2026.) That also makes the assignment trivially
optimal — within one amount every unclaimed leg is as good as any other, so a
greedy pass matches `min(transactions, legs)`, which is the most there can be.

The ledger query is widened by an hour either side of the batch window, because
the window itself is built from timestamps the terminal may have got wrong. The
matcher cannot match a leg the query never fetched.

### Split payments

A sale paid part cash and part card writes **one row per tender leg**, so the
card row carries only the card portion — which is exactly what the terminal
charged. Verified on the live ledger: receipt S-11481 is a R350 sale, R150 cash
+ R200 card, and the report's TSN 11 is R200.00. The sale total never enters the
reconciliation. `matchLegs` filters to `method === "card"` itself rather than
trusting its caller, so a cash tender can never be reported as "a card sale the
machine has no record of".

A **summary-only** capture has totals and no transactions, so no match runs at
all and the till-scoped subtraction stands — matching nothing would otherwise
report the whole slip total as unaccounted for.

The ledger query is widened by the matcher's own tolerance, not merely by the
window's edge allowance (which is zero on a printed slip): a leg minutes after
the last transaction is exactly what the matcher looks for, and it cannot match
what the query never fetched.

What is left over is the finding, and there are two kinds which are **never
netted against each other**:

| | meaning |
|---|---|
| `match.unmatchedTxnCents` | money the machine took that no sale accounts for — **this is `varianceCents`** |
| `match.unmatchedLegCents` | a card sale on this till the machine has no record of — a different question |

`match.offTill` records *where* the work was rung when it was not on the
terminal's own till — another till **of the same store**, within 5 minutes
before to 15 minutes after the transaction (`OFF_TILL_BACK_MS` /
`OFF_TILL_FORWARD_MS` in `lib/card-match.cjs`). A machine moved to another
*shop* is a placement: each transaction is matched against the till the
machine stood at when it took it (`tillAt`), so a batch whose window spans the
move still matches on-till in the first pass. The second pass never reaches
into another shop.

Until 3 Nov 2026 the second pass took any same-amount card leg in any shop at
any time in the fetched window. On 2 Nov Concrete Till 1's machine charged
R700 at 11:34 for S-C00554, which the cashier rang as cash; the matcher paired
the swipe with a PE Till 2 card sale nearly an hour away (a sale PE's own
machine had taken), and the batch read "accounted for". 31 Oct paired a Concrete R300
swipe with a Trophy sale the same way. An unmatched transaction is now the
variance it always was. `varianceOnTillCents` keeps the old subtraction so batches reconciled
before and after stay comparable.

### What the pairing is worth

**Amount and time only.** The terminal knows an auth code, an RRN, a UTI and a
masked card number; the till's payment ledger records *none* of them — a card
leg carries amount, time, till, cashier, receipt and sale id, and nothing else.
A pairing is therefore a proposal, not a proof, and the warning says so.

The time signal is strong because the lag is **one-directional**: the terminal
stamps when the card is approved, the till writes its leg when the cashier
finishes the sale, which can only be later. Measured across all forty
transactions of the real report against the live ledger:

```text
minimum lag  118 s        median  135 s        maximum  249 s
legs ahead of their terminal stamp:  none
```

Hence the asymmetric bound on the off-till pass — 15 minutes forwards, 5
minutes back (`OFF_TILL_FORWARD_MS` / `OFF_TILL_BACK_MS`). The backward
allowance is for clock drift between two devices, not because a leg is ever
expected first. On the machine's own till there is no time bound at all.

### Why the PDF is read as text and never OCR'd

The text in a PDF is exact. There is nothing to be confident *about*, so the
confidence gate — the only check the photo path applies that this one does not
— is skipped, and `confidence` is recorded as `null` rather than a fabricated
1.0.

**A parse failure is a hard reject with a reason, never a fuzzy second
attempt.** `parseSlipPdf()` refuses by name: it says which field it could not
find, or that a figure "reads `R5O,307.00`, which is not an amount this
understands". Falling back to OCR here would be the one thing worse than
refusing — a figure nobody can vouch for, recorded as a variance against a
named person's till. The refusal tells the manager to photograph the slip
instead, and the photo path is right there below.

Money is parsed from the **whole remainder of the line**, which must parse
entirely or the line is refused. An earlier version captured digits up to the
first bad character and read `R5O,307.00` (letter O) as **R5.00** — silently,
with no warning. That is precisely the failure this design exists to prevent.

### Known limit: two fields on one printed row

`pdfToLines` merges every text fragment sharing a Y coordinate into one line,
and the header patterns anchor each label to the **start** of its row. A slip
that printed two labelled fields side by side —
`MERCHANT ID 000000004977890   TERMINAL ID 0000HP1X` — would therefore be
refused for a missing terminal ID.

Allowing a label after a column gap instead does not work: `tidy` collapses
every run of whitespace to a single space before any pattern runs, and it must,
because `splitTxnMiddle` and `TXN_RE` read a transaction row as single-space
columns. Preserving gaps for the header would break the detail roll.

No slip on file uses that layout. If one turns up, the fix belongs in
`pdfToLines` — split a row at a wide X gap, for header lines only — not in the
patterns. Until then it is a refusal that names the missing field and sends the
manager to the photo path, which reads any layout.

### What is the same on both paths

Every existing refusal, unchanged: unmapped TID, the TID on the slip
disagreeing with the picked till, a duplicate batch number, arithmetic that
does not hold, the line count against the printed Transactions figure, a
window over 7 days, and TSN contiguity where present. A PDF with lines
extracted is **never** `linesCaptured: false` — one file is the whole slip, so
there is no detail/summary split and no summary-only fallback on this path.

`readPdfPayload()` decides whether the file is a PDF at all, on its **magic
bytes** (`%PDF-`) rather than its name, so a renamed photo is refused with a
sentence instead of failing deep inside a parser. Size (10 MB) and base64
integrity are checked in the same seam; the client applies its own payload
pre-flight before the call so an oversized file gets a clean message rather
than a transport error.

### Photos

`cardRecon/{draftId}/photo-{i}.jpg` in the default Storage bucket — and on
the PDF path, `cardRecon/{draftId}/slip.pdf`, the file itself as the evidence.
Both are written by the callable with the Admin SDK. A fresh `draftId` per extract means no path is
ever written twice; `storage.rules` has no match for `cardRecon/`, so no client
can write or delete there.

## The RTDB rules — APPLIED LIVE 2026-08-28

`database.rules.json` in this repo is NOT deployed and must not be edited (the
repo copy is stale; deploying it would regress the live rules — see project
memory). These blocks were merged into the **live** document via the
`.settings/rules.json` REST endpoint with an owner credential: the live rules
were fetched to `rules-live-backup-20260828-182126.json` in this repo, the
three additions merged in, written back, then re-fetched and diffed to prove
nothing else moved.

**Inside `"config"`:**

```json
"cardTerminals": {
  ".read": "auth != null",
  ".write": "auth != null && auth.token.firebase.sign_in_provider != 'anonymous' && root.child('users').child(auth.uid).child('stockRole').val() === 'admin'",
  "$tid": {
    ".validate": "newData.hasChildren(['storeId','tillId'])",
    "storeId": { ".validate": "newData.isString()" },
    "tillId":  { ".validate": "newData.isString()" },
    "mid":     { ".validate": "newData.isString()" },
    "label":   { ".validate": "newData.isString()" }
  }
}
```

Note the `.read` is `auth != null`, which is **looser than the parent** `/config`
read (`auth != null && non-anonymous`): it lets an anonymously-signed-in client
(the TV board) read the TID→till registry. The registry holds MID/TID/store/till
— no takings, no PANs — but if you want it to match the parent, the one-line
tightening is `".read": "auth != null && auth.token.firebase.sign_in_provider != 'anonymous'"`.

**At the TOP LEVEL** (applied 2026-08-28 by
`scripts/merge-card-recon-top-level-rules.mjs`, which backs up, merges, writes,
re-fetches, verifies `/pos` came out byte-identical, and restores on any
surprise):

```json
"card_batches": {
  ".read":  "auth != null && auth.token.email === 'gunidmoh@gmail.com'",
  ".write": "auth != null && auth.token.email === 'gunidmoh@gmail.com'",
  "$storeId": { "$tid": { ".indexOn": ["slip/closedAt", "batchNo"] } }
},
"card_batch_drafts":    { ".read": "…owner…", ".write": "…owner…" },
"card_batch_overrides": { ".read": "…owner…", ".write": "…owner…" }
```

**This is proved, not asserted.** `scripts/verify-card-recon-node-isolation.mjs`
loads a snapshot of the *live* rules into the real Firebase rules engine and
asks it, as an ordinary signed-in staff account: read `/card_batches` — refused;
read a leaf inside it — refused; write it — refused; all three nodes. The same
token can still read `/pos/sales`, which is what proves the refusals are about
the node and not about the token, and the owner's token is allowed throughout.
16/16. (The RTDB emulator treats any `Authorization: Bearer` header as its admin
bypass and skips rules entirely, so tokens travel as `?auth=` and the script
refuses to report anything until a known-denied write is denied *and* a
known-allowed one is allowed.)

Owner-only read is not a downgrade for anyone: the POS Card recon tab already
sits behind `RequireAdmin`, which is the same single email, so the database rule
and the UI gate now agree. `card_batch_overrides` has no writer at all — the
trading-session gate that wrote it was deleted in marathon-pos-app #269.

**Still under `"pos"`, unchanged and deliberately kept** (siblings of `"sales"` /
`"paymentEvents"` / `"$other"`):

```json
"card_batches": {
  ".write": "false",
  "$storeId": { "$tid": { ".indexOn": ["slip/closedAt", "batchNo"] } }
},
"card_batch_drafts": {
  ".write": "false"
}
```

These are now the ABANDONED paths, and they stay because `".write": "false"`
means an old bundle is refused rather than silently writing a shadow record.
When they were live they mattered for a different reason: the `/pos` rules carry a `"$other"` child
granting **every signed-in staff user write on any unmatched `/pos` child** — so
until these two were named, a cashier could write their own `/pos/card_batches`
record and zero out their own variance. In RTDB, `$other` matches only children
with no explicit sibling rule, so naming them with `".write": "false"` removes
them from that grant and makes them Admin-SDK-only, which is what append-only
evidence requires. Verified in the re-fetched live document: both now sit as
named siblings of `$other`.

The `.indexOn` is what the POS half's two queries need
(`orderByChild("slip/closedAt")` for the range subscription, `orderByChild("batchNo")`
for the revision-completion fetch).

## Permission

The phone screen and the callable are both gated by the dedicated
`card_recon` permission (permissions array + `permFlags` mirror, the
`photo_generation` pattern) — **not** on `stockRole`. Granted per-user in User
Management; it is in no role preset.

## The cross-repo record contract

The captured `lines/{tsn}` rows (UTI, RRN, auth code, amount, time) are the
terminal's half of a line-level match against POS card tender legs. Capturing
them accurately — refusing partial capture — is the point of this build; the
matching itself lives in marathon-pos-app.

The two halves were built by separate sessions, and the POS side read this
record shape while it was still uncommitted and moving. A rename on this side
does not crash anything over there — the field simply reads `undefined`, the
matcher runs with less evidence, and the screen shows a **confident wrong
variance against a named person's till**. So every field the POS half touches
is pinned by `functions/test/card-recon-cross-repo-contract.test.cjs`, with the
POS file that touches it named beside it. Audited against marathon-pos-app
`36bd1df` (PR #265) on 2026-08-28: **no field-name or type drift** — every
field that side reads, this side writes, with matching types and null
semantics.

Two things that are NOT drift but are worth knowing:

- **`expected` / `varianceCents` are recorded here and recomputed there.** The
  POS tab recomputes POS card takings live from `/pos/paymentEvents` rather
  than reading `record.expected.cardCents`. Both use the identical predicate
  (`method === "card"`, same store + till, `at` in `[openedAt, closedAt)`), so
  they agree at capture time — but a leg voided *after* capture moves the
  displayed figure away from the recorded one. The recorded figure is the
  evidence; the live one is the current view. Neither is wrong, and both are
  kept.
- **`cashiers` is recorded here and re-derived there**, under different key
  names (`{uid,name,legs}` here, `{cashierUid,cashierName,movements}` there).
  Nothing reads the recorded copy, so the names cannot collide — but do not
  "fix" one to match the other without changing the reader.

## Access to the slip photos — the custom claim

The slip photos under `cardRecon/**` carry masked PANs, auth codes and RRNs for
every transaction in a batch: investigation material about named staff. Storage
rules cannot read RTDB, so the `card_recon` permission is **mirrored into a
Firebase Auth custom claim** and the Storage rule reads that claim.

- `syncCardReconClaim` (a `/users/{uid}/permFlags/card_recon` write trigger)
  sets `card_recon: true` on grant and **removes the key** on revoke, preserving
  every other claim on the account. It is the only writer of that claim.
- `scripts/backfill-card-recon-claim.mjs` reconciles every existing account in
  both directions (dry run by default).
- A claim reaches a signed-in browser only when its ID token refreshes. The POS
  app watches its own `permFlags.card_recon` and force-refreshes the token the
  moment it changes, so a revoke bites in seconds rather than at token expiry —
  and if the fetch still fails it says *why* (permission removed vs. the rule)
  instead of failing silently.
- Residual: a client that is open but cannot reach the network keeps a valid
  ID token for up to an hour. `admin.auth().revokeRefreshTokens(uid)` closes
  that too, at the cost of signing the account out of every device mid-shift;
  it is deliberately not done automatically.

### The trigger re-reads the flag; it never trusts its own event

The obvious handler mirrors `event.data.after.val()`, and it is wrong in the
one direction that matters. RTDB triggers carry no ordering guarantee between
write events, and `retry: true` — which exists so a revoke is never dropped —
makes late delivery *more* likely:

```
grant fires  → the Auth call fails transiently → queued for retry
revoke fires → succeeds immediately → claim removed        ✔
the retried GRANT finally runs → re-writes card_recon:true ✘   and nothing corrects it
```

So the handler reads `users/{uid}/permFlags/card_recon` at execution time. The
event is a wake-up, not a payload. Every delivery order then converges, because
the last write to the flag always fires a handler that reads the final value.

### No bearer links: the photos are FETCHED, never linked

`getDownloadURL()` is the obvious way to show these and it quietly undoes the
whole gate. It returns a `…?alt=media&token=…` URL, and that token is a **bearer
credential**: every later fetch of it is served *without consulting Security
Rules at all*. Once a permitted viewer opens a batch's evidence panel the URLs
are in their history, their cache and anywhere they paste them — and revoking
the permission, refreshing the token, even `revokeRefreshTokens`, none of it
invalidates a URL already issued. Only deleting the object or rotating its
download-token metadata does, and nothing does that on revoke.

The failure that buys: an investigator opens the batch that implicates them,
keeps the URL, has their permission pulled that afternoon, and reads the masked
PANs and auth codes that evening anyway.

So the POS half uses `getBlob()` — an authenticated GET with rules evaluated on
**every** request — and renders the result as an object URL, which is local to
that document and dies with it. A test refuses `getDownloadURL` anywhere under
`src/reports/cardrecon/`. This needs the bucket's CORS to allow the POS origin;
the config was widened on 2026-08-28 (additively — every previous origin kept)
and backed up to `storage-cors-backup-20260828.json`. Without CORS the fetch
fails and is reported like any other refusal, which is fail-closed.

### Known limits

- The cross-repo contract test is a **point-in-time audit** pinned as a comment
  (`36bd1df`). It catches renames on *this* side. It cannot catch the POS half
  starting to read a field this side does not write — re-audit when that half
  changes.
- `reconcileClaim` is a read-modify-write on custom claims with no
  compare-and-swap. `syncCardReconClaim` is currently the ONLY writer of custom
  claims in either app, which is what makes it safe. A second claim-mirroring
  feature must coordinate through this module or add a CAS.
- The backfill script is therefore also the standing drift check, not only a
  one-time bootstrap.

---

# The email poller — slips that capture themselves

The FNB terminals (and the managers) email the Batch Report PDF to
**marathon6631@gmail.com**. A poller on the Mac mini reads that mailbox every
five minutes and feeds every PDF through **the same `cardBatchCapture`
callable** a manager's phone calls. Nobody does anything.

It is not a second reader. It does not parse a slip, check arithmetic or decide
what a figure is — it puts a file in and writes down what came back. **Every
refusal already in this document applies unchanged**: unmapped TID, TID
mismatch, duplicate batch, the slip's own arithmetic, the line count against
the printed Transactions figure, the seven-day window bound, TSN contiguity.

## The one check that could not survive unchanged, and what replaced it

On the phone the manager picks a till and the slip's TID must match it. **An
email has nobody to ask.** The TID printed on the slip *is* the routing key —
and a routing key with nothing checking it can be wrong in silence. So the
mismatch refusal becomes three checks, in three places:

| Where | Check |
|---|---|
| `lib/card-recon-pdf.cjs` | A PDF printing **two different terminal IDs** is refused. The first match must never quietly win. |
| `lib/card-recon-email.cjs` | The slip's TID must **resolve in `/config/cardTerminals`**. An unregistered terminal is REFUSED — and the refusal is written where it can be seen. |
| `lib/card-recon-email.cjs` | The slip's printed **MID must not contradict** the one registered for that terminal. The four live terminals carry three different MIDs, so this is a real second identifier, not a formality. |

A terminal registered *without* a MID (Trophy Till 1, today) can only be
vouched for by its TID, and the record **says so as a warning** rather than
implying two checks ran when one did.

`cardBatchCapture` gains `channel: "email"`, gated on its own permission flag
(`card_recon_intake`) so nothing that can capture from a phone also acquires a
path that skips the till pick. The submit phase **re-routes an emailed draft
from scratch** against the registry as it stands then — the same
trust-nothing discipline the rest of submit already applies.

## Nothing is silently dropped

Every message that carried a PDF leaves a record at **`/card_batch_intake`**,
and the **Card recon tab** in the store app shows it, worst first:

* **recorded** — the batch is in `/card_batches`. Nothing to do.
* **refused** — a batch report that failed a check. *Someone must look.* This
  is the one that must never be invisible.
* **unrelated** — a PDF that was never a batch report (an invoice, a
  statement). Recorded so the feed is complete; marked so it is not noise.

The feed holds **outcomes only** — sender, subject, file name, recorded-or-why-
not. No totals, no lines, no PANs, no variance: it is read by everyone who can
capture a slip, while the evidence itself stays in the owner-only records. The
tab reads it as a bounded tail (`limitToLast`), never as a whole node, and a
**denied read is shown as denied**, never as an empty feed.

### Silence is how a scheduled job fails, and there are two silences

A quiet mailbox and a **dead poller** are the same empty feed, and they mean
opposite things. The poller therefore writes a heartbeat to
**`/card_batch_poll_status`** on *every* tick — including the ones that find
nothing — and the panel checks it first:

* the poller ran minutes ago and nothing came in → **nothing is said**. An alarm
  here is the kind that teaches people to ignore alarms.
* the mailbox has not been checked for an hour → **"the poller has stopped. Any
  batch report emailed since is sitting unprocessed."** Even when the feed looks
  recent.

Three nodes go into the rules, not two: without the heartbeat, "no refusals"
from a poller that stopped hours ago is the most dangerous thing the panel could
imply.

### The rules — APPLIED LIVE 2026-08-30

`card_batch_intake`, `card_batch_poll_status` and `card_batch_intake_seen` went
into the **live** document through the `.settings/rules.json` REST endpoint, the
same way the card-recon nodes did: live fetch → timestamped backup in this
worktree → merge in memory → diff → PUT → re-fetch → verify byte-for-byte →
restore on any surprise. `database.rules.json` was not touched and
`firebase deploy --only database` was not run. The applier is
`scripts/cardrecon/apply-card-intake-rules.mjs`; the blocks live in
`scripts/cardrecon/intakeRules.mjs`, which is also what the printer prints, so
the documented rule and the live rule are the same object.

Guards that had to pass first: the root carries no `.read`/`.write` and no
wildcard (or a top-level node would inherit one), none of the three names
already existed, and `/pos`, `/card_batches`, `/card_batch_drafts` and
`/card_batch_overrides` came out byte-identical. Root children 64 → 67.

**Proved with a real `card_recon` holder's ID token, not the owner's** — the
owner would have read them either way:

| node | before | after |
|---|---|---|
| `card_batch_intake` | 401 | **200** |
| `card_batch_poll_status` | 401 | **200** |
| `card_batch_intake_seen` | 401 | 401 (owner-only, as intended) |
| `card_batches` | 401 | 401 (untouched) |

And the two negative controls, because a grant is worth what it refuses: a
signed-in identity with **no** `card_recon` flag is denied on both feeds, and a
**write** from the holder itself is denied on all three — `".write": "false"` is
what makes the Admin SDK the only writer.

**The wider read grant is paid for by the writer.** The refusal sentences the
feed stores quote the figures — "the lines add up to R… but the slip's own total
is R…", and the variance sentence itself — so every amount is struck out before
it is stored (`redactMoney`, tested against the real validators' own output).
Counts, terminal ids and batch numbers stay; they are what makes a refusal
actionable and are not what `/card_batches` is protected for. **If that
redaction is ever removed, this grant must go back to owner-only.**

Rollback: `~/rules-live-backup-20260830T080115Z-card-intake.json` is the
pre-change document (64 root children, none of these three); PUT it back through
the same endpoint. Backups are written to the home directory, not the repo:
this repo is public, its own `database.rules.json` is stale, and a committed
backup would be the first accurate public copy of who may read what.

## The same slip is never submitted twice

Three guards, and the owner's instruction was that the downstream
duplicate-batch refusal must not be the only one:

1. **A claim** at `/card_batch_intake_seen/{messageKey}`, taken in a
   transaction before any work. A claim a killed run left behind is retaken
   after 30 minutes, so a `SIGKILL` costs a delay and never a lost slip.
2. **The mailbox itself** — the message is flagged `\Seen` *after* its outcome
   is in the database, and only unseen mail is searched. Crash before the flag
   and the next tick sees it again; crash after with nothing recorded is the
   ordering that would lose a slip, so it cannot happen.
3. The **duplicate-batch refusal** in the callable, unchanged.

## Where it lives, and why there

**In this repo**, at `scripts/cardrecon/` — not in a new one. The capture path
it calls, the pure modules it reuses (`intakeCore.mjs` sits beside
`functions/lib/card-recon*.cjs` in spirit and in review), the Card recon tab it
surfaces into and the terminal registry it depends on are all here, and the Mac
mini already runs a checkout of this repo for the Shopify reconciler. A separate
repo would have bought a second place to keep in step with a callable that
changes here.

**Process management is the machine's existing pattern, not a new one**: a user
LaunchAgent (`com.marathon.cardreconpoll`), `scripts/lib/launchdRunner.mjs` for
the pid-carrying lockfile, rotated logs and the consecutive-failure counter, and
logs under the repo — exactly as the three agents already loaded on that
machine do (`com.marathon.socialpublish`, `com.marathon.shopifyreconcile` and
`com.marathon.photograbber`, verified 2026-08-29). `RunAtLoad` is **true** here,
unlike the social publisher, whose fire is an irreversible Instagram post:
nothing this job does cannot be repeated, so the mailbox is checked the moment
the agent loads rather than up to five minutes later.

**What "restarts with the machine" actually means.** A *user* LaunchAgent loads
when that user's GUI session begins — at **login, not at boot**. It survives a
restart because the mini logs itself in (`autoLoginUser = marathonclub`,
verified 2026-08-29), which is also the only reason the other three behave the
way everyone assumes. Leave the mini sitting at a login window after a power cut
and **none of the four run**; the heartbeat in the Card recon tab is what tells
you, and it is the reason that heartbeat exists.

A LaunchDaemon would not have that dependency, and is deliberately not used:
root, outside any user session, with the service-account key and `.env` both
living in this user's home, is a different security posture and a second
scheduling pattern on a machine that has one.

`imapflow` and `mailparser` live in **`scripts/cardrecon/package.json`**, not in
`functions/package.json` — those dependencies are installed into every Cloud
Function deploy, and a mail client has no business in the production functions
runtime. `firebase-admin` is borrowed from `functions/` the way every other
script on the mini borrows it.

## Setup

```bash
# 1 · The mailbox credentials, in the gitignored .env at the repo root ON THE MINI
#     (~/marathon-store-app/.env — it already exists for the Shopify scripts)
CARD_RECON_IMAP_USER=marathon6631@gmail.com
CARD_RECON_IMAP_PASSWORD=<16-character Gmail APP password, not the account password>
# optional: CARD_RECON_IMAP_MAILBOX, CARD_RECON_LOOKBACK_DAYS, CARD_RECON_POLLER_UID
#   (if you set CARD_RECON_POLLER_UID, pass the SAME value to --uid in step 2 —
#    the grant script does not read .env, so granting the default while the
#    poller runs as a custom uid produces an identity with no permissions and a
#    poller refused on every message)

# 2 · The poller's identity (once). This one writes to /users, so it needs
#     ADMIN credentials — it does NOT read .env. Either run it on the Mac mini
#     with GOOGLE_APPLICATION_CREDENTIALS pointing at the service-account key,
#     or on a machine with an owner gcloud ADC login.
GOOGLE_APPLICATION_CREDENTIALS=~/.config/marathon/shopify-reconciler-sa.json \
  node scripts/cardrecon/grant-poller-identity.mjs --execute   # add --uid <uid> if you set one

# 3 · The rules for the THREE new nodes — APPLIED LIVE 2026-08-30, nothing to do.
#     To read what is live:   node scripts/cardrecon/print-card-intake-rule.mjs
#     To re-apply elsewhere:  node scripts/cardrecon/apply-card-intake-rules.mjs [--apply]

# 4 · On the mini
ssh marathonclub@100.64.186.78 'cd ~/marathon-store-app && git fetch origin && git reset --hard origin/main'
ssh marathonclub@100.64.186.78 'bash ~/marathon-store-app/scripts/cardrecon/install-card-recon-poller.sh'
```

An app password is minted at myaccount.google.com → Security → App passwords
(2-Step Verification must be on). Google shows it in four groups of four; the
spaces are presentation and are stripped, so paste it either way.

The poller reads `.env` and **fails with a sentence naming exactly what to add**
if a value is missing; no credential value is ever printed, logged or echoed.
The installer refuses to arm the schedule over a `.env` the poller cannot read —
and it answers that question by running **the poller's own parser**
(`scripts/cardrecon/env-report.mjs`, which prints missing key *names* and, for
the uid alone, its value). It used to mirror that parser in bash, and the two
drifted four times in one review cycle; there is one implementation now.

## Checking on it

```bash
# is it running
ssh marathonclub@100.64.186.78 'launchctl print gui/501/com.marathon.cardreconpoll | head -20'
# what it has been doing
ssh marathonclub@100.64.186.78 'tail -40 ~/marathon-store-app/logs/card-recon-poll.log'
# one run that changes nothing
ssh marathonclub@100.64.186.78 'cd ~/marathon-store-app && GOOGLE_APPLICATION_CREDENTIALS=~/.config/marathon/shopify-reconciler-sa.json /opt/homebrew/bin/node scripts/cardrecon/email-poller.mjs --dry-run'
```

A tick with nothing unprocessed logs one line, so a quiet log still proves the
schedule is alive. Refused slips surface in the **Card recon tab → Emailed
slips**, in red, at the top.

# The EFT payment pool — the second reader on the same mailbox

Customers paying by EFT enter **marathon6631@gmail.com** as the notification
address in their banking app, and **the PAYER'S OWN BANK** emails a payment
notification to the mailbox the card recon poller already reads (the R100
test payment of 2026-08-30 arrived from standardbank.co.za, carrying every
field in an attached PaymentConfirmation.pdf). The **same poller, same tick,
same launchd agent** examines those messages — a separate poller could never
work, because this one marks ordinary mail `\Seen` and would hide every
notification from it.

Routing is by **content, not sender or attachment shape**: each PDF's text is
extracted (borrowing the slip path's own `pdfToLines`) and classified — a
batch slip goes to the card path, a recognised bank notification to its
reader, anything else to a recorded refusal.

**This is ingestion and storage only.** A verified notification becomes a
record at top-level **`/eft_pool`** with `status: "unmatched"`. The only
reader is the owner-only panel described below — no matching, no cashier
surface, no sale release consumes the pool yet; those are later sessions. The
status field is designed for `matched` and `used` but no transition exists.

## The message is believed only on Gmail's word

The visible From address is attacker-controlled text and is **never the check
on its own**. A message claiming an allowlisted bank domain must carry Gmail's
own `Authentication-Results` stamp (authserv-id `mx.google.com`, topmost)
recording **dkim=pass with the signing domain aligned to the From domain**.
The allowlist is the SA banks customers pay from — fnb.co.za,
standardbank.co.za, absa.co.za, nedbank.co.za, capitecbank.co.za,
tymebank.co.za — each verified against its OWN domain. A claiming-but-failing
message is recorded as a **failed-authentication refusal — a forgery
attempt** — separable from the other refusals. Return-Path, the Received
chain, Message-ID and TLS are deliberately not checked.

## Per-bank readers — exact or refused

Every bank lays its notification out differently, so parsing is **per format**
(`scripts/cardrecon/eftBanks.mjs`), the same way the slip parsers are: detect
which bank's document this is from its content, then read it with that bank's
reader. Standard Bank is the first reader, built from the real R100
notification and pinned by its extracted lines as a fixture. **An
unrecognised format is a clean refusal** that stores the raw text (account
digits struck out) and names the sending domain — the work order for the next
reader, never a guess. Expect refusals to be the common case until the
formats accumulate. Amounts go through card recon's fuzzed
`parseRandsToCents`; the extracted *reference* (Standard Bank: "Beneficiary
reference") is the customer's typed matching key and is kept verbatim.

## Only the shop's own accounts

**`EFT_ALLOWED_ACCOUNTS`** in the gitignored `.env` on the mini — comma-
separated account numbers (full numbers or last-four; never committed, the
repo is public). The payer's bank prints the destination **masked**
(`XXXXXXXXXXXX…` plus the last digits), so matching is on the **last four**.
A real, authenticated payment into any other account is recorded as
**refused-account** — its amount and masked destination on show — and never
enters the pool as money. No allowlist configured refuses everything,
deliberately.

Since 2 Nov 2026 an entry may carry `:`-tags after the number:
`<digits>[:fnb|standardbank][:immediate]`. The bank tag binds the account to
the bank the notification must name as the destination. Untagged means FNB.
Matching is on every printed digit, among that bank's accounts only.
`immediate` means the account takes IMMEDIATE payments only, whatever the
bank date; the date-phased rule does not relax it. An entry whose tags do not
read is left out, and the poller warns about it with the last four digits only. See
`docs/EFT-STANDARD-BANK-IMMEDIATE-ONLY-AND-CONCRETE-2026-11-02.md`.

## Only payments the bank dates on or after the cutoff — 2026-10-20 (built 19 Oct 2026)

The fingerprint dedupe stops the **same** payment being confirmed twice. It
cannot stop a payment the pool has **never seen** — one a customer genuinely
made weeks or months ago, before the pool was live, whose proof of payment is
forwarded in today for the first time. That is not a replay, but the money is
stale: settled by hand at the time, already spent, or a scammer's old slip.
So one more gate at the same decision point (after DKIM, destination account,
immediate, before the fingerprint claim):

- **The date checked is the bank's own payment date** — `bankTs`, parsed from
  the notification the bank sent: Standard Bank "Payment date and time", FNB
  "Date Actioned" (+ "Time Actioned"), Capitec "Payment date", Absa "Payment
  date". It is the day the money moved. **The email's arrival time is never
  used and is never a fallback**: forwarding an old proof of payment makes it
  arrive today, which is exactly what this refuses. A notification whose
  payment date cannot be read refuses too (unknown is not new).
- **`EFT_PAYMENT_DATE_CUTOFF`** in `~/marathon-store-app/.env` — a calendar
  date `YYYY-MM-DD` in South African time; unset means the default
  **2026-10-20** (`DEFAULT_EFT_PAYMENT_DATE_CUTOFF` in `eftCore.mjs`). A
  payment the bank dates **2026-10-19 or earlier** is refused; **2026-10-20 or
  later** passes. Changing the line moves the boundary from the next tick
  (every tick is a fresh process). A value that is not a real date is never a
  silent fallback to a cutoff Junid did not set: every tick logs a sentence
  naming the variable and the file, the heartbeat shows
  `eftPaymentDateCutoff: "INVALID"`, and **every bank notification waits
  unread** (counted in `eftErrors`, retried each tick) until the line is
  fixed — nothing is confirmed and nothing is refused. Slip intake is
  unaffected.
- Gate order is unchanged and a record names the FIRST check it failed: a
  payment into the wrong account, or a non-immediate one, is named as that
  even if it is also stale (the verdict email still prints the bank's date).
- The refusal is its own outcome, **`refused-stale-date`**, in the same
  owner-only `/eft_pool` quarantine as every other refusal: amount, reference,
  bank transaction id, the bank's date (`bankTs`) and the `cutoff` it failed,
  with the reason "Payment dated before the cutoff: the bank dates this payment
  2026-10-19, and only payments dated 2026-10-20 or later may be confirmed…".
  Never spendable (the search and the settle accept only `recorded`).
- Junid gets the usual **REJECTED** verdict email, check "Payment dated before
  the cutoff", with a "Payment-date cutoff" line. The heartbeat carries
  `eftRefusedStale` per tick and `eftPaymentDateCutoff` (the live date), and
  every tick logs the cutoff it decided with.
- A refused stale payment that Junid decides to honour: move the cutoff back
  in `.env` and re-run the message with `retry-eft-message.mjs` (the ordinary
  refusal re-run; a payment from a batched multi-PDF message cannot be re-run
  that way, as before), or settle the sale by hand as before. Nothing is
  deleted.

## Never twice

The record's node name IS the message's key (auth verdict included, so a
forgery guessing a genuine Message-ID cannot squat on the genuine record's
key); the write is a create-only transaction; and the shared claim ledger at
`/card_batch_intake_seen` covers it with the same stale-claim rescue as the
slips.

## Where the owner sees it

**Card recon tab → EFT payments** (renders only for the super-admin; the
`/eft_pool` rule — owner-only read, `.write: false`, Admin SDK only, the
`/card_batches` isolation pattern — refuses everyone else anyway). Recorded
payments show amount · reference · payer; refusals are red at the top, with
the stored raw text behind a tap. The poller heartbeat
(`/card_batch_poll_status`) carries `eftRecorded / eftRefusedAuth /
eftRefusedParse / eftRefusedAccount / eftRefusedTiming / eftRefusedStale /
eftHeld` counts per tick, and `eftPaymentDateCutoff`, the cutoff date in force.

Rules live in `scripts/cardrecon/eftRules.mjs`, applied with the house method
by `scripts/cardrecon/apply-eft-pool-rules.mjs [--apply]` — never
`firebase deploy --only database`.

The poll interval is **120 seconds** (was 300): the clock that matters is a
customer at the counter who has just paid, and 720 IMAP sessions/day is far
below Gmail's throttling territory. Nothing new to add to `.env` — the EFT
reader uses the same mailbox credentials the card poller already reads.

## The verdict email to Junid (17 Oct 2026)

Every pool record the poller **writes** is followed by one email to Junid, so
he can watch how the confirmer reasons. It observes only: it is sent after the
record lands, and a failed send is logged and changes nothing.

- **Subject:** `[EFT confirmer] APPROVED — R150.00 · FNB`, or
  `[EFT confirmer] REJECTED — Wrong destination account — R150.00 · FNB`.
  Filter on `subject:"[EFT confirmer]"`.
- **APPROVED** only when the record is spendable (`outcome: recorded`,
  `status: unmatched`). Everything else is **REJECTED**, naming the check:
  unknown bank sender · signature check failed (DKIM) · unreadable
  notification (includes "no reader for this bank yet") · wrong destination
  account · not an immediate (real-time) payment · payment dated before the
  cutoff · duplicate (bank transaction id already seen) · no bank transaction
  id.
- **Body:** first line is the verdict and the deciding reason; then bank,
  amount, reference, payer, destination (masked), bank transaction id (last
  four, also wherever the bank's own subject repeats it), timestamps in SAST,
  DKIM result, pool record id. Free text goes through `redactAccountDigits`;
  the reference keeps only the last four of any long number (a phone
  reference still matches by eye). No full card or account number.
- **When it is sent:** queued as each record is written, sent once the IMAP
  session is closed, so SMTP can never hold the mailbox. The first failed send
  ends that tick's round (logged with how many were dropped). Mail a stranger
  can trigger — unknown-bank sightings and DKIM forgeries — is capped at 3
  individual emails per tick; the rest go as **one roll-up email** naming
  each check. Real payments are never rolled up. Sent only as
  marathon6631@gmail.com: any other `CARD_RECON_IMAP_USER` turns them off,
  with a warning.
- **Path and inbox:** the recycler reports' — Gmail SMTP (`smtp.gmail.com:465`)
  as marathon6631@gmail.com with card recon's app password, to
  **gunidmoh@gmail.com** (fixed in `scripts/cardrecon/verdictMailCore.mjs`).
- **Dial it back:** `EFT_VERDICT_EMAILS=rejected` in `~/marathon-store-app/.env`
  stops the APPROVED emails from the next tick; `all` (or unset) sends every
  verdict. An unrecognised value sends every verdict and logs a warning.
- A replay writes nothing and so emails nothing; a dry run never emails.

## The guide reply to a customer who emailed their own proof (25 Oct 2026)

A customer who paid and then emailed the proof of payment from their **own**
mailbox (Gmail, Yahoo, …) is refused as **unknown bank sender** — correctly.
Junid still gets the REJECTED verdict email, unchanged. The customer also gets
**one** short email telling them to resend it from inside the banking app,
and how to add marathon6631@gmail.com as the "notify by email" address.

- **When it fires — all of these:** the poller has just written a *new*
  `unknown-bank` record (a replay never replies); the sender is a personal
  mailbox (`PERSONAL_MAIL_DOMAINS` — gmail, yahoo, outlook/hotmail, icloud,
  mweb, telkomsa, …, exact domains); Gmail's own Authentication-Results shows
  a DKIM pass signed by that domain, a DMARC pass for it, or an SPF pass for
  an envelope sender that is the From address itself (no reply to a forged
  address); not a no-reply,
  mailer-daemon, postmaster or bounce address and not the shop's own
  (marathon6631, gunidmoh, junidmoh, plus `EFT_GUIDE_REPLY_NEVER`); no list,
  bulk, auto-reply or bounce headers; and a PDF or picture attached (name,
  type and size only — never opened).
- **Never** for any other refusal (signature/DKIM failure, unreadable,
  duplicate, not immediate, wrong account, stale date) — those may be scams.
- **Rate limit:** one per sender address per SAST day, claimed at
  `/eft_guide_replies/{day}/{first 40 hex of sha256(address)}` (admin write, address never
  stored) before sending. A send the SMTP server refused releases the claim; a
  timeout keeps it (Gmail may have delivered). At most 5 per tick and 30 a day
  in all (`{day}/_count`). A reply skipped by a ceiling or a failed send is not
  retried; Junid's REJECTED email for that message has gone regardless. A
  refused send still uses one of the day's 30 (at most one per tick).
- **What it says:** fixed text (`GUIDE_REPLY_TEXT` in
  `scripts/cardrecon/guideReplyCore.mjs`). Never that money arrived, never
  which check failed, never a bank, amount or anything read from their mail.
  Sent as and reply-to marathon6631@gmail.com, `Auto-Submitted: auto-replied`.
- **Kill switch:** `EFT_GUIDE_REPLY=off` (or `false`/`0`) in
  `~/marathon-store-app/.env`; unset, `on`, `true` or `1` is on. Any other
  value turns it OFF with a warning. A dry run never sends.

## Concrete Till 1: what SimplyBLU does not hold (8 Nov 2026)

Every SimplyBLU payment on 0000OF2Y from 30 Oct to 8 Nov was matched against
Concrete Till 1's POS card legs by amount and time. Junid: the machine has only
the SimplyBLU app, so a second payment app is not the explanation.

Searched on 8 Nov, on both stores on the login: the Transactions page at every
status (Pending, Failure and Error are empty), Orders, and every report in the
Reports Centre. The portal's own list and the report agree (90 payments,
numbered without a gap). Batch 9 (7 Nov) is the only machine batch number absent.

- Not settlement: a payment shows within about 36 seconds of being taken, in
  a batch still open.
- Not date basis: reports file by the day taken, and no payment of 6 to 8 Nov is
  unanswered by a POS sale that day.
- Not a later upload so far: no row has ever arrived more than 36 seconds late.
- Not another view: no store, terminal or status holds them.

So these payments were never recorded on SimplyBLU's servers, and why is not
visible from the portal. The 07:00 pull re-reads ten days in case they arrive.

A portal record carries `portalGap` (`portalGapOf`, lib/card-portal.cjs): each
POS card leg with no portal line on this machine or another in the store. The
POS shows "portal missing N payments (R X) that the POS has" and lists them;
only a day with every leg answered can read short.

A day with no POS card sale and no portal transaction reads "No card sales —
nothing to check".

### Signing in by hand in Chrome, then pulling at once (6 Dec 2026, S26-SIMPLYBLU)

Junid will not type the SimplyBLU password into any script; he asked for the pull to
use Chrome's signed-in session. The portal ends a session within about 20 minutes
(every pull since November found itself signed out), so a sign-in left for the next
07:00/18:00 run is gone by then. So `run.mjs --login` (launched by `sign-in.sh`, at
the Mac mini's screen) opens the pull's own Chrome profile at the portal. Junid signs
in on SimplyBLU's page, and the SAME window then pulls the last ten days: today and
the two before in full, older days only where the portal has grown. Then it closes.
Chrome's "Save password?" is switched off in that profile once Chrome has made it,
and a visible sign-in window never opens unless that is confirmed, because
Playwright's basic password store would be a readable file. Days older than the
ten-day window need `--days`. The session does not last, so each stop needs a new hand
sign-in. That is Junid's choice: he will not save the password, even in the Keychain. A scheduled job
cannot drive Junid's everyday Chrome: Chrome blocks remote control of its default
profile, and its cookies are encrypted with a Keychain secret we do not read. The
Keychain path (`save-login.sh`) still works if a password is ever saved there.
