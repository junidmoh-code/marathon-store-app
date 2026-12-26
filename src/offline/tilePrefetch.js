// Is this a line to spend nothing extra on? (save-data, or a 2g-class connection)
export function slowConnection(nav = typeof navigator === "undefined" ? null : navigator) {
  const c = nav?.connection;
  return !!(c && (c.saveData || c.effectiveType === "2g" || c.effectiveType === "slow-2g"));
}
