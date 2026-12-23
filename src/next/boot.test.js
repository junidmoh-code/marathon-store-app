import { readFileSync } from "node:fs"; import { describe, it, expect } from "vitest";
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
describe("the new app starts everything today's app starts", () => {
  it("same boot, only the screens differ", () => {
    const now = read("../main.jsx").replaceAll('from "./', 'from "../').replaceAll('import("./', 'import("../').replaceAll('import "./', 'import "../').replace('from "../App.jsx"', 'from "./App.jsx"');
    expect(read("./main.jsx").endsWith(now)).toBe(true);
  });
});
