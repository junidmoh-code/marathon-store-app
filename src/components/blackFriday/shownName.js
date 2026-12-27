// This card is called New Arrivals on the screen (Junid, 25 Dec 2026). The server's own messages still carry its old
// names (nothing in the functions or the database was renamed), so they are put in today's words where they are shown.
// NO COST ON THIS PAGE (Junid, 27 Dec 2026): the photo service's own message for a run it stopped names its rand limit and
// what the call had billed (functions/newArrivals/studio/gemini-stream.mjs LIMIT_TEXT). The rand is left out; the rest stays.
export const shownName = (text) => (typeof text === "string"
  ? text.replace(/BF Candidates/gi, "New Arrivals Candidates").replace(/Black Friday/gi, "New Arrivals")
    .replace(/the R\d+(?:\.\d+)? \/ (\d+)-minute limit/g, "the $1-minute limit").replace(/\s*—\s*this call had billed about R[\d.,]*\d/g, "") : text);
