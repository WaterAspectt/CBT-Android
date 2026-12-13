import {
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  sendEmailVerification,
  onAuthStateChanged,
  signOut
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, get, set, update, push } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import {
  auth,
  db,
  isFirebaseConfigured,
  ADMIN_USERNAME,
  ADMIN_INTERNAL_EMAIL,
  FIREBASE_DB_URL
} from "./firebase-config.js";

const I18N = {
  id: {
    loadingSession: "Memeriksa sesi akun...",
    tabLogin: "Masuk",
    tabRegister: "Daftar Guru",
    loginTitle: "Masuk",
    loginDesc: "Khusus guru dan admin.",
    labelIdentifier: "Email atau Username",
    labelPassword: "Password",
    forgotLink: "Lupa password?",
    btnLogin: "MASUK",
    btnLoginLoading: "Memproses...",
    regTitle: "Daftar Akun Guru",
    regDesc: "Isi data berikut untuk mendaftar.",
    labelFullName: "Nama Lengkap",
    labelNip: "NIP / Kode",
    labelSubject: "Mata Pelajaran",
    labelEmail: "Email",
    labelConfirmPassword: "Konfirmasi Password",
    btnRegister: "DAFTAR",
    btnRegisterLoading: "Mendaftarkan...",
    backToLogin: "Kembali ke halaman masuk",
    forgotTitle: "Ganti Password",
    forgotDesc: "Link ganti password akan dikirim ke email Anda.",
    btnForgot: "Kirim Link",
    btnForgotLoading: "Mengirim...",
    forgotSuccess: "Link sudah dikirim. Cek email Anda.",
    pendingTitle: "Akses Akun Dinonaktifkan",
    pendingDesc: "Akun ini sedang dinonaktifkan oleh Admin.",
    rejectedTitle: "Akses Akun Dinonaktifkan",
    rejectedDesc: "Akun Anda dinonaktifkan sementara oleh Admin CBT SMP Negeri 1 Singaraja.",
    summaryName: "Nama",
    summaryEmail: "Email",
    summaryStatus: "Status",
    statusPending: "Nonaktif",
    statusRejected: "Nonaktif",
    btnCheckStatus: "Coba Masuk Lagi",
    btnCheckStatusLoading: "Memeriksa...",
    btnLogout: "Keluar / Ganti Akun",
    stillPendingMsg: "Akun Anda masih berstatus nonaktif.",
    errOffline: "Koneksi internet terputus. Periksa jaringan lalu coba lagi.",
    errIdRequired: "Username admin atau email wajib diisi.",
    errEmailInvalid: "Format email tidak valid (atau ketik 'admin' untuk akun admin).",
    errPassRequired: "Password wajib diisi.",
    errPassMin: "Password minimal 6 karakter.",
    errNameRequired: "Nama lengkap wajib diisi.",
    errNameMin: "Nama lengkap minimal 3 karakter.",
    errSubjectRequired: "Mata pelajaran wajib diisi.",
    errConfirmMismatch: "Konfirmasi password tidak cocok.",
    errInvalidCred: "Username/email atau password salah.",
    errEmailUsed: "Email ini sudah terdaftar.",
    errTooManyReq: "Terlalu banyak percobaan. Tunggu beberapa menit.",
    errProfileMissing: "Data akun tidak ditemukan. Hubungi admin.",
    errGeneric: "Gagal terhubung. Cek internet Anda."
  },
  en: {
    loadingSession: "Checking session...",
    tabLogin: "Sign In",
    tabRegister: "Teacher Sign Up",
    loginTitle: "Admin & Teacher Sign In",
    loginDesc: "Enter username admin or your teacher email.",
    labelIdentifier: "Admin Username / Teacher Email",
    labelPassword: "Password",
    forgotLink: "Forgot password?",
    btnLogin: "SIGN IN",
    btnLoginLoading: "Signing in...",
    regTitle: "Teacher Registration",
    regDesc: "Fill in your details to sign up.",
    labelFullName: "Full Name",
    labelNip: "Employee ID",
    labelSubject: "Subject",
    labelEmail: "Email",
    labelConfirmPassword: "Confirm Password",
    btnRegister: "SIGN UP",
    btnRegisterLoading: "Registering...",
    backToLogin: "Back to sign in",
    forgotTitle: "Reset Password",
    forgotDesc: "Enter your registered email address to receive a reset link.",
    btnForgot: "Send Reset Link",
    btnForgotLoading: "Sending...",
    forgotSuccess: "A password reset link has been sent to your email.",
    pendingTitle: "Account Disabled",
    pendingDesc: "Your account is currently disabled by Admin.",
    rejectedTitle: "Account Disabled",
    rejectedDesc: "Your account is disabled. Contact the school CBT administrator.",
    summaryName: "Name",
    summaryEmail: "Email",
    summaryStatus: "Status",
    statusPending: "Disabled",
    statusRejected: "Disabled",
    btnCheckStatus: "Check Again",
    btnCheckStatusLoading: "Checking...",
    btnLogout: "Sign Out / Switch Account",
    stillPendingMsg: "Your account is still disabled.",
    errOffline: "No internet connection.",
    errIdRequired: "Admin username or email is required.",
    errEmailInvalid: "Enter a valid email address (or type 'admin').",
    errPassRequired: "Password is required.",
    errPassMin: "Password must be at least 6 characters.",
    errNameRequired: "Full name is required.",
    errNameMin: "Full name must be at least 3 characters.",
    errSubjectRequired: "Subject is required.",
    errConfirmMismatch: "Password confirmation does not match.",
    errInvalidCred: "Invalid username/email or password.",
    errEmailUsed: "This email is already registered.",
    errTooManyReq: "Too many attempts. Please wait a few minutes.",
    errProfileMissing: "Account profile not found in database.",
    errGeneric: "Unable to connect to the server."
  }
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SAVED_ACCOUNTS_KEY = "spensa_saved_accounts";
let currentLang = localStorage.getItem("spensa_lang") === "en" ? "en" : "id";
let isBusy = false;
let failedLoginCount = Number(sessionStorage.getItem("spensa_fail_cnt") || 0);
let loginLockUntil = Number(sessionStorage.getItem("spensa_lock_until") || 0);

function detectClientDevice() {
  const ua = navigator.userAgent || "";
  let os = "Perangkat Web";
  if (/Windows/i.test(ua)) os = "Windows PC";
  else if (/Android/i.test(ua)) os = "Android HP";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iPhone / iPad";
  else if (/Mac/i.test(ua)) os = "Mac / Laptop";
  else if (/Linux/i.test(ua)) os = "Linux PC";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/Chrome\//i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua)) browser = "Safari";

  return `${os} · ${browser}`;
}

function getSavedAccounts() {
  try {
    const raw = JSON.parse(localStorage.getItem(SAVED_ACCOUNTS_KEY) || "[]");
    return Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && x.trim()) : [];
  } catch {
    return [];
  }
}

function rememberAccountForAutofill(identifier) {
  const clean = String(identifier || "").trim().toLowerCase();
  if (!clean) return;
  const list = getSavedAccounts().filter((x) => x.toLowerCase() !== clean);
  list.unshift(clean);
  localStorage.setItem(SAVED_ACCOUNTS_KEY, JSON.stringify(list.slice(0, 12)));
  localStorage.setItem("spensa_last_account", clean);
  populateSavedAccountsDatalist();
}

function populateSavedAccountsDatalist() {
  const dl = document.getElementById("savedAccountsList");
  if (!dl) return;
  const list = getSavedAccounts();
  dl.innerHTML = list
    .map((acc) => `<option value="${acc.replace(/"/g, "&quot;")}"></option>`)
    .join("");
}

function checkRateLimitLock() {
  const now = Date.now();
  if (loginLockUntil > now) {
    const sec = Math.ceil((loginLockUntil - now) / 1000);
    showAlert("error", `Terlalu banyak percobaan gagal. Tunggu ${sec} detik sebelum mencoba lagi.`);
    return true;
  }
  return false;
}

function recordLoginFailure() {
  failedLoginCount += 1;
  sessionStorage.setItem("spensa_fail_cnt", String(failedLoginCount));
  if (failedLoginCount >= 5) {
    loginLockUntil = Date.now() + 30000;
    sessionStorage.setItem("spensa_lock_until", String(loginLockUntil));
    failedLoginCount = 0;
  }
}

function resetLoginFailures() {
  failedLoginCount = 0;
  loginLockUntil = 0;
  sessionStorage.removeItem("spensa_fail_cnt");
  sessionStorage.removeItem("spensa_lock_until");
}

let pendingProfileCache = null;

const t = (key) => I18N[currentLang][key] || key;
const resolveLoginEmail = (raw) => {
  const c = raw.trim().toLowerCase();
  return c === ADMIN_USERNAME ? ADMIN_INTERNAL_EMAIL : c;
};

function showAlert(type, msg) {
  const box = document.getElementById("globalAlert");
  const text = document.getElementById("globalAlertText");
  if (!box || !text) return;
  box.className = `alert alert-${type}`;
  text.textContent = msg;
}
function hideAlert() { document.getElementById("globalAlert")?.classList.add("hidden"); }

function setFieldError(inputId, errorId, message) {
  const input = document.getElementById(inputId);
  const errEl = document.getElementById(errorId);
  if (!input || !errEl) return;
  if (message) {
    input.setAttribute("aria-invalid", "true");
    errEl.textContent = message;
    errEl.classList.remove("hidden");
  } else {
    input.removeAttribute("aria-invalid");
    errEl.textContent = "";
    errEl.classList.add("hidden");
  }
}

function clearAllErrors() {
  document.querySelectorAll(".form-input").forEach((el) => el.removeAttribute("aria-invalid"));
  document.querySelectorAll(".field-error").forEach((el) => { el.textContent = ""; el.classList.add("hidden"); });
}

function setButtonLoading(btnId, loading, defaultKey, loadingKey) {
  const btn = document.getElementById(btnId);
  if (!btn) return;
  btn.disabled = loading;
  btn.querySelector(".spinner")?.classList.toggle("hidden", !loading);
  const lbl = btn.querySelector(".btn-text");
  if (lbl) lbl.textContent = loading ? t(loadingKey) : t(defaultKey);
}

function showView(viewId, keepAlert = false) {
  ["viewLoading", "viewLogin", "viewRegister", "viewForgot", "viewPending"].forEach((id) => {
    document.getElementById(id)?.classList.toggle("hidden", id !== viewId);
  });
  if (viewId !== "viewPending") pendingProfileCache = null;
  const tabs = document.getElementById("authTabs");
  if (tabs) tabs.classList.toggle("hidden", viewId !== "viewLogin" && viewId !== "viewRegister");
  const tabLogin = document.getElementById("tabLogin");
  const tabRegister = document.getElementById("tabRegister");
  if (tabLogin && tabRegister) {
    const isLogin = viewId === "viewLogin";
    tabLogin.classList.toggle("active", isLogin);
    tabRegister.classList.toggle("active", !isLogin);
    tabLogin.setAttribute("aria-selected", String(isLogin));
    tabRegister.setAttribute("aria-selected", String(!isLogin));
  }
  clearAllErrors();
  if (!keepAlert) hideAlert();
}

function renderPendingView(profile, fallbackEmail) {
  pendingProfileCache = { ...profile, email: profile?.email || fallbackEmail || "-" };
  document.getElementById("pendingNameVal").textContent = pendingProfileCache.nama || "-";
  document.getElementById("pendingEmailVal").textContent = pendingProfileCache.email;
  document.getElementById("pendingIconWrap")?.classList.add("is-rejected");
  document.getElementById("pendingTitle").textContent = t("rejectedTitle");
  document.getElementById("pendingDesc").textContent = t("rejectedDesc");
  const badge = document.getElementById("pendingStatusBadge");
  badge.textContent = t("statusRejected");
  badge.className = "badge badge-danger";
  showView("viewPending", true);
}

function applyLanguage(lang) {
  currentLang = lang === "en" ? "en" : "id";
  localStorage.setItem("spensa_lang", currentLang);
  document.documentElement.lang = currentLang;
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (I18N[currentLang][key]) el.textContent = I18N[currentLang][key];
  });
  document.getElementById("langIdBtn")?.classList.toggle("active", currentLang === "id");
  document.getElementById("langEnBtn")?.classList.toggle("active", currentLang === "en");
  if (pendingProfileCache) renderPendingView(pendingProfileCache, pendingProfileCache.email);
}

function mapError(error) {
  const code = error?.code || "";
  if (["auth/invalid-credential", "auth/wrong-password", "auth/user-not-found"].includes(code)) return t("errInvalidCred");
  if (code === "auth/email-already-in-use") return t("errEmailUsed");
  if (code === "auth/too-many-requests") return t("errTooManyReq");
  if (code === "auth/network-request-failed") return t("errOffline");
  if (code === "app/timeout" || error?.name === "AbortError") return "Koneksi ke server terlalu lambat (timeout). Periksa internet lalu coba masuk lagi.";
  return t("errGeneric");
}


function withTimeout(promise, ms, label = "timeout") {
  let timer = null;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Request timeout (${label})`);
      err.code = "app/timeout";
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function fetchUserProfileSafely(user) {
  // 1. Coba SDK Realtime Database dengan batas waktu 4.5 detik
  try {
    const snap = await withTimeout(get(ref(db, `users/${user.uid}`)), 4500, "rtdb-get-user");
    return snap.exists() ? snap.val() : null;
  } catch (sdkErr) {
    // Jika memang permission denied, langsung lempar
    const msg = String(sdkErr?.message || sdkErr?.code || "").toLowerCase();
    if (msg.includes("permission_denied") || msg.includes("permission denied")) {
      throw sdkErr;
    }
  }

  // 2. Fallback otomatis ke REST HTTPS Firebase terautentikasi (tahan blokir WebSocket)
  const baseUrl = String(FIREBASE_DB_URL || "").replace(/\/+$/, "");
  if (!baseUrl) {
    const err = new Error("Database URL tidak tersedia");
    err.code = "auth/network-request-failed";
    throw err;
  }
  const idToken = await withTimeout(user.getIdToken(), 4500, "id-token");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const resp = await fetch(
      `${baseUrl}/users/${encodeURIComponent(user.uid)}.json?auth=${encodeURIComponent(idToken)}`,
      { method: "GET", cache: "no-store", signal: ctrl.signal }
    );
    clearTimeout(timer);
    if (!resp.ok) {
      const err = new Error(`HTTP ${resp.status}`);
      err.code = resp.status === 401 || resp.status === 403 ? "permission_denied" : "auth/network-request-failed";
      throw err;
    }
    const data = await resp.json();
    return data && typeof data === "object" ? data : null;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

async function recordLoginActivity(user, profile, isNewSessionLogin = false) {
  const now = Date.now();
  const device = detectClientDevice();
  const prevLogs = Array.isArray(profile.riwayatLog)
    ? profile.riwayatLog
    : (profile.riwayatLog && typeof profile.riwayatLog === "object" ? Object.values(profile.riwayatLog) : []);

  const newLogEntry = {
    id: `L_${now}`,
    uid: user.uid,
    nama: profile.nama || user.email,
    email: profile.email || user.email,
    role: profile.role || "guru",
    aksi: "Login Akun",
    detail: "Login ke dashboard",
    perangkat: device,
    waktu: now
  };

  const updatedLogs = isNewSessionLogin
    ? [newLogEntry, ...prevLogs].slice(0, 40)
    : prevLogs.slice(0, 40);

  const patch = {
    nama: profile.nama || user.email,
    email: profile.email || user.email,
    role: profile.role || "guru",
    status: profile.status || "approved",
    terakhirAktif: now,
    sedangOnline: true,
    perangkatTerakhir: device,
    riwayatLog: updatedLogs
  };
  if (isNewSessionLogin || !profile.terakhirLogin) {
    patch.terakhirLogin = now;
    patch.jumlahLogin = (Number(profile.jumlahLogin) || 0) + 1;
    patch.aktivitasTerakhir = "Login ke Portal CBT";
    patch.waktuAktivitasTerakhir = now;
  }

  try {
    await withTimeout(update(ref(db, `users/${user.uid}`), patch), 2500, "record-login-update");
  } catch {}

  if (isNewSessionLogin) {
    try {
      const logRef = push(ref(db, "log_aktivitas"));
      await withTimeout(set(logRef, newLogEntry), 2500, "record-login-log");
    } catch {}
  }
}

async function checkAccountAndRoute(user, isExplicitLogin = false) {
  try {
    const profile = await fetchUserProfileSafely(user);
    if (!profile) {
      await signOut(auth).catch(() => {});
      showView("viewLogin", true);
      showAlert("error", t("errProfileMissing"));
      return;
    }

    // Wajib verifikasi email untuk pendaftar baru yang ditandai requiresEmailVerification
    if (profile.wajibVerifikasiEmail && !user.emailVerified && user.email !== ADMIN_INTERNAL_EMAIL) {
      try {
        await sendEmailVerification(user);
      } catch {}
      await signOut(auth);
      showView("viewLogin", true);
      showAlert("error", "Email belum diverifikasi. Cek kotak masuk (atau folder Spam) Gmail Anda dan klik tautan verifikasi terlebih dahulu.");
      return;
    }

    if (profile.status === "rejected") {
      renderPendingView(profile, user.email);
      return;
    }

    await recordLoginActivity(user, profile, isExplicitLogin);
    window.location.href = "dashboard.html";
  } catch (err) {
    showView("viewLogin", true);
    showAlert("error", mapError(err));
  }
}

document.addEventListener("DOMContentLoaded", () => {
  populateSavedAccountsDatalist();

  const logoImg = document.getElementById("schoolLogoImg");
  const logoFb = document.getElementById("schoolLogoFallback");
  if (logoImg && logoFb) {
    const fb = () => { logoImg.classList.add("hidden"); logoFb.classList.remove("hidden"); };
    logoImg.addEventListener("error", fb);
    if (logoImg.complete && logoImg.naturalWidth === 0) fb();
  }

  document.querySelectorAll("[data-toggle-password]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const input = document.getElementById(btn.getAttribute("data-toggle-password"));
      if (!input) return;
      const show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.setAttribute("aria-pressed", String(show));
      btn.querySelector(".icon-eye")?.classList.toggle("hidden", show);
      btn.querySelector(".icon-eye-off")?.classList.toggle("hidden", !show);
    });
  });

  applyLanguage(currentLang);
  document.getElementById("langIdBtn")?.addEventListener("click", () => applyLanguage("id"));
  document.getElementById("langEnBtn")?.addEventListener("click", () => applyLanguage("en"));
  document.getElementById("tabLogin")?.addEventListener("click", () => showView("viewLogin"));
  document.getElementById("tabRegister")?.addEventListener("click", () => showView("viewRegister"));
  document.getElementById("btnOpenForgot")?.addEventListener("click", () => showView("viewForgot"));
  document.getElementById("btnBackToLogin")?.addEventListener("click", () => showView("viewLogin"));

  [
    ["loginIdentifier", "loginIdentifierError"], ["loginPassword", "loginPasswordError"],
    ["regNama", "regNamaError"], ["regMapel", "regMapelError"], ["regEmail", "regEmailError"],
    ["regPassword", "regPasswordError"], ["regConfirmPassword", "regConfirmPasswordError"],
    ["forgotEmail", "forgotEmailError"]
  ].forEach(([i, e]) => document.getElementById(i)?.addEventListener("input", () => setFieldError(i, e, "")));

  document.getElementById("formLogin")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy || checkRateLimitLock()) return;
    hideAlert();
    const rawId = document.getElementById("loginIdentifier").value.trim();
    const password = document.getElementById("loginPassword").value;
    let valid = true;
    if (!rawId) { setFieldError("loginIdentifier", "loginIdentifierError", t("errIdRequired")); valid = false; }
    else if (!EMAIL_REGEX.test(resolveLoginEmail(rawId))) { setFieldError("loginIdentifier", "loginIdentifierError", t("errEmailInvalid")); valid = false; }
    if (!password || password.length < 6) { setFieldError("loginPassword", "loginPasswordError", !password ? t("errPassRequired") : t("errPassMin")); valid = false; }
    if (!valid) return;
    if (!navigator.onLine) { showAlert("error", t("errOffline")); return; }

    isBusy = true;
    setButtonLoading("btnLogin", true, "btnLogin", "btnLoginLoading");
    try {
      const cred = await signInWithEmailAndPassword(auth, resolveLoginEmail(rawId), password);
      resetLoginFailures();
      rememberAccountForAutofill(rawId);
      await checkAccountAndRoute(cred.user, true);
    } catch (err) {
      recordLoginFailure();
      showAlert("error", mapError(err));
    } finally {
      isBusy = false;
      setButtonLoading("btnLogin", false, "btnLogin", "btnLoginLoading");
    }
  });

  document.getElementById("formRegister")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy) return;
    hideAlert();
    const nama = document.getElementById("regNama").value.trim();
    const nip = document.getElementById("regNip").value.trim();
    const mapel = document.getElementById("regMapel").value.trim();
    const email = document.getElementById("regEmail").value.trim().toLowerCase();
    const password = document.getElementById("regPassword").value;
    const confirm = document.getElementById("regConfirmPassword").value;
    let valid = true;
    if (!nama || nama.length < 3) { setFieldError("regNama", "regNamaError", !nama ? t("errNameRequired") : t("errNameMin")); valid = false; }
    if (!mapel) { setFieldError("regMapel", "regMapelError", t("errSubjectRequired")); valid = false; }
    if (!email || !EMAIL_REGEX.test(email)) { setFieldError("regEmail", "regEmailError", t("errEmailInvalid")); valid = false; }
    if (!password || password.length < 6) { setFieldError("regPassword", "regPasswordError", !password ? t("errPassRequired") : t("errPassMin")); valid = false; }
    if (confirm !== password) { setFieldError("regConfirmPassword", "regConfirmPasswordError", t("errConfirmMismatch")); valid = false; }
    if (!valid) return;
    if (!navigator.onLine) { showAlert("error", t("errOffline")); return; }

    isBusy = true;
    setButtonLoading("btnRegister", true, "btnRegister", "btnRegisterLoading");
    try {
      const cred = await createUserWithEmailAndPassword(auth, email, password);
      await sendEmailVerification(cred.user);

      const now = Date.now();
      const device = detectClientDevice();
      const initLog = [{
        id: `L_${now}`,
        uid: cred.user.uid,
        nama,
        email,
        role: "guru",
        aksi: "Daftar Akun Baru",
        detail: `Mendaftar akun guru (${mapel})`,
        perangkat: device,
        waktu: now
      }];
      const profile = {
        nama,
        nip: nip || "-",
        mapel,
        email,
        role: "guru",
        status: "approved",
        wajibVerifikasiEmail: true,
        dibuatPada: now,
        terakhirLogin: now,
        terakhirAktif: now,
        sedangOnline: false,
        jumlahLogin: 0,
        perangkatTerakhir: device,
        halamanAktif: "Login",
        aktivitasTerakhir: "Daftar akun baru (verifikasi email dikirim)",
        waktuAktivitasTerakhir: now,
        riwayatLog: initLog
      };
      try {
        await set(ref(db, `users/${cred.user.uid}`), profile);
      } catch {
        profile.status = "pending";
        await set(ref(db, `users/${cred.user.uid}`), profile);
      }
      try {
        const logRef = push(ref(db, "log_aktivitas"));
        await set(logRef, initLog[0]);
      } catch {}

      rememberAccountForAutofill(email);
      document.getElementById("formRegister")?.reset();
      await signOut(auth);
      showView("viewLogin", true);
      showAlert("success", `Pendaftaran berhasil! Tautan verifikasi telah dikirim ke ${email}. Buka kotak masuk (atau Spam) Gmail Anda dan klik tautan tersebut sebelum login.`);
    } catch (err) {
      showAlert("error", mapError(err));
    } finally {
      isBusy = false;
      setButtonLoading("btnRegister", false, "btnRegister", "btnRegisterLoading");
    }
  });

  document.getElementById("formForgot")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (isBusy) return;
    hideAlert();
    const email = document.getElementById("forgotEmail").value.trim();
    if (!EMAIL_REGEX.test(email)) { setFieldError("forgotEmail", "forgotEmailError", t("errEmailInvalid")); return; }
    isBusy = true;
    setButtonLoading("btnForgot", true, "btnForgot", "btnForgotLoading");
    try {
      await sendPasswordResetEmail(auth, email);
      showAlert("success", t("forgotSuccess"));
      document.getElementById("formForgot")?.reset();
    } catch (err) {
      showAlert("error", mapError(err));
    } finally {
      isBusy = false;
      setButtonLoading("btnForgot", false, "btnForgot", "btnForgotLoading");
    }
  });

  document.getElementById("btnCheckStatus")?.addEventListener("click", async () => {
    if (!auth.currentUser || isBusy) return;
    isBusy = true;
    hideAlert();
    setButtonLoading("btnCheckStatus", true, "btnCheckStatus", "btnCheckStatusLoading");
    await checkAccountAndRoute(auth.currentUser, false);
    isBusy = false;
    setButtonLoading("btnCheckStatus", false, "btnCheckStatus", "btnCheckStatusLoading");
  });

  document.getElementById("btnPendingLogout")?.addEventListener("click", async () => {
    await signOut(auth);
    showView("viewLogin");
  });

  if (!isFirebaseConfigured()) { showView("viewLogin"); return; }

  // Jika diarahkan balik dari dashboard karena koneksi/sesi gagal, jangan langsung loop otomatis
  const urlParams = new URLSearchParams(window.location.search);
  if (urlParams.get("from") === "dashboard_error") {
    showView("viewLogin", true);
    showAlert("warning", "Sesi dashboard gagal dimuat karena koneksi terganggu. Silakan login kembali.");
    try { window.history.replaceState({}, "", "index.html"); } catch {}
    return;
  }

  showView("viewLoading");
  let checked = false;

  // Watchdog anti-macet: jika pemeriksaan sesi belum selesai dalam 6 detik, langsung tampilkan form login
  const bootGuardTimer = setTimeout(() => {
    if (checked) return;
    checked = true;
    showView("viewLogin", true);
    showAlert("warning", "Pemeriksaan sesi akun terlalu lama. Silakan masukkan akun Anda untuk login.");
  }, 6000);

  onAuthStateChanged(auth, async (user) => {
    if (checked) return;
    checked = true;
    clearTimeout(bootGuardTimer);
    if (user) {
      await checkAccountAndRoute(user, false);
    } else {
      showView("viewLogin");
    }
  }, () => {
    if (checked) return;
    checked = true;
    clearTimeout(bootGuardTimer);
    showView("viewLogin", true);
    showAlert("error", t("errGeneric"));
  });
});
