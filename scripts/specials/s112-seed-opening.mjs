// [S112-SPECIALBACK] Seed /special_revert/openingUntilMs before deploying the S112 trigger (writes only where missing).
// Established hubs/shops = 0; concrete, hub3, marathon-pine = their first plain receive + 30 days (all past). Ran 18 Dec 10:16 SAST.
import { fb } from "/Users/marathonclub/marathon-group-poster/src/fb.mjs";
const { db } = fb();
const D30 = 30 * 864e5;
const seeds = { hub1: 0, hub2: 0, trophy: 0, "marathon-pe": 0,
  concrete: Date.parse("2026-10-27T15:21:07.269Z") + D30, hub3: Date.parse("2026-10-29T11:49:16.130Z") + D30, "marathon-pine": Date.parse("2026-11-02T11:02:30.285Z") + D30 };
for (const [k, v] of Object.entries(seeds)) {
  const tx = await db.ref(`special_revert/openingUntilMs/${k}`).transaction((cur) => (cur === null ? v : undefined), undefined, false);
  console.log(k, tx.committed ? "set" : "kept", tx.snapshot.val(), new Date(tx.snapshot.val()).toISOString());
}
process.exit(0);
