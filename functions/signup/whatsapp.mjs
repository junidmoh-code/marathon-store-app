// The one message sign-up sends: Meta's approved code template, from the WhatsApp number Signal Studio's sign-up uses.
// Resolves when Meta has taken the message, throws when it has not. The code and the number are never logged or thrown.
export async function sendWhatsAppCode({ number, code, token, phoneId, template, fetchImpl = fetch }) {
  if (!token || !phoneId || !template) throw new Error("the WhatsApp settings for sign-up are missing");
  let r = null;
  try {
    r = await fetchImpl(`https://graph.facebook.com/v20.0/${phoneId}/messages`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, signal: AbortSignal.timeout(20_000),
      body: JSON.stringify({ messaging_product: "whatsapp", to: number, type: "template", template: { name: template, language: { code: "en" }, components: [
        { type: "body", parameters: [{ type: "text", text: code }] },
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: code }] },
      ] } }),
    });
  } catch { throw new Error("WhatsApp could not be reached"); }
  const id = (await r.json().catch(() => null))?.messages?.[0]?.id;
  if (!r.ok || !id) throw new Error(`WhatsApp refused the message (${r.status})`);
  return id;
}
