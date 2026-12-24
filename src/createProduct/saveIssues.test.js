import { describe, it, expect } from "vitest";
import { issueText } from "./SaveIssuesList.jsx";

describe("needs-a-person wording", () => {
  it("says what is missing and what to do", () => {
    expect(issueText(["photo"])).toMatch(/no photo arrived — search for it below and add the photo/);
    expect(issueText(["barcode"])).toMatch(/Stock → Barcodes/);
    expect(issueText(["photo", "barcode"])).toMatch(/photo.*; no barcode/);
    expect(issueText([])).toBe("");
  });
});
