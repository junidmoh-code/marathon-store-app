// Today's AI Studio remembers the tool last opened on this device: AiStudioView's usePersistedTab("aistudio", "photos")
// (src/engine/core.jsx) writes `tabState:aistudio` when a tool is tapped. In the new app Style Kit and AI Spend are
// their own screens, so opening one is that tap: the same key, the same value, written the same way (copied from
// usePersistedTab's setTab). Only this device's storage; nothing goes to the server.
import { useEffect } from "react";

export const AI_TOOL_KEY = "tabState:aistudio";
export function rememberAiTool(next) {
  const storageKey = AI_TOOL_KEY;
  try { localStorage.setItem(storageKey, next); } catch { /* ignored */ }
}
/** Writes the tool once, when its screen opens ("stylekit" or "spend", today's AI_TOOLS ids). */
export function useAiTool(id, on = true) {
  useEffect(() => { if (on) rememberAiTool(id); }, [id, on]);
}
