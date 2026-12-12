import { initializeApp } from "firebase/app";
import {
  getAuth,
  connectAuthEmulator,
  setPersistence,
  browserLocalPersistence
} from "firebase/auth";

import {
  initializeFirestore,
  connectFirestoreEmulator,
  persistentLocalCache,
  persistentMultipleTabManager
} from "firebase/firestore";


// Set in .env (or the Vercel dashboard). The fallbacks are the public web config of the live project.
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyAqa9VfJIgJvEHAq-2j3ZoEKdXu55PrOlM",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "poeagecrm.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "poeagecrm",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "poeagecrm.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "502711196122",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:502711196122:web:aa0d24a7fef22c503f48e3",
  measurementId: import.meta.env.VITE_FIREBASE_MEASUREMENT_ID || "G-DDZWWEELJ5"
};

// Local development only. A "demo-" project ID can never reach real Firebase services.
const useEmulators = import.meta.env.DEV && import.meta.env.VITE_USE_EMULATORS === "true";

const app = initializeApp(useEmulators ? { ...firebaseConfig, projectId: "demo-poeagecrm" } : firebaseConfig);

export const auth = getAuth(app);

export const db = initializeFirestore(app, {
  // Optional fields (department, photoURL, ...) may be undefined; skip them instead of throwing.
  ignoreUndefinedProperties: true,
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});

if (useEmulators) {
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8080);
}

setPersistence(auth, browserLocalPersistence).catch(console.error);

export default app;
