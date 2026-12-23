// ─── OFFLINE MIRROR — A LEG HELD FOR ONE SHOP ONLY ───────────────────────────
//
// WHAT WAS WRONG (measured 2 Dec 2026, cost watch). Every leg of the mirror is
// a WHOLE node, and a shop-bound account (users/{uid}/destShop — every
// Marathon PE, Pine and Concrete login) is refused /orders whole: the rule
// lets it read only `orderByChild("destShop")` bounded to its own shop. So on
// those tablets the orders leg was marked "not permitted", was never served,
// and the screens held the shop's order book as a live query. That query is
// the whole history of the shop — 4.85 MB for marathon-pe — and the database
// sends ALL of it again whenever the tablet reconnects and one order has
// changed. A counter tablet wakes, sleeps and wakes all day. On 2 Dec sixteen
// such devices re-read their shop's book ~360 times: ~870 MB, the largest
// single cause on the bill, while reporting "20 of 21 legs served".
//
// WHAT THIS DOES. The same rule that refuses the whole node answers the
// shop's own rows a PAGE at a time and ONE ROW at a time (rtdbAdapter.js
// scopedKeyPageConstraints — tried against the live rules, no rule changed).
// That is everything the engine asks of a snapshot leg: a forward key walk to
// set it up, and a one-row read per change-feed record to keep it current. So
// for a shop-bound account the adapter the engine holds is WRAPPED here, and
// its reads of /orders become the shop's reads of /orders. The engine walks,
// stages, validates, swaps and feeds exactly as it does for every other leg;
// what lands in the store is the shop's rows and nothing else.
//
// WHAT A SCOPED COPY IS NOT. It is not /orders. It may answer ONE question —
// "the orders whose destShop is this shop" — and so:
//   · it is served under its own name, `orders@<shop>` (servingName below),
//     never as `orders`: a reader that wants the whole node, or another shop,
//     or one hub, does not find it and reads live exactly as it did before;
//   · it is never judged against the census, which counts the whole node;
//   · it is tied to the scope it was taken under (the setup marker carries the
//     tag): a different account on the same tablet — an admin, another shop —
//     never inherits it, in either direction (sync.js retireOtherScopeCopies).

// leg name -> the child field its node may be scoped by. /orders is the only
// node whose read rule is written this way.
export const SCOPABLE_LEGS = Object.freeze({ orders: "destShop" });

const SCOPABLE_NODES = Object.freeze({ orders: Object.freeze({ leg: "orders", field: "destShop" }) });

// The word a refused SCOPED read is recorded under — the first word of the
// leg's health detail, and the reason the device reports in /mirror_devices
// (`guard.reason`). A refusal of the WHOLE node is ordinary for a shop-bound
// account; a refusal of its own shop's query means the rule has changed.
export const SCOPED_READ_REFUSED = "scoped-read-refused";

/** The tag a setup marker carries: which rows this copy holds. */
export const scopeTag = (field, value) => `${field}=${value}`;

/** The name a scoped copy is served under — never the leg's own. */
export const servingName = (legName, value) => (value === null || value === undefined
  ? legName : `${legName}@${value}`);

/** A usable scope value: a non-empty string that could be an RTDB child value. */
export const validScopeValue = (v) => typeof v === "string" && v.length > 0 && v.length < 200;

/**
 * Wrap an adapter so reads of a scoped node go through that node's permitted
 * query.
 *
 * `scopeValueFor(legName)` is asked at the moment of every read and answers
 * the value this account is bound to, or null for "not scoped" — in which case
 * every call passes straight through, untouched. With no scope this wrapper
 * changes nothing at all, which is what every device that is not shop-bound
 * gets.
 */
export function createScopedAdapter(adapter, scopeValueFor = () => null) {
  // `opts.scope`, WHEN A CALLER GIVES ONE, IS THE SCOPE — not whoever is
  // signed in at the moment of this call. A walk takes many reads, and the
  // account on a shared tablet can change between two of them; a walk that
  // let each page ask "who is it now?" could stage one shop's first page and
  // another shop's second and commit both under the first one's name
  // (CodeRabbit, PR #1064). So the engine captures the scope ONCE per walk /
  // feed page and names it on every read; `scope: null` means "the whole
  // node", explicitly. Only a caller that names nothing gets the current one.
  const scopeOfPath = (path, opts = null) => {
    const segs = String(path).split("/").filter(Boolean);
    const node = SCOPABLE_NODES[segs[0]];
    if (!node) return null;
    const named = !!opts && Object.prototype.hasOwnProperty.call(opts, "scope");
    const value = named ? opts.scope : scopeValueFor(node.leg);
    if (!validScopeValue(value)) return null;
    return { ...node, value, root: segs[0], rest: segs.slice(1) };
  };
  // The adapter underneath is never handed an option it does not know.
  const plain = (opts) => {
    if (!opts || !Object.prototype.hasOwnProperty.call(opts, "scope")) return opts;
    const { scope, ...rest } = opts;
    return rest;
  };

  // Spread first: every method this file does not name is the adapter's own.
  const wrapped = {
    ...adapter,

    async readKeyPage(path, opts = {}) {
      const sc = scopeOfPath(path, opts);
      if (!sc || sc.rest.length) return adapter.readKeyPage(path, plain(opts));
      return adapter.readScopedKeyPage(sc.root, sc.field, sc.value, plain(opts));
    },

    // A ROW of a scoped node (the change feed, the row re-check). A read of
    // anything deeper than a row is not something the mirror does to a
    // depth-1 leg; it is answered from the row rather than passed through to a
    // read the rules would refuse.
    async readPath(path, opts = {}) {
      const sc = scopeOfPath(path, opts);
      if (!sc) return adapter.readPath(path, plain(opts));
      // The whole node: there is no permitted read of it. Passed through so
      // the refusal is the database's own, and loud.
      if (sc.rest.length === 0) return adapter.readPath(path, plain(opts));
      const row = await (opts?.big
        ? adapter.readScopedRow(sc.root, sc.field, sc.value, sc.rest[0], { big: true })
        : adapter.readScopedRow(sc.root, sc.field, sc.value, sc.rest[0]));
      let v = row;
      for (const seg of sc.rest.slice(1)) {
        if (v === null || v === undefined || typeof v !== "object") return null;
        v = v[seg];
      }
      return v === undefined ? null : v;
    },

    async firstKey(path) {
      const sc = scopeOfPath(path);
      if (!sc || sc.rest.length) return adapter.firstKey(path);
      const page = await adapter.readScopedKeyPage(sc.root, sc.field, sc.value, { limit: 1 });
      if (!page) return null;
      const keys = page instanceof Map ? [...page.keys()] : Object.keys(page);
      return keys.length ? keys[0] : null;
    },

    // The key list of the WHOLE node is not this account's to read, and a
    // scoped copy is never compared with it. Thrown plainly (not as a
    // refusal): every caller of shallowKeys treats a failure as "fall back".
    async shallowKeys(path) {
      const sc = scopeOfPath(path);
      if (!sc) {
        if (typeof adapter.shallowKeys !== "function") throw new Error("offline mirror: no shallow read on this device");
        return adapter.shallowKeys(path);
      }
      throw new Error(`offline mirror: /${sc.root} is held for ${sc.field}=${sc.value} only; its whole key list is not read`);
    },
  };
  // shallowKeys' PRESENCE is a capability the engine tests for; a device
  // without one must not appear to have one because of this wrapper.
  if (typeof adapter.shallowKeys !== "function") delete wrapped.shallowKeys;
  return wrapped;
}
