import React, { useEffect, useState } from "react";
import { get, ref } from "firebase/database";
import { database } from "../../firebase";
import { formatSize } from "../../utils/sizeLabel";
import { readOtherDivision } from "../stock/otherDivision";
import "../../styles/available-at.css";

const readCell = (path) => get(ref(database, path)).then((s) => s.val());

// The glowing box under the size alternatives: the other division has this very product in the size asked for.
// Reads once when it opens (otherDivision.js). None there, still reading, or a failed read: nothing is drawn.
export default function AvailableAt({ division, product, size, read = readCell }) {
  const [got, setGot] = useState(null);
  const pid = product?.id, n = division?.n;
  const ask = `${n}|${(division?.locations || []).map((l) => l.id).join()}|${pid}|${size}`;
  useEffect(() => {
    let live = true;
    if (!n || !pid || !size) return undefined;
    readOtherDivision(division, pid, size, read).then((r) => { if (live) setGot({ ...r, ask }); });
    return () => { live = false; };
    // The registry hands back a new object now and then; the same division, product and size is the same question.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  if (!got?.total || got.ask !== ask) return null;   // never the last size's numbers under a new size
  const label = size === "Free Size" || size === "_" ? "One size" : `Size ${formatSize(size, product)}`;
  return (
    <div className="av-at" role="status" data-testid="available-at">
      <span className="av-at__tick" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.6l4.6 4.6L19 7.6" /></svg>
      </span>
      <div className="av-at__text">
        <div className="av-at__title">Available at {division.name}</div>
        <div className="av-at__sub">{label}, this same item</div>
      </div>
      <ul className="av-at__places">
        {got.places.map((l) => <li key={l.id}><span>{l.name}</span><b>{l.qty}</b></li>)}
      </ul>
    </div>
  );
}
