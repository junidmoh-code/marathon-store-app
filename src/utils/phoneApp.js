// Is this page running inside the phone app from the store (mobile-sky)? It has no second window, no print and no web alerts.
export const inPhoneApp = () => /\bMarathonSkyApp\//.test(globalThis.navigator?.userAgent || "");
