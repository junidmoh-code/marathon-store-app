// ─── ENGINE of CardReconScreen.jsx ───
// Moved out of CardReconScreen.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useCardReconEngine: the card machines of this account's section: registry, arrivals, today's card sales and the capture
import { useEffect, useMemo, useRef, useState } from "react";
import { ref as dbRef, onValue, query, orderByChild, limitToLast, startAt } from "firebase/database";
import { httpsCallable } from "firebase/functions";
import { database, functions, auth } from "../../firebase";
import { isSuperAdmin as isSuperAdminEmail } from "../../config/superAdmins";
import { describeCallableError } from "./captureFailure";
import { preparePhoto } from "./slipPhoto";
import { serverNowMs, saDateStringAt } from "../../utils/serverTime";
import { emailedArrivals, refusedArrivals, handCaptures, rememberHandCapture, tillsWithCardLegs, daySummary } from "./todaysArrivals";
import { captureableCards, cardsBySection } from "./terminalRegistry";
import { useMySections } from "../../utils/useMySections";
import { takeAssignRequest } from "./portalAssign";

/*@lift core1*/

const cardBatchCaptureFn = httpsCallable(functions, "cardBatchCapture", { timeout: 300000 });

// A bounded tail, never the whole node: /card_batch_intake grows by a row per
// message for ever, and this runs on a handset on shop wifi. The tail has to
// cover several DAYS of arrivals, so it is sized against the estate rather than
// pinned to the four terminals that existed when it was written: six machines
// reporting once a day fill 25 rows in four days, and each added machine eats
// into that. 60 keeps a week's arrivals in view with room for the estate to
// grow again, and is still a tail rather than the node.
const INTAKE_FEED_SIZE = 60;

// The day key has to move on its own — a phone left on the counter through
// midnight must clear its ticks without being touched.
const DAY_ROLL_MS = 60 * 1000;/*@end core1*/
/*@lift core2*/

/**
 * A refusal always reads as a sentence.
 *
 * The server's own reason is shown verbatim — it is written for the person
 * holding the slip — but a response that refuses without one must not render as
 * an empty red box, which says nothing and looks like a bug in the screen
 * rather than an answer about the slip.
 */
const reasonOf = (r) => (typeof r?.reason === "string" && r.reason.trim())
  ? r.reason
  : "The slip was not recorded, and no reason came back. Try again.";/*@end core2*/
/*@lift core3*/

const dayLabel = (ms) => new Date(ms).toLocaleDateString("en-ZA", {
  timeZone: "Africa/Johannesburg", weekday: "long", day: "numeric", month: "long" });/*@end core3*/

export {
  cardBatchCaptureFn, INTAKE_FEED_SIZE, DAY_ROLL_MS, reasonOf, dayLabel,
};

export function useCardReconEngine({ onExit }) {/*@lift useCardReconEngine*/
  // ── THE SETTINGS SHEET IS JUNID'S ALONE ────────────────────────────────────
  // The same account the card-recon reports are gated to. Hiding the icon is
  // convenience; the callable refuses everyone else regardless.
  const isOwner = isSuperAdminEmail(auth.currentUser?.email);
  // The POS's "Assign" on an unassigned SimplyBLU terminal opens the sheet on it.
  // Taken on EVERY device (it restores the device's own role); acted on only for Junid.
  const [assignTid] = useState(() => { const t = takeAssignRequest(); return isOwner ? t : null; });
  const [settingsOpen, setSettingsOpen] = useState(() => !!assignTid);

  // ── the registry: which machines exist, and what each till is called ──
  const [terminals, setTerminals] = useState(null);   // null = loading
  useEffect(() => {
    const off = onValue(dbRef(database, "config/cardTerminals"),
      (snap) => setTerminals(snap.val() || {}),
      () => setTerminals({}));
    return () => off();
  }, []);

  // ── what the mailbox recorded: the tick for the three that email ──
  const [intake, setIntake] = useState(undefined);    // undefined = loading, null = unreadable
  useEffect(() => {
    const off = onValue(
      query(dbRef(database, "card_batch_intake"), orderByChild("at"), limitToLast(INTAKE_FEED_SIZE)),
      (snap) => setIntake(snap.val() || {}),
      (err) => { setIntake(null); console.warn("card recon: intake read failed", err?.code || err); });
    return () => off();
  }, []);

  // THE SERVER'S CLOCK, not the device's, and re-read while the screen sits
  // open so the ticks clear at midnight on their own.
  const [nowMs, setNowMs] = useState(() => serverNowMs());
  useEffect(() => {
    const id = setInterval(() => setNowMs(serverNowMs()), DAY_ROLL_MS);
    return () => clearInterval(id);
  }, []);
  const today = saDateStringAt(nowMs);

  // ── THE DAY'S CARD LEGS, PER TILL — a till with none is clean, unwaited ────
  // ONE bounded read: /pos/paymentEvents from SA midnight on, by the `at`
  // index the reconciliation itself uses. Never the node. Until it answers,
  // nobody is called clean for want of sales (cardTills stays null).
  const [cardTills, setCardTills] = useState(null);
  useEffect(() => {
    const dayStartMs = Date.parse(`${today}T00:00:00+02:00`);
    if (!Number.isFinite(dayStartMs)) return undefined;
    setCardTills(null);
    const off = onValue(
      query(dbRef(database, "pos/paymentEvents"), orderByChild("at"), startAt(dayStartMs)),
      (snap) => setCardTills(tillsWithCardLegs(snap.val())),
      (err) => { setCardTills(null); console.warn("card recon: payment read failed", err?.code || err); });
    return () => off();
  }, [today]);

  // Hand captures are remembered per device (see todaysArrivals.js); this is
  // state rather than a read-through so a fresh capture ticks immediately.
  const [mine, setMine] = useState(() => handCaptures(saDateStringAt(serverNowMs())));
  useEffect(() => setMine(handCaptures(today)), [today]);

  // Tills whose photo went in the background way this session — their tick
  // means "received", never "read".
  const [received, setReceived] = useState(() => new Set());
  // tid → { phase: "busy" | "failed", reason, canReplace }
  const [work, setWork] = useState({});
  // The photo of the last attempt, kept only so "replace the earlier capture"
  // does not ask for it to be taken again.
  const lastPhoto = useRef({});
  // …and the typed total that went with it, so the replace carries it too.
  const lastTyped = useRef({});

  // ── THE CHOOSER — open under ONE card at a time, or none ──────────────────
  const [chooserFor, setChooserFor] = useState(null);   // tid | null

  // ── JUNID'S TYPED TOTAL — one flow at a time: its till, photo and text ──────
  // photo: null | { base64 } once attached (already decoded and downscaled).
  const [typed, setTyped] = useState(null);             // { tid, photo, text } | null
  const [attaching, setAttaching] = useState(false);
  // Every attach gets a number; only the LATEST may land. A slow decode of an
  // earlier pick must never replace the photo picked after it. (CodeRabbit, PR #650.)
  const attachSeq = useRef(0);

  // A RETIRED MACHINE HAS NO CARD. Which ones those are, and the order the rest
  // are drawn in, is the registry module's decision — see terminalRegistry.js.
  //
  // …AND A TILL IN ANOTHER SECTION HAS NO CARD FOR THIS VIEWER. Which section a
  // till's store is in comes from the network registry; which sections this
  // account (or this enrolled device) works in from useMySections. The cards
  // are grouped by section, and the callable refuses the rest regardless.
  const { sections, registry } = useMySections();
  const cardGroups = useMemo(
    () => cardsBySection(captureableCards(terminals), registry, sections),
    [terminals, registry, sections]);
  const terminalList = useMemo(() => cardGroups.flatMap((g) => g.cards), [cardGroups]);

  const arrived = useMemo(() => {
    const byEmail = emailedArrivals(intake, today, saDateStringAt);
    for (const tid of mine) byEmail.add(tid);
    return byEmail;
  }, [intake, today, mine]);

  // ── A REFUSED REPORT IS NEITHER A TICK NOR A SILENCE ──────────────────────
  // It used to be a silence: `arrived` takes recorded rows only — rightly — so
  // a refused report left the card showing the same camera glyph as a till
  // that had not reported at all. Marathon Till 1's refusal on 19 Sept 2026
  // was invisible all day for exactly that reason, while the server's own
  // sentence explaining it sat unread in the feed. See refusedArrivals.
  const refused = useMemo(
    () => refusedArrivals(intake, today, saDateStringAt),
    [intake, today]);

  // Each card's state and the line at the top — see daySummary. Junid,
  // 15 Oct 2026: "waiting for 4, 2 clean", then "6 clean" once the four are in;
  // a till with no card sales is never waited for.
  const summary = useMemo(
    () => daySummary(terminalList, { arrived, cardTills }),
    [terminalList, arrived, cardTills]);

  const setPhase = (tid, value) => setWork((prev) => {
    const next = { ...prev };
    if (value) next[tid] = value; else delete next[tid];
    return next;
  });

  // ── THE CAPTURE, START TO FINISH, WITH NOTHING IN BETWEEN ──────────────────
  // extract → submit, in one go. The old screen parked the draft and asked the
  // manager to confirm the figures it had read; the figures are no longer shown,
  // so there is nothing to confirm. The callable is untouched: the same two
  // actions, the same payload one photo makes, the same refusals.
  const send = async (tid, base64, correction, declaredTotal) => {
    // ── A PHOTO IS RECEIVED, NOT READ, WHILE THE MANAGER WAITS ────────────────
    // Junid, 7 Oct 2026: the submit answers "Received" at once and the reading
    // happens on the server afterwards, with retries. The manager is told
    // nothing about how it went — not a figure, not a verdict, not even whether
    // it read. The ONE exception is Junid's typed total, which is checked
    // against the photo while he holds the phone (below).
    if (!declaredTotal) {
      setPhase(tid, { phase: "busy", sending: true });
      try {
        const { data } = await cardBatchCaptureFn({ action: "receive", pickedTid: tid, photos: [{ base64 }] });
        // A refusal here is never about the slip — it is a till this account
        // cannot capture (another section, set to email only), said in the
        // server's own words.
        if (!data?.ok) { setPhase(tid, { phase: "failed", reason: reasonOf(data) }); return; }
        rememberHandCapture(tid, today);
        setMine((prev) => new Set(prev).add(tid));
        setReceived((prev) => new Set(prev).add(tid));
        setPhase(tid, { phase: "received" });
        delete lastPhoto.current[tid];
      } catch (err) {
        // The photo did not reach the server — that, and only that, is worth
        // telling the manager, because sending it again is the fix.
        const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
        const failure = describeCallableError(err, { online });
        console.error(failure.logLine, err);
        setPhase(tid, { phase: "failed", reason: failure.message });
      }
      return;
    }
    setPhase(tid, { phase: "busy" });
    try {
      const { data } = await cardBatchCaptureFn({
        action: "extract", pickedTid: tid, photos: [{ base64 }],
        // Junid's typed total, as typed; the server parses, gates and records it.
        ...(declaredTotal ? { declaredTotal } : {}),
        // ONE PHOTO IS A SUMMARY. It always was: the screen this replaced sent
        // `summaryOnly || detailPhotos.length === 0`, so a single-photo capture
        // was flagged summary-only whether or not the checkbox was ticked. The
        // record still carries the server's warning that no line-level match
        // can run for it.
        summaryOnly: true, correction,
      });
      if (!data.ok) {
        setPhase(tid, { phase: "failed", reason: reasonOf(data),
                        // The one refusal with a way out. Matched on the
                        // server's own words — widened to either half of the
                        // sentence it writes, so a re-word of one clause does
                        // not silently strand a manager with a bad capture.
                        canReplace: /already captured|resubmit as a correction/i.test(data.reason || "") });
        return;
      }
      // `{ data }`, not the envelope: a callable resolves to { data }, and
      // reading .ok off the envelope makes every submit look refused — with an
      // undefined reason, which renders as an empty red box saying nothing.
      const { data: done } = await cardBatchCaptureFn({ action: "submit", draftId: data.draftId });
      if (!done.ok) { setPhase(tid, { phase: "failed", reason: reasonOf(done) }); return; }
      rememberHandCapture(tid, today);
      setMine((prev) => new Set(prev).add(tid));
      setPhase(tid, null);
      delete lastPhoto.current[tid];
      delete lastTyped.current[tid];
      // Only THIS till's panel closes — the send is async, and Junid may have
      // opened another card's by now. (CodeRabbit, PR #650.)
      if (declaredTotal) setTyped((prev) => (prev && prev.tid === tid ? null : prev));
    } catch (err) {
      // ── THE FAILURE NAMES ITSELF ─────────────────────────────────────────
      // This used to answer EVERY thrown error with "That did not go through.
      // Check the signal and try again." — including the whole of 19 Sept
      // 2026, when the signal was fine and the OCR account was out of credit.
      // A refusal the server wrote is now shown in the server's own words; a
      // transport failure says it was the connection; anything unidentified
      // says so and is logged with its code, so it can be chased afterwards.
      // See captureFailure.js.
      const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
      const failure = describeCallableError(err, { online });
      console.error(failure.logLine, err);
      setPhase(tid, { phase: "failed", reason: failure.message,
                      // A duplicate refusal thrown as an error carries the same
                      // way out as one returned in the envelope.
                      canReplace: /already captured|resubmit as a correction/i.test(failure.message) });
    }
  };

  // A picked file → a sendable photo, or a sentence saying why not: slipPhoto.js,
  // shared with the one-till slip screen.

  // The ordinary capture: the pick IS the send — nothing stands in between.
  const onPick = (tid) => async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setChooserFor(null);
    setPhase(tid, { phase: "busy" });
    const { photo, refusal } = await preparePhoto(files);
    if (refusal) { setPhase(tid, { phase: "failed", reason: refusal }); return; }
    lastPhoto.current[tid] = photo.base64;
    delete lastTyped.current[tid];
    await send(tid, photo.base64, false);
  };

  // The typed-total path, step 1: the photo is ATTACHED, not sent.
  const onTypedPhoto = (tid) => async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setPhase(tid, null);
    const seq = ++attachSeq.current;
    setAttaching(true);
    const { photo, refusal } = await preparePhoto(files);
    if (seq !== attachSeq.current) return;   // a newer pick owns the panel (and its spinner)
    setAttaching(false);
    if (refusal) { setPhase(tid, { phase: "failed", reason: refusal }); return; }
    setTyped((prev) => (prev && prev.tid === tid ? { ...prev, photo } : prev));
  };

  // Step 3: one Submit, with both the photo and the figure — or not at all.
  const submitTyped = async () => {
    if (!typed || !typed.photo || !typed.text.trim()) return;
    const { tid, photo } = typed;
    const text = typed.text.trim();
    lastPhoto.current[tid] = photo.base64;
    lastTyped.current[tid] = text;
    await send(tid, photo.base64, false, text);
  };

  // ── A TYPED-TOTAL MACHINE — one figure, and that is the whole capture ──────
  // Trophy Till 2 cannot email and does not print its total, so there is no
  // photograph to take. Its card carries one box; this sends it. The server
  // does the rest, including deciding whether the machine really is set up this
  // way — the card is hidden from a machine that is not, and the callable
  // refuses it regardless.
  const sendTyped = async (tid, text, correction) => {
    setPhase(tid, { phase: "busy" });
    try {
      const { data } = await cardBatchCaptureFn({
        action: "typed", pickedTid: tid, declaredTotal: text, correction,
      });
      if (!data.ok) {
        setPhase(tid, { phase: "failed", reason: reasonOf(data),
                        // The one refusal with a way out, worded by the server:
                        // a figure already typed in today can be replaced.
                        canReplace: /already been typed in today|submit this one as a replacement/i.test(data.reason || "") });
        return;
      }
      const { data: done } = await cardBatchCaptureFn({ action: "submit", draftId: data.draftId });
      if (!done.ok) { setPhase(tid, { phase: "failed", reason: reasonOf(done) }); return; }
      rememberHandCapture(tid, today);
      setMine((prev) => new Set(prev).add(tid));
      setPhase(tid, null);
      delete lastTyped.current[tid];
      // Only THIS till's panel closes — another card's may have been opened
      // while this was in flight.
      setTyped((prev) => (prev && prev.tid === tid ? null : prev));
    } catch (err) {
      const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
      const failure = describeCallableError(err, { online });
      console.error(failure.logLine, err);
      setPhase(tid, { phase: "failed", reason: failure.message,
                      canReplace: /already been typed in today|submit this one as a replacement/i.test(failure.message) });
    }
  };

  const submitTypedOnly = async (tid, correction = false) => {
    const text = (typed && typed.tid === tid ? typed.text : lastTyped.current[tid] || "").trim();
    if (!text) return;
    lastTyped.current[tid] = text;
    await sendTyped(tid, text, correction);
  };/*@end useCardReconEngine*/
  return {
    isOwner, assignTid, settingsOpen, setSettingsOpen, terminals, setTerminals, intake, setIntake, nowMs, setNowMs, today, cardTills, setCardTills, mine,
    setMine, received, setReceived, work, setWork, lastPhoto, lastTyped, chooserFor, setChooserFor, typed, setTyped, attaching, setAttaching, attachSeq,
    sections, registry, cardGroups, terminalList, arrived, refused, summary, setPhase, send, onPick, onTypedPhoto, submitTyped, sendTyped,
    submitTypedOnly,
  };
}
