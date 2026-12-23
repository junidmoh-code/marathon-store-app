# The new app: start here

The shop's app gets a new front end, in the manner of an iPhone app. It lives in `src/next/`, beside today's app, and runs on the same logic and the same data. The frame, the shared parts and the first screens are built. The other screens are split into 30 packages that can be built at the same time by people who see only this repository.

You need nothing but this repository and Node 22 or 24. No access to the shop's systems, and you should not have any.

## Read in this order

1. **RULES.md** What you may never do. All of it.
2. **PACKAGES.md** The 30 packages, and which files are yours.
3. **structure.md** Areas, screens, how people move around.
4. **flagship.md** The screens that exist, as the model for yours. Then read their code in `src/next/screens/`.
5. **components.md** The parts you build with.
6. **BUILDING.md** Step by step, with a worked example. **LIFTING.md** when the logic you need is inside an old screen.
7. **TESTING.md** The commands.

To look things up: **capability-map.tsv** says what every part of today's app does (561 lines: also its new screen, whether it is built, and whether a test runs it), **homes.tsv** says where each goes in the new one. `node docs/newapp/check.mjs` proves that none is lost.

## Claim a package

The pushed branch is the claim. First see what is taken:
```
git fetch origin
git branch -r --list "origin/newapp/*"
```
If `origin/newapp/<package>` is there, somebody has it: take another. If not:
```
git checkout -b newapp/P11-locator origin/redesign/newapp
git commit --allow-empty -m "[S145-REDESIGN] P11-locator: claimed"
git push -u origin newapp/P11-locator
```
If the push is refused because the branch exists, somebody was faster: take another. New here? P03-cardslip and P11-locator are good first ones. Packages marked AFTER A LIFT are harder.

Push at least every hour, so that nothing is lost and others see it moves.

## Done means

1. Every line of your package works in the new app, for the same people as today.
2. Same writes: each action writes exactly what the old screen writes, and reads nothing more (`writes.mjs`, one job per action).
3. The old app is untouched: its tests pass as they do on `redesign/newapp`, and your diff shows only your own files, or a lift with its proof.
4. Nothing jumps, nothing scrolls sideways from 320 to 440, everything is 44px, the keyboard works (`press.mjs`), and no job takes more taps than today.
5. Another person or session has reviewed the code, and the design lead has said yes to the pictures.

You do 1 to 4. The lead arranges 5.

## Hand in

Push your branch. Then write the hand-in as the text of your **last commit** (`git commit --allow-empty`), beginning `[S145-REDESIGN] <package>: ready`:

- which ids now work, and which do not, with the reason;
- the commands you ran and the last line each printed;
- what you only read and did not run;
- the number of taps for the main jobs, old and new;
- what you need from the lead: a link on a first screen, a change to a shared part, a lift;
- questions the code could not answer.

Do not open a pull request, do not merge, do not deploy. The lead watches the branches, joins them to `redesign/newapp` and answers there.

## If something is not clear

The order of truth is: RULES.md, then the code of today's app, then these pages. If the code and a page differ, follow the code and say so. If you still cannot tell, build everything else and write the question in your hand-in. Do not guess about stock, money, permissions or refills.
