// ─── LOGIN ────────────────────────────────────────────────────────────────────
// Staff sign-in form. Two fields — Username + 4-digit PIN. Behind the scenes
// the username is synthesised into a `{username}@marathon.internal` address
// and passed to Firebase Auth's signInWithEmailAndPassword with the PIN as
// password. Staff never see or type the synthetic email.
//
// Errors map known Firebase auth codes to plain-language messages. The
// rate-limit response (auth/too-many-requests) gets its own copy so staff
// know they're locked out for a minute rather than wrong-PIN'd forever.
//
// Touch-only hardware (wall tablets, TV boxes double-tapped out of #tv) has
// no physical keyboard and some kiosk browsers never raise the native one, so
// staff could not sign in at all. On such devices (coarse pointer only, no
// mouse/trackpad) an on-screen keyboard renders IN-FLOW below the form —
// never covering the focused field — and inputMode="none" keeps a native OSK
// from doubling up. Desktops and laptops never see it.

import { useRef, useState } from "react";
import { signInWithEmailAndPassword } from "firebase/auth";
import { auth } from "../firebase";
import { toAuthPassword, usernameToEmail } from "../utils/auth-utils";
import OnScreenKeyboard, { isTouchOnlyDevice } from "./OnScreenKeyboard";
import { T, TYPE, R, SHADOW, sg } from "../theme/tokens";
import { Spinner } from "../theme/ui";

const FONT   = "-apple-system, BlinkMacSystemFont, 'SF Pro Display', sans-serif";
const BLUE   = T.accent;

export default function Login() {
  const [username, setUsername] = useState("");
  const [pin,      setPin]      = useState("");
  const [busy,     setBusy]     = useState(false);
  const [error,    setError]    = useState(null);

  // Evaluated once per mount — pointer capabilities don't change mid-session.
  const [osk] = useState(isTouchOnlyDevice);
  const [activeField, setActiveField] = useState("username");
  const pinRef      = useRef(null);
  const usernameRef = useRef(null);

  const canSubmit = !busy && username.trim().length > 0 && pin.length === 4;

  const submit = async (e) => {
    if (e) e.preventDefault();
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const email    = usernameToEmail(username);
      const password = toAuthPassword(pin);
      await signInWithEmailAndPassword(auth, email, password);
      // AuthGate's onAuthStateChanged handler fires next; this component unmounts.
    } catch (err) {
      if (err.code === "auth/too-many-requests") {
        setError("Too many attempts. Try again in a few minutes.");
      } else if (
        err.code === "auth/wrong-password" ||
        err.code === "auth/user-not-found" ||
        err.code === "auth/invalid-credential" ||
        err.code === "auth/invalid-email"
      ) {
        setError("Wrong username or PIN.");
      } else {
        setError(err.message || String(err));
      }
    } finally {
      setBusy(false);
    }
  };

  // On-screen keyboard routing: keys land in whichever field was last focused.
  // PIN keeps its digits-only / 4-max normalisation; username is free text.
  const oskKey = (ch) => {
    if (activeField === "pin") setPin(p => (p + ch).replace(/\D/g, "").slice(0, 4));
    else setUsername(u => u + ch);
  };
  const oskBackspace = () => {
    if (activeField === "pin") setPin(p => p.slice(0, -1));
    else setUsername(u => u.slice(0, -1));
  };
  // Submit key: from the username field it advances to the PIN (like Tab);
  // from the PIN field it signs in.
  const oskSubmit = () => {
    if (activeField === "username") {
      setActiveField("pin");
      pinRef.current?.focus();
    } else {
      submit();
    }
  };

  // The focus ring is signal.css's own, so no `outline` here.
  const inputStyle = {
    ...sg.field, borderRadius: 14,
    width:"100%", height:50, padding:"0 14px",
    fontSize:16, fontFamily:"inherit", boxSizing:"border-box",
  };
  const fieldLabel = { ...TYPE.footnote, color:T.label2, fontWeight:600, display:"block", marginBottom:6 };

  return (
    <div className="sg-screen"
         style={{ minHeight:"100vh", background:"transparent", color:T.label, fontFamily:FONT,
                  display:"flex", flexDirection:"column", alignItems:"center", justifyContent:"center",
                  padding:"1rem", boxSizing:"border-box", gap:12 }}>
      {/* border-box: without it the card's own padding pushed it past the screen. */}
      <form onSubmit={submit} className="sg-edge"
            style={{ ...sg.card, borderRadius:R.xl, boxShadow:SHADOW.float, position:"relative",
                     width:"100%", maxWidth:380, boxSizing:"border-box",
                     padding:"clamp(20px, 4vh, 32px) 20px clamp(12px, 2vh, 20px)" }}>
        <h1 style={{ ...TYPE.largeTitle, margin:0, marginBottom:6, textAlign:"center",
                     fontSize:"clamp(22px, 6.6vw, 28px)", lineHeight:1.2 }}>
          Marathon staff sign-in
        </h1>
        <p style={{ ...TYPE.footnote, margin:0, marginBottom:"clamp(16px, 3vh, 28px)", color:T.label3, textAlign:"center" }}>
          Enter your username and 4-digit PIN.
        </p>

        <label style={{ display:"block", marginBottom:12 }}>
          <span style={fieldLabel}>Username</span>
          <input value={username}
                 ref={usernameRef}
                 onChange={(e) => setUsername(e.target.value)}
                 onFocus={() => setActiveField("username")}
                 autoFocus
                 autoComplete="username"
                 inputMode={osk ? "none" : undefined}
                 style={inputStyle} />
        </label>

        <label style={{ display:"block", marginBottom:20 }}>
          <span style={fieldLabel}>PIN</span>
          <input value={pin}
                 ref={pinRef}
                 onChange={(e) => setPin(e.target.value.replace(/\D/g, "").slice(0, 4))}
                 onFocus={() => setActiveField("pin")}
                 type="password"
                 inputMode={osk ? "none" : "numeric"}
                 pattern="[0-9]*"
                 maxLength={4}
                 autoComplete="current-password"
                 style={{ ...inputStyle, letterSpacing:"0.3em" }} />
        </label>

        <button type="submit" disabled={!canSubmit}
                style={{ ...sg.primary, width:"100%", height:52, padding:"0 16px",
                         borderRadius:14, fontSize:16, fontFamily:"inherit",
                         display:"flex", alignItems:"center", justifyContent:"center", gap:8,
                         cursor: busy ? "default" : "pointer",
                         opacity: canSubmit ? 1 : 0.5 }}>
          {busy && <Spinner />}
          {busy ? "Signing in…" : "Sign in"}
        </button>

        {error && (
          <div style={{ ...sg.danger, ...TYPE.footnote, fontWeight:600, marginTop:12, padding:"8px 12px",
                        borderRadius:R.sm, textAlign:"center", wordBreak:"break-word" }}>
            {error}
          </div>
        )}

        <div style={{ marginTop:16, paddingTop:12, borderTop:`1px solid ${T.separator}`,
                      textAlign:"center", ...TYPE.footnote, color:T.label3 }}>
          Admin? <a href="#admin" style={{ display:"inline-block", padding:"12px 6px", margin:"-12px -6px",
                                           color:T.accentText, textDecoration:"none", fontWeight:600 }}>Sign in with Google</a>
        </div>
      </form>

      {/* Touch-only devices: in-flow keyboard BELOW the form (never covers it).
          Layout follows the focused field — QWERTY for username, PIN pad for PIN. */}
      {osk && (
        <OnScreenKeyboard
          layout={activeField === "pin" ? "numeric" : "text"}
          onKey={oskKey}
          onBackspace={oskBackspace}
          onSubmit={oskSubmit}
          submitLabel={activeField === "pin" ? (busy ? "…" : "Sign in") : "Next"}
          canSubmit={activeField === "pin" ? canSubmit : username.trim().length > 0}
          accent={BLUE}
        />
      )}
    </div>
  );
}
