// Is this a line to spend nothing extra on? (save-data, or a 2g-class connection)
export function slowConnection(nav = typeof navigator === "undefined" ? null : navigator) {
  const c = nav?.connection;
  return !!(c && (c.saveData || c.effectiveType === "2g" || c.effectiveType === "slow-2g"));
}

// The order wall no longer fetches photos ahead by hand: a card near the screen
// loads its small file itself. Empty until AssistantPhone.jsx stops calling them.
export function setTilePrefetchPlan() {}
export function noteTileScroll() {}
