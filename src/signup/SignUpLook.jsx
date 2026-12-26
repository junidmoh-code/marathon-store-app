// The look-only page: the sign-up screens with nothing behind them. No firebase, no request, nothing kept on the device.
import { useState } from "react";
import SignUp from "./SignUp.jsx";
import { applySkin, skinShown } from "../theme/skin.js";

const SCREENS = [["start", "Get started"], ["create", "Create an account"], ["login", "Log in"], ["code", "The code"], ["waiting", "Waiting"]];
export default function SignUpLook() {
  const [pick, setPick] = useState({ at: "start", n: 0 });
  const [skin, setLook] = useState(() => skinShown());
  const turn = () => { const to = skin === "night" ? "day" : "night"; applySkin(to); setLook(to); };   // shown, never saved
  return (
    <div className="su-look">
      <div className="su-look__bar" data-testid="signup-look">
        Sign-up is not switched on yet. This page only shows the screens: it sends nothing and saves nothing.
        <div className="su-look__row">
          {SCREENS.map(([at, t]) => <button key={at} type="button" aria-pressed={pick.at === at} onClick={() => setPick({ at, n: pick.n + 1 })}>{t}</button>)}
          <button type="button" onClick={turn}>{skin === "night" ? "Show day" : "Show night"}</button>
        </div>
      </div>
      <SignUp key={pick.n} first={pick.at} />
    </div>
  );
}
