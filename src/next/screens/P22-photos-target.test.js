// The House Style panel and the ONE shared publishing target (src/components/shopify/publishTarget.js, the real module).
import { afterEach, describe, expect, it } from "vitest";
import { publishTarget, setPublishTarget, holdTarget } from "../../components/shopify/publishTarget";
import { enterConcrete, BUSY_TEXT } from "./P22-photos-target";

let held = [];
afterEach(() => { held.forEach((r) => r()); held = []; setPublishTarget("marathon"); });
const hold = () => { const r = holdTarget(); held.push(r); return r; };

describe("House Style panel: publishing target", () => {
  it("opening sets Concrete; closing puts back Marathon when Marathon was found", () => {
    setPublishTarget("marathon");
    const t = enterConcrete();
    expect(t.busy).toBe(null);
    expect(publishTarget()).toBe("concrete");
    t.restore();
    expect(publishTarget()).toBe("marathon");
  });
  it("closing puts back Concrete, never a hard Marathon, when another screen had Concrete", () => {
    setPublishTarget("concrete");
    const t = enterConcrete();
    expect(t.busy).toBe(null);
    expect(publishTarget()).toBe("concrete");
    t.restore();
    expect(publishTarget()).toBe("concrete");
  });
  it("restore runs once: a second call does not undo another screen's later change", () => {
    setPublishTarget("marathon");
    const t = enterConcrete();
    t.restore();
    setPublishTarget("concrete");          // another screen moves it afterwards
    t.restore();
    expect(publishTarget()).toBe("concrete");
  });
  it("while a publish holds Marathon: nothing is forced, the old busy message is returned, the target stays", () => {
    setPublishTarget("marathon");
    hold();
    const t = enterConcrete();
    expect(t.busy).toBe(BUSY_TEXT);
    expect(BUSY_TEXT).toMatch(/^A publish is still running — wait/);
    expect(publishTarget()).toBe("marathon");
    t.restore();
    expect(publishTarget()).toBe("marathon");
  });
  it("a publish that starts while the panel is open: closing does not throw and does not force the target", () => {
    setPublishTarget("marathon");
    const t = enterConcrete();
    hold();                               // a batch now holds Concrete
    expect(() => t.restore()).not.toThrow();
    expect(publishTarget()).toBe("concrete");
  });
});
