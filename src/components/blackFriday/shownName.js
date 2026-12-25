// This card is called New Arrivals on the screen (Junid, 25 Dec 2026). The server's own messages still carry its old
// names (nothing in the functions or the database was renamed), so they are put in today's words where they are shown.
export const shownName = (text) => (typeof text === "string"
  ? text.replace(/BF Candidates/gi, "New Arrivals Candidates").replace(/Black Friday/gi, "New Arrivals") : text);
