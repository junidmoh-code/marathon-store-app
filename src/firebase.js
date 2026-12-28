// Firebase initialization for Marathon Store.
// Realtime Database is used for live sync of products and orders across devices.
import { initializeApp } from "firebase/app";
import { getDatabase } from "firebase/database";
import { getFunctions } from "firebase/functions";
import { getStorage } from "firebase/storage";
import { getAuth, initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence, GoogleAuthProvider } from "firebase/auth";
import { inPhoneApp } from "./utils/phoneApp.js";

const firebaseConfig = {
  apiKey: "AIzaSyAA3r3arlTQvouidDWY0OE-Y2t5ZUF8kCo",
  authDomain: "marathon-club.firebaseapp.com",
  databaseURL: "https://marathon-club-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "marathon-club",
  storageBucket: "marathon-club.firebasestorage.app",
  messagingSenderId: "306270814317",
  appId: "1:306270814317:web:470395933121de7dbdbf64",
};

export const app            = initializeApp(firebaseConfig);
export const database       = getDatabase(app);
export const functions      = getFunctions(app, "europe-west1");   // existing: sendWhatsApp
export const functionsUS    = getFunctions(app, "us-central1");    // Phase 1: broadcast Cloud Functions
export const storage        = getStorage(app);
// On a phone getAuth() first loads Google's pop-up helper and says who is signed in only when that answers. Inside the
// phone app it never does (up to a minute of "Loading…" at every start), and Google blocks its sign-in there anyway: the
// phone app starts without the helper, with the same places to keep a sign-in. The website is as it always was.
export const auth           = inPhoneApp()
  ? initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence] })
  : getAuth(app);
export const googleProvider = new GoogleAuthProvider();

// Expose auth on window for debug parity with existing patterns
// (window.__pwaInstallPrompt, window.__sourceDebug, window.__orderAudit).
if (typeof window !== "undefined") window.auth = auth;
