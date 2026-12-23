import { describe, it, expect } from "vitest";
import { compareHubQueue, leadsInToday, orderCameInMs } from "./hubQueueOrder.js";

const dateOf = (o) => o.createdAt;
const ids = (list) => [...list].sort(compareHubQueue(dateOf)).map((o) => o.id);
const walk = (id, createdAt, status = "incoming") => ({ id, createdAt, status });
const web = (id, createdAt, status = "incoming") => ({ ...walk(id, createdAt, status), channel: "online" });

describe("hub order queue", () => {
  it("puts the oldest waiting order on top, website and store together", () => {
    expect(ids([walk("003", "2026-12-23T10:00:00Z"), web("QGZ", "2026-12-23T09:00:00Z"), walk("001", "2026-12-23T08:00:00Z")]))
      .toEqual(["001", "QGZ", "003"]);
  });
  it("a brand new order lands at the bottom", () => {
    const list = [walk("001", "2026-12-23T08:00:00Z"), web("QGZ", "2026-12-23T09:00:00Z"), walk("009", "2026-12-23T11:00:00Z")];
    expect(ids(list).at(-1)).toBe("009");
  });
  it("breaks a tie by order number and puts a waiting order with no time last", () => {
    const at = "2026-12-23T08:00:00Z";
    expect(ids([walk("010", at), walk("x", undefined), walk("002", at)])).toEqual(["002", "010", "x"]);
  });
  it("times a layby pull by when the till asked, not the row's redraw date", () => {
    const layby = { id: "L-1", isLayby: true, status: "incoming", createdAt: "2026-12-23T12:00:00Z", _pull: { requestedAt: Date.parse("2026-12-23T07:00:00Z") } };
    expect(ids([walk("001", "2026-12-23T08:00:00Z"), layby])).toEqual(["L-1", "001"]);
    expect(orderCameInMs({ isLayby: true, _pull: {} })).toBe(null);
  });
  it("keeps dealt-with cards after the waiting ones, newest first", () => {
    expect(ids([walk("a", "2026-12-23T08:00:00Z", "ready"), walk("b", "2026-12-23T10:00:00Z", "ready"), walk("c", "2026-12-23T11:00:00Z")]))
      .toEqual(["c", "b", "a"]);
  });
  it("shows an earlier day's waiting order in Today, without bringing back a dropped one", () => {
    const now = "2026-12-23T10:00:00Z";
    const isWeb = (o) => o.channel === "online" && o.status === "incoming";
    const leads = (o) => leadsInToday(o, isWeb, dateOf, now);
    expect(leads(walk("1", "2026-12-22T15:00:00Z"))).toBe(true);
    expect(leads(walk("2", "2026-12-20T22:30:00Z"))).toBe(true); // 21 Dec in SA
    expect(leads(walk("3", "2026-12-20T21:30:00Z"))).toBe(false); // already off the list
    expect(leads(walk("4", "2026-12-22T15:00:00Z", "ready"))).toBe(false);
    expect(leads(web("5", "2026-12-01T08:00:00Z"))).toBe(true);
  });
});
