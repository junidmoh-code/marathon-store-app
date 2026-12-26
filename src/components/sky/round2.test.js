import { appSource } from "../../testing/appSource.cjs";
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { parentOf } from "./skyNav.js";
import { shownName } from "../blackFriday/shownName.js";
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const app = appSource();

describe("New Arrivals (was Black Friday)", () => {
  it("no way into the old card; its old link opens the renamed one", () => {
    expect(app).not.toContain("<NewArrivalsScreen");
    expect(app).not.toContain('key:"new_arrivals"');
    expect(app).toContain('|| (wantNewArrivals && (isSuperAdmin || !authUser));');
  });
  it("only the words changed: key, link and data keep their names", () => {
    expect(app).toMatch(/isSuperAdmin\s+&& \{ key:"black_friday", icon:RoleIcons\.black_friday, name:"New Arrivals"/);
    expect(app).toMatch(/isSuperAdmin\s+&& \{ key:"bf_candidates", icon:RoleIcons\.bf_candidates, name:"New Arrivals Candidates"/);
    expect(read("../blackFriday/BlackFridayScreen.jsx")).not.toMatch(/>[^<{]*Black Friday[^<{]*</);
    expect(read("../bfCandidates/BfCandidatesScreen.jsx")).not.toMatch(/>[^<{]*(BF Candidates|Black Friday)[^<{]*</);
  });
  it("the server's own messages are shown in today's words", () => {
    expect(shownName("The Black Friday sale ended")).toBe("The New Arrivals sale ended");
    expect(shownName("The BF Candidates card is closed")).toBe("The New Arrivals Candidates card is closed");
    expect(shownName(null)).toBeNull();
  });
  it("opened straight by its link, Back goes to the parent: Home for the tile, Admin for the candidates; House Styles to New Arrivals", () => {
    expect(parentOf({ hash: "#black-friday" }).level).toBe("home");
    expect(parentOf({ hash: "#bf-candidates" }).panel).toBe("admin");
    expect(parentOf({ hash: "#house-styles" })).toMatchObject({ hash: "#black-friday", label: "New Arrivals" });
  });
});
describe("the look switch and the photo", () => {
  it("is on Settings and in both account menus of the order screen", () => {
    expect(read("./SkyHome.jsx")).toContain("<LookSwitch />");
    expect(read("./AssistantPhone.jsx")).toContain("<LookSwitch />");
    expect(app).toContain("<LookSwitch />");
  });
  it("cards carry no magnifier; the photo opens from the sheet and says when it is still loading", () => {
    expect(app + read("./AssistantPhone.jsx")).not.toMatch(/ap-zoom|ad-zoom/);
    expect(app).toContain('data-testid="photo-wait"');
  });
});
