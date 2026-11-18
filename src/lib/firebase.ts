import { initializeApp } from "firebase/app";
import {
  getAuth,
  setPersistence,
  browserLocalPersistence
} from "firebase/auth";

import {
  initializeFirestore,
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

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);

export const db = initializeFirestore(app, {
  localCache: persistentLocalCache({
    tabManager: persistentMultipleTabManager()
  })
});

setPersistence(auth, browserLocalPersistence).catch(console.error);

export default app;
