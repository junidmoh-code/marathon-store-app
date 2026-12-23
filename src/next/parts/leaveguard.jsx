// useLeaveGuard: unsaved work asks before it is lost (S145-REDESIGN).
import React, { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { Alert } from "../kit";
import { useScreen } from "../nav";
import { addGuard, hostAsk, mayLeave, useAsk } from "./leave";

/** While dirty: Back, the edge swipe, a tab change and an app update ask or wait.
 *  const leave = useLeaveGuard(dirty, { title, message, leaveText, onDiscard });
 *  A sheet:      <Sheet onClose={leave(close)}>          asks first, then runs close.
 *  After saving: leave.done(); nav.pop();                 goes without asking.
 *  onDiscard: empty the form, needed on an area's first screen, which stays when the tab changes. */
export function useLeaveGuard(dirty, options) {
  const scr = useScreen(), o = useRef(options), me = useRef(null); o.current = options; const on = !!dirty;
  useLayoutEffect(() => {
    if (!on) return undefined;
    const g = addGuard({ screen: scr.id, onDiscard: () => o.current?.onDiscard?.(), words: () => ({ title: o.current?.title || "Discard Changes?", message: o.current?.message || "What you typed is not saved.", leaveText: o.current?.leaveText || "Discard" }) });
    me.current = g; return () => { g.off(); me.current = null; };
  }, [on, scr.id]);
  return useMemo(() => {
    const leave = (fn) => (...a) => { if (!me.current || mayLeave(me.current, () => fn(...a))) fn(...a); };
    leave.done = () => me.current?.release(); return leave;
  }, []);
}
/** Once, in the frame, beside <Toasts />. */
export function LeaveAlert() {
  const a = useAsk(); useEffect(hostAsk, []);
  return <Alert open={!!a} title={a?.title} message={a?.message} buttons={a ? [{ text: "Keep Editing", bold: true, cancel: true, onClick: a.stay }, { text: a.leaveText, red: true, onClick: a.leave }] : []} />;
}
