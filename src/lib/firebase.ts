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


const firebaseConfig = {
  apiKey: "AIzaSyAqa9VfJIgJvEHAq-2j3ZoEKdXu55PrOlM",
  authDomain: "poeagecrm.firebaseapp.com",
  projectId: "poeagecrm",
  storageBucket: "poeagecrm.firebasestorage.app",
  messagingSenderId: "502711196122",
  appId: "1:502711196122:web:aa0d24a7fef22c503f48e3",
  measurementId: "G-DDZWWEELJ5"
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
