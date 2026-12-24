// ─── SMALL PARTS OF THE FRAME (S145-REDESIGN, newapp/lead-frame) ──────────────
// Putting the app on the phone's home screen (App.jsx: AndroidInstallChip, IOSInstallTooltip), what an empty list may
// say while the copy behind it is not current (offline/EmptyListText.jsx), and the public privacy page (App.jsx: PrivacyPage).
import React, { useEffect, useState } from "react";
import { EmptyListText } from "../../offline/EmptyListText.jsx";
import { Group, Row } from "../kit";

const kept = (k) => { try { return localStorage.getItem(k) === "1"; } catch { return false; } };
const keep = (k) => { try { localStorage.setItem(k, "1"); } catch { /* not remembered */ } };
export const INSTALL_KEY = "pwa.installPrompt.dismissed", IOS_KEY = "pwa.iosTooltip.dismissed";   // today's keys: closed there is closed here

/** The last thing on its screen, so that nothing moves when the phone offers it. */
export function InstallNotes() { return <><AndroidInstall /><IosHint /></>; }
function AndroidInstall() {
  const [available, setAvailable] = useState(() => !!window.__pwaInstallPrompt), [closed, setClosed] = useState(() => kept(INSTALL_KEY));
  useEffect(() => { const on = () => setAvailable(true); window.addEventListener("pwa-install-available", on); return () => window.removeEventListener("pwa-install-available", on); }, []);
  if (!available || closed) return null;
  const install = async () => { const e = window.__pwaInstallPrompt; if (!e) return; e.prompt(); await e.userChoice.catch(() => {}); window.__pwaInstallPrompt = null; setAvailable(false); };
  return <Group header="Home Screen" footer="Marathon then opens from its own icon, without the browser."><Row button title="Install Marathon" data-act="install" onClick={install} /><Row button title="Not Now" data-act="install-no" onClick={() => { keep(INSTALL_KEY); setClosed(true); }} /></Group>;
}
export function wantsIosHint(nav, win) {
  const ua = nav.userAgent;
  return /iPad|iPhone|iPod/.test(ua) && !win.MSStream && /^((?!chrome|android|crios|fxios).)*safari/i.test(ua) && !(nav.standalone === true || win.matchMedia("(display-mode: standalone)").matches);
}
function IosHint() {
  const [show, setShow] = useState(() => !kept(IOS_KEY) && wantsIosHint(window.navigator, window));
  if (!show) return null;
  return <Group header="Home Screen" footer="Tap the share icon, then Add to Home Screen to install Marathon."><Row button title="Do Not Show Again" data-act="ios-no" onClick={() => { keep(IOS_KEY); setShow(false); }} /></Group>;
}

/** An empty list says it is empty only when the copy behind it is current. As tall in every state. */
export const EmptyList = ({ loading, failed, children }) => <div className="nx-emptylist" role="status"><EmptyListText loading={loading} failed={failed}>{children}</EmptyListText></div>;

// ── /privacy: open to everyone, without signing in. The words are today's, one by one (the test compares them) ──
const MAIL = <a href="mailto:distreda@gmail.com" className="nx-amber" style={{ textDecoration: "none" }}>distreda@gmail.com</a>;
const PRIVACY = [
  ["Introduction", `Marathon Club ("we", "our", "us") is committed to protecting your privacy. This policy explains how we collect and use your information.`],
  ["Information We Collect", "We collect your name and phone number when you place an order at our store. This information is provided by our store staff on your behalf."],
  ["How We Use Your Information", "We use your phone number to send you WhatsApp notifications about your order status, including when your order is placed, ready for collection, out of stock, or available the next day."],
  ["Data Storage", "Your order information is stored securely in Google Firebase. We retain order data for operational and business analytics purposes."],
  ["WhatsApp Messages", "By placing an order at Marathon Club, you consent to receiving WhatsApp notifications about your order. Messages are sent via the Meta WhatsApp Business API."],
  ["Your Rights", <>You may contact us at any time to request removal of your data by contacting us at {MAIL}.</>],
  ["Contact", <>For any privacy-related questions, contact us at {MAIL} or visit us at Marathon Club, Durban, South Africa.</>],
];
export function PrivacyPage() {
  return (
    <div className="nx-app" style={{ userSelect: "text", WebkitUserSelect: "text" }}><main className="nx-scroll"><div style={{ maxWidth: 680, margin: "0 auto", padding: "calc(24px + var(--m-top)) var(--m-side) calc(24px + var(--m-bot))" }}>
      <div className="nx-t-h nx-l2">MARATHON CLUB</div>
      <h1 className="nx-t-lt" style={{ margin: "8px 0 4px" }}>Privacy Policy</h1>
      <p className="nx-t-sub nx-l2" style={{ margin: "0 0 28px" }}>Last updated: May 2026</p>
      {PRIVACY.map(([title, text], i) => <section key={title} style={{ marginBottom: 24 }}><h2 className="nx-t-t3" style={{ margin: "0 0 6px" }}>{i + 1}. {title}</h2><p style={{ margin: 0, color: "var(--m-l2)", lineHeight: 1.55 }}>{text}</p></section>)}
      <p className="nx-t-fn nx-l3" style={{ margin: "36px 0 0", textAlign: "center" }}>© {new Date().getFullYear()} Marathon Club. All rights reserved.</p>
    </div></main></div>
  );
}
