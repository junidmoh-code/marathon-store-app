// ─── ENGINE of CardSlipScreen.jsx ───
// Moved out of CardSlipScreen.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useCardSlipEngine: which tills this account sends the card slip for, and whether today's is in
// useTillSlipEngine: one till's slip: photos, total and the send
import { useEffect, useMemo, useState, useRef } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { usePermissions } from "../PermissionsContext";
import { serverNowMs } from "../../utils/serverTime";
import { describeCallableError, receiptOf } from "./captureFailure";
import { preparePhoto } from "./slipPhoto";
import { payloadRefusal } from "./photoIntake";
import { slipTills } from "./slipScope";
import { peekSlipTerminals, subscribeSlipTerminals, isSlipTerminalsLive, peekServerTills, subscribeServerTills, fetchServerTills } from "./slipTerminals";

/*@lift core1*/

// Two minutes, not five: the server keeps a slip in about a second, so a send
// still going after two is a connection that has died — and the person should
// be told "Not sent" while they are still standing there, not five minutes on.
const cardBatchCaptureFn = httpsCallable(functions, "cardBatchCapture", { timeout: 120000 });/*@end core1*/
/*@lift core2*/

const dayLabel = (ms) => new Date(ms).toLocaleDateString("en-ZA", {
  timeZone: "Africa/Johannesburg", weekday: "long", day: "numeric", month: "long" });
const clockOf = (ms) => new Date(ms).toLocaleTimeString("en-ZA", {
  timeZone: "Africa/Johannesburg", hour: "2-digit", minute: "2-digit", hour12: false });
// THE TRADING DAY, as the server files slips (functions/lib/card-staff-slip-log.cjs):
// before 06:00 SAST it is still the evening before.
const SAST_MS = 2 * 60 * 60 * 1000;
const tradingDayMs = (ms) => (new Date(ms + SAST_MS).getUTCHours() < 6 ? ms - 7 * 60 * 60 * 1000 : ms);
const ymdOf = (ms) => new Date(ms + SAST_MS).toISOString().slice(0, 10);

/** A refusal always reads as a sentence. */
const reasonOf = (r) => (typeof r?.reason === "string" && r.reason.trim())
  ? r.reason
  : "The slip was not sent, and no reason came back. Try again.";/*@end core2*/
/*@lift core3*/

// live: the till drawn is confirmed by the live registry. Until then the form
// can be filled in (photo, total) but not sent.
// sent: the server's answer for today — { at } when today's slip is in, null
// when it is not, undefined when not known.
// The most photos a Standard Bank report is sent in (server: SB_SLIP_MAX_PHOTOS).
const SB_MAX_PHOTOS = 6;/*@end core3*/

export {
  cardBatchCaptureFn, dayLabel, clockOf, SAST_MS, tradingDayMs, ymdOf, reasonOf, SB_MAX_PHOTOS,
};

export function useCardSlipEngine({ onExit }) {/*@lift useCardSlipEngine*/
  const { permRecord, user } = usePermissions();
  const uid = user?.uid || null;

  // The registry: which machine stands at this account's till. Drawn at once
  // from what the home screen already fetched (or this device's last copy),
  // then kept live (slipTerminals.js). null = nothing known yet.
  const [terminals, setTerminals] = useState(() => peekSlipTerminals());
  // Live = this session has heard the registry itself, not only the device copy.
  const [live, setLive] = useState(() => isSlipTerminalsLive());
  useEffect(() => subscribeSlipTerminals((v) => { setTerminals(v); setLive(isSlipTerminalsLive()); }), []);
  // The same answer over HTTP, which no big download can queue in front of.
  const [serverTills, setServerTills] = useState(() => peekServerTills(uid));
  useEffect(() => subscribeServerTills(uid, setServerTills), [uid]);
  // The clock is read again every minute while the screen is open, so the
  // date, and whether the server's answer is today's, follow 06:00.
  const [, setTick] = useState(0);
  useEffect(() => { const id = setInterval(() => setTick((n) => n + 1), 60000); return () => clearInterval(id); }, []);
  const nowMs = serverNowMs();
  const fromRegistry = useMemo(() => (terminals === null ? null : slipTills(terminals, permRecord, nowMs)), [terminals, permRecord, nowMs]);
  // Live registry first; else the server's live answer; else whatever this
  // device last knew. Submit is open once EITHER live answer is in.
  const tills = live ? fromRegistry : serverTills?.live ? serverTills.tills : (serverTills?.tills ?? fromRegistry);
  const confirmed = live || serverTills?.live === true;
  // TODAY'S SLIP IS IN — only from the server's live answer this session; the
  // device copy may be yesterday's. undefined = not known (yet).
  // An answer for another trading day (the screen left open past 06:00) says
  // nothing about today: it is set aside and the server asked again.
  const todayYmd = ymdOf(tradingDayMs(nowMs));
  const answerIsToday = serverTills?.live === true && (!serverTills.dayYmd || serverTills.dayYmd === todayYmd);
  const sentByTid = useMemo(() => {
    if (!answerIsToday) return {};
    return Object.fromEntries((serverTills.tills || []).filter((t) => t && t.sent !== undefined).map((t) => [t.tid, t.sent]));
  }, [serverTills, answerIsToday]);
  const day = tradingDayMs(nowMs);
  const recheck = () => { if (uid) fetchServerTills(uid, { force: true }); };
  const stale = serverTills?.live === true && !!serverTills.dayYmd && serverTills.dayYmd !== todayYmd;
  useEffect(() => { if (stale && uid) fetchServerTills(uid, { force: true }); }, [stale, uid]);/*@end useCardSlipEngine*/
  return {
    permRecord, user, uid, terminals, setTerminals, live, setLive, serverTills, setServerTills, setTick, nowMs, fromRegistry, tills, confirmed, todayYmd,
    answerIsToday, sentByTid, day, recheck, stale,
  };
}

export function useTillSlipEngine({ till, live = true, sent, onSent = () => {} }) {/*@lift useTillSlipEngine*/
  const photoFirst = till.photoFirst === true;
  // A till whose day comes from SimplyBLU (Junid, 8 Nov 2026): nothing is
  // asked of the person. The slip stays possible, only as an optional backup.
  const portal = till.portal === true;
  const [backup, setBackup] = useState(false);
  const [photos, setPhotos] = useState([]);          // [{ base64 }] once attached
  const photo = photos[0] || null;
  const [text, setText] = useState("");
  const [phase, setPhase] = useState("form");         // form | attaching | sending | sent
  const [error, setError] = useState(null);           // why the last send was NOT sent
  const [receipt, setReceipt] = useState(null);       // the server's { at, dayYmd } for "Sent"
  // Only the LATEST pick may land: a slow decode of an earlier photo must never
  // replace the one picked after it.
  const attachSeq = useRef(0);

  // add: a Standard Bank report's next piece; otherwise the photo is replaced.
  const onPhoto = async (e, { add = false } = {}) => {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    const seq = ++attachSeq.current;
    setError(null);
    setPhase("attaching");
    const room = photoFirst ? SB_MAX_PHOTOS - (add ? photos.length : 0) : 1;
    // More photos than there is room for are REFUSED, never quietly cut: a
    // dropped section is a report read short (CodeRabbit, #862).
    if (photoFirst && files.length > room) {
      setPhase("form");
      setError(`At most ${SB_MAX_PHOTOS} photos of the report can be sent${add && photos.length ? ` — ${photos.length} are already attached` : ""}. Shoot the roll in fewer, wider frames.`);
      return;
    }
    const ready = [];
    let refusal = null;
    for (const f of files.slice(0, Math.max(1, room))) {
      const out = await preparePhoto([f]);
      if (out.refusal) { refusal = out.refusal; break; }
      ready.push(out.photo);
    }
    if (seq !== attachSeq.current) return;
    setPhase("form");
    if (refusal) { setError(refusal); return; }
    const next = add ? [...photos, ...ready] : ready;
    const tooBig = payloadRefusal(next);
    if (tooBig) { setError(tooBig); return; }
    setPhotos(next);
  };

  const figure = text.trim();
  const busy = phase === "sending" || phase === "attaching";
  // THE PHOTO IS ALWAYS ACCEPTED (Junid, 27 Nov 2026 — "Till 2 must never
  // break again"): a Standard Bank photo till ASKS for today's card total (it
  // is the day's figure until the report is read, and the fallback when the
  // photo cannot be read) but never blocks the photo on it — on a typed-total
  // till too (CodeRabbit, #1022): the server keeps and reads a photo alone.
  const needsFigure = false;
  const offersFigure = till.typed === true || photoFirst || portal;
  const canSend = !!photo && (!needsFigure || figure !== "") && !busy && live;

  const submit = async () => {
    if (!canSend) return;
    setError(null);
    setPhase("sending");
    try {
      const { data } = await cardBatchCaptureFn({
        action: "slip", pickedTid: till.tid, photos: photos.map((p) => ({ base64: p.base64 })),
        ...(offersFigure && figure !== "" ? { declaredTotal: figure } : {}),
      });
      const kept = receiptOf(data);
      if (!kept) {
        // A refusal in the server's words; an "ok" with no receipt is not a
        // slip the server has said it kept, so it is not "Sent" either.
        if (data?.ok === true) console.error("cardBatchCapture slip: ok without a receipt", data);
        setPhase("form");
        setError(data?.ok === true ? "The server did not confirm it kept the slip." : reasonOf(data));
        return;
      }
      setReceipt(kept);
      setPhotos([]);
      setText("");
      setPhase("sent");
      onSent();
    } catch (err) {
      const online = typeof navigator === "undefined" ? true : navigator.onLine !== false;
      const failure = describeCallableError(err, { online });
      console.error(failure.logLine, err);
      setPhase("form");
      setError(failure.message);
      // The upload may still have landed after the phone gave up: ask the
      // server, so "Today's slip is in" says so before she sends it twice.
      onSent();
    }
  };/*@end useTillSlipEngine*/
  return {
    photoFirst, portal, backup, setBackup, photos, setPhotos, photo, text, setText, phase, setPhase, error, setError, receipt, setReceipt, attachSeq,
    onPhoto, figure, busy, needsFigure, offersFigure, canSend, submit,
  };
}
