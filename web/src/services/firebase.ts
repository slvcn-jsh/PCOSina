import { initializeApp, getApp, getApps, type FirebaseApp } from "firebase/app";
import {
  getRedirectResult,
  getAuth,
  initializeAuth,
  inMemoryPersistence,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signInWithRedirect,
  signInAnonymously,
  signOut as firebaseSignOut,
  type Auth,
  type User
} from "firebase/auth";
import {
  getFirestore,
  type Firestore
} from "firebase/firestore";
import {
  getToken as getAppCheckToken,
  initializeAppCheck,
  ReCaptchaEnterpriseProvider,
  type AppCheck
} from "firebase/app-check";

interface FirebaseServices {
  app: FirebaseApp;
  auth: Auth;
  firestore: Firestore;
  appCheck?: AppCheck;
}

let services: FirebaseServices | null | undefined;
let demoServices: { auth: Auth; appCheck: AppCheck } | undefined;
let demoSignIn: Promise<User> | undefined;

function firebaseOptions() {
  return {
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || `${import.meta.env.VITE_FIREBASE_PROJECT_ID}.firebaseapp.com`,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID
  };
}

export function demoLivePlanningConfigured(): boolean {
  return import.meta.env.VITE_PCOSINA_DEMO_LIVE_ENABLED === "true"
    && Boolean(import.meta.env.VITE_PCOSINA_API_BASE_URL?.trim())
    && firebaseConfigured()
    && Boolean(import.meta.env.VITE_FIREBASE_APP_ID && import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY);
}

/** Create a separate, memory-only identity only when a visitor requests live planning. */
export async function getDemoFirebaseHeaders(): Promise<Record<string, string>> {
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      resolveDemoFirebaseHeaders(),
      new Promise<never>((_resolve, reject) => {
        timeout = setTimeout(() => {
          // The SDK has no cancellation API for this work. Release our cached
          // attempt so a later click can retry, without starting an API request.
          demoSignIn = undefined;
          reject(new Error("Live demo access took too long. Your sample week is still available; try again later."));
        }, 15_000);
      })
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
  }
}

async function resolveDemoFirebaseHeaders(): Promise<Record<string, string>> {
  if (!demoLivePlanningConfigured()) {
    throw new Error("Live planning is not configured for this demo. You can still explore the sample week.");
  }
  try {
    if (!demoServices) {
      const name = "pcosina-portfolio-demo";
      const app = getApps().find((candidate) => candidate.name === name) || initializeApp(firebaseOptions(), name);
      const appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY!),
        isTokenAutoRefreshEnabled: true
      });
      const auth = initializeAuth(app, { persistence: inMemoryPersistence });
      demoServices = { auth, appCheck };
    }
    const { auth, appCheck } = demoServices;
    if (!demoSignIn) {
      demoSignIn = signInAnonymously(auth).then((credential) => credential.user);
    }
    const user = await demoSignIn;
    const [token, checked] = await Promise.all([user.getIdToken(), getAppCheckToken(appCheck)]);
    return { Authorization: `Bearer ${token}`, "X-Firebase-AppCheck": checked.token };
  } catch (error) {
    demoSignIn = undefined;
    const code = typeof error === "object" && error !== null && "code" in error ? String(error.code) : "";
    if (code === "auth/operation-not-allowed" || code === "auth/admin-restricted-operation") {
      throw new Error("Live demo access is not enabled yet. You can still explore the sample week.");
    }
    throw new Error("Live demo access could not be verified. Your sample week is still available. Try again later.");
  }
}

export function firebaseConfigured(): boolean {
  return Boolean(
    import.meta.env.VITE_FIREBASE_API_KEY &&
      import.meta.env.VITE_FIREBASE_PROJECT_ID
  );
}

export function getFirebaseServices(): FirebaseServices | null {
  if (services !== undefined) return services;
  if (!firebaseConfigured()) {
    services = null;
    return services;
  }

  const app = getApps().some((candidate) => candidate.name === "[DEFAULT]")
    ? getApp()
    : initializeApp(firebaseOptions());

  const auth = getAuth(app);
  const firestore = getFirestore(app);
  const siteKey = import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY;
  let appCheck: AppCheck | undefined;
  if (siteKey && typeof window !== "undefined") {
    try {
      appCheck = initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(siteKey),
        isTokenAutoRefreshEnabled: true
      });
    } catch {
      appCheck = undefined;
    }
  }

  services = { app, auth, firestore, appCheck };
  return services;
}

export function currentFirebaseUser(): User | null {
  return getFirebaseServices()?.auth.currentUser ?? null;
}

export function onFirebaseUserChanged(callback: (user: User | null) => void): (() => void) | null {
  const auth = getFirebaseServices()?.auth;
  if (!auth) return null;
  return onAuthStateChanged(auth, callback);
}

export async function getGoogleRedirectUser(): Promise<User | null> {
  const auth = getFirebaseServices()?.auth;
  if (!auth) return null;
  const credential = await getRedirectResult(auth);
  return credential?.user ?? null;
}

export async function signInWithGoogle(): Promise<User | null> {
  const auth = getFirebaseServices()?.auth;
  if (!auth) throw new Error("Firebase web config is not available.");
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: "select_account" });
  try {
    const credential = await signInWithPopup(auth, provider);
    return credential.user;
  } catch (error) {
    if (shouldUseRedirect(error)) {
      await signInWithRedirect(auth, provider);
      return null;
    }
    throw error;
  }
}

export async function signOutFirebase(): Promise<void> {
  const auth = getFirebaseServices()?.auth;
  if (auth) await firebaseSignOut(auth);
}

export async function getFirebaseIdTokenHeader(): Promise<Record<string, string>> {
  const user = currentFirebaseUser();
  if (!user) return {};
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

export async function getFirebaseAppCheckHeader(): Promise<Record<string, string>> {
  const appCheck = getFirebaseServices()?.appCheck;
  if (!appCheck) return {};
  const token = await getAppCheckToken(appCheck);
  return { "X-Firebase-AppCheck": token.token };
}

function shouldUseRedirect(error: unknown): boolean {
  const code = typeof error === "object" && error !== null && "code" in error ? String((error as { code: unknown }).code) : "";
  return [
    "auth/popup-blocked",
    "auth/popup-closed-by-user",
    "auth/cancelled-popup-request",
    "auth/operation-not-supported-in-this-environment"
  ].includes(code);
}
