import { onAuthStateChanged, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, get, set, push, update, remove, onValue, onDisconnect, query, orderByChild, equalTo } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { auth, db, FIREBASE_DB_URL } from "./firebase-config.js";


function scorePgKompleks(chosenArr, keyArr, maxBobot = 2) {
  const bobot = Number(maxBobot) > 0 ? Number(maxBobot) : 2;
  const cleanKey = Array.from(new Set((Array.isArray(keyArr) ? keyArr : [keyArr]).map((x) => String(x || "").trim().toUpperCase()).filter(Boolean)));
  const cleanChosen = Array.from(new Set((Array.isArray(chosenArr) ? chosenArr : []).map((x) => String(x || "").trim().toUpperCase()).filter(Boolean)));
  if (!cleanKey.length || !cleanChosen.length) return 0;
  let right = 0;
  let wrong = 0;
  cleanChosen.forEach((opt) => {
    if (cleanKey.includes(opt)) right += 1;
    else wrong += 1;
  });
  const ratio = Math.max(0, (right - wrong) / cleanKey.length);
  return Math.round(ratio * bobot * 100) / 100;
}

let currentUser = null;
let currentProfile = null;
let isAdmin = false;

let state = {
  paket: [],
  sesi: [],
  users: [],
  logs: [],
  usersUnsub: null,
  logsUnsub: null,
  paketUnsub: null,
  sesiUnsub: null,
  overviewLockedUnsubs: {},
  overviewLockedBySesi: {},
  activeMonitorProctorCode: "",
  monitorSesiId: "",
  monitorUnsub: null,
  monitorParticipantsMap: {},
  activePesertaDetail: null,
  pesertaLogFilter: "all",
  hasilRows: [],
  hasilContext: null,
  previewPaketCache: null,
  essayModalContext: null
};

function safeImgSrc(src) {
  const s = String(src || "").trim();
  if (/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  if (/^https:\/\//i.test(s)) return esc(s);
  return "";
}

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const formatDateId = () => new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(new Date());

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

function formatClockTime(ts) {
  if (!ts) return "Belum tercatat";
  const d = new Date(Number(ts));
  if (isNaN(d.getTime())) return "Belum tercatat";
  const timeStr = d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const dateStr = d.toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
  return `${timeStr} · ${dateStr}`;
}

function formatRelativeTime(ts) {
  if (!ts) return "-";
  const diffSec = Math.max(0, Math.floor((Date.now() - Number(ts)) / 1000));
  if (diffSec < 45) return "Baru saja";
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min} menit lalu`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} jam lalu`;
  const day = Math.floor(hr / 24);
  return `${day} hari lalu`;
}

function isUserCurrentlyOnline(u) {
  if (!u || !u.sedangOnline) return false;
  const lastTs = Number(u.terakhirAktif || u.terakhirLogin || 0);
  if (!lastTs) return Boolean(u.sedangOnline);
  return (Date.now() - lastTs) < 35 * 60 * 1000;
}

async function logUserActivity(aksi, detail, halaman = null) {
  if (!currentUser || !currentProfile) return;
  const now = Date.now();
  const device = detectClientDevice();
  const logEntry = {
    id: `L_${now}`,
    uid: currentUser.uid,
    nama: currentProfile.nama || currentUser.email,
    email: currentProfile.email || currentUser.email,
    role: currentProfile.role || "guru",
    aksi,
    detail,
    perangkat: device,
    waktu: now
  };

  const prevLogs = Array.isArray(currentProfile.riwayatLog)
    ? currentProfile.riwayatLog
    : (currentProfile.riwayatLog && typeof currentProfile.riwayatLog === "object" ? Object.values(currentProfile.riwayatLog) : []);
  const nextLogs = aksi !== "Buka Menu" ? [logEntry, ...prevLogs].slice(0, 40) : prevLogs.slice(0, 40);
  currentProfile.riwayatLog = nextLogs;

  const userPatch = {
    terakhirAktif: now,
    sedangOnline: true,
    perangkatTerakhir: device,
    aktivitasTerakhir: `${aksi}: ${detail}`,
    waktuAktivitasTerakhir: now,
    riwayatLog: nextLogs
  };
  if (halaman) userPatch.halamanAktif = halaman;
  try {
    await update(ref(db, `users/${currentUser.uid}`), userPatch);
  } catch {}
  if (aksi !== "Buka Menu") {
    try {
      const logRef = push(ref(db, "log_aktivitas"));
      await set(logRef, logEntry);
    } catch {}
  }
}

function buildUnifiedActivityLogs(usersList, rootLogsList = []) {
  const map = new Map();
  if (Array.isArray(rootLogsList)) {
    rootLogsList.forEach((lg) => {
      if (lg && lg.waktu) {
        const key = `${lg.uid || ""}_${lg.waktu}_${lg.aksi || ""}`;
        map.set(key, lg);
      }
    });
  }
  if (Array.isArray(usersList)) {
    usersList.forEach((u) => {
      const rLogs = Array.isArray(u.riwayatLog)
        ? u.riwayatLog
        : (u.riwayatLog && typeof u.riwayatLog === "object" ? Object.values(u.riwayatLog) : []);
      rLogs.forEach((lg) => {
        if (lg && lg.waktu) {
          const key = `${u.uid}_${lg.waktu}_${lg.aksi || ""}`;
          if (!map.has(key)) {
            map.set(key, {
              ...lg,
              uid: u.uid,
              nama: lg.nama || u.nama || u.email,
              email: lg.email || u.email,
              role: lg.role || u.role || "guru",
              perangkat: lg.perangkat || u.perangkatTerakhir || "-"
            });
          }
        }
      });

      // Buat entri riwayat otomatis dari data login/aktivitas terakhir jika riwayatLog belum ada
      if (u.terakhirLogin) {
        const kLogin = `${u.uid}_${u.terakhirLogin}_Login`;
        const hasNearby = Array.from(map.values()).some((x) => x.uid === u.uid && Math.abs(Number(x.waktu) - Number(u.terakhirLogin)) < 5000);
        if (!hasNearby && !map.has(kLogin)) {
          map.set(kLogin, {
            id: kLogin,
            uid: u.uid,
            nama: u.nama || u.email,
            email: u.email || "",
            role: u.role || "guru",
            aksi: "Login Akun",
            detail: `Login ke dashboard (Total ${Number(u.jumlahLogin) || 1}x login)`,
            perangkat: u.perangkatTerakhir || "-",
            waktu: Number(u.terakhirLogin)
          });
        }
      }
      if (u.waktuAktivitasTerakhir && u.aktivitasTerakhir) {
        const kAct = `${u.uid}_${u.waktuAktivitasTerakhir}_Act`;
        const hasNearbyAct = Array.from(map.values()).some((x) => x.uid === u.uid && Math.abs(Number(x.waktu) - Number(u.waktuAktivitasTerakhir)) < 2000);
        if (!hasNearbyAct && !map.has(kAct)) {
          map.set(kAct, {
            id: kAct,
            uid: u.uid,
            nama: u.nama || u.email,
            email: u.email || "",
            role: u.role || "guru",
            aksi: u.aktivitasTerakhir.includes("Keluar") ? "Logout" : "Aktivitas",
            detail: u.aktivitasTerakhir,
            perangkat: u.perangkatTerakhir || "-",
            waktu: Number(u.waktuAktivitasTerakhir)
          });
        }
      }
    });
  }
  return Array.from(map.values()).sort((a, b) => (Number(b.waktu) || 0) - (Number(a.waktu) || 0));
}


function generateSecureToken() {
  const arr = new Uint32Array(1);
  crypto.getRandomValues(arr);
  return String(100000 + (arr[0] % 900000));
}


function generateRandomSaltHex(lenBytes = 8) {
  const arr = new Uint8Array(lenBytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

async function sha256Hex(text) {
  const data = new TextEncoder().encode(String(text || ""));
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
}

async function unlockParticipantByTeacher(sesiId, pid, pObj = null, reopenFromDone = false) {
  const nextLogs = appendParticipantLogEntry(
    pObj?.logAktivitas,
    "ok",
    reopenFromDone ? "Ujian Dibuka Kembali Pengawas" : "Kunci Dibuka Pengawas",
    reopenFromDone
      ? `Pengawas (${currentProfile?.nama || "Guru"}) membuka kembali status ujian agar peserta dapat melanjutkan.`
      : `Pengawas (${currentProfile?.nama || "Guru"}) membuka kunci layar siswa dan mereset hitungan pelanggaran.`
  );
  const patch = {
    status: "mengerjakan",
    pelanggaran: 0,
    izinkanKeluar: false,
    dibukaKunciPada: Date.now(),
    aktivitasTerakhir: reopenFromDone ? "Ujian dibuka kembali oleh pengawas" : "Kunci dibuka oleh pengawas",
    logAktivitas: nextLogs
  };
  await update(ref(db, `peserta_sesi/${sesiId}/${pid}`), patch);
  return patch;
}

function formatDbError(err) {
  const raw = String(err?.code || err?.message || "");
  if (raw.toUpperCase().includes("PERMISSION_DENIED")) {
    return "Ditolak server (PERMISSION_DENIED). Pastikan database.rules.json v3 sudah di-Publish di tab Rules Firebase Console.";
  }
  return raw || "Periksa koneksi internet Anda lalu coba lagi.";
}

let toastTimer = null;
function showToast(type, message) {
  const el = document.getElementById("appToast");
  if (!el) return;
  el.className = `alert alert-${type}`;
  el.textContent = message;
  el.classList.remove("hidden");
  clearTimeout(toastTimer);
  if (type === "success" || type === "info") toastTimer = setTimeout(() => el.classList.add("hidden"), 4500);
}

const openModal = (id) => document.getElementById(id)?.classList.remove("hidden");
const closeModal = (id) => document.getElementById(id)?.classList.add("hidden");

function confirmDialog({ title, message, confirmText = "Ya, Lanjutkan", danger = true }) {
  return new Promise((resolve) => {
    document.getElementById("spensaConfirmModal")?.remove();
    const wrap = document.createElement("div");
    wrap.id = "spensaConfirmModal";
    wrap.className = "modal-overlay";
    wrap.innerHTML = `
      <div class="modal-dialog modal-sm">
        <div class="modal-header">
          <h2>${esc(title)}</h2>
          <button type="button" class="modal-close-btn" id="cfmClose" aria-label="Tutup">✕</button>
        </div>
        <div class="modal-body"><p style="font-size:14px;color:var(--text-secondary);line-height:1.6;">${esc(message)}</p></div>
        <div class="modal-footer">
          <button type="button" class="btn btn-secondary btn-sm" id="cfmCancel">Batal</button>
          <button type="button" class="btn ${danger ? "btn-danger" : "btn-primary"} btn-sm" id="cfmOk">${esc(confirmText)}</button>
        </div>
      </div>
    `;
    document.body.appendChild(wrap);
    const done = (v) => { wrap.remove(); resolve(v); };
    wrap.querySelector("#cfmClose").onclick = () => done(false);
    wrap.querySelector("#cfmCancel").onclick = () => done(false);
    wrap.querySelector("#cfmOk").onclick = () => done(true);
    wrap.onclick = (e) => { if (e.target === wrap) done(false); };
  });
}

const PAGE_TITLES = {
  overview: "Dashboard",
  "bank-soal": "Bank Soal",
  sesi: "Jadwal Ujian",
  pemantauan: "Pantau Ujian",
  hasil: "Nilai",
  users: "Monitoring Akun",
  profil: "Profil Saya"
};

function navigateTo(viewKey) {
  if (viewKey === "users" && !isAdmin) { showToast("error", "Menu ini khusus untuk Admin."); return; }
  document.querySelectorAll(".view-panel").forEach((s) => s.classList.toggle("hidden", s.id !== `view-${viewKey}`));
  document.querySelectorAll(".nav-link[data-nav]").forEach((b) => b.classList.toggle("is-active", b.getAttribute("data-nav") === viewKey));
  document.getElementById("topbarTitle").textContent = PAGE_TITLES[viewKey] || "Dashboard";
  document.getElementById("appSidebar")?.classList.remove("is-open");
  document.getElementById("sidebarBackdrop")?.classList.add("hidden");
  if (viewKey === "pemantauan" || viewKey === "hasil") populateSesiSelectors();
  if (viewKey === "profil") fillProfileForm();
  if (currentUser && currentProfile) {
    update(ref(db, `users/${currentUser.uid}`), {
      terakhirAktif: Date.now(),
      sedangOnline: true,
      halamanAktif: PAGE_TITLES[viewKey] || "Dashboard"
    }).catch(() => {});
  }
}

function isOwnedByCurrentUser(item) {
  if (!currentUser) return false;
  if (isAdmin) return true;
  return Boolean(item && item.pembuatUid && item.pembuatUid === currentUser.uid);
}

async function fetchBankSoalScoped(knownUsers = []) {
  const uid = currentUser?.uid;
  if (!uid) return [];

  if (isAdmin) {
    try {
      const snap = await get(ref(db, "bank_soal"));
      return snap.exists() ? Object.entries(snap.val()).map(([id, v]) => ({ id, ...v })) : [];
    } catch {
      const uids = [...new Set([uid, ...knownUsers.map((u) => u.uid)].filter(Boolean))];
      const merged = new Map();
      await Promise.allSettled(uids.map(async (u) => {
        const qRef = query(ref(db, "bank_soal"), orderByChild("pembuatUid"), equalTo(u));
        const s = await get(qRef);
        if (s.exists()) {
          Object.entries(s.val()).forEach(([id, v]) => merged.set(id, { id, ...v }));
        }
      }));
      return Array.from(merged.values());
    }
  }

  try {
    const qRef = query(ref(db, "bank_soal"), orderByChild("pembuatUid"), equalTo(uid));
    const snap = await get(qRef);
    const list = snap.exists() ? Object.entries(snap.val()).map(([id, v]) => ({ id, ...v })) : [];
    return list.filter((item) => item.pembuatUid === uid);
  } catch {
    try {
      const snap = await get(ref(db, "bank_soal"));
      const list = snap.exists() ? Object.entries(snap.val()).map(([id, v]) => ({ id, ...v })) : [];
      return list.filter((item) => item.pembuatUid === uid);
    } catch {
      return [];
    }
  }
}

async function fetchSesiUjianScoped() {
  const uid = currentUser?.uid;
  if (!uid) return [];

  if (isAdmin) {
    try {
      const snap = await get(ref(db, "sesi_ujian"));
      return snap.exists() ? Object.entries(snap.val()).map(([id, v]) => ({ id, ...v })) : [];
    } catch {
      return [];
    }
  }

  try {
    const qRef = query(ref(db, "sesi_ujian"), orderByChild("pembuatUid"), equalTo(uid));
    const snap = await get(qRef);
    const list = snap.exists() ? Object.entries(snap.val()).map(([id, v]) => ({ id, ...v })) : [];
    return list.filter((item) => item.pembuatUid === uid);
  } catch {
    try {
      const snap = await get(ref(db, "sesi_ujian"));
      const list = snap.exists() ? Object.entries(snap.val()).map(([id, v]) => ({ id, ...v })) : [];
      return list.filter((item) => item.pembuatUid === uid);
    } catch {
      return [];
    }
  }
}

let rootLogsCache = [];

async function loadAllData() {
  if (!currentUser) return;
  let usersList = [];
  if (isAdmin) {
    try {
      const usersSnap = await get(ref(db, "users"));
      if (usersSnap.exists()) {
        usersList = Object.entries(usersSnap.val()).map(([uid, v]) => ({ uid, ...v }));
        usersList.forEach((u) => {
          if (u.status === "pending") {
            u.status = "approved";
            update(ref(db, `users/${u.uid}`), { status: "approved" }).catch(() => {});
          }
        });
        usersList.sort((a, b) =>
          Number(isUserCurrentlyOnline(b)) - Number(isUserCurrentlyOnline(a)) ||
          (b.terakhirAktif || b.terakhirLogin || b.dibuatPada || 0) - (a.terakhirAktif || a.terakhirLogin || a.dibuatPada || 0)
        );
      }
    } catch {}

    try {
      const logsSnap = await get(ref(db, "log_aktivitas"));
      if (logsSnap.exists()) {
        rootLogsCache = Object.entries(logsSnap.val()).map(([id, v]) => ({ id, ...v }));
      }
    } catch {}
  }

  const [paketRes, sesiRes] = await Promise.allSettled([
    fetchBankSoalScoped(usersList),
    fetchSesiUjianScoped()
  ]);

  const rawPaket = paketRes.status === "fulfilled" ? paketRes.value : [];
  const rawSesi = sesiRes.status === "fulfilled" ? sesiRes.value : [];

  // Isolasi ketat: Guru biasa hanya boleh melihat paket soal & sesi ujian yang pembuatUid === currentUser.uid
  state.paket = rawPaket
    .filter((p) => isOwnedByCurrentUser(p))
    .sort((a, b) => (b.diperbaruiPada || b.dibuatPada || 0) - (a.diperbaruiPada || a.dibuatPada || 0));

  state.sesi = rawSesi
    .filter((s) => isOwnedByCurrentUser(s))
    .sort((a, b) => (b.dibuatPada || 0) - (a.dibuatPada || 0));

  state.users = isAdmin ? usersList : [];
  state.logs = isAdmin ? buildUnifiedActivityLogs(state.users, rootLogsCache) : [];

  renderOverview();
  renderPaketSection();
  renderSesiSection();
  if (isAdmin) renderUsersSection();
  populateSesiSelectors();
}

function detachOverviewLockedListeners() {
  if (state.overviewLockedUnsubs) {
    Object.values(state.overviewLockedUnsubs).forEach((unsub) => {
      try { if (typeof unsub === "function") unsub(); } catch {}
    });
  }
  state.overviewLockedUnsubs = {};
  state.overviewLockedBySesi = {};
}

function detachAllLiveListeners() {
  if (state.monitorUnsub) { state.monitorUnsub(); state.monitorUnsub = null; }
  if (state.usersUnsub) { state.usersUnsub(); state.usersUnsub = null; }
  if (state.logsUnsub) { state.logsUnsub(); state.logsUnsub = null; }
  if (state.paketUnsub) { state.paketUnsub(); state.paketUnsub = null; }
  if (state.sesiUnsub) { state.sesiUnsub(); state.sesiUnsub = null; }
  detachOverviewLockedListeners();
}

function syncOverviewLockedWatchers(activeSessions) {
  if (!state.overviewLockedUnsubs) state.overviewLockedUnsubs = {};
  if (!state.overviewLockedBySesi) state.overviewLockedBySesi = {};

  const activeIds = new Set(activeSessions.map((s) => s.id));
  // Lepas listener untuk sesi yang sudah tidak aktif
  Object.keys(state.overviewLockedUnsubs).forEach((sid) => {
    if (!activeIds.has(sid)) {
      try { state.overviewLockedUnsubs[sid](); } catch {}
      delete state.overviewLockedUnsubs[sid];
      delete state.overviewLockedBySesi[sid];
    }
  });

  // Pasang live listener peserta pada setiap sesi ujian aktif untuk deteksi siswa terkunci seketika
  activeSessions.forEach((s) => {
    if (state.overviewLockedUnsubs[s.id]) return;
    state.overviewLockedUnsubs[s.id] = onValue(
      ref(db, `peserta_sesi/${s.id}`),
      (snap) => {
        const val = snap.exists() ? snap.val() : {};
        const lockedRows = Object.entries(val)
          .map(([pid, p]) => ({ id: pid, sesiId: s.id, sesiJudul: s.judul, sesiToken: s.token, sesiPembuat: resolveCreatorInfo(s).nama, maxPelanggaran: s.maxPelanggaran || 3, ...p }))
          .filter((p) => p.status === "terkunci");
        state.overviewLockedBySesi[s.id] = lockedRows;
        renderOverviewLockedPanel();
      },
      () => {}
    );
  });
  renderOverviewLockedPanel();
}

function renderOverviewLockedPanel() {
  const block = document.getElementById("overviewLockedBlock");
  const body = document.getElementById("overviewLockedBody");
  const badge = document.getElementById("overviewLockedCountBadge");
  if (!block || !body || !badge) return;

  const allLocked = Object.values(state.overviewLockedBySesi || {}).flat();
  if (!allLocked.length) {
    block.classList.add("hidden");
    body.innerHTML = "";
    return;
  }

  block.classList.remove("hidden");
  badge.textContent = `${allLocked.length} Terkunci`;
  body.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Siswa</th><th>Sesi Ujian</th><th>Pelanggaran</th><th>Aksi Cepat</th></tr></thead>
        <tbody>
          ${allLocked.map((p) => `
            <tr>
              <td>
                <strong>${esc(p.nama)}</strong>
                <div style="font-size:12px;color:var(--text-muted);">Kelas ${esc(p.kelas)} · Absen ${esc(p.absen)}</div>
              </td>
              <td>
                <strong>${esc(p.sesiJudul)}</strong>
                <div style="font-size:12px;color:var(--text-muted);">Token ${esc(p.sesiToken)}${isAdmin && p.sesiPembuat ? ` · Oleh ${esc(p.sesiPembuat)}` : ""}</div>
              </td>
              <td><strong style="color:var(--danger-text);">${esc(p.pelanggaran || 0)} / ${esc(p.maxPelanggaran || 3)}</strong></td>
              <td>
                <div class="cell-actions">
                  <button type="button" class="btn btn-success btn-sm" data-ov-unlock="${esc(p.sesiId)}::${esc(p.id)}">Buka Kunci</button>
                  <button type="button" class="btn btn-secondary btn-sm" data-ov-detail="${esc(p.sesiId)}::${esc(p.id)}">Rincian</button>
                </div>
              </td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;

  body.querySelectorAll("[data-ov-unlock]").forEach((btn) => {
    btn.onclick = async () => {
      const [sid, pid] = btn.getAttribute("data-ov-unlock").split("::");
      const pObj = allLocked.find((x) => x.sesiId === sid && x.id === pid);
      btn.disabled = true;
      btn.textContent = "Membuka...";
      try {
        await unlockParticipantByTeacher(sid, pid, pObj, false);
        showToast("success", `Kunci layar ${pObj?.nama || "siswa"} telah dibuka.`);
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "Buka Kunci";
        showToast("error", formatDbError(err));
      }
    };
  });

  body.querySelectorAll("[data-ov-detail]").forEach((btn) => {
    btn.onclick = () => {
      const [sid, pid] = btn.getAttribute("data-ov-detail").split("::");
      const pObj = allLocked.find((x) => x.sesiId === sid && x.id === pid);
      openPesertaDetailModal(sid, pid, pObj || null);
    };
  });
}

function attachScopedDataListeners() {
  if (!currentUser) return;
  if (state.paketUnsub) { state.paketUnsub(); state.paketUnsub = null; }
  if (state.sesiUnsub) { state.sesiUnsub(); state.sesiUnsub = null; }

  const uid = currentUser.uid;
  const paketRef = isAdmin
    ? ref(db, "bank_soal")
    : query(ref(db, "bank_soal"), orderByChild("pembuatUid"), equalTo(uid));

  state.paketUnsub = onValue(
    paketRef,
    (snap) => {
      const list = snap.exists() ? Object.entries(snap.val()).map(([id, v]) => ({ id, ...v })) : [];
      state.paket = list
        .filter((p) => isOwnedByCurrentUser(p))
        .sort((a, b) => (b.diperbaruiPada || b.dibuatPada || 0) - (a.diperbaruiPada || a.dibuatPada || 0));
      renderOverview();
      renderPaketSection();
    },
    () => {}
  );

  const sesiRef = isAdmin
    ? ref(db, "sesi_ujian")
    : query(ref(db, "sesi_ujian"), orderByChild("pembuatUid"), equalTo(uid));

  state.sesiUnsub = onValue(
    sesiRef,
    (snap) => {
      const list = snap.exists() ? Object.entries(snap.val()).map(([id, v]) => ({ id, ...v })) : [];
      state.sesi = list
        .filter((s) => isOwnedByCurrentUser(s))
        .sort((a, b) => (b.dibuatPada || 0) - (a.dibuatPada || 0));
      renderOverview();
      renderSesiSection();
      populateSesiSelectors();
    },
    () => {}
  );
}

function attachAdminLiveListeners() {
  attachScopedDataListeners();
  if (!isAdmin) return;
  if (state.usersUnsub) state.usersUnsub();
  if (state.logsUnsub) state.logsUnsub();

  state.usersUnsub = onValue(
    ref(db, "users"),
    (snap) => {
      const rawUsers = snap.exists()
        ? Object.entries(snap.val()).map(([uid, v]) => ({ uid, ...v }))
        : [];
      rawUsers.forEach((u) => {
        if (u.status === "pending") {
          u.status = "approved";
          update(ref(db, `users/${u.uid}`), { status: "approved" }).catch(() => {});
        }
      });
      state.users = rawUsers.sort((a, b) =>
        Number(isUserCurrentlyOnline(b)) - Number(isUserCurrentlyOnline(a)) ||
        (b.terakhirAktif || b.terakhirLogin || b.dibuatPada || 0) - (a.terakhirAktif || a.terakhirLogin || a.dibuatPada || 0)
      );
      state.logs = buildUnifiedActivityLogs(state.users, rootLogsCache);
      renderOverview();
      renderPaketSection();
      renderSesiSection();
      renderUsersSection();
      populateSesiSelectors();
    },
    () => {}
  );

  state.logsUnsub = onValue(
    ref(db, "log_aktivitas"),
    (snap) => {
      rootLogsCache = snap.exists()
        ? Object.entries(snap.val()).map(([id, v]) => ({ id, ...v }))
        : [];
      state.logs = buildUnifiedActivityLogs(state.users, rootLogsCache);
      renderOverview();
      renderUsersSection();
    },
    () => {}
  );
}

function calcEndClock(jamMulai, durasiMenit) {
  const m = String(jamMulai || "").match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return "-";
  const totalMin = Number(m[1]) * 60 + Number(m[2]) + (Number(durasiMenit) || 60);
  const hh = Math.floor((totalMin / 60) % 24);
  const mm = totalMin % 60;
  return `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")}`;
}

function isJadwalActive(sesi) {
  return sesi?.hasJadwal !== false && Boolean(sesi?.tanggal && sesi?.jamMulai);
}

function renderJadwalCellHtml(s, canManage) {
  const jOn = isJadwalActive(s);
  const endClock = jOn ? calcEndClock(s.jamMulai, s.durasi) : "-";
  const infoHtml = jOn
    ? `<div style="font-weight:600;color:var(--text-primary);">${esc(s.tanggal)} · ${esc(s.jamMulai)} - ${esc(endClock)}</div>
       <div style="font-size:12px;color:var(--ok-text);">${esc(s.durasi)} menit</div>`
    : `<div style="font-weight:600;color:var(--text-secondary);">Tanpa Jam Mulai</div>
       <div style="font-size:12px;color:var(--text-muted);">Durasi ${esc(s.durasi)} menit</div>`;

  if (!canManage) return infoHtml;

  return `
    <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
      <div>${infoHtml}</div>
      <div class="token-toggle-wrap" title="${jOn ? "Nonaktifkan jadwal hari/jam" : "Aktifkan jadwal hari/jam"}">
        <button
          type="button"
          class="token-switch${jOn ? " is-on" : ""}"
          role="switch"
          aria-checked="${jOn}"
          data-toggle-jadwal="${esc(s.id)}"
        ></button>
      </div>
    </div>
  `;
}

async function handleToggleJadwal(sesiId, switchBtn = null) {
  const sesi = state.sesi.find((s) => s.id === sesiId);
  if (!sesi) return;
  const currentlyOn = isJadwalActive(sesi);
  const nextHasJadwal = !currentlyOn;
  const patch = { hasJadwal: nextHasJadwal };
  if (nextHasJadwal) {
    if (!sesi.tanggal) patch.tanggal = todayIso();
    if (!sesi.jamMulai) patch.jamMulai = "07:30";
  }
  if (switchBtn) switchBtn.disabled = true;
  try {
    await update(ref(db, `sesi_ujian/${sesiId}`), patch);
    Object.assign(sesi, patch);
    logUserActivity(nextHasJadwal ? "Aktifkan Jadwal" : "Nonaktifkan Jadwal", `Token ${sesi.token} (${sesi.judul})`);
    renderOverview();
    renderSesiSection();
    showToast(
      nextHasJadwal ? "success" : "info",
      nextHasJadwal
        ? `Jadwal ${sesi.token} diaktifkan (${sesi.tanggal}, ${sesi.jamMulai} - ${calcEndClock(sesi.jamMulai, sesi.durasi)}).`
        : `Jadwal ${sesi.token} dimatikan.`
    );
  } catch (err) {
    if (switchBtn) switchBtn.disabled = false;
    showToast("error", `Gagal mengubah jadwal: ${formatDbError(err)}`);
  }
}

function isTokenActive(st) {
  return st === "aktif";
}

function renderTokenToggleHtml(sesi, canManage) {
  const on = isTokenActive(sesi.status);
  if (!canManage) {
    return on
      ? '<span class="badge badge-success">Hidup</span>'
      : '<span class="badge badge-neutral">Mati</span>';
  }
  return `
    <div class="token-toggle-wrap" data-toggle-sesi-wrap="${esc(sesi.id)}">
      <button
        type="button"
        class="token-switch${on ? " is-on" : ""}"
        role="switch"
        aria-checked="${on}"
        aria-label="${on ? "Matikan" : "Hidupkan"} token ${esc(sesi.token)}"
        data-toggle-token="${esc(sesi.id)}"
      ></button>
      <span class="token-switch-label ${on ? "is-on" : "is-off"}">${on ? "Hidup" : "Mati"}</span>
    </div>
  `;
}

async function handleToggleToken(sesiId, switchBtn = null) {
  const sesi = state.sesi.find((s) => s.id === sesiId);
  if (!sesi) return;
  const nextStatus = isTokenActive(sesi.status) ? "nonaktif" : "aktif";
  if (switchBtn) switchBtn.disabled = true;
  try {
    await update(ref(db, `sesi_ujian/${sesiId}`), { status: nextStatus });
    sesi.status = nextStatus;
    logUserActivity(nextStatus === "aktif" ? "Hidupkan Token" : "Matikan Token", `Token ${sesi.token} (${sesi.judul})`);
    renderOverview();
    renderSesiSection();
    populateSesiSelectors();
    syncMonitorTokenSwitch();
    showToast(
      nextStatus === "aktif" ? "success" : "info",
      nextStatus === "aktif"
        ? `Token ${sesi.token} dibuka. Siswa bisa masuk.`
        : `Token ${sesi.token} ditutup.`
    );
  } catch (err) {
    if (switchBtn) switchBtn.disabled = false;
    showToast("error", `Gagal mengubah status token: ${formatDbError(err)}`);
  }
}

function sumberBadge(sumber) {
  if (sumber === "pdf" || sumber === "pdf-lokal" || sumber === "pdf-ai") return '<span class="badge badge-brand">Impor PDF</span>';
  return '<span class="badge badge-neutral">Manual</span>';
}


function resolveCreatorInfo(item) {
  const uid = item?.pembuatUid || "";
  const matchedUser = uid ? state.users.find((u) => u.uid === uid) : null;
  const nama = matchedUser?.nama || item?.pembuatNama || "Tidak diketahui";
  const email = matchedUser?.email || "";
  const role = matchedUser?.role || "";
  const mapel = matchedUser?.mapel || "";
  return { nama, email, role, mapel };
}

function renderCreatorCellHtml(item) {
  const c = resolveCreatorInfo(item);
  const roleBadge = c.role === "admin"
    ? '<span class="badge badge-brand" style="margin-left:5px;font-size:10.5px;">Admin</span>'
    : (c.role === "guru" ? '<span class="badge badge-neutral" style="margin-left:5px;font-size:10.5px;">Guru</span>' : "");
  const subParts = [c.email, c.mapel && c.mapel !== "-" ? c.mapel : ""].filter(Boolean);
  return `
    <div>
      <strong style="font-size:13px;color:var(--text-primary);">${esc(c.nama)}</strong>${roleBadge}
    </div>
    ${subParts.length ? `<div style="font-size:11.5px;color:var(--text-muted);margin-top:2px;">${esc(subParts.join(" · "))}</div>` : ""}
  `;
}

function isSesiViolationEnabled(sesi) {
  if (!sesi) return true;
  if (sesi.aktifkanPelanggaran === false) return false;
  if (Number(sesi.maxPelanggaran) === 0) return false;
  return true;
}

function renderOverview() {
  const activeSesi = state.sesi.filter((s) => s.status === "aktif" && isOwnedByCurrentUser(s));
  syncOverviewLockedWatchers(activeSesi);

  document.getElementById("statActiveSesi").textContent = String(activeSesi.length);
  document.getElementById("statTotalSoal").textContent = String(state.paket.length);

  if (isAdmin) {
    const onlineCount = state.users.filter((u) => isUserCurrentlyOnline(u)).length;
    document.getElementById("statUsersCell")?.classList.remove("hidden");
    document.getElementById("statOnlineUsersCell")?.classList.remove("hidden");
    document.getElementById("statTotalUsers").textContent = String(state.users.length);
    document.getElementById("statOnlineUsers").textContent = `${onlineCount} Online`;

    const navBadge = document.getElementById("pendingBadgeNav");
    if (navBadge) {
      navBadge.textContent = `${onlineCount} Online`;
      navBadge.classList.remove("hidden");
    }

    const adminBlock = document.getElementById("adminOverviewMonitoringBlock");
    if (adminBlock) {
      adminBlock.classList.remove("hidden");
      renderAdminOverviewMonitoring();
    }
  }

  const box = document.getElementById("overviewActiveBody");
  if (!activeSesi.length) {
    box.innerHTML = `<div class="state-panel"><h3>Belum ada token yang hidup</h3><p>Hidupkan sakelar token di menu Jadwal Ujian kapan saja saat ujian dimulai.</p></div>`;
    return;
  }

  box.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Ujian</th><th>Token</th><th>Soal</th><th>Jadwal &amp; Durasi</th><th>Pembuat</th><th>Status Token</th><th>Aksi</th></tr></thead>
        <tbody>
          ${activeSesi.map((s) => {
            const canManage = isAdmin || s.pembuatUid === currentUser.uid;
            return `
              <tr>
                <td><strong>${esc(s.judul)}</strong><div style="font-size:12px;color:var(--text-muted);">${esc(s.mapel)} · ${esc(s.kelas || "-")} · ${isSesiViolationEnabled(s) ? `Maks ${esc(s.maxPelanggaran || 3)}x pelanggaran` : "Tanpa pelanggaran"}</div></td>
                <td><span class="token-code">${esc(s.token)}</span></td>
                <td>${esc(s.jumlahSoal || 0)} butir</td>
                <td>${renderJadwalCellHtml(s, canManage)}</td>
                <td>${renderCreatorCellHtml(s)}</td>
                <td>${renderTokenToggleHtml(s, canManage)}</td>
                <td><button type="button" class="btn btn-secondary btn-sm" data-jump-m="${esc(s.id)}">Pantau</button></td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  box.querySelectorAll("[data-toggle-token]").forEach((sw) => {
    sw.onclick = () => handleToggleToken(sw.getAttribute("data-toggle-token"), sw);
  });
  box.querySelectorAll("[data-toggle-jadwal]").forEach((sw) => {
    sw.onclick = () => handleToggleJadwal(sw.getAttribute("data-toggle-jadwal"), sw);
  });
  box.querySelectorAll("[data-jump-m]").forEach((btn) => {
    btn.onclick = () => {
      const sid = btn.getAttribute("data-jump-m");
      navigateTo("pemantauan");
      document.getElementById("monitorSesiSelect").value = sid;
      attachMonitorSession(sid);
    };
  });
}

function renderAdminOverviewMonitoring() {
  const uBox = document.getElementById("adminOverviewUsersBody");
  const lBox = document.getElementById("adminOverviewLogBody");
  if (!uBox || !lBox) return;

  if (!state.users.length) {
    uBox.innerHTML = `<div class="state-panel"><h3>Belum ada akun terdaftar</h3></div>`;
  } else {
    const topUsers = state.users.slice(0, 8);
    uBox.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Akun &amp; Mapel</th>
              <th>Status Live &amp; Halaman</th>
              <th>Jam Login Terakhir</th>
              <th>Aktivitas Terakhir</th>
              <th>Data Milik Akun</th>
              <th>Detail</th>
            </tr>
          </thead>
          <tbody>
            ${topUsers.map((u) => {
              const online = isUserCurrentlyOnline(u);
              const paketCnt = state.paket.filter((p) => p.pembuatUid === u.uid).length;
              const sesiCnt = state.sesi.filter((s) => s.pembuatUid === u.uid).length;
              const activeCnt = state.sesi.filter((s) => s.pembuatUid === u.uid && s.status === "aktif").length;
              return `
                <tr>
                  <td>
                    <strong>${esc(u.nama || "-")}</strong>
                    <span class="badge ${u.role === "admin" ? "badge-brand" : "badge-neutral"}" style="margin-left:6px;">${u.role === "admin" ? "Admin" : "Guru"}</span>
                    <div style="font-size:12px;color:var(--text-muted);">${esc(u.email)} · ${esc(u.mapel || "-")}</div>
                  </td>
                  <td>
                    <span class="online-pill ${online ? "is-online" : "is-offline"}">
                      <span class="online-dot ${online ? "is-online" : ""}"></span>
                      <span>${online ? "Online" : "Offline"}</span>
                    </span>
                    <div style="font-size:11.5px;color:var(--text-secondary);margin-top:3px;">
                      ${online && u.halamanAktif ? `Sedang di: <strong>${esc(u.halamanAktif)}</strong>` : esc(u.perangkatTerakhir || "-")}
                    </div>
                  </td>
                  <td>
                    <div class="time-exact">${esc(formatClockTime(u.terakhirLogin || u.dibuatPada))}</div>
                    <span class="time-rel">${esc(formatRelativeTime(u.terakhirLogin || u.dibuatPada))} · ${Number(u.jumlahLogin) || 1}x login</span>
                  </td>
                  <td>
                    <div style="font-size:13px;font-weight:600;color:var(--text-primary);">${esc(u.aktivitasTerakhir || "Login ke sistem")}</div>
                    <div class="time-rel">${esc(formatClockTime(u.waktuAktivitasTerakhir || u.terakhirAktif || u.terakhirLogin))}</div>
                  </td>
                  <td>
                    <span class="badge badge-brand">${paketCnt} Paket Soal</span>
                    <span class="badge ${activeCnt > 0 ? "badge-success" : "badge-neutral"}">${sesiCnt} Jadwal (${activeCnt} Hidup)</span>
                  </td>
                  <td>
                    <button type="button" class="btn btn-secondary btn-sm" data-view-user="${esc(u.uid)}">Detail</button>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
    uBox.querySelectorAll("[data-view-user]").forEach((btn) => {
      btn.onclick = () => openUserDetailModal(btn.getAttribute("data-view-user"));
    });
  }

  if (!state.logs.length) {
    lBox.innerHTML = `<div class="state-panel" style="padding:22px;"><h3>Belum ada riwayat log tercatat</h3></div>`;
  } else {
    const recentLogs = state.logs.slice(0, 8);
    lBox.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Waktu (Jam &amp; Tanggal)</th><th>Nama Akun</th><th>Aksi</th><th>Rincian Aktivitas</th><th>Perangkat</th></tr></thead>
          <tbody>
            ${recentLogs.map((lg) => `
              <tr>
                <td>
                  <div class="time-exact">${esc(formatClockTime(lg.waktu))}</div>
                  <div class="time-rel">${esc(formatRelativeTime(lg.waktu))}</div>
                </td>
                <td>
                  <strong>${esc(lg.nama || "-")}</strong>
                  <div style="font-size:11.5px;color:var(--text-muted);">${esc(lg.email || "")}</div>
                </td>
                <td><span class="badge badge-brand">${esc(lg.aksi || "-")}</span></td>
                <td>${esc(lg.detail || "-")}</td>
                <td style="font-size:12px;color:var(--text-secondary);">${esc(lg.perangkat || "-")}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }
}

function renderPaketSection() {
  const mSel = document.getElementById("soalFilterMapel");
  const prevM = mSel.value;
  const mapels = [...new Set(state.paket.map((p) => p.mapel).filter(Boolean))].sort();
  mSel.innerHTML = '<option value="">Semua Mapel</option>' + mapels.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join("");
  if (mapels.includes(prevM)) mSel.value = prevM;

  const q = (document.getElementById("soalSearch").value || "").trim().toLowerCase();
  const fMapel = mSel.value;
  const fKelas = document.getElementById("soalFilterKelas").value;

  const filtered = state.paket.filter((p) => {
    if (fMapel && p.mapel !== fMapel) return false;
    if (fKelas && String(p.kelas) !== fKelas) return false;
    const cr = resolveCreatorInfo(p);
    if (q && !`${p.judul} ${p.mapel} ${cr.nama} ${cr.email}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const box = document.getElementById("soalTableContainer");
  if (!state.paket.length) {
    box.innerHTML = `
      <div class="state-panel">
        <h3>Belum ada soal</h3>
        <p>Unggah file PDF soal.</p>
        <a href="impor-pdf.html" class="btn btn-primary btn-sm">+ Buat Soal dari PDF</a>
      </div>
    `;
    return;
  }

  if (!filtered.length) { box.innerHTML = `<div class="state-panel"><h3>Tidak ada paket cocok</h3></div>`; return; }

  box.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Paket Soal</th><th>Mapel &amp; Kelas</th><th>Komposisi &amp; Sumber</th><th>Pembuat</th><th>Aksi</th></tr></thead>
        <tbody>
          ${filtered.map((p) => {
            const canEdit = isAdmin || p.pembuatUid === currentUser.uid;
            const rt = p.ringkasanTipe || {};
            const compParts = [];
            if (rt.pg) compParts.push(`${rt.pg} PG`);
            if (rt.pg_kompleks) compParts.push(`${rt.pg_kompleks} Kompleks`);
            if (rt.uraian) compParts.push(`${rt.uraian} Uraian`);
            const compText = compParts.length ? compParts.join(" · ") : `${p.jumlahSoal || 0} soal`;

            return `
              <tr>
                <td><strong>${esc(p.judul)}</strong></td>
                <td><span class="badge badge-brand">${esc(p.mapel)}</span> <span style="font-size:12.5px;color:var(--text-secondary);">Kls ${esc(p.kelas)}</span></td>
                <td><div><strong>${esc(p.jumlahSoal || 0)} butir</strong> · ${sumberBadge(p.sumber)} ${p.acakSoal ? `<span class="badge badge-sky">Acak Soal</span>` : `<span class="badge badge-neutral">Urut</span>`}</div><div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${esc(compText)}</div></td>
                <td>${renderCreatorCellHtml(p)}</td>
                <td>
                  <div class="cell-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-prev-paket="${esc(p.id)}">Pratinjau</button>
                    ${canEdit ? `<a href="impor-pdf.html?paketId=${esc(p.id)}" class="btn btn-secondary btn-sm">Edit</a>` : ""}
                    ${canEdit ? `<button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger-text);" data-del-paket="${esc(p.id)}">Hapus</button>` : ""}
                  </div>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  box.querySelectorAll("[data-prev-paket]").forEach((btn) => {
    btn.onclick = () => openPreviewPaket(btn.getAttribute("data-prev-paket"));
  });

  box.querySelectorAll("[data-del-paket]").forEach((btn) => {
    btn.onclick = async () => {
      const pid = btn.getAttribute("data-del-paket");
      const paket = state.paket.find((x) => x.id === pid);
      const ok = await confirmDialog({
        title: "Hapus Paket Soal",
        message: `Yakin menghapus "${paket?.judul || ""}" beserta seluruh isi soal dan kunci jawabannya?`,
        confirmText: "Ya, Hapus"
      });
      if (!ok) return;
      btn.disabled = true;
      btn.textContent = "Menghapus...";
      try {
        await Promise.allSettled([
          remove(ref(db, `bank_soal_isi/${pid}`)),
          remove(ref(db, `kunci_jawaban/${pid}`))
        ]);
        await remove(ref(db, `bank_soal/${pid}`));
        await logUserActivity("Hapus Paket Soal", paket?.judul || pid);
        await loadAllData();
        showToast("success", "Paket soal berhasil dihapus.");
      } catch (err) {
        btn.disabled = false;
        btn.textContent = "Hapus";
        showToast("error", `Gagal menghapus paket soal: ${formatDbError(err)}`);
      }
    };
  });
}

async function openPreviewPaket(paketId) {
  const paket = state.paket.find((p) => p.id === paketId);
  document.getElementById("previewPaketTitle").textContent = `Pratinjau: ${paket?.judul || ""}`;
  document.getElementById("previewPaketBody").innerHTML = `<div class="page-loader" style="min-height:140px;"><span class="spinner spinner-dark"></span><span>Memuat soal...</span></div>`;
  openModal("modalPreviewPaket");

  try {
    const [isiSnap, kunciSnap] = await Promise.all([
      get(ref(db, `bank_soal_isi/${paketId}`)),
      get(ref(db, `kunci_jawaban/${paketId}`))
    ]);
    const list = isiSnap.exists() ? Object.values(isiSnap.val()) : [];
    const keys = kunciSnap.exists() ? kunciSnap.val() : {};
    state.previewPaketCache = { list, keys };
    renderPreviewPaketBody();
  } catch (err) {
    document.getElementById("previewPaketBody").innerHTML = `<div class="alert alert-error">${esc(formatDbError(err))}</div>`;
  }
}

function renderPreviewPaketBody() {
  if (!state.previewPaketCache) return;
  const { list, keys } = state.previewPaketCache;
  const showKey = document.getElementById("toggleShowKeyPaket").checked;
  if (!list.length) { document.getElementById("previewPaketBody").innerHTML = `<div class="state-panel"><h3>Paket soal kosong</h3></div>`; return; }

  document.getElementById("previewPaketBody").innerHTML = list.map((q, idx) => {
    const kEntry = keys[idx] || keys[String(idx)] || {};
    const tipe = q.tipe || kEntry.tipe || "pg";
    const tBadge = tipe === "uraian"
      ? '<span class="badge badge-warning">Uraian</span>'
      : (tipe === "pg_kompleks" ? '<span class="badge badge-sky">PG Kompleks (&gt;1 Jawaban)</span>' : '<span class="badge badge-brand">Pilihan Ganda</span>');

    if (tipe === "uraian") {
      const kUra = kEntry.kunciUraian || "-";
      return `
        <div class="question-editor-card">
          <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:8px;">
            <div><strong style="color:var(--brand-primary);">Soal #${idx + 1}</strong> ${tBadge}</div>
            <span class="badge badge-neutral">Bobot: ${esc(q.bobot || 5)} poin</span>
          </div>
          ${q.wacana ? `<div class="cbt-wacana-box" style="max-height:150px;margin-bottom:10px;"><span class="cbt-wacana-label">Teks Bacaan</span>${esc(q.wacana)}</div>` : ""}
        ${safeImgSrc(q.gambar) ? `<img src="${safeImgSrc(q.gambar)}" alt="Gambar soal" class="editor-img-thumb" style="margin-bottom:10px;" />` : ""}
        <p style="margin-bottom:10px;white-space:pre-line;">${esc(q.pertanyaan)}</p>
          ${showKey ? `<div style="padding:10px 12px;border-radius:6px;background:var(--ok-bg);border:1px solid var(--ok-border);font-size:13px;"><strong>Kunci Acuan:</strong> ${esc(kUra)}</div>` : ""}
        </div>
      `;
    }

    const letters = ["A", "B", "C", "D"];
    if (q.opsi?.E && String(q.opsi.E).trim()) letters.push("E");
    const rawK = typeof kEntry === "string" ? kEntry : kEntry.kunci;
    const kArr = Array.isArray(rawK) ? rawK : [String(rawK || "")];

    return `
      <div class="question-editor-card">
        <div style="display:flex;justify-content:space-between;gap:8px;margin-bottom:8px;">
          <div><strong style="color:var(--brand-primary);">Soal #${idx + 1}</strong> ${tBadge}</div>
          ${showKey ? `<span class="badge badge-success">Kunci: ${esc(kArr.join(", "))}</span>` : ""}
        </div>
        ${q.wacana ? `<div class="cbt-wacana-box" style="max-height:150px;margin-bottom:10px;"><span class="cbt-wacana-label">Teks Bacaan</span>${esc(q.wacana)}</div>` : ""}
        ${safeImgSrc(q.gambar) ? `<img src="${safeImgSrc(q.gambar)}" alt="Gambar soal" class="editor-img-thumb" style="margin-bottom:10px;" />` : ""}
        <p style="margin-bottom:10px;white-space:pre-line;">${esc(q.pertanyaan)}</p>
        <div style="display:flex;flex-direction:column;gap:6px;">
          ${letters.map((ltr) => {
            const isAns = showKey && kArr.includes(ltr);
            return `<div style="padding:7px 10px;border-radius:6px;border:1px solid ${isAns ? "var(--ok-border)" : "var(--border-default)"};background:${isAns ? "var(--ok-bg)" : "var(--bg-page)"};font-weight:${isAns ? "600" : "400"};"><strong>${ltr}.</strong> ${esc(q.opsi?.[ltr] || "")}</div>`;
          }).join("")}
        </div>
      </div>
    `;
  }).join("");
}

function renderSesiSection() {
  const q = (document.getElementById("sesiSearch").value || "").trim().toLowerCase();
  const fStatus = document.getElementById("sesiFilterStatus").value;
  const filtered = state.sesi.filter((s) => {
    const active = isTokenActive(s.status);
    if (fStatus === "aktif" && !active) return false;
    if (fStatus === "nonaktif" && active) return false;
    const cr = resolveCreatorInfo(s);
    if (q && !`${s.judul} ${s.token} ${s.mapel} ${s.kelas || ""} ${cr.nama} ${cr.email}`.toLowerCase().includes(q)) return false;
    return true;
  });

  const box = document.getElementById("sesiTableContainer");
  if (!state.sesi.length) {
    box.innerHTML = `<div class="state-panel"><h3>Belum ada jadwal ujian</h3><p>Klik tombol di bawah untuk membuat jadwal baru.</p><button type="button" class="btn btn-primary btn-sm" id="btnEmptyAddSesi">+ Buat Jadwal</button></div>`;
    document.getElementById("btnEmptyAddSesi").onclick = () => openSesiModal();
    return;
  }
  if (!filtered.length) { box.innerHTML = `<div class="state-panel"><h3>Tidak ada jadwal cocok</h3></div>`; return; }

  box.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead><tr><th>Sesi Ujian</th><th>Token</th><th>Pembuat</th><th>Jadwal (Hari &amp; Jam) / Durasi</th><th>Hidup / Mati Token</th><th>Aksi</th></tr></thead>
        <tbody>
          ${filtered.map((s) => {
            const canManage = isAdmin || s.pembuatUid === currentUser.uid;
            return `
              <tr>
                <td>
                  <strong>${esc(s.judul)}</strong>
                  <div style="font-size:12px;color:var(--text-muted);">${esc(s.mapel)} · ${esc(s.jumlahSoal || 0)} soal (${s.acakSoal ? "Acak" : "Urut"}) · Target ${esc(s.kelas || "-")}</div>
                  <div style="margin-top:4px;">
                    ${isSesiViolationEnabled(s)
                      ? `<span class="badge badge-warning" style="font-size:11px;">Pelanggaran: Maks ${esc(s.maxPelanggaran || 3)}x</span>`
                      : `<span class="badge badge-neutral" style="font-size:11px;">Tanpa Pelanggaran</span>`}
                    ${s.wajibAppResmi ? `<span class="badge badge-brand" style="font-size:11px;margin-left:6px;">Wajib APK/EXE</span>` : ""}
                    ${s.alarmPelanggaran !== false && isSesiViolationEnabled(s) ? `<span class="badge badge-danger" style="font-size:11px;margin-left:6px;">Alarm HP</span>` : ""}
                    ${s.modeHasilSiswa === "nilai_dan_pembahasan" ? `<span class="badge badge-success" style="font-size:11px;margin-left:6px;">Hasil: Nilai &amp; Kunci</span>` : (s.modeHasilSiswa === "nilai_saja" ? `<span class="badge badge-sky" style="font-size:11px;margin-left:6px;">Hasil: Nilai Saja</span>` : "")}
                  </div>
                </td>
                <td>
                  <div style="display:flex;align-items:center;gap:6px;">
                    <span class="token-code">${esc(s.token)}</span>
                    <button type="button" class="btn btn-ghost btn-sm" data-copy-tok="${esc(s.token)}" title="Salin token">Salin</button>
                  </div>
                </td>
                <td>${renderCreatorCellHtml(s)}</td>
                <td>${renderJadwalCellHtml(s, canManage)}</td>
                <td>${renderTokenToggleHtml(s, canManage)}</td>
                <td>
                  <div class="cell-actions">
                    <button type="button" class="btn btn-secondary btn-sm" data-m-sesi="${esc(s.id)}">Pantau</button>
                    <button type="button" class="btn btn-secondary btn-sm" data-h-sesi="${esc(s.id)}">Nilai</button>
                    ${canManage ? `<button type="button" class="btn btn-secondary btn-sm" data-edit-sesi="${esc(s.id)}">Edit Jadwal</button>` : ""}
                    ${canManage ? `<button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger-text);" data-del-sesi="${esc(s.id)}">Hapus</button>` : ""}
                  </div>
                </td>
              </tr>
            `;
          }).join("")}
        </tbody>
      </table>
    </div>
  `;

  box.querySelectorAll("[data-copy-tok]").forEach((b) => b.onclick = async () => {
    const tok = b.getAttribute("data-copy-tok");
    await navigator.clipboard?.writeText(tok);
    showToast("success", `Token ${tok} disalin.`);
  });
  box.querySelectorAll("[data-toggle-token]").forEach((sw) => {
    sw.onclick = () => handleToggleToken(sw.getAttribute("data-toggle-token"), sw);
  });
  box.querySelectorAll("[data-toggle-jadwal]").forEach((sw) => {
    sw.onclick = () => handleToggleJadwal(sw.getAttribute("data-toggle-jadwal"), sw);
  });
  box.querySelectorAll("[data-m-sesi]").forEach((b) => b.onclick = () => {
    const sid = b.getAttribute("data-m-sesi");
    navigateTo("pemantauan");
    document.getElementById("monitorSesiSelect").value = sid;
    attachMonitorSession(sid);
  });
  box.querySelectorAll("[data-h-sesi]").forEach((b) => b.onclick = () => {
    const sid = b.getAttribute("data-h-sesi");
    navigateTo("hasil");
    document.getElementById("hasilSesiSelect").value = sid;
    loadAndGradeHasil(sid);
  });
  box.querySelectorAll("[data-edit-sesi]").forEach((b) => b.onclick = () => {
    const s = state.sesi.find((x) => x.id === b.getAttribute("data-edit-sesi"));
    if (s) openSesiModal(s);
  });
  box.querySelectorAll("[data-del-sesi]").forEach((b) => b.onclick = async () => {
    const sid = b.getAttribute("data-del-sesi");
    if (!(await confirmDialog({ title: "Hapus Jadwal", message: "Hapus jadwal ujian ini beserta data soal publiknya?", confirmText: "Ya, Hapus" }))) return;
    b.disabled = true;
    b.textContent = "Menghapus...";
    try {
      await Promise.allSettled([
        remove(ref(db, `soal_sesi_publik/${sid}`)),
        remove(ref(db, `peserta_sesi/${sid}`)),
        remove(ref(db, `jawaban_siswa/${sid}`)),
        remove(ref(db, `nilai_uraian/${sid}`)),
        remove(ref(db, `hasil_ujian/${sid}`)),
        remove(ref(db, `kode_pengawas_sesi/${sid}`)),
        remove(ref(db, `absen_terpakai/${sid}`)),
        remove(ref(db, `kunci_sesi_hasil/${sid}`))
      ]);
      await remove(ref(db, `sesi_ujian/${sid}`));
      await loadAllData();
      showToast("success", "Jadwal ujian berhasil dihapus.");
    } catch (err) {
      b.disabled = false;
      b.textContent = "Hapus";
      showToast("error", `Gagal menghapus sesi: ${formatDbError(err)}`);
    }
  });
}

function syncModalJadwalUi() {
  const cb = document.getElementById("sesiHasJadwal");
  const swUi = document.getElementById("sesiJadwalSwitchUi");
  const swLbl = document.getElementById("sesiJadwalSwitchLabel");
  const fieldsWrap = document.getElementById("sesiJadwalFieldsWrap");
  const hint = document.getElementById("sesiJadwalHintText");
  if (!cb || !swUi || !swLbl || !fieldsWrap) return;

  const on = cb.checked;
  swUi.classList.toggle("is-on", on);
  swLbl.textContent = on ? "Aktif" : "Nonaktif";
  swLbl.className = `token-switch-label ${on ? "is-on" : "is-off"}`;
  fieldsWrap.classList.toggle("hidden", !on);

  if (hint) {
    if (on) {
      const jam = document.getElementById("sesiJam")?.value || "07:30";
      const dur = document.getElementById("sesiDurasi")?.value || 60;
      hint.textContent = `Mulai pukul ${jam}, selesai pukul ${calcEndClock(jam, dur)}.`;
    } else {
      hint.textContent = "Tanpa jam mulai. Siswa bisa mulai kapan saja selama token hidup.";
    }
  }
}

function syncModalPelanggaranUi() {
  const cb = document.getElementById("sesiAktifkanPelanggaran");
  const swUi = document.getElementById("sesiPelanggaranSwitchUi");
  const swLbl = document.getElementById("sesiPelanggaranSwitchLabel");
  const wrap = document.getElementById("sesiMaxPelanggaranWrap");
  const hint = document.getElementById("sesiPelanggaranHintText");
  if (!cb || !swUi || !swLbl || !wrap) return;

  const on = cb.checked;
  swUi.classList.toggle("is-on", on);
  swLbl.textContent = on ? "Aktif" : "Nonaktif";
  swLbl.className = `token-switch-label ${on ? "is-on" : "is-off"}`;
  wrap.classList.toggle("hidden", !on);

  if (hint) {
    if (on) {
      const maks = Number(document.getElementById("sesiMaxPelanggaran")?.value) || 3;
      hint.textContent = `Layar otomatis terkunci jika siswa mencapai ${maks} kali pelanggaran.`;
    } else {
      hint.textContent = "Mode tanpa pelanggaran: pindah jendela atau layar tidak dihitung pelanggaran dan tidak mengunci layar siswa.";
    }
  }
}


function syncModalAppResmiUi() {
  const cb = document.getElementById("sesiWajibAppResmi");
  const swUi = document.getElementById("sesiAppResmiSwitchUi");
  const swLbl = document.getElementById("sesiAppResmiSwitchLabel");
  const hint = document.getElementById("sesiAppResmiHintText");
  if (!cb || !swUi || !swLbl) return;
  const on = cb.checked;
  swUi.classList.toggle("is-on", on);
  swLbl.textContent = on ? "Aktif" : "Nonaktif";
  swLbl.className = `token-switch-label ${on ? "is-on" : "is-off"}`;
  if (hint) {
    hint.textContent = on
      ? "Siswa wajib memakai CBT-SPENSA-EXAM.exe atau .apk resmi (browser HP/PC biasa diblokir)."
      : "Bebas perangkat: siswa dapat mengikuti ujian dari aplikasi resmi maupun browser web.";
  }
}


function syncModalAlarmUi() {
  const cb = document.getElementById("sesiAlarmPelanggaran");
  const swUi = document.getElementById("sesiAlarmSwitchUi");
  const swLbl = document.getElementById("sesiAlarmSwitchLabel");
  const hint = document.getElementById("sesiAlarmHintText");
  if (!cb || !swUi || !swLbl) return;
  const on = cb.checked;
  swUi.classList.toggle("is-on", on);
  swLbl.textContent = on ? "Aktif" : "Nonaktif";
  swLbl.className = `token-switch-label ${on ? "is-on" : "is-off"}`;
  if (hint) {
    hint.textContent = on
      ? "HP Android akan membunyikan nada peringatan pengawas saat siswa melepas sematan layar atau keluar dari aplikasi ujian."
      : "Mode senyap: pelanggaran tetap dicatat ke server dan layar dikunci tanpa bunyi alarm pada HP siswa.";
  }
}

function syncModalModeHasilUi() {
  const sel = document.getElementById("sesiModeHasil");
  const hint = document.getElementById("sesiModeHasilHintText");
  if (!sel || !hint) return;
  const v = sel.value || "sembunyikan";
  if (v === "nilai_dan_pembahasan") {
    hint.textContent = "Setelah mengumpulkan, siswa melihat nilai akhir, jumlah benar/salah, serta rincian jawaban benar dan salah tiap soal. Catatan: tanpa server backend, gunakan mode Sembunyikan untuk ujian resmi berisiko tinggi.";
  } else if (v === "nilai_saja") {
    hint.textContent = "Setelah mengumpulkan, siswa melihat nilai akhir dan jumlah benar/salah/kosong tanpa rincian kunci per soal. Catatan: tanpa server backend, gunakan mode Sembunyikan untuk ujian resmi berisiko tinggi.";
  } else {
    hint.textContent = "Setelah mengumpulkan, siswa hanya melihat jumlah soal terjawab. Kunci jawaban tetap tersimpan aman hanya di akses guru/admin.";
  }
}

function openSesiModal(item = null) {
  document.getElementById("formSesiErr").classList.add("hidden");
  document.getElementById("sesiPaketId").innerHTML = '<option value="">-- Pilih paket soal --</option>' +
    state.paket.map((p) => {
      const crLabel = isAdmin ? ` · ${resolveCreatorInfo(p).nama}` : "";
      return `<option value="${esc(p.id)}">${esc(p.judul)} (${esc(p.mapel)} · Kls ${esc(p.kelas)} · ${esc(p.jumlahSoal)} soal${esc(crLabel)})</option>`;
    }).join("");

  const isEdit = Boolean(item && item.id);
  const proctorInp = document.getElementById("sesiKodePengawas");
  if (isEdit) {
    document.getElementById("editSesiId").value = item.id;
    document.getElementById("modalSesiTitle").textContent = `Edit Jadwal & Token (${item.token})`;
    document.getElementById("sesiPaketId").value = item.paketId || "";
    const acakSel = document.getElementById("sesiAcakSoal");
    if (acakSel) acakSel.value = item.acakSoal ? "ya" : "tidak";
    document.getElementById("sesiKelas").value = item.kelas || "";
    document.getElementById("sesiStatus").value = item.status === "aktif" ? "aktif" : "nonaktif";
    document.getElementById("sesiHasJadwal").checked = item.hasJadwal !== false;
    document.getElementById("sesiTanggal").value = item.tanggal || todayIso();
    document.getElementById("sesiJam").value = item.jamMulai || "07:30";
    document.getElementById("sesiDurasi").value = item.durasi || 60;
    document.getElementById("sesiToken").value = item.token || "";

    const violOn = isSesiViolationEnabled(item);
    document.getElementById("sesiAktifkanPelanggaran").checked = violOn;
    document.getElementById("sesiMaxPelanggaran").value = Number(item.maxPelanggaran) > 0 ? item.maxPelanggaran : 3;
    const cbApp = document.getElementById("sesiWajibAppResmi");
    if (cbApp) cbApp.checked = Boolean(item.wajibAppResmi);
    const cbAlarm = document.getElementById("sesiAlarmPelanggaran");
    if (cbAlarm) cbAlarm.checked = item.alarmPelanggaran !== false;
    const selHasil = document.getElementById("sesiModeHasil");
    if (selHasil) selHasil.value = ["sembunyikan", "nilai_saja", "nilai_dan_pembahasan"].includes(item.modeHasilSiswa) ? item.modeHasilSiswa : "sembunyikan";

    if (proctorInp) {
      proctorInp.value = "";
      proctorInp.placeholder = "Memuat token guru...";
      get(ref(db, `kode_pengawas_sesi/${item.id}`)).then((cSnap) => {
        if (document.getElementById("editSesiId").value !== item.id) return;
        proctorInp.placeholder = "Ketik custom / Acak";
        if (cSnap.exists() && cSnap.val()?.kode) {
          proctorInp.value = String(cSnap.val().kode).toUpperCase();
        } else {
          proctorInp.value = generateSecureToken();
        }
      }).catch(() => {
        proctorInp.placeholder = "Ketik custom / Acak";
        if (!proctorInp.value) proctorInp.value = generateSecureToken();
      });
    }
  } else {
    document.getElementById("editSesiId").value = "";
    document.getElementById("modalSesiTitle").textContent = "Buat Jadwal Ujian";
    document.getElementById("formSesi").reset();
    const acakSel = document.getElementById("sesiAcakSoal");
    if (acakSel) acakSel.value = "tidak";
    document.getElementById("sesiHasJadwal").checked = true;
    document.getElementById("sesiTanggal").value = todayIso();
    document.getElementById("sesiJam").value = "07:30";
    document.getElementById("sesiDurasi").value = 60;
    document.getElementById("sesiToken").value = generateSecureToken();
    if (proctorInp) {
      proctorInp.placeholder = "Ketik custom / Acak";
      proctorInp.value = generateSecureToken();
    }
    document.getElementById("sesiAktifkanPelanggaran").checked = true;
    document.getElementById("sesiMaxPelanggaran").value = 3;
    const cbApp = document.getElementById("sesiWajibAppResmi");
    if (cbApp) cbApp.checked = true;
    const cbAlarm = document.getElementById("sesiAlarmPelanggaran");
    if (cbAlarm) cbAlarm.checked = true;
    const selHasil = document.getElementById("sesiModeHasil");
    if (selHasil) selHasil.value = "sembunyikan";
  }
  syncModalJadwalUi();
  syncModalPelanggaranUi();
  syncModalAppResmiUi();
  syncModalAlarmUi();
  syncModalModeHasilUi();
  openModal("modalSesi");
}

async function handleSesiSubmit(e) {
  e.preventDefault();
  const errEl = document.getElementById("formSesiErr");
  errEl.classList.add("hidden");

  const existingId = document.getElementById("editSesiId")?.value || "";
  const paketId = document.getElementById("sesiPaketId").value;
  const paket = state.paket.find((p) => p.id === paketId);
  const kelas = document.getElementById("sesiKelas").value.trim();
  const status = document.getElementById("sesiStatus").value;
  const acakSoal = document.getElementById("sesiAcakSoal")?.value === "ya";
  const hasJadwal = document.getElementById("sesiHasJadwal").checked;
  const tanggal = hasJadwal ? document.getElementById("sesiTanggal").value : (document.getElementById("sesiTanggal").value || todayIso());
  const jamMulai = hasJadwal ? document.getElementById("sesiJam").value : (document.getElementById("sesiJam").value || "07:30");
  const durasi = Number(document.getElementById("sesiDurasi").value);
  const token = document.getElementById("sesiToken").value.trim().replace(/\s+/g, "").toUpperCase();
  const customProctorCode = (document.getElementById("sesiKodePengawas")?.value || "").trim().replace(/\s+/g, "").toUpperCase();
  const aktifkanPelanggaran = document.getElementById("sesiAktifkanPelanggaran")?.checked !== false;
  const wajibAppResmi = document.getElementById("sesiWajibAppResmi")?.checked === true;
  const alarmPelanggaran = document.getElementById("sesiAlarmPelanggaran")?.checked !== false;
  const rawModeHasil = document.getElementById("sesiModeHasil")?.value || "sembunyikan";
  const modeHasilSiswa = ["sembunyikan", "nilai_saja", "nilai_dan_pembahasan"].includes(rawModeHasil) ? rawModeHasil : "sembunyikan";
  const maxPelanggaran = aktifkanPelanggaran ? Math.min(10, Math.max(1, Number(document.getElementById("sesiMaxPelanggaran").value) || 3)) : 0;

  if (!paket || !kelas || !durasi || !token) {
    errEl.textContent = "Pilih paket soal, isi target kelas, durasi, dan token masuk siswa.";
    errEl.classList.remove("hidden");
    return;
  }
  if (!customProctorCode || customProctorCode.length < 3) {
    errEl.textContent = "Isi Token Keluar Guru minimal 3 karakter (atau klik Acak).";
    errEl.classList.remove("hidden");
    return;
  }
  if (customProctorCode === token) {
    errEl.textContent = "Token Keluar Guru harus berbeda dari Token Masuk Siswa agar siswa tidak bisa keluar paksa sendiri.";
    errEl.classList.remove("hidden");
    return;
  }
  if (hasJadwal && (!tanggal || !jamMulai)) {
    errEl.textContent = "Isi tanggal dan jam mulai, atau matikan sakelar jadwal.";
    errEl.classList.remove("hidden");
    return;
  }

  const btn = document.getElementById("btnSaveSesi");
  btn.disabled = true;
  btn.querySelector(".spinner").classList.remove("hidden");

  try {
    const allSesiSnap = await get(ref(db, "sesi_ujian"));
    if (allSesiSnap.exists()) {
      const clash = Object.entries(allSesiSnap.val()).find(
        ([sid, sVal]) => sid !== existingId && String(sVal?.token || "").toUpperCase() === token
      );
      if (clash) {
        errEl.textContent = `Token "${token}" sudah digunakan pada jadwal lain (${clash[1]?.judul || ""}). Gunakan token lain atau klik Acak.`;
        errEl.classList.remove("hidden");
        return;
      }
    }

    const isiSnap = await get(ref(db, `bank_soal_isi/${paketId}`));
    if (!isiSnap.exists()) {
      errEl.textContent = "Paket soal ini tidak memiliki butir pertanyaan.";
      errEl.classList.remove("hidden");
      return;
    }
    const rawQuestions = Object.values(isiSnap.val());
    const cleanPublic = rawQuestions.map((q, i) => {
      const tipe = q.tipe || "pg";
      const out = { nomor: i + 1, tipe, pertanyaan: q.pertanyaan || "", bobot: Number(q.bobot) || 1 };
      if (q.wacana) out.wacana = q.wacana;
      if (q.gambar) out.gambar = q.gambar;
      if (tipe !== "uraian") {
        const opsi = { A: q.opsi?.A || "", B: q.opsi?.B || "", C: q.opsi?.C || "", D: q.opsi?.D || "" };
        if (q.opsi?.E && String(q.opsi.E).trim()) opsi.E = q.opsi.E;
        out.opsi = opsi;
      }
      return out;
    });

    const sesiId = existingId || push(ref(db, "sesi_ujian")).key;
    const prevSesi = existingId ? state.sesi.find((s) => s.id === existingId) : null;

    // Hash Token Keluar Guru dengan salt acak (kode polos tidak pernah disimpan di sesi_ujian publik)
    const kodePengawasSalt = generateRandomSaltHex(8);
    const kodePengawasHash = await sha256Hex(`${kodePengawasSalt}:${customProctorCode}`);

    const sPayload = {
      paketId: paket.id,
      judul: paket.judul,
      mapel: paket.mapel,
      jumlahSoal: cleanPublic.length,
      acakSoal,
      kelas,
      tanggal,
      jamMulai,
      durasi,
      hasJadwal,
      token,
      aktifkanPelanggaran,
      maxPelanggaran,
      wajibAppResmi,
      alarmPelanggaran,
      modeHasilSiswa,
      kodePengawasSalt,
      kodePengawasHash,
      status,
      pembuatUid: prevSesi?.pembuatUid || currentUser.uid,
      pembuatNama: prevSesi?.pembuatNama || currentProfile.nama || currentUser.email,
      dibuatPada: prevSesi?.dibuatPada || Date.now()
    };

    await set(ref(db, `sesi_ujian/${sesiId}`), sPayload);
    await set(ref(db, `soal_sesi_publik/${sesiId}`), cleanPublic);
    try {
      if (modeHasilSiswa === "nilai_saja" || modeHasilSiswa === "nilai_dan_pembahasan") {
        const kunciSnap = await get(ref(db, `kunci_jawaban/${paketId}`));
        if (kunciSnap.exists()) {
          await set(ref(db, `kunci_sesi_hasil/${sesiId}`), kunciSnap.val());
        }
      } else {
        await remove(ref(db, `kunci_sesi_hasil/${sesiId}`));
      }
    } catch {}
    try {
      await set(ref(db, `kode_pengawas_sesi/${sesiId}`), {
        kode: customProctorCode,
        diperbaruiPada: Date.now()
      });
    } catch {}

    await logUserActivity(
      existingId ? "Edit Jadwal Ujian" : "Buat Jadwal Ujian",
      `${paket.judul} · Token ${token} · Target ${kelas} · ${aktifkanPelanggaran ? `Pelanggaran maks ${maxPelanggaran}x` : "Tanpa pelanggaran"}`
    );
    closeModal("modalSesi");
    await loadAllData();
    showToast("success", `Jadwal ujian ${existingId ? "diperbarui" : "disimpan"}! Token Masuk: ${token} · Token Keluar Guru: ${customProctorCode}`);
  } catch (err) {
    errEl.textContent = `Gagal menyimpan jadwal: ${formatDbError(err)}`;
    errEl.classList.remove("hidden");
  } finally {
    btn.disabled = false;
    btn.querySelector(".spinner").classList.add("hidden");
  }
}

function populateSesiSelectors() {
  const html = '<option value="">-- Pilih sesi ujian --</option>' +
    state.sesi.map((s) => {
      const creatorSuffix = isAdmin ? ` · Oleh: ${resolveCreatorInfo(s).nama}` : "";
      return `<option value="${esc(s.id)}">[${esc(s.token)}] ${esc(s.judul)} - ${esc(s.kelas)} (${isTokenActive(s.status) ? "Hidup" : "Mati"})${esc(creatorSuffix)}</option>`;
    }).join("");
  ["monitorSesiSelect", "hasilSesiSelect"].forEach((id) => {
    const sel = document.getElementById(id);
    const prev = sel.value;
    sel.innerHTML = html;
    if (state.sesi.some((s) => s.id === prev)) sel.value = prev;
  });
}

function syncMonitorTokenSwitch() {
  const sw = document.getElementById("btnToggleMonitorToken");
  const lbl = document.getElementById("monitorTokenSwitchLabel");
  if (!sw || !lbl || !state.monitorSesiId) return;
  const sesi = state.sesi.find((s) => s.id === state.monitorSesiId);
  if (!sesi) return;
  const on = isTokenActive(sesi.status);
  sw.disabled = false;
  sw.classList.toggle("is-on", on);
  sw.setAttribute("aria-checked", String(on));
  lbl.textContent = on ? "Hidup" : "Mati";
  lbl.className = `token-switch-label ${on ? "is-on" : "is-off"}`;
}

function appendParticipantLogEntry(prevLogs, tipe, aksi, detail) {
  const arr = Array.isArray(prevLogs)
    ? [...prevLogs]
    : (prevLogs && typeof prevLogs === "object" ? Object.values(prevLogs) : []);
  arr.unshift({
    waktu: Date.now(),
    tipe: tipe || "info",
    aksi: String(aksi || "Aktivitas"),
    detail: String(detail || "-")
  });
  return arr.slice(0, 80);
}

function getNormalizedParticipantLogs(p) {
  if (!p) return [];
  const raw = Array.isArray(p.logAktivitas)
    ? p.logAktivitas
    : (p.logAktivitas && typeof p.logAktivitas === "object" ? Object.values(p.logAktivitas) : []);
  const logs = raw
    .filter((item) => item && item.waktu)
    .map((item) => ({
      waktu: Number(item.waktu) || 0,
      tipe: item.tipe || "info",
      aksi: item.aksi || "Aktivitas",
      detail: item.detail || "-"
    }));

  // Fallback jika peserta masuk dari versi sebelumnya yang belum menyimpan array logAktivitas
  if (!logs.length) {
    if (p.masukPada) {
      logs.push({
        waktu: Number(p.masukPada),
        tipe: "ok",
        aksi: "Masuk & Mulai Ujian",
        detail: `Siswa mulai mengerjakan ujian melalui ${p.perangkat || "Perangkat Web"}.`
      });
    }
    if ((Number(p.pelanggaran) || 0) > 0) {
      logs.push({
        waktu: Number(p.terakhirAktif || p.masukPada || Date.now()),
        tipe: "danger",
        aksi: "Tercatat Pelanggaran",
        detail: `Sistem mencatat ${p.pelanggaran} kali pelanggaran / percobaan keluar layar ujian.`
      });
    }
    if (p.selesaiPada) {
      logs.push({
        waktu: Number(p.selesaiPada),
        tipe: "ok",
        aksi: "Mengumpulkan Ujian",
        detail: `Selesai mengumpulkan ujian (${p.terjawab || 0} / ${p.totalSoal || 0} soal terjawab).`
      });
    }
  }
  return logs.sort((a, b) => (b.waktu || 0) - (a.waktu || 0));
}

async function openPesertaDetailModal(sesiId, pesertaId, cachedPeserta = null) {
  state.activePesertaDetail = { sesiId, pesertaId };
  state.pesertaLogFilter = "all";

  let p = cachedPeserta || state.monitorParticipantsMap?.[pesertaId] || null;
  if (!p) {
    try {
      const snap = await get(ref(db, `peserta_sesi/${sesiId}/${pesertaId}`));
      if (snap.exists()) p = { id: pesertaId, ...snap.val() };
    } catch {}
  }
  if (!p) {
    showToast("error", "Data peserta tidak ditemukan.");
    return;
  }

  renderPesertaDetailModalContent(sesiId, p);
  openModal("modalPesertaDetail");
}

function renderPesertaDetailModalContent(sesiId, p) {
  const sesi = state.sesi.find((s) => s.id === sesiId);
  const maxP = sesi?.maxPelanggaran || 3;
  const allLogs = getNormalizedParticipantLogs(p);
  const dangerCount = allLogs.filter((l) => l.tipe === "danger").length;
  const netCount = allLogs.filter((l) => l.tipe === "warn" || (l.aksi || "").toLowerCase().includes("jaringan")).length;

  const filterMode = state.pesertaLogFilter || "all";
  const filteredLogs = allLogs.filter((l) => {
    if (filterMode === "danger") return l.tipe === "danger";
    if (filterMode === "network") return l.tipe === "warn" || (l.aksi || "").toLowerCase().includes("jaringan");
    return true;
  });

  let statusBadge = '<span class="badge badge-success">Mengerjakan</span>';
  if (p.status === "terkunci") statusBadge = '<span class="badge badge-danger">Terkunci</span>';
  else if (p.status === "selesai") statusBadge = '<span class="badge badge-neutral">Selesai</span>';
  else if ((p.pelanggaran || 0) > 0) statusBadge = '<span class="badge badge-warning">Peringatan</span>';

  document.getElementById("pesertaDetailTitle").textContent = p.nama || "Rincian Siswa";
  document.getElementById("pesertaDetailSubtitle").innerHTML =
    `Kelas <strong>${esc(p.kelas || "-")}</strong> · No. Absen <strong>${esc(p.absen || "-")}</strong> · ${esc(sesi?.judul || "Sesi Ujian")} · ${statusBadge}`;

  const body = document.getElementById("pesertaDetailBody");
  body.innerHTML = `
    <div class="peserta-stat-grid">
      <div class="peserta-stat-card">
        <div class="peserta-stat-label">Perangkat</div>
        <div class="peserta-stat-val" style="font-size:13px;">${esc(p.perangkat || "-")}</div>
      </div>
      <div class="peserta-stat-card">
        <div class="peserta-stat-label">Progres Soal</div>
        <div class="peserta-stat-val" style="color:var(--brand-primary);">${esc(p.terjawab || 0)} / ${esc(p.totalSoal || sesi?.jumlahSoal || 0)}</div>
      </div>
      <div class="peserta-stat-card">
        <div class="peserta-stat-label">Pelanggaran</div>
        <div class="peserta-stat-val" style="color:${!isSesiViolationEnabled(sesi) ? "var(--text-muted)" : ((p.pelanggaran || 0) > 0 ? "var(--danger-text)" : "var(--ok-text)")};">${isSesiViolationEnabled(sesi) ? `${esc(p.pelanggaran || 0)} / ${maxP}` : "Nonaktif"}</div>
      </div>
      <div class="peserta-stat-card">
        <div class="peserta-stat-label">Waktu Masuk</div>
        <div class="peserta-stat-val time-exact" style="font-size:12px;">${esc(formatClockTime(p.masukPada))}</div>
      </div>
    </div>

    <div class="log-filter-bar">
      <div>
        <h3 style="font-size:14.5px;font-weight:800;margin:0;">Log Aktivitas Siswa (${allLogs.length})</h3>
        <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">
          Terakhir aktif: ${esc(formatClockTime(p.terakhirAktif || p.selesaiPada || p.masukPada))} (${esc(formatRelativeTime(p.terakhirAktif || p.selesaiPada || p.masukPada))})
        </div>
      </div>
      <div class="log-filter-pills">
        <button type="button" class="log-filter-btn ${filterMode === "all" ? "is-active" : ""}" data-plog-filter="all">Semua (${allLogs.length})</button>
        <button type="button" class="log-filter-btn ${filterMode === "danger" ? "is-active" : ""}" data-plog-filter="danger">Percobaan Keluar / Pelanggaran (${dangerCount})</button>
        <button type="button" class="log-filter-btn ${filterMode === "network" ? "is-active" : ""}" data-plog-filter="network">Jaringan (${netCount})</button>
      </div>
    </div>

    ${!filteredLogs.length
      ? `<div class="state-panel" style="padding:24px;"><h3>Tidak ada catatan pada filter ini</h3><p>Semua aktivitas siswa selama ujian berjalan akan muncul otomatis di sini.</p></div>`
      : `<div class="activity-timeline">
          ${filteredLogs.map((lg) => {
            const cls = lg.tipe === "danger" ? "is-danger" : (lg.tipe === "warn" ? "is-warn" : (lg.tipe === "ok" ? "is-ok" : ""));
            return `
              <div class="timeline-item ${cls}">
                <span class="timeline-dot" aria-hidden="true"></span>
                <div class="timeline-content">
                  <div class="timeline-head">
                    <span class="timeline-title">${esc(lg.aksi)}</span>
                    <span class="timeline-time">${esc(formatClockTime(lg.waktu))} · ${esc(formatRelativeTime(lg.waktu))}</span>
                  </div>
                  <div class="timeline-detail">${esc(lg.detail)}</div>
                </div>
              </div>
            `;
          }).join("")}
        </div>`
    }
  `;

  body.querySelectorAll("[data-plog-filter]").forEach((btn) => {
    btn.onclick = () => {
      state.pesertaLogFilter = btn.getAttribute("data-plog-filter") || "all";
      renderPesertaDetailModalContent(sesiId, p);
    };
  });

  const footerActions = document.getElementById("pesertaDetailFooterActions");
  if (footerActions) {
    const bindAllowRelogin = () => {
      const reloginBtnEl = document.getElementById("btnModalAllowReloginPeserta");
      if (!reloginBtnEl) return;
      reloginBtnEl.onclick = async () => {
        if (!(await confirmDialog({
          title: "Izinkan Login Ulang / Pindah Perangkat",
          message: `Izinkan ${p.nama || "peserta ini"} masuk ulang menggunakan perangkat lain (jika HP/PC sebelumnya mati atau terkendala)?`,
          confirmText: "Ya, Izinkan Login Ulang",
          danger: false
        }))) return;
        try {
          const nextLogs = appendParticipantLogEntry(p.logAktivitas, "info", "Izin Login Ulang Pengawas", `Pengawas (${currentProfile?.nama || "Guru"}) mengizinkan peserta login ulang / pindah perangkat.`);
          await update(ref(db, `peserta_sesi/${sesiId}/${p.id}`), {
            izinkanLoginUlang: true,
            aktivitasTerakhir: "Diizinkan login ulang oleh pengawas",
            logAktivitas: nextLogs
          });
          p.izinkanLoginUlang = true;
          p.logAktivitas = nextLogs;
          renderPesertaDetailModalContent(sesiId, p);
          showToast("success", `${p.nama} kini diizinkan login ulang dari perangkat lain.`);
        } catch (err) { showToast("error", formatDbError(err)); }
      };
    };

    const bindAllowExit = () => {
      bindAllowRelogin();
      const exitBtnEl = document.getElementById("btnModalAllowExitPeserta");
      if (!exitBtnEl) return;
      exitBtnEl.onclick = async () => {
        if (!(await confirmDialog({
          title: "Izinkan Keluar Aplikasi",
          message: `Izinkan ${p.nama || "peserta ini"} keluar dari aplikasi ujian secara resmi tanpa harus mengumpulkan jawaban terlebih dahulu?`,
          confirmText: "Ya, Izinkan Keluar",
          danger: true
        }))) return;
        try {
          const nextLogs = appendParticipantLogEntry(p.logAktivitas, "warn", "Izin Keluar Pengawas", `Pengawas (${currentProfile?.nama || "Guru"}) memberikan izin keluar aplikasi untuk perangkat ini.`);
          await update(ref(db, `peserta_sesi/${sesiId}/${p.id}`), {
            izinkanKeluar: true,
            aktivitasTerakhir: "Diizinkan keluar oleh pengawas",
            logAktivitas: nextLogs
          });
          p.izinkanKeluar = true;
          p.logAktivitas = nextLogs;
          renderPesertaDetailModalContent(sesiId, p);
          showToast("info", `Izin keluar aplikasi dikirim ke perangkat ${p.nama}.`);
        } catch (err) { showToast("error", formatDbError(err)); }
      };
    };

    if (p.status === "terkunci") {
      footerActions.innerHTML = `<button type="button" class="btn btn-success btn-sm" id="btnModalUnlockPeserta">Buka Kunci &amp; Lanjutkan Ujian</button><button type="button" class="btn btn-secondary btn-sm" id="btnModalAllowReloginPeserta">Izinkan Login Ulang</button><button type="button" class="btn btn-secondary btn-sm" id="btnModalAllowExitPeserta">Izinkan Keluar Aplikasi</button>`;
      document.getElementById("btnModalUnlockPeserta").onclick = async () => {
        try {
          const patch = await unlockParticipantByTeacher(sesiId, p.id, p, false);
          Object.assign(p, patch);
          renderPesertaDetailModalContent(sesiId, p);
          showToast("success", `Kunci layar ${p.nama} telah dibuka.`);
        } catch (err) { showToast("error", formatDbError(err)); }
      };
      bindAllowExit();
    } else if (p.status !== "selesai") {
      const hasViol = (Number(p.pelanggaran) || 0) > 0;
      footerActions.innerHTML = `
        <button type="button" class="btn btn-danger btn-sm" id="btnModalLockPeserta">Kunci Layar Siswa</button>
        ${hasViol ? `<button type="button" class="btn btn-success btn-sm" id="btnModalResetViolPeserta">Reset Pelanggaran</button>` : ""}
        <button type="button" class="btn btn-secondary btn-sm" id="btnModalAllowReloginPeserta">Izinkan Login Ulang</button><button type="button" class="btn btn-secondary btn-sm" id="btnModalAllowExitPeserta">Izinkan Keluar Aplikasi</button>
      `;
      document.getElementById("btnModalLockPeserta").onclick = async () => {
        try {
          const nextLogs = appendParticipantLogEntry(p.logAktivitas, "danger", "Dikunci oleh Pengawas", `Pengawas (${currentProfile?.nama || "Guru"}) mengunci layar ujian siswa secara manual.`);
          await update(ref(db, `peserta_sesi/${sesiId}/${p.id}`), {
            status: "terkunci",
            aktivitasTerakhir: "Dikunci oleh pengawas",
            logAktivitas: nextLogs
          });
          p.status = "terkunci";
          p.logAktivitas = nextLogs;
          renderPesertaDetailModalContent(sesiId, p);
          showToast("warning", `Layar ${p.nama} dikunci.`);
        } catch (err) { showToast("error", formatDbError(err)); }
      };
      const resetBtn = document.getElementById("btnModalResetViolPeserta");
      if (resetBtn) {
        resetBtn.onclick = async () => {
          try {
            const patch = await unlockParticipantByTeacher(sesiId, p.id, p, false);
            Object.assign(p, patch);
            renderPesertaDetailModalContent(sesiId, p);
            showToast("success", `Pelanggaran ${p.nama} direset ke 0.`);
          } catch (err) { showToast("error", formatDbError(err)); }
        };
      }
      bindAllowExit();
    } else {
      footerActions.innerHTML = `<span class="badge badge-neutral">Ujian sudah dikumpulkan</span><button type="button" class="btn btn-secondary btn-sm" id="btnModalReopenPeserta">Buka Kembali Ujian</button>`;
      document.getElementById("btnModalReopenPeserta").onclick = async () => {
        if (!(await confirmDialog({
          title: "Buka Kembali Ujian Siswa",
          message: `Buka kembali sesi ujian untuk ${p.nama || "siswa ini"} agar dapat masuk dan melanjutkan pengerjaan?`,
          confirmText: "Ya, Buka Kembali",
          danger: false
        }))) return;
        try {
          const patch = await unlockParticipantByTeacher(sesiId, p.id, p, true);
          Object.assign(p, patch);
          renderPesertaDetailModalContent(sesiId, p);
          showToast("success", `Ujian ${p.nama} dibuka kembali. Siswa dapat masuk dengan data & token yang sama.`);
        } catch (err) { showToast("error", formatDbError(err)); }
      };
    }
  }
}

function attachMonitorSession(sesiId) {
  if (state.monitorUnsub) { state.monitorUnsub(); state.monitorUnsub = null; }
  state.monitorSesiId = sesiId;
  state.monitorParticipantsMap = {};
  const headerCard = document.getElementById("monitorHeaderCard");
  const container = document.getElementById("monitorTableContainer");
  const badge = document.getElementById("monitorLiveBadge");

  if (!sesiId) {
    headerCard.classList.add("hidden");
    document.getElementById("monitorLockedAlertBar")?.classList.add("hidden");
    badge.className = "badge badge-neutral";
    badge.textContent = "Belum memilih sesi";
    container.innerHTML = `<div class="state-panel"><h3>Pilih sesi untuk memantau</h3><p>Data siswa akan tampil di sini.</p></div>`;
    return;
  }

  const sesi = state.sesi.find((s) => s.id === sesiId);
  if (sesi) {
    headerCard.classList.remove("hidden");
    document.getElementById("monitorSesiTitle").textContent = sesi.judul;
    document.getElementById("monitorSesiMeta").textContent = `${sesi.mapel} · ${sesi.jumlahSoal || 0} soal · Target ${sesi.kelas} · Durasi ${sesi.durasi} mnt · ${isSesiViolationEnabled(sesi) ? `Maks ${sesi.maxPelanggaran || 3}x pelanggaran` : "Tanpa pelanggaran"}${isAdmin ? ` · Pembuat: ${resolveCreatorInfo(sesi).nama}` : ""}`;
    document.getElementById("monitorSesiToken").textContent = sesi.token;
    syncMonitorTokenSwitch();
    badge.className = "badge badge-success";
    badge.textContent = "Terhubung";

    // Muat Kode Pengawas khusus guru/admin untuk sesi ini
    state.activeMonitorProctorCode = "";
    const pcBtn = document.getElementById("btnShowProctorCodeMonitor");
    if (pcBtn) pcBtn.classList.add("hidden");
    get(ref(db, `kode_pengawas_sesi/${sesiId}`)).then((cSnap) => {
      if (state.monitorSesiId !== sesiId) return;
      if (cSnap.exists() && cSnap.val()?.kode) {
        state.activeMonitorProctorCode = String(cSnap.val().kode);
        if (pcBtn) {
          pcBtn.textContent = "Token Keluar Guru";
          pcBtn.classList.remove("hidden");
        }
      }
    }).catch(() => {});
  }

  state.monitorUnsub = onValue(ref(db, `peserta_sesi/${sesiId}`), (snap) => {
    const val = snap.exists() ? snap.val() : {};
    const list = Object.entries(val).map(([id, p]) => ({ id, ...p }))
      .sort((a, b) => (b.pelanggaran || 0) - (a.pelanggaran || 0) || (b.masukPada || 0) - (a.masukPada || 0));

    state.monitorParticipantsMap = {};
    list.forEach((item) => { state.monitorParticipantsMap[item.id] = item; });

    // Jika modal Rincian sedang terbuka untuk siswa di sesi ini, perbarui isinya secara real-time!
    const modalEl = document.getElementById("modalPesertaDetail");
    if (
      modalEl &&
      !modalEl.classList.contains("hidden") &&
      state.activePesertaDetail &&
      state.activePesertaDetail.sesiId === sesiId &&
      state.monitorParticipantsMap[state.activePesertaDetail.pesertaId]
    ) {
      renderPesertaDetailModalContent(sesiId, state.monitorParticipantsMap[state.activePesertaDetail.pesertaId]);
    }

    const lockedList = list.filter((p) => p.status === "terkunci");
    const lockedBar = document.getElementById("monitorLockedAlertBar");
    const lockedTxt = document.getElementById("monitorLockedAlertText");
    const unlockAllBtn = document.getElementById("btnUnlockAllLocked");
    if (lockedBar && lockedTxt && unlockAllBtn) {
      if (lockedList.length > 0) {
        lockedBar.classList.remove("hidden");
        lockedTxt.textContent = `${lockedList.length} siswa sedang terkunci pada sesi ini dan menunggu dibuka kuncinya.`;
        unlockAllBtn.onclick = async () => {
          unlockAllBtn.disabled = true;
          unlockAllBtn.textContent = "Membuka semua...";
          try {
            await Promise.all(lockedList.map((lp) => unlockParticipantByTeacher(sesiId, lp.id, lp, false)));
            showToast("success", `Berhasil membuka kunci untuk ${lockedList.length} siswa.`);
          } catch (err) {
            showToast("error", formatDbError(err));
          } finally {
            unlockAllBtn.disabled = false;
            unlockAllBtn.textContent = "Buka Semua Kunci";
          }
        };
      } else {
        lockedBar.classList.add("hidden");
      }
    }

    if (!list.length) {
      container.innerHTML = `<div class="state-panel"><h3>Belum ada peserta masuk</h3><p>Bagikan token <strong>${esc(sesi?.token || "")}</strong> ke siswa.</p></div>`;
      return;
    }

    const maxP = sesi?.maxPelanggaran || 3;
    container.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Siswa</th><th>Perangkat</th><th>Progres</th><th>Pelanggaran</th><th>Status &amp; Aktivitas</th><th>Rincian &amp; Kontrol</th></tr></thead>
          <tbody>
            ${list.map((p) => {
              let st = '<span class="badge badge-success">Mengerjakan</span>';
              if (p.status === "terkunci") st = '<span class="badge badge-danger">Terkunci</span>';
              else if (p.status === "selesai") st = '<span class="badge badge-neutral">Selesai</span>';
              else if ((p.pelanggaran || 0) > 0) st = '<span class="badge badge-warning">Peringatan</span>';
              const logsArr = getNormalizedParticipantLogs(p);
              const lastAct = p.aktivitasTerakhir || logsArr[0]?.aksi || "Mengerjakan soal";
              const alertCnt = logsArr.filter((l) => l.tipe === "danger").length;
              return `
                <tr>
                  <td>
                    <strong>${esc(p.nama)}</strong>
                    <div style="font-size:12px;color:var(--text-muted);">Kelas ${esc(p.kelas)} · Absen ${esc(p.absen)}</div>
                  </td>
                  <td style="font-size:12.5px;">${esc(p.perangkat || "-")}</td>
                  <td><strong>${esc(p.terjawab || 0)} / ${esc(p.totalSoal || sesi?.jumlahSoal || 0)}</strong> soal</td>
                  <td>${isSesiViolationEnabled(sesi) ? `<strong style="color:${(p.pelanggaran || 0) > 0 ? "var(--danger-text)" : "var(--text-primary)"};">${esc(p.pelanggaran || 0)} / ${maxP}</strong>` : `<span class="badge badge-neutral">Nonaktif</span>`}</td>
                  <td>
                    <div>${st}</div>
                    <div style="font-size:11.5px;color:var(--text-muted);margin-top:3px;">${esc(lastAct)}</div>
                  </td>
                  <td>
                    <div class="cell-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-detail-peserta="${esc(p.id)}">
                        Rincian${alertCnt > 0 ? ` (${alertCnt})` : ""}
                      </button>
                      ${p.status === "terkunci"
                        ? `<button type="button" class="btn btn-success btn-sm" data-unlk="${esc(p.id)}">Buka Kunci</button>`
                        : (p.status !== "selesai" ? `<button type="button" class="btn btn-danger btn-sm" data-lck="${esc(p.id)}">Kunci</button>` : "")}
                    </div>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;

    container.querySelectorAll("[data-detail-peserta]").forEach((b) => {
      b.onclick = () => {
        const pid = b.getAttribute("data-detail-peserta");
        openPesertaDetailModal(sesiId, pid, state.monitorParticipantsMap[pid]);
      };
    });
    container.querySelectorAll("[data-unlk]").forEach((b) => b.onclick = async () => {
      const pid = b.getAttribute("data-unlk");
      const pObj = state.monitorParticipantsMap[pid];
      b.disabled = true;
      try {
        await unlockParticipantByTeacher(sesiId, pid, pObj, false);
        showToast("success", `Kunci layar ${pObj?.nama || "siswa"} dibuka.`);
      } catch (err) {
        b.disabled = false;
        showToast("error", formatDbError(err));
      }
    });
    container.querySelectorAll("[data-lck]").forEach((b) => b.onclick = async () => {
      const pid = b.getAttribute("data-lck");
      const pObj = state.monitorParticipantsMap[pid];
      const nextLogs = appendParticipantLogEntry(pObj?.logAktivitas, "danger", "Dikunci oleh Pengawas", `Pengawas (${currentProfile?.nama || "Guru"}) mengunci layar siswa.`);
      try {
        await update(ref(db, `peserta_sesi/${sesiId}/${pid}`), {
          status: "terkunci",
          aktivitasTerakhir: "Dikunci oleh pengawas",
          logAktivitas: nextLogs
        });
        showToast("warning", "Layar siswa dikunci.");
      } catch (err) { showToast("error", formatDbError(err)); }
    });
  });
}

async function loadAndGradeHasil(sesiId) {
  const box = document.getElementById("hasilTableContainer");
  const rekapBlock = document.getElementById("rekapKelasBlock");
  const btnExcel = document.getElementById("btnExportExcelHasil");

  rekapBlock.classList.add("hidden");
  btnExcel.disabled = true;
  state.hasilRows = [];
  state.hasilContext = null;

  if (!sesiId) {
    box.innerHTML = `<div class="state-panel"><h3>Pilih sesi ujian</h3><p>Nilai akan tampil di sini.</p></div>`;
    return;
  }

  const sesi = state.sesi.find((s) => s.id === sesiId);
  document.getElementById("hasilHeaderTitle").textContent = `Nilai & Koreksi: ${sesi?.judul || ""}`;
  document.getElementById("hasilHeaderSub").textContent = `${sesi?.mapel || "-"} · Target ${sesi?.kelas || "-"} · Token ${sesi?.token || "-"}`;
  box.innerHTML = `<div class="page-loader" style="min-height:160px;"><span class="spinner spinner-dark"></span><span>Menghitung nilai otomatis dari kunci server...</span></div>`;

  try {
    const [pesertaSnap, jawabanSnap, kunciSnap, isiSnap, nilaiUraianSnap] = await Promise.all([
      get(ref(db, `peserta_sesi/${sesiId}`)),
      get(ref(db, `jawaban_siswa/${sesiId}`)),
      get(ref(db, `kunci_jawaban/${sesi.paketId}`)),
      get(ref(db, `bank_soal_isi/${sesi.paketId}`)),
      get(ref(db, `nilai_uraian/${sesiId}`))
    ]);

    const pesertaObj = pesertaSnap.exists() ? pesertaSnap.val() : {};
    const jawabanObj = jawabanSnap.exists() ? jawabanSnap.val() : {};
    const kunciObj = kunciSnap.exists() ? kunciSnap.val() : {};
    const isiList = isiSnap.exists() ? Object.values(isiSnap.val()) : [];
    const uraianScoresObj = nilaiUraianSnap.exists() ? nilaiUraianSnap.val() : {};

    const totalSoal = isiList.length || Object.keys(kunciObj).length || Number(sesi.jumlahSoal) || 0;
    const entries = Object.entries(pesertaObj);
    if (!entries.length) {
      box.innerHTML = `<div class="state-panel"><h3>Belum ada peserta</h3><p>Belum ada siswa yang mengerjakan sesi ini.</p></div>`;
      return;
    }

    const essayIndices = [];
    const objIndices = [];
    for (let i = 0; i < totalSoal; i++) {
      const kEntry = kunciObj[i] || kunciObj[String(i)] || {};
      const tipe = isiList[i]?.tipe || kEntry.tipe || "pg";
      if (tipe === "uraian") essayIndices.push(i);
      else objIndices.push(i);
    }

    state.hasilContext = { sesiId, sesi, isiList, kunciObj, jawabanObj, uraianScoresObj, essayIndices, objIndices };

    const graded = entries.map(([pid, p]) => {
      const ans = jawabanObj[pid] || {};
      const savedEssay = uraianScoresObj[pid] || {};
      let skorObj = 0, maxObj = 0, skorUra = 0, maxUra = 0;
      let benarCount = 0, salahCount = 0;
      let belumDinilai = 0;
      const hasilTokens = [];
      const essayItems = [];

      for (let i = 0; i < totalSoal; i++) {
        const kEntry = kunciObj[i] || kunciObj[String(i)] || {};
        const tipe = isiList[i]?.tipe || kEntry.tipe || "pg";
        const bobot = Number(kEntry.bobot || isiList[i]?.bobot || (tipe === "uraian" ? 5 : (tipe === "pg_kompleks" ? 2 : 1)));
        const studentAns = ans[i] !== undefined ? ans[i] : ans[String(i)];

        if (tipe === "uraian") {
          maxUra += bobot;
          const ansText = typeof studentAns === "string" && studentAns.trim() ? studentAns.trim() : "KOSONG";
          const sc = savedEssay[i] !== undefined ? savedEssay[i] : savedEssay[String(i)];
          let scNum = 0;
          if (sc === undefined || sc === null || sc === "") {
            belumDinilai++;
          } else {
            scNum = Math.min(bobot, Math.max(0, Number(sc) || 0));
            skorUra += scNum;
          }
          essayItems.push({ qIdx: i, jawaban: ansText, skor: scNum, maxBobot: bobot });
        } else if (tipe === "pg_kompleks") {
          maxObj += bobot;
          const chosenArr = Array.isArray(studentAns) ? studentAns.map((x) => String(x).toUpperCase()) : [];
          hasilTokens.push(chosenArr.length ? chosenArr.join("+") : "0");
          const kArr = Array.isArray(kEntry.kunci) ? kEntry.kunci : [kEntry.kunci];
          const got = scorePgKompleks(chosenArr, kArr, bobot);
          skorObj += got;
          if (got >= bobot) benarCount++;
          else salahCount++;
        } else {
          maxObj += bobot;
          const ansStr = studentAns ? String(studentAns).trim().toUpperCase() : "";
          hasilTokens.push(ansStr || "0");
          const kVal = typeof kEntry === "string" ? kEntry : String(kEntry.kunci || "");
          if (ansStr && kVal && ansStr === kVal.toUpperCase()) {
            skorObj += bobot;
            benarCount++;
          } else {
            salahCount++;
          }
        }
      }

      const maxTotal = maxObj + maxUra;
      const skorTotal = Math.round((skorObj + skorUra) * 100) / 100;
      const nilaiPg = maxObj > 0 ? Math.round((skorObj / maxObj) * 1000) / 10 : 0;
      const nilaiUraian = maxUra > 0 ? Math.round((skorUra / maxUra) * 1000) / 10 : 0;
      const nilai = maxTotal > 0 ? Math.round((skorTotal / maxTotal) * 1000) / 10 : 0;

      return {
        id: pid,
        kodeSoal: sesi?.token || "-",
        nama: p.nama || "-",
        kelas: p.kelas || "-",
        absen: p.absen || "-",
        hasilString: hasilTokens.join(", "),
        benar: benarCount,
        salah: salahCount,
        skorObj: Math.round(skorObj * 100) / 100,
        maxObj,
        nilaiPg,
        essayItems,
        skorUra: Math.round(skorUra * 100) / 100,
        maxUra,
        nilaiUraian,
        belumDinilai,
        nilai,
        pelanggaran: p.pelanggaran || 0,
        status: p.status || "-"
      };
    }).sort((a, b) => String(a.kelas).localeCompare(String(b.kelas), "id") || Number(a.absen) - Number(b.absen));

    const hasilMap = {};
    graded.forEach((r) => {
      hasilMap[r.id] = {
        nama: r.nama, kelas: r.kelas, absen: r.absen,
        benar: r.benar, salah: r.salah, nilaiPg: r.nilaiPg,
        nilaiUraian: r.nilaiUraian, nilai: r.nilai,
        pelanggaran: r.pelanggaran, status: r.status, dihitungPada: Date.now()
      };
    });
    await set(ref(db, `hasil_ujian/${sesiId}`), hasilMap);
    state.hasilRows = graded;

    const byKelas = {};
    graded.forEach((r) => { if (!byKelas[r.kelas]) byKelas[r.kelas] = []; byKelas[r.kelas].push(r.nilai); });
    document.getElementById("rekapKelasContainer").innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Kelas</th><th>Peserta</th><th>Rata-Rata</th><th>Tertinggi</th><th>Terendah</th></tr></thead>
          <tbody>
            ${Object.entries(byKelas).sort((a, b) => a[0].localeCompare(b[0], "id")).map(([kls, vals]) => `
              <tr>
                <td><strong>${esc(kls)}</strong></td>
                <td>${vals.length} siswa</td>
                <td><strong>${(vals.reduce((s, n) => s + n, 0) / vals.length).toFixed(1)}</strong></td>
                <td>${Math.max(...vals).toFixed(1)}</td>
                <td>${Math.min(...vals).toFixed(1)}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
    rekapBlock.classList.remove("hidden");

    const hasEssay = essayIndices.length > 0;
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>No</th><th>Nama</th><th>No Absen</th><th>Kelas</th>
              <th>Benar</th><th>Salah</th><th>Nilai PG</th>
              ${hasEssay ? "<th>Total Nilai Uraian</th>" : ""}
              <th>Total Nilai</th><th>Pelanggaran</th>
              <th class="no-print">Rincian &amp; Aksi</th>
            </tr>
          </thead>
          <tbody>
            ${graded.map((r, i) => `
              <tr>
                <td>${i + 1}</td>
                <td><strong>${esc(r.nama)}</strong></td>
                <td>${esc(r.absen)}</td>
                <td>${esc(r.kelas)}</td>
                <td style="color:var(--ok-text);font-weight:600;">${r.benar}</td>
                <td style="color:var(--danger-text);">${r.salah}</td>
                <td>${r.nilaiPg}</td>
                ${hasEssay ? `<td>${r.nilaiUraian} <span style="font-size:12px;color:var(--text-muted);">(${r.skorUra}/${r.maxUra})</span> ${r.belumDinilai > 0 ? `<span class="badge badge-warning">${r.belumDinilai} belum</span>` : '<span class="badge badge-success">Selesai</span>'}</td>` : ""}
                <td><strong style="font-size:15px;color:var(--brand-primary);">${r.nilai}</strong></td>
                <td>${r.pelanggaran}x</td>
                <td class="no-print">
                  <div class="cell-actions">
                    ${r.status === "terkunci" ? `<button type="button" class="btn btn-success btn-sm" data-hasil-unlock="${esc(r.id)}">Buka Kunci</button>` : ""}
                    <button type="button" class="btn btn-secondary btn-sm" data-hasil-log="${esc(r.id)}">Rincian Log</button>
                    ${hasEssay ? `<button type="button" class="btn btn-primary btn-sm" data-grade-essay="${esc(r.id)}">Koreksi Uraian</button>` : ""}
                  </div>
                </td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;

    box.querySelectorAll("[data-hasil-unlock]").forEach((btn) => {
      btn.onclick = async () => {
        const pid = btn.getAttribute("data-hasil-unlock");
        const pObj = pesertaObj?.[pid] ? { id: pid, ...pesertaObj[pid] } : null;
        btn.disabled = true;
        try {
          await unlockParticipantByTeacher(sesiId, pid, pObj, false);
          showToast("success", `Kunci layar ${pObj?.nama || "siswa"} telah dibuka.`);
          await loadAndGradeHasil(sesiId);
        } catch (err) {
          btn.disabled = false;
          showToast("error", formatDbError(err));
        }
      };
    });
    box.querySelectorAll("[data-hasil-log]").forEach((btn) => {
      btn.onclick = () => {
        const pid = btn.getAttribute("data-hasil-log");
        openPesertaDetailModal(sesiId, pid, pesertaObj?.[pid] ? { id: pid, ...pesertaObj[pid] } : null);
      };
    });
    box.querySelectorAll("[data-grade-essay]").forEach((btn) => {
      btn.onclick = () => openGradeEssayModal(btn.getAttribute("data-grade-essay"));
    });

    btnExcel.disabled = false;
  } catch (err) {
    box.innerHTML = `<div class="state-panel"><h3>Gagal menghitung nilai</h3><p>${esc(formatDbError(err))}</p></div>`;
  }
}

function openGradeEssayModal(pesertaId) {
  const ctx = state.hasilContext;
  if (!ctx) return;
  const studentRow = state.hasilRows.find((r) => r.id === pesertaId);
  const studentAns = ctx.jawabanObj[pesertaId] || {};
  const existingScores = ctx.uraianScoresObj[pesertaId] || {};

  state.essayModalContext = { sesiId: ctx.sesiId, pesertaId };
  document.getElementById("gradeEssayTitle").textContent = `Koreksi Uraian - ${studentRow?.nama || ""} (${studentRow?.kelas || ""})`;

  document.getElementById("gradeEssayBody").innerHTML = ctx.essayIndices.map((qIdx) => {
    const q = ctx.isiList[qIdx] || {};
    const kEntry = ctx.kunciObj[qIdx] || ctx.kunciObj[String(qIdx)] || {};
    const maxBobot = Number(kEntry.bobot || q.bobot || 5);
    const ansText = studentAns[qIdx] !== undefined ? studentAns[qIdx] : (studentAns[String(qIdx)] || "");
    const curVal = existingScores[qIdx] !== undefined ? existingScores[qIdx] : (existingScores[String(qIdx)] ?? "");

    return `
      <div class="question-editor-card">
        <div style="display:flex;justify-content:space-between;margin-bottom:8px;">
          <strong style="color:var(--brand-primary);">Soal #${qIdx + 1} (Uraian)</strong>
          <span class="badge badge-neutral">Maks: ${maxBobot} poin</span>
        </div>
        <p style="font-size:13.5px;margin-bottom:10px;white-space:pre-line;">${esc(q.pertanyaan || "-")}</p>
        <div style="padding:10px 12px;border-radius:6px;background:var(--bg-subtle);border:1px solid var(--border-default);margin-bottom:8px;">
          <div style="font-size:12px;font-weight:700;color:var(--text-muted);margin-bottom:4px;">Jawaban Siswa:</div>
          <div style="white-space:pre-line;">${ansText ? esc(ansText) : '<em style="color:var(--text-muted);">(Tidak dijawab)</em>'}</div>
        </div>
        <div style="padding:10px 12px;border-radius:6px;background:var(--ok-bg);border:1px solid var(--ok-border);margin-bottom:10px;font-size:13px;">
          <strong>Kunci Acuan:</strong> ${esc(kEntry.kunciUraian || "-")}
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <label style="font-size:13px;font-weight:600;">Skor (0–${maxBobot}):</label>
          <input type="number" step="0.5" min="0" max="${maxBobot}" class="form-input" style="width:96px;min-height:36px;" data-essay-input="${qIdx}" value="${esc(curVal)}" />
          <button type="button" class="btn btn-ghost btn-sm" data-quick-sc="${qIdx}" data-val="0">0</button>
          <button type="button" class="btn btn-ghost btn-sm" data-quick-sc="${qIdx}" data-val="${maxBobot / 2}">50%</button>
          <button type="button" class="btn btn-secondary btn-sm" data-quick-sc="${qIdx}" data-val="${maxBobot}">Penuh (${maxBobot})</button>
        </div>
      </div>
    `;
  }).join("");

  document.querySelectorAll("[data-quick-sc]").forEach((b) => {
    b.onclick = () => {
      const idx = b.getAttribute("data-quick-sc");
      const inp = document.querySelector(`[data-essay-input="${idx}"]`);
      if (inp) inp.value = b.getAttribute("data-val");
    };
  });

  openModal("modalGradeEssay");
}

function excelColLetter(n) {
  let s = "";
  let num = n;
  while (num > 0) {
    const rem = (num - 1) % 26;
    s = String.fromCharCode(65 + rem) + s;
    num = Math.floor((num - 1) / 26);
  }
  return s;
}

async function exportHasilExcel() {
  if (!state.hasilRows.length || !state.hasilContext) return;
  const { sesi, essayIndices } = state.hasilContext;
  const hasEssay = essayIndices.length > 0;
  const safeName = (sesi?.judul || "Hasil_Ujian").replace(/[^a-zA-Z0-9_-]/g, "_");
  const fileName = `HASIL_UJIAN_${sesi?.token || ""}_${safeName}.xlsx`;

  // Susun header sesuai contoh hasil.xlsx & ULANGAN MATEMATIKA.xls
  const headers = ["No", "Kode Soal", "Nama", "No Absen", "Kelas", "Hasil", "Benar", "Salah", hasEssay ? "Nilai PG" : "Total Nilai"];
  const essayScoreCols = [];
  if (hasEssay) {
    essayIndices.forEach((_, idx) => {
      headers.push(`Uraian ${idx + 1}`);
      headers.push(`Skor ${idx + 1}`);
      essayScoreCols.push(headers.length); // 1-based column index of Skor
    });
    headers.push("Skor Maks Uraian", "Total Nilai Uraian", "Total Nilai Keseluruhan");
  }

  const totalCols = headers.length;
  const lastColLtr = excelColLetter(totalCols);
  const colSkorMaksIdx = hasEssay ? totalCols - 2 : 0;
  const colNilaiUraianIdx = hasEssay ? totalCols - 1 : 0;
  const colTotalNilaiIdx = hasEssay ? totalCols : 9;

  // Gunakan ExcelJS untuk menghasilkan file .xlsx rapi dengan merge, border, warna & rumus live
  if (typeof window.ExcelJS !== "undefined") {
    const wb = new window.ExcelJS.Workbook();
    wb.creator = "CBT SPENSA-EXAM - SMP Negeri 1 Singaraja";
    wb.created = new Date();

    const ws = wb.addWorksheet("Hasil Ujian", { views: [{ state: "frozen", ySplit: 4 }] });

    // Baris 1 & 2: Judul & Token (persis struktur contoh hasil.xlsx)
    ws.mergeCells(`A1:${lastColLtr}1`);
    const titleCell = ws.getCell("A1");
    titleCell.value = `HASIL UJIAN - ${(sesi?.judul || "").toUpperCase()}`;
    titleCell.font = { name: "Calibri", size: 16, bold: true, color: { argb: "FF003B6F" } };
    titleCell.alignment = { horizontal: "center", vertical: "middle" };
    ws.getRow(1).height = 28;

    ws.mergeCells(`A2:${lastColLtr}2`);
    const tokenCell = ws.getCell("A2");
    tokenCell.value = `(TOKEN: ${sesi?.token || "-"})  |  ${sesi?.mapel || "-"}  |  Tanggal: ${sesi?.tanggal || "-"}`;
    tokenCell.font = { name: "Calibri", size: 12, bold: true, color: { argb: "FF1E3A5F" } };
    tokenCell.alignment = { horizontal: "center", vertical: "middle" };
    ws.getRow(2).height = 22;

    ws.getRow(3).height = 10;

    // Baris 4: Header Tabel
    const headerRow = ws.getRow(4);
    headerRow.height = 30;
    headers.forEach((h, idx) => {
      const cell = headerRow.getCell(idx + 1);
      cell.value = h;
      cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
      cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF005596" } };
      cell.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      cell.border = {
        top: { style: "thin", color: { argb: "FF003B6F" } },
        bottom: { style: "medium", color: { argb: "FFC9971A" } },
        left: { style: "thin", color: { argb: "FFBFD0E2" } },
        right: { style: "thin", color: { argb: "FFBFD0E2" } }
      };
    });

    const thinBorder = {
      top: { style: "thin", color: { argb: "FFD7E3EF" } },
      bottom: { style: "thin", color: { argb: "FFD7E3EF" } },
      left: { style: "thin", color: { argb: "FFD7E3EF" } },
      right: { style: "thin", color: { argb: "FFD7E3EF" } }
    };

    // Baris 5+: Data Siswa
    state.hasilRows.forEach((r, idx) => {
      const rowNum = 5 + idx;
      const row = ws.getRow(rowNum);
      const isZebra = idx % 2 === 1;
      const baseFill = isZebra ? { type: "pattern", pattern: "solid", fgColor: { argb: "FFF7FAFD" } } : null;

      const vals = [idx + 1, r.kodeSoal, r.nama, Number(r.absen) || r.absen, String(r.kelas), r.hasilString || "-", r.benar, r.salah, r.nilaiPg];
      if (hasEssay) {
        r.essayItems.forEach((ei) => {
          vals.push(ei.jawaban, ei.skor);
        });
        const sumParts = essayScoreCols.map((c) => `${excelColLetter(c)}${rowNum}`).join("+");
        const maksLtr = excelColLetter(colSkorMaksIdx);
        const uraLtr = excelColLetter(colNilaiUraianIdx);
        vals.push(r.maxUra);
        vals.push({
          formula: `IF(${maksLtr}${rowNum}>0,ROUND((${sumParts})/${maksLtr}${rowNum}*100,1),0)`,
          result: r.nilaiUraian
        });
        // Total nilai keseluruhan: menggabungkan skor benar PG + skor uraian
        if (r.maxObj > 0) {
          vals.push({
            formula: `ROUND((I${rowNum}/100*${r.maxObj}+(${sumParts}))/(${r.maxObj}+${maksLtr}${rowNum})*100,1)`,
            result: r.nilai
          });
        } else {
          vals.push({ formula: `${uraLtr}${rowNum}`, result: r.nilaiUraian });
        }
      }

      vals.forEach((v, cIdx) => {
        const colNo = cIdx + 1;
        const cell = row.getCell(colNo);
        cell.value = v;
        cell.font = { name: "Calibri", size: 11, color: { argb: "FF102033" } };
        cell.border = thinBorder;
        if (baseFill) cell.fill = baseFill;

        if (colNo === 5) {
          cell.numFmt = "@";
          cell.alignment = { horizontal: "center", vertical: "middle" };
        } else if ([1, 2, 4, 7, 8, 9].includes(colNo) || essayScoreCols.includes(colNo) || colNo === colSkorMaksIdx || colNo === colNilaiUraianIdx || colNo === colTotalNilaiIdx) {
          cell.alignment = { horizontal: "center", vertical: "middle" };
        } else {
          cell.alignment = { horizontal: "left", vertical: "middle", wrapText: true };
        }

        if (hasEssay && essayScoreCols.includes(colNo)) {
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFF1F5F9" } };
        }
        if (colNo === colTotalNilaiIdx) {
          cell.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FF005596" } };
          cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEAF3FB" } };
        }
      });
    });

    // Atur lebar kolom agar rapi
    const widths = [6, 14, 28, 10, 10, 42, 9, 9, 12];
    if (hasEssay) {
      essayIndices.forEach(() => { widths.push(30, 10); });
      widths.push(14, 15, 18);
    }
    widths.forEach((w, idx) => { ws.getColumn(idx + 1).width = w; });

    // Sheet 2: Rekap Rata-Rata per Kelas
    const ws2 = wb.addWorksheet("Rekap Kelas");
    ws2.mergeCells("A1:E1");
    ws2.getCell("A1").value = `REKAP RATA-RATA PER KELAS - ${sesi?.judul || ""}`;
    ws2.getCell("A1").font = { name: "Calibri", size: 14, bold: true, color: { argb: "FF003B6F" } };
    ws2.getCell("A1").alignment = { horizontal: "center", vertical: "middle" };
    ws2.getRow(1).height = 24;

    const h2 = ["Kelas", "Jumlah Peserta", "Rata-Rata", "Tertinggi", "Terendah"];
    const r2 = ws2.getRow(3);
    r2.height = 24;
    h2.forEach((h, i) => {
      const c = r2.getCell(i + 1);
      c.value = h;
      c.font = { name: "Calibri", size: 11, bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF005596" } };
      c.alignment = { horizontal: "center", vertical: "middle" };
    });

    const byKelas = {};
    state.hasilRows.forEach((r) => { if (!byKelas[r.kelas]) byKelas[r.kelas] = []; byKelas[r.kelas].push(r.nilai); });
    Object.entries(byKelas).sort((a, b) => a[0].localeCompare(b[0], "id")).forEach(([kls, vals], idx) => {
      const rr = ws2.getRow(4 + idx);
      const avg = Math.round((vals.reduce((s, n) => s + n, 0) / vals.length) * 10) / 10;
      [String(kls), vals.length, avg, Math.max(...vals), Math.min(...vals)].forEach((v, i) => {
        const c = rr.getCell(i + 1);
        c.value = v;
        c.alignment = { horizontal: "center", vertical: "middle" };
        c.border = thinBorder;
      });
    });
    [14, 16, 14, 14, 14].forEach((w, i) => { ws2.getColumn(i + 1).width = w; });

    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    logUserActivity("Unduh Nilai Excel", fileName);
    showToast("success", `File ${fileName} berhasil diunduh.`);
    return;
  }

  // Fallback SheetJS jika ExcelJS gagal dimuat dari CDN
  if (typeof window.XLSX === "undefined") {
    showToast("error", "Pustaka Excel gagal dimuat. Periksa koneksi internet Anda.");
    return;
  }
  const aoa = [
    [`HASIL UJIAN - ${sesi?.judul || ""}`],
    [`(TOKEN: ${sesi?.token || "-"})`],
    [],
    headers,
    ...state.hasilRows.map((r, i) => {
      const row = [i + 1, r.kodeSoal, r.nama, r.absen, r.kelas, r.hasilString, r.benar, r.salah, r.nilaiPg];
      if (hasEssay) {
        r.essayItems.forEach((ei) => row.push(ei.jawaban, ei.skor));
        row.push(r.maxUra, r.nilaiUraian, r.nilai);
      }
      return row;
    })
  ];
  const ws = window.XLSX.utils.aoa_to_sheet(aoa);
  const wb = window.XLSX.utils.book_new();
  window.XLSX.utils.book_append_sheet(wb, ws, "Hasil Ujian");
  window.XLSX.writeFile(wb, fileName);
}

function renderUsersSection() {
  if (!isAdmin) return;

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayTs = todayStart.getTime();

  const onlineUsersCount = state.users.filter((u) => isUserCurrentlyOnline(u)).length;
  const todayLoginsCount = state.users.filter((u) => Number(u.terakhirLogin || 0) >= todayTs).length;

  const elTotU = document.getElementById("monStatTotalUsers");
  const elOnlU = document.getElementById("monStatOnlineUsers");
  const elTodU = document.getElementById("monStatTodayLogins");
  const elTotP = document.getElementById("monStatTotalPaket");
  const elTotS = document.getElementById("monStatTotalSesi");
  if (elTotU) elTotU.textContent = String(state.users.length);
  if (elOnlU) elOnlU.textContent = String(onlineUsersCount);
  if (elTodU) elTodU.textContent = String(todayLoginsCount);
  if (elTotP) elTotP.textContent = String(state.paket.length);
  if (elTotS) elTotS.textContent = String(state.sesi.length);

  const q = (document.getElementById("userSearch")?.value || "").trim().toLowerCase();
  const fSt = document.getElementById("userFilterStatus")?.value || "";
  const fRole = document.getElementById("userFilterRole")?.value || "";

  const list = state.users.filter((u) => {
    const online = isUserCurrentlyOnline(u);
    if (fSt === "online" && !online) return false;
    if (fSt === "approved" && u.status === "rejected") return false;
    if (fSt === "rejected" && u.status !== "rejected") return false;
    if (fRole && u.role !== fRole) return false;
    if (q) {
      const hay = `${u.nama || ""} ${u.email || ""} ${u.mapel || ""} ${u.nip || ""} ${u.aktivitasTerakhir || ""} ${u.perangkatTerakhir || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const box = document.getElementById("usersTableContainer");
  if (!list.length) {
    box.innerHTML = `<div class="state-panel"><h3>Tidak ada akun yang cocok dengan filter</h3></div>`;
  } else {
    box.innerHTML = `
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>Pengguna &amp; Mapel</th>
              <th>Status Live &amp; Perangkat</th>
              <th>Jam Login Terakhir</th>
              <th>Aktivitas Terakhir</th>
              <th>Kontribusi Data</th>
              <th>Monitoring &amp; Kontrol Admin</th>
            </tr>
          </thead>
          <tbody>
            ${list.map((u) => {
              const isSelf = u.uid === currentUser.uid;
              const online = isUserCurrentlyOnline(u);
              const isBlocked = u.status === "rejected";
              const paketCnt = state.paket.filter((p) => p.pembuatUid === u.uid).length;
              const sesiCnt = state.sesi.filter((s) => s.pembuatUid === u.uid).length;
              const activeCnt = state.sesi.filter((s) => s.pembuatUid === u.uid && s.status === "aktif").length;

              return `
                <tr>
                  <td>
                    <div>
                      <strong>${esc(u.nama || "-")}</strong>
                      <span class="badge ${u.role === "admin" ? "badge-brand" : "badge-neutral"}" style="margin-left:6px;">${u.role === "admin" ? "Admin" : "Guru"}</span>
                      ${isBlocked ? '<span class="badge badge-danger" style="margin-left:4px;">Nonaktif</span>' : ""}
                    </div>
                    <div style="font-size:12px;color:var(--text-muted);">${esc(u.email)}</div>
                    <div style="font-size:12px;color:var(--text-secondary);">Mapel: <strong>${esc(u.mapel || "-")}</strong> · NIP: ${esc(u.nip || "-")}</div>
                  </td>
                  <td>
                    <span class="online-pill ${online ? "is-online" : "is-offline"}">
                      <span class="online-dot ${online ? "is-online" : ""}"></span>
                      <span>${online ? "Sedang Online" : "Offline"}</span>
                    </span>
                    <div style="font-size:12px;color:var(--text-secondary);margin-top:4px;">
                      ${online && u.halamanAktif ? `Halaman: <strong>${esc(u.halamanAktif)}</strong>` : `Aktif: ${esc(formatRelativeTime(u.terakhirAktif || u.terakhirLogin))}`}
                    </div>
                    <div style="font-size:11.5px;color:var(--text-muted);">${esc(u.perangkatTerakhir || "-")}</div>
                  </td>
                  <td>
                    <div class="time-exact">${esc(formatClockTime(u.terakhirLogin || u.dibuatPada))}</div>
                    <div class="time-rel">${esc(formatRelativeTime(u.terakhirLogin || u.dibuatPada))} · Total ${Number(u.jumlahLogin) || 1}x login</div>
                    <div style="font-size:11px;color:var(--text-muted);margin-top:2px;">Daftar: ${esc(formatClockTime(u.dibuatPada))}</div>
                  </td>
                  <td>
                    <div style="font-size:13px;font-weight:600;color:var(--text-primary);">${esc(u.aktivitasTerakhir || "Login ke sistem")}</div>
                    <div class="time-rel">${esc(formatClockTime(u.waktuAktivitasTerakhir || u.terakhirAktif || u.terakhirLogin))}</div>
                  </td>
                  <td>
                    <div style="display:flex;flex-direction:column;gap:4px;align-items:flex-start;">
                      <span class="badge badge-brand">${paketCnt} Paket Soal</span>
                      <span class="badge ${activeCnt > 0 ? "badge-success" : "badge-neutral"}">${sesiCnt} Jadwal (${activeCnt} Hidup)</span>
                    </div>
                  </td>
                  <td>
                    <div class="cell-actions">
                      <button type="button" class="btn btn-primary btn-sm" data-view-user="${esc(u.uid)}">Detail</button>
                      ${isSelf ? '<span style="font-size:12px;color:var(--text-muted);padding-left:4px;">(Akun Anda)</span>' : `
                        <button type="button" class="btn btn-secondary btn-sm" data-urole="${esc(u.uid)}" data-nrole="${u.role === "admin" ? "guru" : "admin"}">${u.role === "admin" ? "Jadikan Guru" : "Jadikan Admin"}</button>
                        ${isBlocked
                          ? `<button type="button" class="btn btn-success btn-sm" data-ua="${esc(u.uid)}">Aktifkan</button>`
                          : `<button type="button" class="btn btn-ghost btn-sm" data-ur="${esc(u.uid)}">Nonaktifkan</button>`}
                        <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger-text);" data-ud="${esc(u.uid)}">Hapus</button>
                      `}
                    </div>
                  </td>
                </tr>
              `;
            }).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  box.querySelectorAll("[data-view-user]").forEach((b) => {
    b.onclick = () => openUserDetailModal(b.getAttribute("data-view-user"));
  });
  box.querySelectorAll("[data-ua]").forEach((b) => b.onclick = async () => {
    try {
      await update(ref(db, `users/${b.getAttribute("data-ua")}`), { status: "approved" });
      showToast("success", "Akses akun diaktifkan kembali.");
    } catch (err) { showToast("error", formatDbError(err)); }
  });
  box.querySelectorAll("[data-ur]").forEach((b) => b.onclick = async () => {
    if (!(await confirmDialog({ title: "Nonaktifkan Akun", message: "Nonaktifkan sementara akses login akun ini?", confirmText: "Ya, Nonaktifkan" }))) return;
    try {
      await update(ref(db, `users/${b.getAttribute("data-ur")}`), { status: "rejected", sedangOnline: false });
      showToast("warning", "Akun dinonaktifkan.");
    } catch (err) { showToast("error", formatDbError(err)); }
  });
  box.querySelectorAll("[data-urole]").forEach((b) => b.onclick = async () => {
    const nr = b.getAttribute("data-nrole");
    if (!(await confirmDialog({ title: "Ubah Peran Akun", message: `Ubah peran akun ini menjadi ${nr.toUpperCase()}?`, confirmText: "Ya, Ubah", danger: false }))) return;
    try {
      await update(ref(db, `users/${b.getAttribute("data-urole")}`), { role: nr, status: "approved" });
      showToast("success", `Peran akun diubah menjadi ${nr}.`);
    } catch (err) { showToast("error", formatDbError(err)); }
  });
  box.querySelectorAll("[data-ud]").forEach((b) => b.onclick = async () => {
    if (!(await confirmDialog({ title: "Hapus Akun", message: "Hapus profil akun ini dari database?", confirmText: "Ya, Hapus" }))) return;
    b.disabled = true;
    try {
      await remove(ref(db, `users/${b.getAttribute("data-ud")}`));
      showToast("success", "Profil akun dihapus.");
    } catch (err) { b.disabled = false; showToast("error", formatDbError(err)); }
  });

  // Render tabel log aktivitas lengkap di bawah daftar akun
  const logContainer = document.getElementById("adminFullLogContainer");
  if (!logContainer) return;
  if (!state.logs.length) {
    logContainer.innerHTML = `<div class="state-panel"><h3>Belum ada log aktivitas</h3><p>Setiap login dan aktivitas guru akan tercatat otomatis beserta jamnya di sini.</p></div>`;
    return;
  }

  logContainer.innerHTML = `
    <div class="table-wrap">
      <table class="data-table">
        <thead>
          <tr>
            <th>Waktu (Jam:Menit:Detik &amp; Tanggal)</th>
            <th>Nama Akun &amp; Peran</th>
            <th>Jenis Aktivitas</th>
            <th>Detail Aksi</th>
            <th>Perangkat / Browser</th>
          </tr>
        </thead>
        <tbody>
          ${state.logs.slice(0, 60).map((lg) => `
            <tr>
              <td>
                <div class="time-exact">${esc(formatClockTime(lg.waktu))}</div>
                <div class="time-rel">${esc(formatRelativeTime(lg.waktu))}</div>
              </td>
              <td>
                <strong>${esc(lg.nama || "-")}</strong>
                <span class="badge ${lg.role === "admin" ? "badge-brand" : "badge-neutral"}" style="margin-left:5px;">${lg.role === "admin" ? "Admin" : "Guru"}</span>
                <div style="font-size:11.5px;color:var(--text-muted);">${esc(lg.email || "")}</div>
              </td>
              <td><span class="badge badge-brand">${esc(lg.aksi || "-")}</span></td>
              <td>${esc(lg.detail || "-")}</td>
              <td style="font-size:12px;color:var(--text-secondary);">${esc(lg.perangkat || "-")}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>
    </div>
  `;
}

function openUserDetailModal(uid) {
  const u = state.users.find((x) => x.uid === uid);
  if (!u) return;

  const online = isUserCurrentlyOnline(u);
  const userPaket = state.paket.filter((p) => p.pembuatUid === uid);
  const userSesi = state.sesi.filter((s) => s.pembuatUid === uid);
  const userLogs = state.logs.filter((l) => l.uid === uid).slice(0, 25);

  document.getElementById("userDetailModalTitle").textContent = `Monitoring Akun: ${u.nama || u.email}`;
  const body = document.getElementById("userDetailModalBody");

  body.innerHTML = `
    <div class="account-summary" style="margin-top:0;margin-bottom:18px;">
      <div class="account-summary-row">
        <span>Status Saat Ini</span>
        <span class="online-pill ${online ? "is-online" : "is-offline"}">
          <span class="online-dot ${online ? "is-online" : ""}"></span>
          <span>${online ? `Sedang Online (${u.halamanAktif || "Dashboard"})` : "Offline"}</span>
        </span>
      </div>
      <div class="account-summary-row"><span>Nama &amp; Email</span><strong>${esc(u.nama || "-")} (${esc(u.email || "-")})</strong></div>
      <div class="account-summary-row"><span>Mata Pelajaran / NIP</span><strong>${esc(u.mapel || "-")} / NIP: ${esc(u.nip || "-")}</strong></div>
      <div class="account-summary-row"><span>Jam Login Terakhir</span><strong class="time-exact">${esc(formatClockTime(u.terakhirLogin || u.dibuatPada))} (${esc(formatRelativeTime(u.terakhirLogin || u.dibuatPada))})</strong></div>
      <div class="account-summary-row"><span>Aktivitas Terakhir</span><strong>${esc(u.aktivitasTerakhir || "-")} — ${esc(formatClockTime(u.waktuAktivitasTerakhir || u.terakhirAktif))}</strong></div>
      <div class="account-summary-row"><span>Waktu Pembuatan Akun</span><strong>${esc(formatClockTime(u.dibuatPada))} · Total ${Number(u.jumlahLogin) || 1}x Login</strong></div>
      <div class="account-summary-row"><span>Perangkat &amp; Browser Terakhir</span><strong>${esc(u.perangkatTerakhir || "-")}</strong></div>
    </div>

    <h3 style="font-size:14.5px;font-weight:800;margin-bottom:8px;">Paket Soal Milik Akun Ini (${userPaket.length})</h3>
    ${!userPaket.length ? `<div class="alert alert-info" style="margin-bottom:16px;">Akun ini belum membuat paket soal.</div>` : `
      <div class="table-wrap" style="margin-bottom:18px;">
        <table class="data-table">
          <thead><tr><th>Judul Paket Soal</th><th>Mapel &amp; Kelas</th><th>Jumlah Soal</th><th>Waktu Dibuat</th></tr></thead>
          <tbody>
            ${userPaket.map((p) => `
              <tr>
                <td><strong>${esc(p.judul)}</strong></td>
                <td>${esc(p.mapel)} · Kls ${esc(p.kelas)}</td>
                <td>${esc(p.jumlahSoal || 0)} soal</td>
                <td class="time-exact">${esc(formatClockTime(p.diperbaruiPada || p.dibuatPada))}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `}

    <h3 style="font-size:14.5px;font-weight:800;margin-bottom:8px;">Jadwal &amp; Token Ujian Milik Akun Ini (${userSesi.length})</h3>
    ${!userSesi.length ? `<div class="alert alert-info" style="margin-bottom:16px;">Akun ini belum membuat jadwal ujian.</div>` : `
      <div class="table-wrap" style="margin-bottom:18px;">
        <table class="data-table">
          <thead><tr><th>Ujian</th><th>Token</th><th>Target Kelas</th><th>Status Token</th><th>Waktu Dibuat</th></tr></thead>
          <tbody>
            ${userSesi.map((s) => `
              <tr>
                <td><strong>${esc(s.judul)}</strong></td>
                <td><span class="token-code">${esc(s.token)}</span></td>
                <td>${esc(s.kelas || "-")}</td>
                <td>${isTokenActive(s.status) ? '<span class="badge badge-success">Hidup</span>' : '<span class="badge badge-neutral">Mati</span>'}</td>
                <td class="time-exact">${esc(formatClockTime(s.dibuatPada))}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `}

    <h3 style="font-size:14.5px;font-weight:800;margin-bottom:8px;">Riwayat Jam Login &amp; Aktivitas Akun Ini (${userLogs.length})</h3>
    ${!userLogs.length ? `<div class="alert alert-info" style="margin-bottom:0;">Belum ada riwayat aktivitas terekam.</div>` : `
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Jam &amp; Tanggal</th><th>Aksi</th><th>Detail</th><th>Perangkat</th></tr></thead>
          <tbody>
            ${userLogs.map((lg) => `
              <tr>
                <td class="time-exact">${esc(formatClockTime(lg.waktu))}</td>
                <td><span class="badge badge-brand">${esc(lg.aksi)}</span></td>
                <td>${esc(lg.detail || "-")}</td>
                <td style="font-size:12px;">${esc(lg.perangkat || "-")}</td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `}
  `;

  openModal("modalUserDetail");
}

function fillProfileForm() {
  document.getElementById("profilNama").value = currentProfile?.nama || "";
  document.getElementById("profilNip").value = currentProfile?.nip === "-" ? "" : (currentProfile?.nip || "");
  document.getElementById("profilMapel").value = currentProfile?.mapel || "";
  document.getElementById("profilEmail").value = currentProfile?.email || currentUser?.email || "";
  document.getElementById("profilRole").value = isAdmin ? "Admin Sekolah (Akses Penuh)" : "Guru / Pengawas";
}


function withDashTimeout(promise, ms, label = "timeout") {
  let timer = null;
  const tp = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`Timeout (${label})`);
      err.code = "app/timeout";
      reject(err);
    }, ms);
  });
  return Promise.race([promise, tp]).finally(() => {
    if (timer) clearTimeout(timer);
  });
}

async function fetchDashboardProfileSafely(user) {
  try {
    const snap = await withDashTimeout(get(ref(db, `users/${user.uid}`)), 5000, "dash-get-user");
    return snap.exists() ? snap.val() : null;
  } catch (sdkErr) {
    const msg = String(sdkErr?.message || sdkErr?.code || "").toLowerCase();
    if (msg.includes("permission_denied") || msg.includes("permission denied")) throw sdkErr;
  }
  const baseUrl = String(FIREBASE_DB_URL || "").replace(/\/+$/, "");
  const idToken = await withDashTimeout(user.getIdToken(), 4500, "dash-token");
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 5000);
  try {
    const resp = await fetch(
      `${baseUrl}/users/${encodeURIComponent(user.uid)}.json?auth=${encodeURIComponent(idToken)}`,
      { method: "GET", cache: "no-store", signal: ctrl.signal }
    );
    clearTimeout(timer);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    return data && typeof data === "object" ? data : null;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("topbarDate").textContent = formatDateId();
  const sbLogo = document.getElementById("sidebarLogoImg");
  if (sbLogo) sbLogo.addEventListener("error", () => { sbLogo.style.display = "none"; });

  // Proteksi Keamanan: Auto-logout setelah 30 menit tanpa aktivitas
  let idleTimer = null;
  const resetIdleTimer = () => {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(async () => {
      if (auth.currentUser) {
        await signOut(auth);
        window.location.href = "index.html";
      }
    }, 30 * 60 * 1000);
  };
  ["click", "keydown", "mousemove", "touchstart"].forEach((ev) => {
    window.addEventListener(ev, resetIdleTimer, { passive: true });
  });
  resetIdleTimer();

  document.getElementById("btnOpenSidebar").onclick = () => { document.getElementById("appSidebar").classList.add("is-open"); document.getElementById("sidebarBackdrop").classList.remove("hidden"); };
  document.getElementById("btnCloseSidebar").onclick = () => { document.getElementById("appSidebar").classList.remove("is-open"); document.getElementById("sidebarBackdrop").classList.add("hidden"); };
  document.getElementById("sidebarBackdrop").onclick = () => { document.getElementById("appSidebar").classList.remove("is-open"); document.getElementById("sidebarBackdrop").classList.add("hidden"); };

  document.querySelectorAll("[data-nav]").forEach((el) => el.addEventListener("click", () => navigateTo(el.getAttribute("data-nav"))));
  document.getElementById("quickAddSesi").onclick = () => { navigateTo("sesi"); openSesiModal(); };

  document.getElementById("soalSearch").oninput = renderPaketSection;
  document.getElementById("soalFilterMapel").onchange = renderPaketSection;
  document.getElementById("soalFilterKelas").onchange = renderPaketSection;
  document.getElementById("toggleShowKeyPaket").onchange = renderPreviewPaketBody;

  document.getElementById("btnOpenSesiModal").onclick = () => openSesiModal();
  document.getElementById("sesiPaketId").onchange = (e) => {
    const p = state.paket.find((x) => x.id === e.target.value);
    const acakSel = document.getElementById("sesiAcakSoal");
    if (p && acakSel) acakSel.value = p.acakSoal ? "ya" : "tidak";
  };
  document.getElementById("sesiHasJadwal").onchange = syncModalJadwalUi;
  document.getElementById("sesiJam").oninput = syncModalJadwalUi;
  document.getElementById("sesiDurasi").oninput = syncModalJadwalUi;
  document.getElementById("btnGenToken").onclick = () => { document.getElementById("sesiToken").value = generateSecureToken(); };
  const btnGenProctor = document.getElementById("btnGenProctorCode");
  if (btnGenProctor) {
    btnGenProctor.onclick = () => { document.getElementById("sesiKodePengawas").value = generateSecureToken(); };
  }
  const cbPelanggaran = document.getElementById("sesiAktifkanPelanggaran");
  if (cbPelanggaran) cbPelanggaran.onchange = syncModalPelanggaranUi;
  const inpMaxPel = document.getElementById("sesiMaxPelanggaran");
  if (inpMaxPel) inpMaxPel.oninput = syncModalPelanggaranUi;
  const cbAppResmi = document.getElementById("sesiWajibAppResmi");
  if (cbAppResmi) cbAppResmi.onchange = syncModalAppResmiUi;
  const cbAlarmPel = document.getElementById("sesiAlarmPelanggaran");
  if (cbAlarmPel) cbAlarmPel.onchange = syncModalAlarmUi;
  const selModeHasil = document.getElementById("sesiModeHasil");
  if (selModeHasil) selModeHasil.onchange = syncModalModeHasilUi;
  document.getElementById("formSesi").onsubmit = handleSesiSubmit;
  document.getElementById("sesiSearch").oninput = renderSesiSection;
  document.getElementById("sesiFilterStatus").onchange = renderSesiSection;

  document.getElementById("monitorSesiSelect").onchange = (e) => attachMonitorSession(e.target.value);
  const showProctorCodeBtn = document.getElementById("btnShowProctorCodeMonitor");
  if (showProctorCodeBtn) {
    showProctorCodeBtn.onclick = async () => {
      const code = state.activeMonitorProctorCode;
      if (!code) return;
      showProctorCodeBtn.textContent = `Token Keluar Guru: ${code}`;
      try { await navigator.clipboard?.writeText(code); } catch {}
      showToast("info", `Token Keluar Guru sesi ini: ${code} (disalin ke clipboard).`);
    };
  }

  document.getElementById("btnCopyTokenMonitor").onclick = async () => { const tok = document.getElementById("monitorSesiToken").textContent; await navigator.clipboard?.writeText(tok); showToast("success", `Token ${tok} disalin.`); };
  document.getElementById("btnToggleMonitorToken").onclick = () => {
    if (!state.monitorSesiId) return;
    handleToggleToken(state.monitorSesiId, document.getElementById("btnToggleMonitorToken"));
  };

  document.getElementById("hasilSesiSelect").onchange = (e) => loadAndGradeHasil(e.target.value);
  document.getElementById("btnExportExcelHasil").onclick = exportHasilExcel;

  document.getElementById("btnSaveEssayScores").onclick = async () => {
    const ctx = state.essayModalContext;
    if (!ctx) return;
    const payload = {};
    document.querySelectorAll("[data-essay-input]").forEach((inp) => {
      const idx = inp.getAttribute("data-essay-input");
      if (inp.value !== "") payload[String(idx)] = Number(inp.value) || 0;
    });
    try {
      await set(ref(db, `nilai_uraian/${ctx.sesiId}/${ctx.pesertaId}`), payload);
      closeModal("modalGradeEssay");
      await loadAndGradeHasil(ctx.sesiId);
      showToast("success", "Nilai uraian tersimpan dan nilai akhir diperbarui.");
    } catch (err) {
      showToast("error", `Gagal menyimpan nilai uraian: ${formatDbError(err)}`);
    }
  };

  document.getElementById("userSearch").oninput = renderUsersSection;
  document.getElementById("userFilterStatus").onchange = renderUsersSection;
  const roleFilterEl = document.getElementById("userFilterRole");
  if (roleFilterEl) roleFilterEl.onchange = renderUsersSection;
  const clearLogsBtn = document.getElementById("btnClearActivityLogs");
  if (clearLogsBtn) {
    clearLogsBtn.onclick = async () => {
      if (!isAdmin) return;
      if (!(await confirmDialog({ title: "Bersihkan Riwayat Log", message: "Hapus seluruh riwayat log aktivitas?", confirmText: "Ya, Bersihkan" }))) return;
      try {
        try { await remove(ref(db, "log_aktivitas")); } catch {}
        rootLogsCache = [];
        await Promise.allSettled(
          state.users.map((u) => update(ref(db, `users/${u.uid}`), { riwayatLog: [] }))
        );
        state.users.forEach((u) => { u.riwayatLog = []; });
        state.logs = [];
        renderOverview();
        renderUsersSection();
        showToast("success", "Riwayat log aktivitas dibersihkan.");
      } catch (err) { showToast("error", formatDbError(err)); }
    };
  }

  document.getElementById("formProfil").onsubmit = async (e) => {
    e.preventDefault();
    const nama = document.getElementById("profilNama").value.trim();
    if (!nama) return;
    try {
      await update(ref(db, `users/${currentUser.uid}`), {
        nama,
        nip: document.getElementById("profilNip").value.trim() || "-",
        mapel: document.getElementById("profilMapel").value.trim() || "-",
        role: currentProfile.role,
        status: currentProfile.status
      });
      currentProfile.nama = nama;
      document.getElementById("sidebarUserName").textContent = nama;
      showToast("success", "Profil diperbarui.");
    } catch (err) { showToast("error", formatDbError(err)); }
  };


  document.querySelectorAll("[data-close-modal]").forEach((b) => b.onclick = () => closeModal(b.getAttribute("data-close-modal")));
  document.querySelectorAll(".modal-overlay").forEach((ov) => ov.onclick = (e) => { if (e.target === ov) ov.classList.add("hidden"); });

  document.getElementById("btnLogout").onclick = async () => {
    if (!(await confirmDialog({ title: "Keluar Akun", message: "Anda yakin ingin keluar?", confirmText: "Ya, Keluar", danger: false }))) return;
    detachAllLiveListeners();
    if (currentUser) {
      try {
        const now = Date.now();
        await update(ref(db, `users/${currentUser.uid}`), {
          sedangOnline: false,
          terakhirAktif: now,
          aktivitasTerakhir: "Keluar (Logout) dari Dashboard",
          waktuAktivitasTerakhir: now
        });
      } catch {}
    }
    state = { paket: [], sesi: [], users: [], logs: [], usersUnsub: null, logsUnsub: null, paketUnsub: null, sesiUnsub: null, overviewLockedUnsubs: {}, overviewLockedBySesi: {}, activeMonitorProctorCode: "", monitorSesiId: "", monitorUnsub: null, monitorParticipantsMap: {}, activePesertaDetail: null, pesertaLogFilter: "all", hasilRows: [], hasilContext: null, previewPaketCache: null, essayModalContext: null };
    await signOut(auth);
    window.location.href = "index.html";
  };

  onAuthStateChanged(auth, async (user) => {
    if (!user) { window.location.href = "index.html"; return; }
    detachAllLiveListeners();
    state = { paket: [], sesi: [], users: [], logs: [], usersUnsub: null, logsUnsub: null, paketUnsub: null, sesiUnsub: null, overviewLockedUnsubs: {}, overviewLockedBySesi: {}, activeMonitorProctorCode: "", monitorSesiId: "", monitorUnsub: null, monitorParticipantsMap: {}, activePesertaDetail: null, pesertaLogFilter: "all", hasilRows: [], hasilContext: null, previewPaketCache: null, essayModalContext: null };

    try {
      const profile = await fetchDashboardProfileSafely(user);
      if (!profile || profile.status === "rejected") {
        await signOut(auth).catch(() => {});
        window.location.href = "index.html";
        return;
      }
      currentUser = user;
      currentProfile = profile;
      isAdmin = String(currentProfile.role || "").toLowerCase() === "admin" || user.email === "admin@spensa-exam.sch.id";

      // Aktifkan indikator online real-time, heartbeat 60 detik, & otomatis offline saat tab ditutup
      const now = Date.now();
      try {
        onDisconnect(ref(db, `users/${user.uid}/sedangOnline`)).set(false);
        await withDashTimeout(update(ref(db, `users/${user.uid}`), {
          status: currentProfile.status || "approved",
          sedangOnline: true,
          terakhirAktif: now,
          terakhirLogin: currentProfile.terakhirLogin || now,
          perangkatTerakhir: detectClientDevice(),
          halamanAktif: "Dashboard"
        }), 2500, "dash-presence");
      } catch {}

      if (window._spensaHeartbeat) clearInterval(window._spensaHeartbeat);
      window._spensaHeartbeat = setInterval(() => {
        if (auth.currentUser && !document.hidden) {
          update(ref(db, `users/${auth.currentUser.uid}`), {
            sedangOnline: true,
            terakhirAktif: Date.now()
          }).catch(() => {});
        }
      }, 60000);

      document.getElementById("sidebarUserName").textContent = currentProfile.nama || user.email;
      document.getElementById("sidebarUserRole").textContent = isAdmin ? "Admin" : "Guru";
      document.getElementById("welcomeTitle").textContent = `Halo, ${currentProfile.nama || "Admin"}`;
      const subEl = document.getElementById("welcomeSubtitle");
      if (subEl) {
        subEl.textContent = "SMP Negeri 1 Singaraja";
      }

      document.getElementById("navAdminUsers").classList.toggle("hidden", !isAdmin);
      document.getElementById("quickAdminMonitorBtn")?.classList.toggle("hidden", !isAdmin);
      document.getElementById("statUsersCell").classList.toggle("hidden", !isAdmin);
      document.getElementById("statOnlineUsersCell")?.classList.toggle("hidden", !isAdmin);
      document.getElementById("adminOverviewMonitoringBlock")?.classList.toggle("hidden", !isAdmin);

      document.getElementById("bankSoalDesc").textContent = isAdmin
        ? "Daftar semua paket soal."
        : "Daftar paket soal Anda.";

      document.getElementById("bootLoader").classList.add("hidden");
      document.getElementById("appBody").classList.remove("hidden");
      attachMonitorSession("");
      await loadAllData();
      if (isAdmin) attachAdminLiveListeners();
      else attachScopedDataListeners();
    } catch {
      window.location.href = "index.html?from=dashboard_error";
    }
  });
});
