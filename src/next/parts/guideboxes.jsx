// Labelled dashed boxes over a picture: where things go on it (S145-REDESIGN). On the screen only, never in a photo.
import React from "react";
import "./parts.css";

const pc = (n) => `${+(n * 100).toFixed(3)}%`, EDGES = ["left", "top", "right", "bottom"];
/** boxes: [{ key, label, left, top, right, bottom, line }]: the four edges as parts of the picture from 0 to 1, as today's plate.spec has them.
 *  line: a solid bottom line, for something that stands. A box without all four numbers is not drawn. children: the picture, as wide as this. */
export function GuideBoxes({ boxes, children }) {
  return (
    <div className="nx-guide">{children}
      {(boxes || []).map((b, i) => (b && EDGES.every((e) => Number.isFinite(b[e])) ? (
        <span key={b.key ?? i} aria-hidden="true" className="nx-guide__b" data-line={b.line ? "" : undefined} style={{ left: pc(b.left), top: pc(b.top), width: pc(b.right - b.left), height: pc(b.bottom - b.top) }}>{b.label && <span className="nx-guide__l">{b.label}</span>}</span>
      ) : null))}
    </div>
  );
}
