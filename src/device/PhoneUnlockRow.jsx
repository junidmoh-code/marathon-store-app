// The switch for Face ID or fingerprint, just above Sign out. Only inside the phone apps, and only when the phone has it.
import { askPhoneUnlock, usePhoneUnlock } from "./phoneUnlock.js";

export default function PhoneUnlockRow() {
  const { name, on } = usePhoneUnlock();
  if (!name) return null;
  const label = `Unlock with ${name}`;
  return (
    <div className="id-set__row">
      <span className="id-set__ic"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 11h12a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1zM8 11V7a4 4 0 0 1 8 0v4" /></svg></span>
      <span className="id-set__tx"><span className="id-set__nm">{label}</span></span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className="id-switch" onClick={() => askPhoneUnlock(!on)}><span /></button>
    </div>
  );
}
