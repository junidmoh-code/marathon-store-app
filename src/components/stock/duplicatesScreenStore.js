// [S127-DUPLICATES] Which screen the home card asked the route to open:
// "duplicates" (default) or "hub". sessionStorage, same discipline as
// rememberHub — one person's UI position, not shared state. When sessionStorage
// throws (private mode) the choice is kept in memory so it still works.
const KEY = "marathon.duplicates.screen";
let memo = "duplicates";
export function requestScreen(screen) {
  memo = screen === "hub" ? "hub" : "duplicates";
  try { sessionStorage.setItem(KEY, memo); } catch { /* private mode: memo carries it */ }
}
export function requestedScreen() {
  try {
    const v = sessionStorage.getItem(KEY);
    if (v === "hub" || v === "duplicates") return v;
  } catch { /* fall through */ }
  return memo;
}
