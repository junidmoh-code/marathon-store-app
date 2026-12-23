// ─── P24 BLACK FRIDAY: FIND BOX AND UPLOAD BOX ON A CARD'S ROW (C283, C287; S145-REDESIGN) ───────────────────
// The panels themselves are P19's (P19-catalogue-box.jsx: FindBoxPanel, UploadBoxPanel, drawn from the old code's
// lifted engines useFindBoxEngine / useUploadBoxEngine). This file only says, as the old Row did
// (BlackFridayScreen.jsx), WHEN a row has them and WHAT it hands them:
//   - only with the card's box api (on.boxApi) and only for a product that is not clothing (hasBoxTools);
//   - a row with the tools strip (Generate / Replace / Find online): off while its photo is being made; a shoe gets
//     the auto offer ("Generate with the Vans box", on.boxOffers) and "Generate with this box" (on.generate with the
//     box key) when it can be generated;
//   - an Approved row: off while the card is busy; no Generate.
// Every box call is P19's switch (box.find, box.generate, box.use, box.upload in src/next/writes.js): off with
// "Not tested yet". "Generate with this box" also needs Generate (P24's switch) and goes through the stage sheet
// (P24-blackfriday-generate.jsx), whose Generate stays off: no photo is made from here.
import React from "react";
import { Group } from "../kit";
import { FindBoxPanel, UploadBoxPanel, hasBoxTools, boxKindOf } from "./P19-catalogue-box.jsx";
import { isShoeRow } from "../../components/shared/FindBox";
import { tested } from "./P24-blackfriday-parts.jsx";

/** The two box panels of one row. a: the row's actions (rowActions), tools: it has the tools strip (hasToolStrip). */
export function BfBoxTools({ r, a, tools, busy, gen, on }) {
  if (!on || !on.boxApi || !hasBoxTools(r)) return null;
  const kind = boxKindOf(r);
  const off = tools ? !!gen || !!r.generating : !!busy;
  const shoe = isShoeRow(r);
  // "Generate with this box" only while generate may write (it is on the never-on list): not drawn as live otherwise.
  const onGenerate = tools && shoe && a && (a.generate || a.regenerate) && tested("generate")
    ? (row, boxKey) => { if (!tested("generate")) return; on.generate(row, null, boxKey); } : null;
  const offer = tools && shoe ? (on.boxOffers && on.boxOffers[r.pid]) || null : null;
  return (
    <div data-testid={`box-${r.pid}`}>
      <FindBoxPanel r={r} kind={kind} api={on.boxApi} offer={offer} onGenerate={onGenerate} disabled={off} onOpenChange={on.boxOpen} />
      <Group><UploadBoxPanel pid={r.pid} kind={kind} api={on.boxApi} disabled={off} onOpenChange={on.boxOpen} /></Group>
    </div>
  );
}
