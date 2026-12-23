# Rules

They bind everyone who builds a part of the new app. Read all of them. If a rule stops you, stop and ask in your hand-in; never look for a way around it.

## The two rules above all others

From `CLAUDE.md` at the top of this repository, in the owner's words:

> - Stock leaves a location ONLY through a sale. A refill request is raised ONLY by the scan comparing what is on hand against policy. Nothing else — not "marked ready", not order placement, not duplicates — may create a request.
> - No session may change policy values, targets, request/refill logic, or anything that creates requests unless Junid has specifically asked for that change in his prompt. If a session finds such a change is needed, it says so plainly in its report and does NOT make it.

A check on GitHub (`junid-approved`) fails any change to the guarded files, which are listed in `.github/scripts/junid-approved-guard.sh`. It also looks for certain words in changed code, such as `refill_requests`, `stock_targets` and `placeRefillRequests`. **Never add the `junid-approved` label.** If your screen must use one of those words, only to read or call what exists, name the line in your hand-in.

## What this is

A new front end in `src/next/`, in the manner of an iPhone app, beside today's app, on the same engine: same functions, same data, same people allowed. It is not a new colour for the old screens, and never an old screen file with new styles.

## Never change

- **Today's app.** No file under `src/` outside `src/next/`, except through the lifter with its proof (BUILDING.md).
- `functions/`, `database.rules.json`, `package.json`, `package-lock.json`, the workflows.
- **What is printed**: slips, labels, pick lists.
- **The customer TV screens.**
- **Data.** What is written, when, by whom and in what order stays the same. Never write to the database from a new screen; call the function that does it today. No new read, no new listener, no second copy of data.
- **Policy, targets, refills and requests.** See above.
- **Permissions.** Each screen is open to exactly the people who can open it today, and each button inside it too.
- **Shared files of the new app**: everything directly in `src/next/`, and the screens that exist already. Ask the lead.

## Never do

- No test, script or screen that touches live data. Made-up data, on a local build, only.
- No real customer's or staff member's name, number, address or photo anywhere: not in code, tests, pictures, commits or hand-ins. This repository is public.
- No keys, passwords or tokens in any file.
- No paid work: never start a photo generation, an AI caption, an AI name clean-up or any other call that costs money.
- No posting and no sending: no WhatsApp, no social post, no push alert, no publishing to the online shop.
- No deploy. No push to `main`. No pull request to `main`. No change to repository settings or labels.
- No new library.

## Your branch

- One package, one branch: `newapp/<package>`, made from `redesign/newapp`.
- Only the files listed for your package in PACKAGES.md.
- Commit messages start with `[S145-REDESIGN] <package>:` and say in plain words what now works.
- Never force-push, and never push to somebody else's branch. The lead joins the branches.

## The bar

A person who knows today's app would not recognise the screen as the old one, would take it for an iPhone app, and still does the job in no more taps and with no extra typing.

## Nothing glitches

- Pressing changes brightness only. It never moves or resizes anything. Choosing never changes a size.
- Only `transform` and `opacity` are animated. Nothing that floats sits inside something that moves or is blurred.
- What comes and goes does not push its neighbours: keep the space, or float it.
- Every tap answers at once, also while saving.
- The keyboard on the screen never hides the field being typed in.
- Everything that can be pressed is at least 44 by 44.
- From 320 to 440 wide first, then tablet and computer. No sideways scrolling, no words cut off.

## Honest reports

Say what you ran and what it printed. Say what you only read. Say what is missing. "Should work" is not a result.
