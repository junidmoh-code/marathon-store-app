// The layer that stands over New Arrivals while the page goes back to the kept place (standIn.js): when it may go.
import { it, expect, vi, afterEach } from "vitest";
import { standIn, LAST_MS } from "./standIn";
const node = (o = {}) => ({ style: {}, className: "", id: "", setAttribute() {}, append() {}, cloneNode: () => node(), querySelector: () => null, querySelectorAll: () => [], contains: () => false, removed: 0, remove() { this.removed++; }, ...o });
const make = (photo) => {
  const made = [], host = node({ id: "root", append: () => {} }), screen = node({ parentElement: host, firstElementChild: node(), querySelectorAll: () => [photo] });
  const doc = { createElement: () => { const n = node(); made.push(n); return n; } };
  return { c: standIn({ closest: () => screen }, doc), layer: made[0] };
};
const late = { complete: false, getBoundingClientRect: () => ({ top: 100, bottom: 200 }) };
afterEach(() => { vi.useRealTimers(); });
it("waits until the page has stood still for a moment, and for the photos, but not for ever", () => {
  vi.useFakeTimers();
  const { c } = make({ complete: true });
  vi.advanceTimersByTime(200); expect(c.ready()).toBe(false);
  c.moved(); vi.advanceTimersByTime(200); expect(c.ready()).toBe(false);
  vi.advanceTimersByTime(30); expect(c.ready()).toBe(true);
  const slow = make(late).c;
  vi.advanceTimersByTime(300); expect(slow.ready()).toBe(false);
  vi.advanceTimersByTime(400); expect(slow.ready()).toBe(true);
});
it("with his finger on it no photo is waited for", () => {
  vi.useFakeTimers();
  const { c } = make(late);
  vi.advanceTimersByTime(230); expect(c.ready()).toBe(false); expect(c.ready(true)).toBe(true);
});
it("whatever happens it is gone in the end, and only once", () => {
  vi.useFakeTimers();
  const { c, layer } = make(late);
  vi.advanceTimersByTime(LAST_MS); expect(layer.removed).toBe(1); expect(c.up()).toBe(false);
  c.drop(); expect(layer.removed).toBe(1);
});
