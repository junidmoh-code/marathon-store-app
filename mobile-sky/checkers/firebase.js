// Stands in for src/firebase.js, so the live project's address and key are not in this page's files at all.
import { app as made } from "./made.js";
import { getDatabase } from "firebase/database"; import { getFunctions } from "firebase/functions"; import { getStorage } from "firebase/storage"; import { getAuth, GoogleAuthProvider } from "firebase/auth";
export const app = made, database = getDatabase(), functions = getFunctions(), functionsUS = getFunctions(), storage = getStorage(), auth = getAuth(), googleProvider = new GoogleAuthProvider();
