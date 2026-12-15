import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, setPersistence, browserSessionPersistence } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { getDatabase } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";

export const ADMIN_USERNAME = "admin";
export const ADMIN_INTERNAL_EMAIL = "admin@spensa-exam.sch.id";
export const PORTAL_SESSION_KEY = "spensa_portal_active_login_v6";
export const PORTAL_INTERNAL_HOP_KEY = "spensa_portal_internal_hop_v6";

const firebaseConfig = {
  apiKey: "AIzaSyBEZDgW0jkBC5SoOuU_K2_ASC1WQHb9mJc",
  authDomain: "spensa-exam.firebaseapp.com",
  databaseURL: "https://spensa-exam-default-rtdb.asia-southeast1.firebasedatabase.app",
  projectId: "spensa-exam",
  storageBucket: "spensa-exam.firebasestorage.app",
  messagingSenderId: "271874016758",
  appId: "1:271874016758:web:2fe321f5f5c0429bf233d7",
  measurementId: "G-37034B0NP6"
};

export function isFirebaseConfigured() {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.databaseURL);
}

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
setPersistence(auth, browserSessionPersistence).catch(() => {});
const db = getDatabase(app);

export function markPortalActiveLogin() {
  try {
    sessionStorage.setItem(PORTAL_SESSION_KEY, "1");
    sessionStorage.setItem(PORTAL_INTERNAL_HOP_KEY, String(Date.now()));
  } catch {}
}

export function markInternalPortalNav() {
  window.__spensaInternalNav = true;
  try {
    sessionStorage.setItem(PORTAL_INTERNAL_HOP_KEY, String(Date.now()));
  } catch {}
}

export function hasValidPortalLoginSession() {
  try {
    return sessionStorage.getItem(PORTAL_SESSION_KEY) === "1";
  } catch {
    return false;
  }
}

export function clearPortalLoginSession() {
  try {
    sessionStorage.removeItem(PORTAL_SESSION_KEY);
    sessionStorage.removeItem(PORTAL_INTERNAL_HOP_KEY);
  } catch {}
}

export function bindPortalSessionExitGuard() {
  document.addEventListener("click", (e) => {
    const link = e.target?.closest?.("a[href]");
    if (!link) return;
    const href = String(link.getAttribute("href") || "");
    if (/^(dashboard|impor-pdf)\.html(\?|$)/i.test(href)) {
      markInternalPortalNav();
    }
  }, true);

  window.addEventListener("pagehide", () => {
    if (!window.__spensaInternalNav) {
      clearPortalLoginSession();
    }
  });
}

export const FIREBASE_DB_URL = firebaseConfig.databaseURL;
export { app, auth, db };
