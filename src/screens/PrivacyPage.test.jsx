import { act, create } from "react-test-renderer"; import { expect, it } from "vitest"; import PrivacyPage from "./PrivacyPage.jsx";
it("the policy covers what the stores ask for, and says plainly what only the owner can fill in", () => {
  let t; act(() => { t = create(<PrivacyPage />); }); const s = JSON.stringify(t.toJSON());
  for (const w of ["Privacy policy", "Camera", "Face ID", "Firebase", "WhatsApp", "Anthropic", "OpenAI", "How long", "remove your details", "JUNID TRADING (PTY) LTD", "15 Sandown Rd", "junidmoh@gmail.com"]) expect(s).toContain(w);
  expect(t.root.findAll((n) => n.type === "mark").length).toBe(1); expect(s).not.toContain("distreda");
});
