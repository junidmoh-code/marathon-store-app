// How far a job is: a bar, a list of steps, and a pill for a job that goes on while the person works elsewhere (S145-REDESIGN).
import React, { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import "./parts.css";
import { setUpdateBusy } from "../../update/updateChecker";
import { Icon, IconButton } from "../kit";
import { useNav } from "../nav";

const part = (done, total) => (total > 0 ? Math.min(1, Math.max(0, done / total)) : 0);
const Bar = ({ done, total, tone }) => <span className="nx-bar" data-tone={tone}><span style={{ transform: `scaleX(${part(done, total)})` }} /></span>;
/** tone "red" when it stopped. */
export const Progress = ({ done, total, label, tone, unit }) => (
  <div className="nx-prog" role="progressbar" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-label={typeof label === "string" ? label : undefined}>
    <div className="nx-prog__t"><span className="nx-clip">{label}</span><span className="nx-num nx-l2">{done} of {total}{unit ? ` ${unit}` : ""}</span></div><Bar done={done} total={total} tone={tone} />
  </div>
);
const WORD = { wait: "Waiting", work: "Working", done: "Done", fail: "Failed" };
/** steps: [{ key, title, state: "wait" | "work" | "done" | "fail", text }]. A row never changes height; Retry has its place kept. Put it in a <Group inset={52}>. */
export const Steps = ({ steps, onRetry }) => steps.map((s) => (
  <div key={s.key} className="nx-row nx-row--2" data-step={s.state}>
    <span className="nx-stepi" aria-hidden="true">{s.state === "work" ? <span className="nx-spin" /> : s.state === "done" ? <Icon name="check" size={20} className="nx-green" /> : s.state === "fail" ? <Icon name="warning" size={20} className="nx-red" /> : <span className="nx-stepo" />}</span>
    <span className="nx-row__t"><span className="nx-clip2">{s.title}</span><span className={`nx-t-fn ${s.state === "fail" ? "nx-red" : "nx-l2"}`} role={s.state === "fail" ? "alert" : undefined}>{s.text || WORD[s.state]}</span></span>
    {onRetry && <button type="button" className="nx-cap nx-cap--tint" data-hide={s.state === "fail" ? undefined : ""} aria-label={`Retry ${s.title}`} onClick={() => onRetry(s.key)}>Retry</button>}
  </div>
));

let jobs = []; const subs = new Set(); const put = (l) => { jobs = l; subs.forEach((f) => f()); };
/** A long job that goes on by itself. const job = startJob("photos", { title: "Sending photos", total: 40, onOpen });
 *  job.step(12); job.done("40 photos sent"); job.fail("3 did not go", retry); job.end(). An app update waits until it is over.
 *  Started again under the same id, the earlier run can no longer change anything. */
export function startJob(id, first) {
  const key = `nx-job-${id}`, run = {}, mine = () => jobs.some((j) => j.run === run);
  const set = (p) => { if (!mine()) return; if (p.state) setUpdateBusy(key, p.state === "work"); put(jobs.map((j) => (j.run === run ? { ...j, ...p } : j))); };
  const end = () => { if (!mine()) return; setUpdateBusy(key, false); put(jobs.filter((j) => j.run !== run)); };
  put([...jobs.filter((j) => j.id !== id), { id, run, done: 0, state: "work", ...first }]); setUpdateBusy(key, true);
  return { set, step: (done, total) => set(total == null ? { done } : { done, total }), end, done(text) { set({ state: "done", text }); setTimeout(end, 3000); }, fail(text, onRetry) { set({ state: "fail", text, onRetry }); } };
}
export const useJobs = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => jobs);

/** Once, in the frame. It floats above the tab bar, the cart and a screen's fixed buttons, and lists make room under it. */
export function JobPill() {
  const list = useJobs(), nav = useNav(); const j = list.find((x) => x.state === "fail") || list[list.length - 1]; const [y, setY] = useState(0); const on = !!j;
  useLayoutEffect(() => {
    if (!on) return undefined; const screens = [...document.querySelectorAll(".nx-tabpane[data-on] .nx-screen[data-pos=top]")], layer = document.getElementById("nx-float");
    const ro = new ResizeObserver(() => look()), seen = new Set(); const watch = (f) => { if (!seen.has(f)) { seen.add(f); ro.observe(f); } };
    const look = () => { let h = 0; for (const r of document.querySelectorAll(".nx-sv__r")) if (!seen.has(r)) { seen.add(r); mo.observe(r, { childList: true, subtree: true }); }   // a detail beside its list brings its own buttons
      for (const f of document.querySelectorAll(".nx-tabpane[data-on] .nx-screen[data-pos=top] .nx-foot, #nx-float .nx-cart")) { watch(f); h = Math.max(h, f.offsetHeight + (f.classList.contains("nx-cart") ? 10 : 0)); } setY(h); };
    const mo = new MutationObserver(() => look()); [...screens, layer].forEach((n) => n && mo.observe(n, { childList: true, subtree: n === layer })); look(); const t = setTimeout(look, 60);
    return () => { clearTimeout(t); mo.disconnect(); ro.disconnect(); };
  }, [on, nav.tab, nav.stacks]);
  const [, late] = useState(0); useEffect(() => late(1), []);
  const layer = document.getElementById("nx-float"); if (!j || !layer) return null;
  const main = <><span className="nx-stepi">{j.state === "work" ? <span className="nx-spin" /> : <Icon name={j.state === "done" ? "check" : "warning"} size={20} className={j.state === "done" ? "nx-green" : "nx-red"} />}</span><span className="nx-clip" style={{ flex: 1 }}>{j.text || j.title}{list.length > 1 ? ` (+${list.length - 1})` : ""}</span>{j.state === "work" && j.total > 0 && <span className="nx-num nx-l2">{j.done} of {j.total}</span>}</>;
  return createPortal(
    <div className="nx-job" role="status" style={{ "--y": `${y}px` }}>
      {j.onOpen ? <button type="button" className="nx-job__m" onClick={j.onOpen}>{main}</button> : <div className="nx-job__m">{main}</div>}
      {j.state === "fail" && <>{j.onRetry && <button type="button" className="nx-toast__a" onClick={j.onRetry}>Retry</button>}<IconButton icon="close" size={16} label="Dismiss" style={{ color: "var(--m-l2)" }} onClick={() => put(jobs.filter((x) => x !== j))} /></>}
      {j.state === "work" && j.total > 0 && <Bar done={j.done} total={j.total} />}
    </div>, layer);
}
