// ─── ENGINE of PrintedBarcodeCapture.jsx ───
// Moved out of PrintedBarcodeCapture.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// usePrintedBarcodeEngine: reading and checking the barcode printed on a perfume box
import { useEffect, useRef, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { prepareLabelPhoto } from "../../utils/labelPhoto";
import { decodeFrames, readPrintedDigits } from "../../utils/barcodeDecode";
import { normalisePrintedBarcode, PRINTED_ALREADY, PRINTED_CONFLICT, PRINTED_SIZE_MISMATCH, PRINTED_INVALID } from "../../utils/eanBarcode";
import { inspectPrintedBarcode } from "../stock/printedBarcodeStore";

/*@lift core1*/

const readStyleCodeLabelFn = httpsCallable(functions, "readStyleCodeLabel");/*@end core1*/

export {
  readStyleCodeLabelFn,
};

export function usePrintedBarcodeEngine({
  productId = null, products = [], value = null,
  onCapture, onClear, onUseAuto = null, usingAuto = false, busy = false,
}) {/*@lift usePrintedBarcodeEngine*/
  const [cameraOpen, setCameraOpen] = useState(false);
  const [working, setWorking] = useState(null);   // null | "decoding" | "digits" | "checking"
  const [note, setNote] = useState(null);         // { tone, text }
  const [conflict, setConflict] = useState(null); // { code, otherProductId }
  const [typed, setTyped] = useState("");
  const fileRef = useRef(null);

  // ── A CAPTURE BELONGS TO THE MOMENT IT WAS STARTED ────────────────────────
  // Decoding a burst and reading the index both take real time, during which
  // the operator can change category, close the flow or navigate to another
  // product. A result arriving after that must NOT call onCapture: it would
  // write a perfume's EAN onto whatever the form has become — and for a sized
  // product that means a one-size code on a product whose real sizes are "9"
  // and "10". Each run takes a token; only the current token may report.
  // (Codex review, PR #340.)
  const runRef = useRef(0);
  const liveRef = useRef(true);
  useEffect(() => {
    liveRef.current = true;
    return () => { liveRef.current = false; runRef.current++; };
  }, []);
  // Switching to a different product invalidates anything still in flight and
  // clears the surface, so a verdict about product A can never be shown — or
  // captured — against product B.
  useEffect(() => {
    runRef.current++;
    setNote(null);
    setConflict(null);
    setWorking(null);
    setTyped("");
  }, [productId]);
  const beginRun = () => ++runRef.current;
  const isCurrent = (token) => liveRef.current && runRef.current === token;

  const nameOf = (id) => {
    const p = (products || []).find((x) => x && x.id === id);
    return p && p.name ? p.name : id;
  };

  // ── THE INDEX CHECK — before anything is written, and before the operator
  //    moves on. /barcodes/$code is CREATE-ONLY at the rules layer, so a code
  //    already in the index cannot be overwritten; attempting it fails
  //    SILENTLY. Read it, and let what is there decide.
  // `noteOnSuccess` survives the accept. Setting a note BEFORE calling accept
  // did not work: the free-slot path clears the note, so the warning that a
  // reading came from OCR'd digits rather than the decoded bars — the one that
  // tells the operator to check it against the box — was wiped before it could
  // be read. Found by writing the ladder tests. (CodeRabbit, PR #340.)
  const accept = async (code, token = beginRun(), noteOnSuccess = null) => {
    setWorking("checking");
    try {
      const verdict = await inspectPrintedBarcode(code, productId);
      // Superseded or unmounted while the index was being read — drop it
      // silently. Reporting a stale verdict is worse than reporting nothing.
      if (!isCurrent(token)) return;
      if (verdict.kind === PRINTED_CONFLICT) {
        // The same printed code on two records means one physical product
        // exists twice in the catalogue. That is a duplicate, and it is
        // resolved where duplicates are resolved — not by writing more rows.
        setConflict({ code, otherProductId: verdict.otherProductId });
        setNote(null);
        return;
      }
      setConflict(null);
      if (verdict.kind === PRINTED_SIZE_MISMATCH) {
        // Ours, but the index points it at a different size. "Already
        // registered" would be a lie: the code resolves, to the wrong stock
        // cell. It cannot be corrected from here (create-only), so it is
        // surfaced rather than swallowed. (Codex review, PR #340.)
        setNote({ tone: "red", text:
          `${code} is already in the barcode index for this product but points at size ` +
          `“${verdict.indexedSize}”, not one-size. Scanning it would touch the wrong stock. ` +
          `An admin must reconcile that entry before this code can be used.` });
        return;
      }
      if (verdict.kind === PRINTED_INVALID) {
        setNote({ tone: "red", text: `“${code}” is not a valid printed barcode.` });
        return;
      }
      if (verdict.kind === PRINTED_ALREADY) {
        setNote({ tone: "green", text: `${code} is already registered to this product — nothing to do.` });
      } else {
        setNote(noteOnSuccess);
      }
      onCapture(code);
    } catch (err) {
      // A failed READ must not be reported as a free slot: accepting here
      // would send a code to a create-only write that may be denied silently.
      if (!isCurrent(token)) return;
      setNote({ tone: "red", text: `Could not check ${code} against the barcode index (${err?.message || err}). Try again in a moment.` });
    } finally {
      if (isCurrent(token)) setWorking(null);
    }
  };

  const processFrames = async (frames) => {
    const token = beginRun();
    setNote(null);
    setConflict(null);
    setWorking("decoding");
    try {
      const decoded = await decodeFrames(frames);
      if (!isCurrent(token)) return;
      if (decoded.ok) { await accept(decoded.code, token); return; }

      // No frame's SYMBOL read. Fall back to the printed digits — one vision
      // call, image-hash cached, and its answer faces the same check digit.
      setWorking("digits");
      const digits = await readPrintedDigits(frames, readStyleCodeLabelFn);
      if (!isCurrent(token)) return;
      if (digits.ok) {
        await accept(digits.code, token, {
          tone: "amber",
          text: "The bars would not read, so this came from the printed number under them — check it against the box before continuing.",
        });
        return;
      }
      setNote({ tone: "amber", text: `${decoded.message} ${digits.message}` });
    } catch (err) {
      if (!isCurrent(token)) return;
      setNote({ tone: "red", text: `Could not read that barcode (${err?.message || err}) — type it from the box instead.` });
    } finally {
      if (isCurrent(token)) setWorking((w) => (w === "checking" ? w : null));
    }
  };

  // Single-photo fallback for when the live stream is unavailable — the same
  // downscale budget as the burst (utils/labelPhoto.js).
  const handlePhoto = async (e) => {
    const file = e.target.files && e.target.files[0];
    e.target.value = "";
    if (!file) return;
    // Downscaling is an await too, so this path takes a token like every other
    // one. It only covers the PREPARATION step — processFrames begins its own
    // run — but without it a stale error note could land on a surface the
    // operator has already moved on from. (CodeRabbit, PR #340.)
    const token = beginRun();
    setWorking("decoding");
    try {
      const photo = await prepareLabelPhoto(file);
      if (!isCurrent(token)) return;
      await processFrames([photo]);
    } catch (err) {
      if (!isCurrent(token)) return;
      setNote({ tone: "red", text: `Could not read that photo (${err?.message || err}) — type the number instead.` });
      setWorking(null);
    }
  };

  const applyTyped = async () => {
    if (working || busy) return;
    const result = normalisePrintedBarcode(typed);
    if (!result.ok) { setNote({ tone: "red", text: result.message }); return; }
    setTyped("");
    setNote(null);
    await accept(result.code);
  };

  const label = { fontSize: 11, fontWeight: 800, letterSpacing: ".07em", textTransform: "uppercase",
                  color: "rgba(233,238,255,.5)", marginBottom: 8 };/*@end usePrintedBarcodeEngine*/
  return {
    cameraOpen, setCameraOpen, working, setWorking, note, setNote, conflict, setConflict, typed, setTyped, fileRef, runRef, liveRef, beginRun, isCurrent,
    nameOf, accept, processFrames, handlePhoto, applyTyped, label,
  };
}
