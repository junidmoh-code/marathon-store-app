// What products.list, products.detail and products.names still lacked against today's screens (S145-REDESIGN,
// P19-catalogue; independent check, docs/newapp/P19-catalogue-checklist.md). Drawing and words only: no read, no
// write, no rule of its own. Each piece names the old code it matches. The three screen files use them with one
// import and one-line uses.
import React from "react";
import { Row } from "../kit";

/** A030 (AdminView, desktop header of the Products section): today's line under the title. */
export const LIST_SUB = "Add products, set sizes & pricing, and manage the catalogue.";
export const ListContext = () => <span className="nx-context nx-l2" data-testid="list-sub">{LIST_SUB}</span>;

/** A033 (AdminView search box): today's words. */
export const LIST_SEARCH = "Search name, code or photo number…";

const n = (k, w) => `${k} ${w}${k !== 1 ? "s" : ""}`;
/** A037 (AdminProductDetail, desktop rail): the type, how many sizes and how many hubs, as today's three chips. */
export function Summary({ type, sizes = 0, hubs = 0 }) {
  const t = type || "sneaker";
  return <Row title={t[0].toUpperCase() + t.slice(1)} value={<span className="nx-num" data-testid="summary">{n(sizes, "size")} · {n(hubs, "hub")}</span>} />;
}

/** C207 (ProductNameEditor): the name box takes the focus when Edit is tapped, and is spoken "Product name". */
export const NAME_FIELD = { autoFocus: true, "aria-label": "Product name" };

/** A025 (AdminReviewNamesTab): each suggestion box is spoken "Suggested name (editable)". */
export const SUGGESTED_FIELD = { "aria-label": "Suggested name (editable)" };

/** A025: today's empty words, naming the button as it is called here. */
export const NAMES_EMPTY = "No name suggestions to review. Use “Generate Suggestions” to run the AI over products that don’t have a proposal yet.";
