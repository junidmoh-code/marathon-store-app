// The small changes nav.jsx, App.jsx and packages of the shared parts need in files that belong to the lead.
// Exact text, so they can be tested before they are taken in:
//   PARTS_EDITS=1 (with vite.qa.mjs)      builds the made-up-data app with them, the files stay as they are
//   node scripts/diag/newapp/parts.edits.mjs          says for each: done, to do, or no longer fits
//   node scripts/diag/newapp/parts.edits.mjs --write  makes them
import fs from "node:fs"; import { fileURLToPath } from "node:url";
const at = (f) => fileURLToPath(new URL(`../../../${f}`, import.meta.url));
const NAV = "src/next/nav.jsx", APP = "src/next/App.jsx", CSS = "src/next/next.css"; const FILES = [NAV, APP, CSS];
/** [file, what for, old text, new text] */
export const EDITS = [
  [NAV, "FAULT TODAY: the app draws itself again without end, and the edge swipe is lost", `const full = useMemo(() => { const o = { ...stacks };`, `const full = useMemo(() => { if (tabs.every((t) => stacks[t.key])) return stacks; const o = { ...stacks };`],
  [CSS, "FAULT TODAY: a red button in an alert is drawn amber", `.nx-al__b[data-stack] { grid-auto-flow: row; }`, `.nx-al__b[data-stack] { grid-auto-flow: row; } .nx-al__b button.nx-red { color: var(--m-red) !important; }`],
  [NAV, "guard", `import { overlaysOpen, topOverlay, useOverlayCount } from "./overlays";`, `import { overlaysOpen, topOverlay, useOverlayCount } from "./overlays";\nimport { anyDirty, mayLeave, useDirty } from "./parts/leave";`],
  [NAV, "SplitView", `const ScreenCtx = createContext(`, `export const ScreenCtx = createContext(`],
  [NAV, "replace asks", `const replace = useCallback((key, params) => { moved.current = false; const t = st.current.tab;`, `const replace = useCallback((key, params) => { const t = st.current.tab; if (!mayLeave([(st.current.stacks[t] || []).slice(-1)[0]?.id], () => replace(key, params))) return; moved.current = false;`],
  [NAV, "back button, edge swipe and Android back ask", `if (list.length < 2) return false;`, `if (list.length < 2) return false;\n    if (!mayLeave([list[list.length - 1].id], () => popNow(slide))) return true;`],
  [NAV, "a tap on the open tab asks", `const popToRoot = useCallback((t = st.current.tab) => setStacks(`, `const popToRoot = useCallback((t = st.current.tab) => mayLeave((st.current.stacks[t] || []).slice(1).map((x) => x.id), () => popToRoot(t)) && setStacks(`],
  [NAV, "a tab change asks; Discard also closes the screen that held the work", `    moved.current = !open; setLeaving(null); setTabRaw(t);`, `    // A tab this person lost is left without asking.
    const mine = t !== cur.tab && tabs.some((x) => x.key === cur.tab) ? cur.stacks[cur.tab] || [] : [];
    const drop = (gone) => { setStacks((s) => { const l = s[cur.tab] || [], i = l.findIndex((x) => gone.some((g) => g === String(x.id) || g.startsWith(\`\${x.id}:\`))); return i > 0 ? { ...s, [cur.tab]: l.slice(0, i) } : s; }); setTab(t, open); };
    if (!mayLeave([...mine, ...(open ? cur.stacks[t] || [] : [])].map((x) => x.id), drop)) return undefined;
    moved.current = !open; setLeaving(null); setTabRaw(t);`],
  [NAV, "a tab change asks", `    return undefined;\n  }, [popToRoot]);`, `    return undefined;\n  }, [popToRoot, tabs]);`],
  [NAV, "Android back on a first screen with unsaved work", `const guard = useRef(false); const overlays = useOverlayCount();`, `const guard = useRef(false); const overlays = useOverlayCount(), dirty = useDirty();`],
  [NAV, "Android back on a first screen with unsaved work", `(overlaysOpen() || (s[t] || []).length > 1 || t !== f)`, `(overlaysOpen() || anyDirty() || (s[t] || []).length > 1 || t !== f)`],
  [NAV, "Android back on a first screen with unsaved work", `useEffect(arm, [arm, depth, tab, overlays]);`, `useEffect(arm, [arm, depth, tab, overlays, dirty]);`],
  [NAV, "Android back on a first screen with unsaved work", `else if (!popNow(!e.hasUAVisualTransition) && st.current.tab !== st.current.first) setTabRaw(st.current.first);`, `else if (!popNow(!e.hasUAVisualTransition)) { const { tab: t, stacks: s, first: f } = st.current; const home = () => { if (t !== f) setTabRaw(f); }; if (mayLeave((s[t] || []).map((x) => x.id), home)) home(); }`],
  [APP, "the question itself", `import { NavProvider, Stack, useNavState } from "./nav";`, `import { NavProvider, Stack, useNavState } from "./nav";\nimport { LeaveAlert } from "./parts/leaveguard";`],
  [APP, "the pill of a long job", `import { LeaveAlert } from "./parts/leaveguard";`, `import { LeaveAlert } from "./parts/leaveguard";\nimport { JobPill } from "./parts/progress";`],
  [APP, "the pill of a long job", `      <PushBanner banner=`, `      <JobPill />\n      <PushBanner banner=`],
  [APP, "the question itself", `      <Toasts />\n`, `      <Toasts />\n      <LeaveAlert />\n`],
];
export function applyEdits(file, code) {
  let out = code; const say = [];
  for (const [f, why, a, b] of EDITS) { if (f !== file) continue; const n = out.split(a).length - 1; if (out.includes(b)) say.push(["done", why]); else if (n === 1) { out = out.replace(a, () => b); say.push(["to do", why]); } else say.push(["NO LONGER FITS", why]); }
  return { out, say };
}
export const editsPlugin = () => ({ name: "parts-edits", enforce: "pre", transform(code, id) { const f = FILES.find((x) => id.split("?")[0] === at(x)); if (!f) return null; const { out, say } = applyEdits(f, code); if (say.some(([s]) => s === "NO LONGER FITS")) this.error(`${f}: ${JSON.stringify(say)}`); return { code: out, map: null }; } });
if (process.argv[1] === fileURLToPath(import.meta.url)) for (const f of FILES) { const { out, say } = applyEdits(f, fs.readFileSync(at(f), "utf8")); for (const [s, why] of say) console.log(s.padEnd(15), f, "·", why); if (process.argv.includes("--write") && !say.some(([s]) => s === "NO LONGER FITS")) fs.writeFileSync(at(f), out); }
