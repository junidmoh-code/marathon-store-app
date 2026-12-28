// Fake firebase/auth for the redesign QA build. ?as=<profile> picks who is signed in (profiles in seed.js).
import { PROFILES } from "./seed.js";
const pick = () => { try { const q = new URLSearchParams(location.search).get("as"); if (q) sessionStorage.setItem("qa.as", q); return sessionStorage.getItem("qa.as") || "super"; } catch { return "super"; } };
const make = (n) => { const p = PROFILES[n]; if (!p) return null; return { uid: p.uid, email: p.email, isAnonymous: !!p.anonymous, displayName: p.displayName || null, getIdToken: async () => "qa", getIdTokenResult: async () => ({ claims: {} }) }; };
const auth = { currentUser: make(pick()) };
const cbs = new Set(); const fire = () => cbs.forEach((f) => f(auth.currentUser));
export const getAuth = () => auth, initializeAuth = getAuth, indexedDBLocalPersistence = {}, browserLocalPersistence = {}, browserSessionPersistence = {};
export class GoogleAuthProvider { setCustomParameters() {} }
export const onAuthStateChanged = (_a, cb) => { cbs.add(cb); setTimeout(() => cb(auth.currentUser), 0); return () => cbs.delete(cb); };
export const onIdTokenChanged = onAuthStateChanged;
auth.onAuthStateChanged = (cb) => onAuthStateChanged(auth, cb); auth.onIdTokenChanged = auth.onAuthStateChanged; auth.signOut = () => signOut();
const log = (op, value) => (window.__log = window.__log || []).push({ k: "auth", op, value: value ?? null });
const as = (n) => { try { sessionStorage.setItem("qa.as", n); } catch { /* none */ } auth.currentUser = make(n); fire(); return { user: auth.currentUser }; };
export const signInAnonymously = async () => (log("anonymous"), as("tv"));
export const signInWithCustomToken = async () => (log("customToken"), as("assistant"));
export const signInWithEmailAndPassword = async (_a, email, pin) => { log("password", { email, pin }); if (/^(pin-)?0+$/.test(String(pin))) { const e = new Error("auth/wrong-password"); e.code = "auth/wrong-password"; throw e; } return as("assistant"); };
export const signInWithPopup = async () => (log("popup"), as("super"));
export const signOut = async () => { log("signOut"); try { sessionStorage.setItem("qa.as", "none"); } catch { /* none */ } auth.currentUser = null; fire(); };
