// ─── ENGINE of TerminalSettings.jsx ───
// Moved out of TerminalSettings.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useTerminalSettingsEngine: the terminal list: POS tills, unassigned portal terminals and the admin call
// useTerminalFormEngine: add, edit or replace one terminal
// useMoveFormEngine: a terminal carried to another till
// makeMoveSubmit: the Moved form's submit
// makeSaveMove: saving a terminal's move
// makeSaveTerminal: saving an added, edited or replaced terminal
import { useEffect, useMemo, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { captureMode, isRetiredTerminal, terminalBank } from "./terminalRegistry";
import { useNetwork } from "../../utils/useNetwork";
import { sectionOf, sectionName } from "../../utils/networkRegistry";
import { serverNowMs, saDateStringAt } from "../../utils/serverTime";
import { unassignedRows, isAssigned } from "./portalAssign";

/*@lift core1*/

/**
 * The store picker's groups: [{ section, name, stores }], Section 2 first so
 * Marathon PE and Trophy stay at the top. A store's section is the one the
 * callable sent with it, else the registry's for its POS id; a store with
 * neither goes last under "Other".
 */
export function storeGroups(stores, registry) {
  const groups = [];
  for (const s of stores || []) {
    const section = s.section === 1 || s.section === 2 ? s.section : sectionOf(registry, s.storeId);
    let g = groups.find((x) => x.section === section);
    if (!g) {
      const name = section === null ? "Other"
        : sectionName(registry, section);
      g = { section, name, stores: [] };
      groups.push(g);
    }
    g.stores.push(s);
  }
  const rank = (g) => (g.section === null ? 99 : -g.section);
  return groups.sort((a, b) => rank(a) - rank(b));
}

const adminFn = httpsCallable(functions, "cardTerminalAdmin", { timeout: 60000 });

export const TID_PATTERN = /^[A-Z0-9]{4,16}$/;
const CAPTURE_LABEL = { email: "Email", photo: "Photo", typed: "Typed", both: "Both" };
// Absent on a row is FNB (every machine before Concrete's, 31 Oct 2026).
const BANK_LABEL = { fnb: "FNB", "standard-bank": "Standard Bank" };

// SAST is UTC+2 all year. The time typed is SAST whatever the phone is set to.
const SAST_MS = 2 * 60 * 60 * 1000;
export const sastInputValue = (ms) => new Date(ms + SAST_MS).toISOString().slice(0, 16);
export const sastInputMs = (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(v || "") ? Date.parse(`${v.slice(0, 16)}:00+02:00`) : NaN);
const sastWhen = (ms) => new Date(ms + SAST_MS).toISOString().slice(0, 16).replace("T", " ");

/** A row's placements, oldest first (mirror of functions/lib/card-terminal-placements.cjs). */
function placementsOf(row) {
  return Object.values(row?.placements || {})
    .filter((p) => p && p.storeId && p.tillId && Number.isFinite(Number(p.effectiveFrom)))
    .sort((a, b) => Number(a.effectiveFrom) - Number(b.effectiveFrom));
}
const placementEntries = (row) => {
  const keyOf = new Map(Object.entries(row?.placements || {}).map(([k, p]) => [p, k]));
  return placementsOf(row).map((p) => ({ ...p, key: keyOf.get(p) }));
}/*@end core1*/
/*@lift core2*/

const storeName = (stores, id) => stores.find((s) => s.storeId === id)?.label || id;
const tillName = (stores, storeId, tillId) =>
  stores.find((s) => s.storeId === storeId)?.tills.find((t) => t.tillId === tillId)?.name || tillId;

/** The callable's refusal (or a thrown error) as one sentence. */
function sentenceOf(err) {
  const msg = String(err?.message || "").trim();
  return msg && /\s/.test(msg) ? msg : "That did not save, and no reason came back. Nothing changed — try again.";
}/*@end core2*/

export {
  adminFn, CAPTURE_LABEL, BANK_LABEL, SAST_MS, sastWhen, placementsOf, placementEntries, storeName, tillName, sentenceOf,
};

export function useTerminalSettingsEngine({ terminals, onClose, assignTid = null }) {/*@lift useTerminalSettingsEngine*/
  const [stores, setStores] = useState(null);     // null = loading
  const [loadErr, setLoadErr] = useState(null);
  const [form, setForm] = useState(null);         // { mode, tid? }
  const [confirmRetire, setConfirmRetire] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);           // { ok, text }
  // TIDs the SimplyBLU portal shows that no row takes (cardTerminalAdmin "options").
  const [unassigned, setUnassigned] = useState([]);
  // Section names and each store's section, for the store picker's groups.
  const { registry } = useNetwork();
  const groups = useMemo(() => storeGroups(stores, registry), [stores, registry]);
  // The server's day in South Africa — the latest day a terminal can start on.
  const nowMs = serverNowMs();
  const today = saDateStringAt(nowMs);

  useEffect(() => {
    let live = true;
    adminFn({ action: "options" })
      .then(({ data }) => { if (live) { setStores(data.stores || []); setUnassigned(unassignedRows(data.unassigned)); } })
      .catch((err) => { if (live) setLoadErr(sentenceOf(err)); });
    return () => { live = false; };
  }, []);

  const rows = useMemo(() => Object.entries(terminals || {})
    .filter(([, r]) => r && typeof r === "object")
    .map(([tid, r]) => ({ ...r, tid }))
    .sort((a, b) => (isRetiredTerminal(a) - isRetiredTerminal(b))
      || String(a.label || a.tid).localeCompare(String(b.label || b.tid))), [terminals]);

  const call = async (payload, done) => {
    setBusy(true); setMsg(null);
    try {
      const { data } = await adminFn(payload);
      if (!data?.ok) { setMsg({ ok: false, text: data?.reason || sentenceOf(null) }); return; }
      setMsg({ ok: true, text: done });
      setForm(null); setConfirmRetire(null);
    } catch (err) {
      setMsg({ ok: false, text: sentenceOf(err) });
    } finally {
      setBusy(false);
    }
  };

  const base = form && form.tid ? rows.find((r) => r.tid === form.tid) : null;

  // ── TERMINALS THE SIMPLYBLU PORTAL SHOWS THAT NOBODY HAS ASSIGNED ─────────
  const open = useMemo(() => unassigned.filter((u) => !isAssigned(u, terminals)), [unassigned, terminals]);
  const assign = (u) => { setMsg(null); setForm({ mode: "add", prefill: { tid: u.tid, bank: "standard-bank", mid: u.merchantNo || "" } }); };
  // Opened from the POS's "Assign" (#card-assign=<TID>): once the tills are in.
  const [assignDone, setAssignDone] = useState(false);
  useEffect(() => {
    if (!assignTid || assignDone || !stores) return;
    setAssignDone(true);
    const u = open.find((x) => x.tid === assignTid);
    setForm({ mode: "add", prefill: { tid: assignTid, bank: "standard-bank", mid: u?.merchantNo || "" } });
  }, [assignTid, assignDone, stores, open]);/*@end useTerminalSettingsEngine*/
  return {
    stores, setStores, loadErr, setLoadErr, form, setForm, confirmRetire, setConfirmRetire, busy, setBusy, msg, setMsg, unassigned, setUnassigned,
    registry, groups, nowMs, today, rows, call, base, open, assign, assignDone, setAssignDone,
  };
}

export function useTerminalFormEngine({ mode, base, prefill = null, stores, groups, today, busy, onSubmit, onCancel }) {/*@lift useTerminalFormEngine*/
  // `prefill`: an unassigned SimplyBLU terminal being assigned (portalAssign.js).
  const [tid, setTid] = useState(mode === "edit" ? base.tid : (prefill?.tid || ""));
  const [storeId, setStoreId] = useState(base?.storeId || "");
  const [tillId, setTillId] = useState(base?.tillId || "");
  const [label, setLabel] = useState(base?.label || "");
  const [mid, setMid] = useState(mode === "replace" ? "" : (base?.mid || prefill?.mid || ""));
  const [capture, setCapture] = useState(base ? captureMode(base) : "both");
  const [bank, setBank] = useState(base ? terminalBank(base) : (prefill?.bank || "fnb"));
  // "" = today (the server stamps the moment of the add, as it always has).
  const [fromDate, setFromDate] = useState("");

  const store = stores.find((s) => s.storeId === storeId);
  const tills = store ? store.tills : [];
  const tidOk = TID_PATTERN.test(tid);
  const ready = tidOk && storeId && tills.some((t) => t.tillId === tillId) && label.trim();

  const submit = (e) => {
    e.preventDefault();
    if (!ready || busy) return;
    onSubmit({
      tid, storeId, tillId, label: label.trim(), mid: mid.trim(), capture,
      // An FNB machine's request is what it always was (absent = FNB); the
      // bank rides only when Standard Bank is picked, or is being picked away.
      ...(bank !== "fnb" || (base && terminalBank(base) !== "fnb") ? { bank } : {}),
      // Sent only when a day EARLIER than today was picked; today is the
      // server's own stamp, to the second.
      ...(mode === "add" && fromDate && fromDate !== today ? { activeFromDate: fromDate } : {}),
    });
  };/*@end useTerminalFormEngine*/
  return {
    tid, setTid, storeId, setStoreId, tillId, setTillId, label, setLabel, mid, setMid, capture, setCapture, bank, setBank, fromDate, setFromDate, store,
    tills, tidOk, ready, submit,
  };
}

export function useMoveFormEngine({ base, stores, busy, onSubmit, onCancel }) {/*@lift useMoveFormEngine*/
  const [storeId, setStoreId] = useState("");
  const [tillId, setTillId] = useState("");
  const [label, setLabel] = useState("");
  const [labelTyped, setLabelTyped] = useState(false);
  const [when, setWhen] = useState(() => sastInputValue(serverNowMs()));
  const store = stores.find((s) => s.storeId === storeId);
  const tills = store ? store.tills : [];
  const atMs = sastInputMs(when);
  const ready = storeId && tills.some((t) => t.tillId === tillId) && label.trim() && Number.isFinite(atMs);
  const pickTill = (id) => {
    setTillId(id);
    const name = tills.find((t) => t.tillId === id)?.name;
    // Suggested from the till picked, until the owner types their own.
    if (!labelTyped) setLabel(name ? `${storeId === "pe" ? "Marathon" : store.label} ${name}`.slice(0, 40) : "");
  };/*@end useMoveFormEngine*/
  return {
    storeId, setStoreId, tillId, setTillId, label, setLabel, labelTyped, setLabelTyped, when, setWhen, store, tills, atMs, ready, pickTill,
  };
}

export function makeMoveSubmit({ ready, busy, onSubmit, base, storeId, tillId, label, atMs }) {
  return /*@lift makeMoveSubmit*/(e) => { e.preventDefault(); if (ready && !busy) onSubmit({ tid: base.tid, storeId, tillId, label: label.trim(), effectiveFrom: atMs }); }/*@end makeMoveSubmit*/;
}

export function makeSaveMove({ call, stores }) {
  return /*@lift makeSaveMove*/(t) => call({ action: "move", terminal: t },
            `${t.tid} is on ${storeName(stores, t.storeId)} ${tillName(stores, t.storeId, t.tillId)} from ${sastWhen(t.effectiveFrom)} SAST.`)/*@end makeSaveMove*/;
}

export function makeSaveTerminal({ form, call }) {
  return /*@lift makeSaveTerminal*/(t) => {
            if (form.mode === "replace") {
              call({ action: "replace", oldTid: form.tid, terminal: { tid: t.tid, label: t.label, mid: t.mid, capture: t.capture, ...(t.bank ? { bank: t.bank } : {}) } },
                `${form.tid} is retired and ${t.tid} now takes its till.`);
            } else {
              call({ action: form.mode, terminal: t }, form.mode === "add" ? `${t.tid} added.` : `${t.tid} saved.`);
            }
          }/*@end makeSaveTerminal*/;
}
