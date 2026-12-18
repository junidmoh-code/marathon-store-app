#!/usr/bin/env node
// S117 one-off: resend customer WhatsApp templates that Meta accepted but dropped
// (billing failure, 18 Dec 2026). DRY by default: reads only, writes just the CSV.
// Usage: node s117-resend-dropped.mjs --end <ISO> [--start <ISO>] [--send] [--max N]
// Logic: s117ResendCore.mjs. Sending is by creating whatsapp_outbox docs, which
// outboxInstantSend then delivers. Marker first: source doc gets s117ResendAt in the
// same transaction that creates whatsapp_outbox/s117-<sourceDocId>.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { adminRequire } from "../adminRequire.mjs";
import { decide, buildOutboxDoc, markerId, maskPhone, summarize, csvLine, toMs } from "./s117ResendCore.mjs";

const argv = process.argv.slice(2);
const arg = (n) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : undefined; };
const SEND = argv.includes("--send");
const startMs = Date.parse(arg("start") || "2026-12-18T08:30:00Z");
const endMs = Date.parse(arg("end") || "");
const MAX = arg("max") !== undefined ? Number(arg("max")) : Infinity;
if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) {
  console.error("Usage: --end <ISO> required (and after --start, default 2026-12-18T08:30:00Z)"); process.exit(2);
}
const PACE_MS = 4000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const admin = adminRequire(new URL("../_.mjs", import.meta.url))("firebase-admin");
admin.initializeApp({
  credential: admin.credential.applicationDefault(),
  projectId: "marathon-club",
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app",
});
const fs_ = admin.firestore();
const rtdb = admin.database();
const { Timestamp, FieldValue } = admin.firestore;

const toDoc = (d) => {
  const x = d.data();
  return { id: d.id, to: x.to, templateName: x.templateName, variables: x.variables || [], status: x.status,
    createdAtMs: x.createdAt?.toMillis ? x.createdAt.toMillis() : toMs(x.createdAt), s117Test: x.s117Test === true };
};
const col = fs_.collection("whatsapp_outbox");

console.log(`mode=${SEND ? "SEND" : "DRY"} window=[${new Date(startMs).toISOString()}, ${new Date(endMs).toISOString()})`);
const winSnap = await col.where("createdAt", ">=", Timestamp.fromMillis(startMs)).where("createdAt", "<", Timestamp.fromMillis(endMs)).get();
const postSnap = await col.where("createdAt", ">=", Timestamp.fromMillis(endMs)).get();
const windowDocs = winSnap.docs.map(toDoc), postDocs = postSnap.docs.map(toDoc);
console.log(`outbox docs: window=${windowDocs.length} post-recovery=${postDocs.length}`);

// One read per distinct orderId, only orders/{id}.
const ids = [...new Set(windowDocs.filter((d) => !d.s117Test && !d.id.startsWith("s117-")).map((d) => {
  const i = { order_placed: 1, order_ready: 1, rder_out_of_stock: 0, order_tomorrow: 0 }[d.templateName];
  return i === undefined ? null : (d.variables[i] == null ? null : String(d.variables[i]));
}).filter(Boolean))];
const orders = new Map();
for (const id of ids) {
  if (!/^[A-Za-z0-9_-]+$/.test(id)) { orders.set(id, null); continue; }
  orders.set(id, (await rtdb.ref(`orders/${id}`).once("value")).val());
}
console.log(`orders read: ${ids.length}`);

const rows = decide({ windowDocs, postDocs, orders, endMs, nowMs: Date.now() });

let created = 0;
for (const r of rows) {
  r.outboxId = r.decision === "send" ? markerId(r.sourceDocId) : "";
  if (r.decision === "send" && SEND) {
    if (created >= MAX) { r.decision = "skip"; r.reason = "max_cap_reached"; r.outboxId = ""; }
    else {
      if (created > 0) await sleep(PACE_MS);
      const srcRef = col.doc(r.sourceDocId), newRef = col.doc(r.outboxId);
      try {
        const res = await fs_.runTransaction(async (tx) => {
          const src = await tx.get(srcRef);
          if (src.exists && src.data().s117ResendAt) return "already_resent";
          tx.update(srcRef, { s117ResendAt: FieldValue.serverTimestamp(), s117ResendOutboxId: r.outboxId });
          tx.create(newRef, { ...buildOutboxDoc(r), createdAt: FieldValue.serverTimestamp() });
          return "ok";
        });
        if (res === "already_resent") { r.decision = "skip"; r.reason = "already_resent"; r.outboxId = ""; }
        else created++;
      } catch (e) {
        r.decision = "skip"; r.reason = `create_failed:${String(e.message).split("\n")[0].slice(0, 80)}`; r.outboxId = "";
      }
    }
  }
  console.log(`${maskPhone(r.to)} order=${r.orderId ?? "-"} ${r.templateName ?? "-"} ${r.decision === "send" ? (SEND ? "SENT" : "WOULD_SEND") : "skip:" + r.reason} ${r.outboxId}`);
}

const d = new Date(), p2 = (n) => String(n).padStart(2, "0");
const dir = path.join(os.homedir(), "brain", "reports");
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `S117-METARESEND-${SEND ? "sent" : "dry"}-${p2(d.getHours())}${p2(d.getMinutes())}.csv`);
fs.writeFileSync(file, [csvLine(["phone", "orderId", "template", "decision", "outboxId"]),
  ...rows.map((r) => csvLine([maskPhone(r.to), r.orderId, r.templateName, r.decision === "send" ? "send" : r.reason, r.outboxId]))].join("\n") + "\n");

const s = summarize(rows);
console.log("\nCounts per template:", JSON.stringify(s.byTemplate));
console.log("Counts per skip reason:", JSON.stringify(s.bySkip));
console.log(`CSV: ${file}`);
