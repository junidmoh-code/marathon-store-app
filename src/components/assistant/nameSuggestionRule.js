// S97-CUSTNAME (Junid, 17 Dec 2026): once the phone box holds a number, the
// name box shows NO suggestion list at all (including "Add new customer"),
// so staff just type the name and a wrong tap cannot put someone else's name
// and number on the order. Empty phone box: name suggestions as before.
// The phone box only ever holds digits (both forms strip every other
// character), so "has a number in it" is simply "is not empty". One rule, used
// by CustomerSuggestionDropdown, which both order forms render.
export function nameSuggestionsAllowed(phone) {
  return String(phone ?? "") === "";
}
