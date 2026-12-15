/* ==========================================================================
   CBT SPENSA-EXAM — SPENSA SKY UI CONTROLLER (Intro Splash + Portal ID/EN)
   100% external script (CSP-safe, zero inline handlers, zero dark mode)
   ========================================================================== */
(function () {
  "use strict";

  const INTRO_KEY = "spensa_intro_seen_v2";
  const LANG_KEY = "spensa_lang";

  const params = new URLSearchParams(window.location.search || "");
  const forceIntro = params.get("intro") === "1";
  const holdIntro = params.get("hold_intro") === "1";

  let alreadySeen = false;
  try {
    alreadySeen = sessionStorage.getItem(INTRO_KEY) === "1";
  } catch (_) {
    alreadySeen = false;
  }

  if (alreadySeen && !forceIntro && !holdIntro) {
    document.documentElement.classList.add("spensa-intro-skip");
  }

  const DICT = {
    id: {
      /* Login left showcase & placeholders */
      loginBrandDesc: "Portal ujian berbasis komputer untuk guru dan admin. Kelola bank soal, atur jadwal serta token ujian, pantau peserta secara langsung, dan unduh rekap nilai.",
      loginOnlineNote: "Aplikasi ini bersifat online. Memerlukan koneksi internet yang stabil.",
      phLoginId: "Masukkan Username / Email Anda",
      phLoginPass: "Masukkan Password",
      phRegNama: "Masukkan Nama Lengkap",
      phRegMapel: "Matematika, IPA, Informatika...",
      phRegPass: "Minimal 6 karakter",
      phRegConfirm: "Ulangi password",
      optOptional: "(opsional)",

      /* Dashboard sidebar */
      navSecMain: "Utama",
      navSecExam: "Pelaksanaan Ujian",
      navSecAccount: "Akun",
      navDashboard: "Dashboard",
      navBankSoal: "Bank Soal",
      navBuatSoal: "Buat Soal",
      navJadwal: "Jadwal Ujian",
      navPantau: "Pantau Ujian",
      navNilai: "Nilai",
      navMonitoring: "Monitoring Akun",
      navProfil: "Profil Saya",
      btnLogout: "Keluar",

      /* Dashboard overview */
      btnMonitorCenter: "Pusat Monitoring Akun",
      btnNewPdf: "+ Buat Soal dari PDF",
      btnNewSchedule: "+ Buat Jadwal Ujian",
      kpiTotalAccounts: "Total Akun Terdaftar",
      kpiOnlineAccounts: "Akun Sedang Online",
      kpiActiveTokens: "Token Hidup",
      kpiQuestionSets: "Paket Soal",
      secMonTitle: "Monitoring Akun",
      secMonSub: "Status online dan jam login akun guru.",
      btnOpenFullMon: "Buka Monitoring Lengkap",
      secActTitle: "Aktivitas Terbaru",
      secActSub: "Riwayat login dan aktivitas guru.",
      btnAllLogs: "Lihat Semua Log",
      secLockedTitle: "Siswa Terkunci (Perlu Buka Kunci)",
      secLockedSub: "Klik \"Buka Kunci\" agar siswa dapat langsung melanjutkan ujian.",
      secRunningTitle: "Ujian Sedang Berjalan",
      secRunningSub: "Daftar ujian yang tokennya sedang hidup.",

      /* Bank Soal */
      hdrBankSoal: "Bank Soal",
      descBankSoal: "Daftar paket soal siap pakai.",
      phSearchSoal: "Cari judul paket, mapel, atau pembuat...",
      optAllSubjects: "Semua Mapel",
      optAllGrades: "Semua Kelas",
      optGrade7: "Kelas 7",
      optGrade8: "Kelas 8",
      optGrade9: "Kelas 9",

      /* Jadwal Ujian */
      hdrJadwal: "Jadwal Ujian",
      descJadwal: "Atur jadwal, kelas, dan token masuk siswa.",
      btnCreateSchedule: "+ Buat Jadwal",
      phSearchSesi: "Cari ujian, token, kelas, atau pembuat...",
      optAllTokenStatus: "Semua Status Token",
      optTokenActive: "Token Hidup (Aktif)",
      optTokenInactive: "Token Mati (Nonaktif)",

      /* Pantau Ujian */
      hdrPantau: "Pantau Ujian",
      descPantau: "Pantau progres dan integritas layar siswa secara langsung.",
      optSelectSession: "Pilih sesi ujian...",
      btnCopyToken: "Salin Token",
      btnProctorToken: "Token Keluar Guru",
      secActiveParticipants: "Peserta Ujian Aktif",
      btnUnlockAll: "Buka Semua Kunci",

      /* Nilai */
      hdrNilai: "Nilai",
      descNilai: "Pilihan ganda dinilai otomatis. Jawaban uraian dikoreksi guru.",
      btnExportExcel: "Unduh Excel",
      secClassRecap: "Rekap Rata-Rata per Kelas",
      secStudentGrades: "Daftar Nilai Siswa",
      subStudentGrades: "Pilih ujian untuk melihat nilai.",

      /* Monitoring Akun */
      hdrMonAkun: "Monitoring Akun",
      descMonAkun: "Data akun guru, jam login, dan riwayat aktivitas.",
      kpiTotalAkun: "Total Akun",
      kpiOnlineNow: "Sedang Online",
      kpiTodayLogins: "Login Hari Ini",
      kpiTotalPaket: "Total Paket Soal",
      kpiTotalSesi: "Total Jadwal Ujian",
      secAccountsList: "Daftar Akun Guru & Admin",
      subAccountsList: "Klik Detail untuk melihat soal, jadwal, dan jam login akun.",
      phSearchUsers: "Cari nama, email, mapel, aktivitas, atau perangkat...",
      optAllStatus: "Semua Status",
      optStatusOnline: "Sedang Online",
      optStatusActive: "Akun Aktif",
      optStatusDisabled: "Dinonaktifkan",
      optAllRoles: "Semua Peran",
      optRoleTeacher: "Guru",
      optRoleAdmin: "Admin",
      secActivityHistory: "Riwayat Aktivitas",
      subActivityHistory: "Catatan jam login dan aktivitas pengguna.",
      btnClearLogs: "Bersihkan Riwayat Log",

      /* Profil */
      hdrProfil: "Profil Saya",
      descProfil: "Informasi dan pengaturan data akun Anda.",
      lblFullName: "Nama Lengkap",
      lblNip: "NIP / Kode Guru",
      lblMapel: "Mata Pelajaran",
      lblLoginEmail: "Email Login",
      lblRole: "Hak Akses",
      btnSaveProfile: "Simpan Profil",

      /* Modals */
      modalPreviewTitle: "Pratinjau Paket Soal",
      lblShowAnswerKey: "Tampilkan Kunci Jawaban",
      btnClose: "Tutup",
      modalGradeTitle: "Koreksi Jawaban Uraian",
      btnCancel: "Batal",
      btnSaveEssay: "Simpan Nilai Uraian",
      modalCreateSchedule: "Buat Jadwal Ujian",
      btnSaveSchedule: "Simpan Jadwal Ujian",
      modalUserDetailTitle: "Rincian Monitoring Akun",
      modalPesertaDetailTitle: "Rincian Aktivitas Siswa",

      /* Impor PDF */
      btnBackDashboard: "Dashboard",
      hdrImporPdf: "Buat Soal dari PDF",
      btnSavePaket: "Simpan Paket Soal",
      lblExamTitle: "Judul Ujian",
      phExamTitle: "Contoh: PAS Informatika Kelas 9",
      phExamSubject: "Informatika, IPA, Matematika...",
      lblGrade: "Kelas",
      lblQuestionOrder: "Urutan Soal Siswa",
      optOrderSequential: "Urut Sesuai Nomor (Tidak Diacak)",
      optOrderRandom: "Acak Urutan Soal per Siswa",
      dropTitle: "Pilih atau tarik file PDF soal ke sini",
      dropSub: "Mendukung Pilihan Ganda, PG Kompleks, Wacana, Gambar, dan Uraian (khusus file .pdf asli; selain PDF otomatis ditolak).",
      dropBusy: "Memproses file PDF soal...",
      secQuestionList: "Daftar Soal",
      subQuestionList: "Soal yang berhasil diekstrak akan tampil di sini.",
      btnAddManual: "+ Tambah Manual",
      emptyQTitle: "Belum ada soal",
      emptyQDesc: "Unggah file PDF atau tambahkan soal secara manual, lalu periksa kunci jawaban."
    },
    en: {
      /* Login left showcase & placeholders */
      loginBrandDesc: "Computer-based examination portal for teachers and administrators. Manage question banks, schedule exam tokens, monitor active sessions, and export grade reports.",
      loginOnlineNote: "This application operates online. A stable internet connection is required.",
      phLoginId: "Enter Username or Email",
      phLoginPass: "Enter Password",
      phRegNama: "Enter Full Name",
      phRegMapel: "Mathematics, Science, Informatics...",
      phRegPass: "At least 6 characters",
      phRegConfirm: "Repeat password",
      optOptional: "(optional)",

      /* Dashboard sidebar */
      navSecMain: "Main",
      navSecExam: "Exam Delivery",
      navSecAccount: "Account",
      navDashboard: "Dashboard",
      navBankSoal: "Question Bank",
      navBuatSoal: "Create Questions",
      navJadwal: "Exam Schedule",
      navPantau: "Live Monitor",
      navNilai: "Grades",
      navMonitoring: "Account Monitor",
      navProfil: "My Profile",
      btnLogout: "Sign Out",

      /* Dashboard overview */
      btnMonitorCenter: "Account Monitor Center",
      btnNewPdf: "+ Import PDF Questions",
      btnNewSchedule: "+ Create Schedule",
      kpiTotalAccounts: "Registered Accounts",
      kpiOnlineAccounts: "Currently Online",
      kpiActiveTokens: "Active Tokens",
      kpiQuestionSets: "Question Sets",
      secMonTitle: "Account Monitoring",
      secMonSub: "Live online status and recent teacher logins.",
      btnOpenFullMon: "Open Full Monitor",
      secActTitle: "Recent Activity",
      secActSub: "Login history and recent teacher actions.",
      btnAllLogs: "View All Logs",
      secLockedTitle: "Locked Students (Unlock Required)",
      secLockedSub: "Click \"Unlock\" so students can immediately continue their exam.",
      secRunningTitle: "Active Exam Sessions",
      secRunningSub: "Scheduled exams with currently active entry tokens.",

      /* Bank Soal */
      hdrBankSoal: "Question Bank",
      descBankSoal: "Ready-to-use examination question sets.",
      phSearchSoal: "Search set title, subject, or author...",
      optAllSubjects: "All Subjects",
      optAllGrades: "All Grades",
      optGrade7: "Grade 7",
      optGrade8: "Grade 8",
      optGrade9: "Grade 9",

      /* Jadwal Ujian */
      hdrJadwal: "Exam Schedule",
      descJadwal: "Configure exam schedules, target classes, and entry tokens.",
      btnCreateSchedule: "+ Create Schedule",
      phSearchSesi: "Search exam, token, class, or author...",
      optAllTokenStatus: "All Token Statuses",
      optTokenActive: "Active Token (Open)",
      optTokenInactive: "Inactive Token (Closed)",

      /* Pantau Ujian */
      hdrPantau: "Live Exam Monitor",
      descPantau: "Monitor student progress and screen-lock integrity in real time.",
      optSelectSession: "Select an exam session...",
      btnCopyToken: "Copy Token",
      btnProctorToken: "Teacher Exit Token",
      secActiveParticipants: "Active Participants",
      btnUnlockAll: "Unlock All",

      /* Nilai */
      hdrNilai: "Grades & Results",
      descNilai: "Multiple-choice items are auto-graded. Essays are scored by teachers.",
      btnExportExcel: "Export Excel",
      secClassRecap: "Class Average Summary",
      secStudentGrades: "Student Grade List",
      subStudentGrades: "Select an exam session to inspect scores.",

      /* Monitoring Akun */
      hdrMonAkun: "Account Monitoring",
      descMonAkun: "Teacher accounts, login timestamps, and activity logs.",
      kpiTotalAkun: "Total Accounts",
      kpiOnlineNow: "Online Now",
      kpiTodayLogins: "Logins Today",
      kpiTotalPaket: "Total Question Sets",
      kpiTotalSesi: "Total Schedules",
      secAccountsList: "Teacher & Admin Accounts",
      subAccountsList: "Click Detail to view question sets, schedules, and login timestamps.",
      phSearchUsers: "Search name, email, subject, activity, or device...",
      optAllStatus: "All Statuses",
      optStatusOnline: "Online Now",
      optStatusActive: "Active Account",
      optStatusDisabled: "Disabled",
      optAllRoles: "All Roles",
      optRoleTeacher: "Teacher",
      optRoleAdmin: "Admin",
      secActivityHistory: "Activity History",
      subActivityHistory: "Recorded login times and user activity.",
      btnClearLogs: "Clear Activity Log",

      /* Profil */
      hdrProfil: "My Profile",
      descProfil: "Your account profile and credentials.",
      lblFullName: "Full Name",
      lblNip: "Employee ID / Code",
      lblMapel: "Subject",
      lblLoginEmail: "Login Email",
      lblRole: "Access Role",
      btnSaveProfile: "Save Profile",

      /* Modals */
      modalPreviewTitle: "Question Set Preview",
      lblShowAnswerKey: "Show Answer Key",
      btnClose: "Close",
      modalGradeTitle: "Grade Essay Responses",
      btnCancel: "Cancel",
      btnSaveEssay: "Save Essay Scores",
      modalCreateSchedule: "Create Exam Schedule",
      btnSaveSchedule: "Save Schedule",
      modalUserDetailTitle: "Account Monitoring Details",
      modalPesertaDetailTitle: "Student Activity Details",

      /* Impor PDF */
      btnBackDashboard: "Dashboard",
      hdrImporPdf: "Create Questions from PDF",
      btnSavePaket: "Save Question Set",
      lblExamTitle: "Exam Title",
      phExamTitle: "Example: Grade 9 Informatics Midterm",
      phExamSubject: "Informatics, Science, Mathematics...",
      lblGrade: "Grade",
      lblQuestionOrder: "Student Question Order",
      optOrderSequential: "Sequential (In Number Order)",
      optOrderRandom: "Shuffle Questions per Student",
      dropTitle: "Choose or drag a PDF question file here",
      dropSub: "Supports Multiple Choice, Multi-Select, Passages, Images, and Essays (genuine .pdf files only; non-PDF files are discarded).",
      dropBusy: "Processing PDF question file...",
      secQuestionList: "Question List",
      subQuestionList: "Extracted questions will appear here.",
      btnAddManual: "+ Add Manually",
      emptyQTitle: "No questions yet",
      emptyQDesc: "Upload a PDF file or add questions manually, then review the answer keys."
    }
  };

  const TOPBAR_TITLE_MAP = {
    "Dashboard": { id: "Dashboard", en: "Dashboard" },
    "Bank Soal": { id: "Bank Soal", en: "Question Bank" },
    "Question Bank": { id: "Bank Soal", en: "Question Bank" },
    "Jadwal Ujian": { id: "Jadwal Ujian", en: "Exam Schedule" },
    "Exam Schedule": { id: "Jadwal Ujian", en: "Exam Schedule" },
    "Pantau Ujian": { id: "Pantau Ujian", en: "Live Monitor" },
    "Live Monitor": { id: "Pantau Ujian", en: "Live Monitor" },
    "Nilai": { id: "Nilai", en: "Grades" },
    "Grades": { id: "Nilai", en: "Grades" },
    "Monitoring Akun": { id: "Monitoring Akun", en: "Account Monitor" },
    "Account Monitor": { id: "Monitoring Akun", en: "Account Monitor" },
    "Profil Saya": { id: "Profil Saya", en: "My Profile" },
    "My Profile": { id: "Profil Saya", en: "My Profile" }
  };

  let currentLang = "id";
  try {
    currentLang = localStorage.getItem(LANG_KEY) === "en" ? "en" : "id";
  } catch (_) {
    currentLang = "id";
  }

  function isStudentExamPage() {
    return document.body && document.body.dataset.noLang === "true";
  }

  function formatLocalizedDate(lang) {
    try {
      return new Intl.DateTimeFormat(lang === "en" ? "en-US" : "id-ID", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric"
      }).format(new Date());
    } catch (_) {
      return "";
    }
  }

  function syncTopbarTitle(lang) {
    const el = document.getElementById("topbarTitle");
    if (!el) return;
    const raw = (el.textContent || "").trim();
    const mapped = TOPBAR_TITLE_MAP[raw];
    if (mapped && mapped[lang] && mapped[lang] !== raw) {
      el.textContent = mapped[lang];
    }
  }

  function syncWelcomeHeading(lang) {
    const el = document.getElementById("welcomeTitle");
    if (!el) return;
    const raw = (el.textContent || "").trim();
    if (lang === "en" && raw.startsWith("Halo, ")) {
      el.textContent = "Hello, " + raw.slice(6);
    } else if (lang === "id" && raw.startsWith("Hello, ")) {
      el.textContent = "Halo, " + raw.slice(7);
    } else if (lang === "en" && raw === "Selamat datang di CBT SPENSA-EXAM") {
      el.textContent = "Welcome to SPENSA EXAM";
    } else if (lang === "id" && raw === "Welcome to SPENSA EXAM") {
      el.textContent = "Selamat datang di SPENSA EXAM";
    }
  }

  function applyPortalLang(lang) {
    if (isStudentExamPage()) {
      document.documentElement.lang = "id";
      return;
    }
    currentLang = lang === "en" ? "en" : "id";
    try {
      localStorage.setItem(LANG_KEY, currentLang);
    } catch (_) {
      /* ignore storage errors */
    }
    document.documentElement.lang = currentLang;

    const table = DICT[currentLang] || DICT.id;
    document.querySelectorAll("[data-spensa-i18n]").forEach((el) => {
      const key = el.getAttribute("data-spensa-i18n");
      if (key && table[key]) {
        el.textContent = table[key];
      }
    });

    document.querySelectorAll("[data-spensa-placeholder]").forEach((el) => {
      const key = el.getAttribute("data-spensa-placeholder");
      if (key && table[key]) {
        el.setAttribute("placeholder", table[key]);
      }
    });

    const idBtns = document.querySelectorAll("#langIdBtn, [data-lang-pick='id']");
    const enBtns = document.querySelectorAll("#langEnBtn, [data-lang-pick='en']");
    idBtns.forEach((btn) => {
      btn.classList.toggle("active", currentLang === "id");
      btn.setAttribute("aria-pressed", String(currentLang === "id"));
    });
    enBtns.forEach((btn) => {
      btn.classList.toggle("active", currentLang === "en");
      btn.setAttribute("aria-pressed", String(currentLang === "en"));
    });

    const dateEl = document.getElementById("topbarDate");
    if (dateEl) {
      dateEl.textContent = formatLocalizedDate(currentLang);
    }
    syncTopbarTitle(currentLang);
    syncWelcomeHeading(currentLang);
  }

  function initIntroSplash() {
    const overlay = document.getElementById("spensaIntro");
    if (!overlay) return;

    if (document.documentElement.classList.contains("spensa-intro-skip")) {
      overlay.classList.add("is-done");
      overlay.setAttribute("aria-hidden", "true");
      return;
    }

    const reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let finished = false;
    let leaveTimer = null;
    let doneTimer = null;

    function finishIntro(immediate) {
      if (finished) return;
      finished = true;
      if (leaveTimer) clearTimeout(leaveTimer);
      if (doneTimer) clearTimeout(doneTimer);
      try {
        sessionStorage.setItem(INTRO_KEY, "1");
      } catch (_) {
        /* ignore */
      }
      if (immediate) {
        overlay.classList.add("is-done");
        overlay.setAttribute("aria-hidden", "true");
        return;
      }
      overlay.classList.add("is-leaving");
      doneTimer = setTimeout(() => {
        overlay.classList.add("is-done");
        overlay.setAttribute("aria-hidden", "true");
      }, 560);
    }

    overlay.classList.add("is-playing");

    if (holdIntro) {
      overlay.classList.add("is-hold");
      return;
    }

    overlay.addEventListener("click", () => finishIntro(false));
    document.addEventListener("keydown", (ev) => {
      if (ev.key === "Escape" && !finished) finishIntro(false);
    }, { once: true });

    const holdDuration = reducedMotion ? 900 : 2250;
    leaveTimer = setTimeout(() => finishIntro(false), holdDuration);
  }

  function initLangObservers() {
    if (isStudentExamPage()) return;

    document.querySelectorAll("#langIdBtn, [data-lang-pick='id']").forEach((btn) => {
      btn.addEventListener("click", () => applyPortalLang("id"));
    });
    document.querySelectorAll("#langEnBtn, [data-lang-pick='en']").forEach((btn) => {
      btn.addEventListener("click", () => applyPortalLang("en"));
    });

    const topbarTitle = document.getElementById("topbarTitle");
    if (topbarTitle && typeof MutationObserver !== "undefined") {
      const obs = new MutationObserver(() => syncTopbarTitle(currentLang));
      obs.observe(topbarTitle, { childList: true, characterData: true, subtree: true });
    }

    const welcomeTitle = document.getElementById("welcomeTitle");
    if (welcomeTitle && typeof MutationObserver !== "undefined") {
      const obs2 = new MutationObserver(() => syncWelcomeHeading(currentLang));
      obs2.observe(welcomeTitle, { childList: true, characterData: true, subtree: true });
    }

    applyPortalLang(currentLang);
  }

  window.SpensaUI = {
    getLang: () => currentLang,
    setLang: (lang) => applyPortalLang(lang),
    replayIntro: () => {
      try { sessionStorage.removeItem(INTRO_KEY); } catch (_) { /* ignore */ }
      document.documentElement.classList.remove("spensa-intro-skip");
      const overlay = document.getElementById("spensaIntro");
      if (overlay) {
        overlay.classList.remove("is-done", "is-leaving", "is-playing", "is-hold");
        overlay.removeAttribute("aria-hidden");
        void overlay.offsetWidth;
        initIntroSplash();
      }
    }
  };

  function initCodeUpperInputs() {
    document.querySelectorAll(".input-token-entry, .input-token-compact").forEach((el) => {
      el.addEventListener("input", () => {
        const pos = el.selectionStart;
        const up = (el.value || "").toUpperCase();
        if (el.value !== up) {
          el.value = up;
          try { el.setSelectionRange(pos, pos); } catch (_) { /* ignore */ }
        }
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => {
      initIntroSplash();
      initLangObservers();
      initCodeUpperInputs();
    });
  } else {
    initIntroSplash();
    initLangObservers();
    initCodeUpperInputs();
  }
})();
