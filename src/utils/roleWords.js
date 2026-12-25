// ─── NO REAL PERSON'S NAME IN THE APP'S OWN WORDING (Junid, 25 Dec 2026) ─────
// "Remove our name, just leave the names out." The app's own text says a role instead. The server's messages (and reasons
// it saved earlier) still carry names, and the server is not this app's to change: they are put into roles here, when
// they are SHOWN. Fixed phrases only. A name that is data (who sold, who changed, staff, customers) is never passed in.
const RULES = [
  [/\bJunid's and Jafer's accounts\b/g, "The owners' accounts"],
  [/\bJunid,? (?:Jafer )?(?:,|or) (?:Jafer or )?MC\b/g, "an owner or a manager"],
  [/\bJunid and Jafer only\b/g, "Owners only"],
  [/\b(?:Junid (?:or|and) Jafer)\b/g, "an owner"],
  [/\bcard is Junid's\b/g, "card is for owners only"],
  [/\b([Oo])nly Junid\b/g, "$1nly an owner"],
  [/\bJunid's(?= [a-z])/g, "the owner's"],
  [/\(Junid, (?=\d)/g, "(the owner's rule, "],
  [/\bYasmin(?: at Marathon PE)?/g, (m) => (m.includes("at") ? "the packer at Marathon PE" : "the packer")],
  [/\b([Aa])sk MC\b/g, "$1sk the manager"],
  [/\bMC's login\b/g, "the shared login"],
  [/\bJunid(?= (?:can|adds|reinstates|enters|undid|decides?|chose|changes|confirms|has to|must|may|will|sets?|needs)\b)/g, "the owner"],
  [/\b(tell|ask|for|to|with|by|from|show) (?:Junid|Jafer)\b/gi, "$1 the owner"],
  [/\bJafer's\b/g, "the owner's"], [/\bJafer\b/g, "the owner"],
];
export function roleWords(text) {
  if (typeof text !== "string" || !/Junid|Jafer|Yasmin|\bMC\b/.test(text)) return text;
  let t = text; for (const [re, to] of RULES) t = t.replace(re, to);
  return t.replace(/(^|[.!?] )(the|an) owner/g, (m, a, b) => a + b[0].toUpperCase() + b.slice(1) + " owner");
}
