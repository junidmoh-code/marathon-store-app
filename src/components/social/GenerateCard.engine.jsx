// ─── ENGINE of GenerateCard.jsx ───
// Moved out of GenerateCard.jsx word for word by scripts/diag/newapp/lift.mjs (S145-REDESIGN).
// Made by the lifter: do not edit. The old screen and the new app both run THIS code. The text
// between "@lift" and "@end" is the original; src/engine/lift.test.js proves nothing changed.
// useGenerateEngine: choosing what to generate, and the one paid run
import { useMemo, useState } from "react";
import { httpsCallable } from "firebase/functions";
import { functions } from "../../firebase";
import { POST_KINDS } from "./socialCore";

/*@lift core1*/

// The Generate tab's own labels for FORMATS ["feed","story","reel"] — kept
// here rather than in socialCore.js because the wording ("Reel — video, made
// from a still") is a UI decision, not shared vocabulary.
const FORMAT_INFO = {
  feed:  { label: "Feed post", hint: "The square-ish 4:5 card, in the main grid." },
  story: { label: "Story", hint: "Vertical, one item, gone in 24 hours — no caption, everything is on the artwork." },
  reel:  { label: "Reel", hint: "Vertical video. Made from a still here; the video is encoded when it's actually sent." },
};

const generateCall = httpsCallable(functions, "generateSocialPosts");

// A run makes at most four posts — the function's own ceiling, restated so the
// UI cannot offer a tap the function will refuse.
const MAX_KINDS = 4;

// ── IN-FLIGHT GENERATION, HELD OUTSIDE THE COMPONENT ─────────────────────────
// The same lesson AiStudioCard learned the hard way: a ref guards a double TAP
// but not a double MOUNT, and this card lives inside a tab that unmounts when
// Junid switches to the Queue to watch for the result. A module-level flag
// survives that, so a 90-second run cannot be started twice and billed twice.
let runInFlight = false;/*@end core1*/

export {
  FORMAT_INFO, generateCall, MAX_KINDS, runInFlight,
};

export function useGenerateEngine({ products = [], onNotice, notice, onGenerated }) {/*@lift useGenerateEngine*/
  const [picked, setPicked] = useState(["single"]);
  const [style, setStyle] = useState("house");
  const [format, setFormat] = useState("feed");
  const [platforms, setPlatformSel] = useState({ instagram: true, facebook: true, tiktok: false });
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState(null);

  // "New arrivals" is a carousel of existing photographs — the one kind that
  // is not one composed image, so it cannot be a story (one item, no
  // carousel on the API) or a reel (one video). Offered only for feed.
  const kindChoices = format === "feed" ? POST_KINDS : POST_KINDS.filter((k) => k.key !== "new_arrivals");

  const setFormatChecked = (next) => {
    setFormat(next);
    if (next !== "feed") setPicked((cur) => cur.filter((k) => k !== "new_arrivals"));
  };

  const cost = useMemo(
    () => picked.reduce((s, k) => s + (POST_KINDS.find((p) => p.key === k)?.costUSD || 0), 0),
    [picked]
  );

  const toggleKind = (key) => {
    setPicked((cur) => {
      if (cur.includes(key)) return cur.filter((k) => k !== key);
      if (cur.length >= MAX_KINDS) return cur;
      return [...cur, key];
    });
  };

  const run = async () => {
    if (runInFlight || !picked.length) return;
    runInFlight = true;
    setBusy(true);
    setReport(null);
    try {
      const res = await generateCall({ kinds: picked, style, platforms, format });
      const d = res.data || {};
      setReport(d);
      const made = (d.created || []).length;
      if (made) {
        onNotice({ kind: "ok", text: `Made ${made} post${made === 1 ? "" : "s"} — they're waiting for you in the queue.` });
      } else {
        onNotice({ kind: "err", text: "Nothing could be made — see the reasons below." });
      }
    } catch (err) {
      onNotice({ kind: "err", text: `Generation failed: ${err?.message || err}` });
    } finally {
      runInFlight = false;
      setBusy(false);
    }
  };/*@end useGenerateEngine*/
  return {
    picked, setPicked, style, setStyle, format, setFormat, platforms, setPlatformSel, busy, setBusy, report, setReport, kindChoices, setFormatChecked,
    cost, toggleKind, run,
  };
}
