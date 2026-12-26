// What stands in place of the sign-in screen while sign-up is switched on (AuthGate.jsx). Today's sign-in is one tap away,
// unchanged, and nobody here has a sign-in of any kind.
import { useState } from "react";
import { httpsCallable } from "../utils/callable.js";
import { functions } from "../firebase";
import Login from "../components/Login";
import SignUp, { phoneTickets } from "./SignUp.jsx";

const ask = httpsCallable(functions, "signUp");
const call = async (data) => (await ask(data)).data;

export default function SignUpDoor() {
  const [staff, setStaff] = useState(false);
  if (!staff) return <SignUp call={call} tickets={phoneTickets} onStaff={() => setStaff(true)} />;
  return (<>
    <Login />
    <button type="button" className="su-link su-link--float" onClick={() => setStaff(false)}>Back</button>
  </>);
}
