// src/firebase.js and the other firebase/* entry points, faked for the perf
// harness. One signed-in staff member; Storage and callables answer after a
// modelled round trip and are counted in window.__perfNet.
import { NET } from "./fakeDb.js";
export const app = {}; export const database = { fake: true }; export const functions = { region: "europe-west1" }; export const functionsUS = {};
export const storage = {};
const user = { uid: "harness", email: "harness@example.invalid", emailVerified: true, isAnonymous: false, displayName: "Harness",
  getIdToken: async () => "t", getIdTokenResult: async () => ({ claims: {}, token: "t" }) };
export const auth = { currentUser: user };
if (typeof window !== "undefined") window.auth = auth;
export class GoogleAuthProvider {}
export const googleProvider = new GoogleAuthProvider();
export const initializeApp = () => ({}); export const getApp = () => ({}); export const getApps = () => [];
export const getAuth = () => auth;
export const onAuthStateChanged = (_a, cb) => { const t = setTimeout(() => cb(auth.currentUser), 0); return () => clearTimeout(t); };
export const onIdTokenChanged = onAuthStateChanged;
export const signInAnonymously = async () => ({ user }); export const signInWithCustomToken = async () => ({ user });
export const signInWithEmailAndPassword = async () => ({ user }); export const signInWithPopup = async () => ({ user }); export const signOut = async () => {};
export const setPersistence = async () => {}; export const browserLocalPersistence = {}; export const indexedDBLocalPersistence = {};
const net = () => { if (!window.__perfNet) window.__perfNet = { bytes: {}, reads: [], total: 0, open: 0, opened: 0 }; return window.__perfNet; };
const trip = (kind, key, bytes, extraMs = 0) => new Promise((res) => {
  const p = net(); p.reads.push({ key, bytes, kind, at: Math.round(performance.now()) });
  if (kind === "upload") p.uploaded = (p.uploaded || 0) + bytes;
  // upload side of Slow 4G: 750 kbit/s
  const ms = NET.on ? NET.rttMs + extraMs + (kind === "upload" ? bytes / (750000 / 8 / 1000) : 0) : 0;
  setTimeout(res, ms);
});
export const getFunctions = () => ({});
// A callable answers after one round trip plus the server's own work.
export const CALLABLES = {};
export const httpsCallable = (_f, name) => async (payload) => {
  await trip("callable", `fn:${name}`, JSON.stringify(payload ?? null).length, 350);
  const h = CALLABLES[name];
  return { data: h ? await h(payload) : { ok: true } };
};
export const getStorage = () => ({});
export const ref = (_s, path) => ({ fullPath: path || "", name: String(path || "").split("/").pop() });
export const storageRef = ref;
export const getDownloadURL = async (r) => { await trip("storage", `dl:${r.fullPath}`, 200); return `https://fake.invalid/${r.fullPath}`; };
export const uploadBytes = async (r, blob) => { await trip("upload", `up:${r.fullPath}`, (blob && blob.size) || 0); return { ref: r, metadata: {} }; };
export const uploadBytesResumable = (r, blob) => {
  const p = uploadBytes(r, blob); const snapshot = { ref: r, bytesTransferred: (blob && blob.size) || 0, totalBytes: (blob && blob.size) || 0, state: "success" };
  const task = { snapshot, on(_e, _n, err, done) { p.then(() => done && done(), err); return () => {}; }, then: (a, b) => p.then(() => snapshot).then(a, b), catch: (b) => p.catch(b), cancel() {}, pause() {}, resume() {} };
  return task;
};
export const deleteObject = async () => {}; export const getMetadata = async () => ({ contentType: "image/jpeg", size: 1 }); export const getBlob = async () => new Blob();
export const getMessaging = () => ({}); export const isSupported = async () => false; export const onMessage = () => () => {}; export const getToken = async () => null; export const deleteToken = async () => true;
