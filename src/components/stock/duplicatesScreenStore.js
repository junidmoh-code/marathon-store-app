// [S127-DUPLICATES] Which screen the home card asked the route to open:
// "duplicates" (default) or "hub". sessionStorage, same discipline as
// rememberHub — one person's UI position, not shared state.
const KEY = "marathon.duplicates.screen";
export function requestScreen(screen) {
  try { sessionStorage.setItem(KEY, screen === "hub" ? "hub" : "duplicates"); } catch { /* private mode */ }
}
export function requestedScreen() {
  try { return sessionStorage.getItem(KEY) === "hub" ? "hub" : "duplicates"; } catch { return "duplicates"; }
}
