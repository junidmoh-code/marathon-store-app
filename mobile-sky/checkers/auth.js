// Who is signed in to the made-up shop: a made-up owner, so every screen is there. Signing out leaves it.
const user = { uid: "qa-super", email: "owner@example.invalid", displayName: "Owner", isAnonymous: false, metadata: { lastSignInTime: "now" }, getIdToken: async () => "made-up", getIdTokenResult: async () => ({ claims: {} }) };
const auth = { currentUser: user };
const later = (cb) => { let on = true; setTimeout(() => on && cb(user), 0); return () => { on = false; }; };
const same = async () => ({ user });
const leave = async () => { window.__leaveCheckers(); };
Object.assign(auth, { onAuthStateChanged: later, onIdTokenChanged: later, signOut: leave });
export const getAuth = () => auth;
export class GoogleAuthProvider { setCustomParameters() {} }
export const onAuthStateChanged = (_a, cb) => later(cb);
export const onIdTokenChanged = onAuthStateChanged;
export { same as signInAnonymously, same as signInWithCustomToken, same as signInWithEmailAndPassword, same as signInWithPopup, same as signInWithCredential, leave as signOut };
export const signInWithRedirect = async () => {}; export const getRedirectResult = async () => null;
export const setPersistence = async () => {}; export const browserLocalPersistence = {}; export const inMemoryPersistence = {};
