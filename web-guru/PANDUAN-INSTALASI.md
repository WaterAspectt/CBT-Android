# CBT SPENSA-EXAM — SMP Negeri 1 Singaraja (FINAL RELEASE v5)

Paket lengkap siap pakai:
1. **`web-guru/`** — Portal Web Guru & Admin (desain "Kop Surat + Lembar Jawab", responsif HP/tablet/desktop) + skrip build Windows PC (`CBT-SPENSA-EXAM.exe`)
2. **`android-apk/`** — Proyek Android Native Kiosk Siswa (`CBT-SPENSA-EXAM.apk`) v9.0-Final + skrip aktivasi & pelepasan *Device Owner* ADB khusus HP/tablet sekolah
3. **`.github/workflows/build-apk.yml`** — Workflow GitHub Actions (JDK 17 + Gradle 8.5) yang menghasilkan 1 file **`CBT-SPENSA-EXAM.apk`**

---

## Ringkasan Pembaruan (v5)

1. **Perbaikan Bug UI & Logika:**
   - Memperbaiki urutan `z-index` menu samping (*sidebar drawer*) mobile/tablet (`.app-sidebar: 60` di atas `.sidebar-backdrop: 50`) agar tidak tertutup lapisan gelap dan bisa diklik normal.
   - Memperbaiki selector panel **`Siswa Terkunci`** (`#overviewLockedBlock`) dan membersihkan gaya merah pastel bawaan.
   - Memperbaiki tabel mobile (`min-width: 640px`, scroll horizontal halus, tombol aksi & jam tidak terpotong/gepeng) serta grid KPI mobile 2 kolom simetris.
   - Menambahkan fungsi **`scorePgKompleks()`** pada `js/dashboard-app.js` dan `js/ujian.js` untuk memperbaiki error saat menghitung nilai Pilihan Ganda Kompleks.
   - Menyinkronkan timer & jadwal ujian dengan offset jam server Firebase (`/.info/serverTimeOffset`) agar manipulasi jam perangkat tidak menambah waktu ujian.
2. **Anti-Cheat Hybrid Android (v9.0-Final):**
   - **Device Owner (HP/Tablet Sekolah):** Gunakan `android-apk/aktifkan-kiosk-penuh-adb.bat` untuk kunci penuh level sistem operasi (`LOCK_TASK_FEATURE_NONE`), dan `lepas-kiosk-penuh-adb.bat` untuk melepasnya.
   - **Gerbang Kunci Layar 1-Ketuk (*Strict Screen-Pinning Gate* untuk HP Pribadi):** Menutup soal sampai siswa menyetujui sematan layar 1 kali tanpa dialog berulang/kedip. Pelepasan sematan dicek tiap `500 ms` dan langsung tercatat (`PIN_RELEASED`).
   - **Izin Tarik Layar Otomatis Opsional (`SYSTEM_ALERT_WINDOW`):** Membantu menarik kembali jendela ujian di HP Android 10+ (HyperOS/MIUI/Oppo/Vivo) saat pengguna keluar ke Home.
   - **Alarm Suara Pengawas (`alarmPelanggaran` per jadwal):** HP membunyikan nada peringatan via `STREAM_ALARM` saat siswa melepas sematan, keluar aplikasi, membuka *split-screen/floating window/bubble*, atau mencoba *screenshot*.
   - **Sensor Tambahan:** Deteksi Clear RAM / tutup paksa (`onDestroy`), VPN aktif, durasi keluar pasti (*duration-away*), `FLAG_SECURE`, *Privacy Curtain*, layar virtual/*mirroring*, `DETECT_SCREEN_CAPTURE` (Android 14+), clipboard, root, emulator, ruang kloning, aksesibilitas, dan ADB.
3. **Mode Portrait / Landscape:**
   - Tombol 1-ketuk **`Layar: Auto / Portrait / Landscape`** di lobby dan topbar ujian, tersimpan otomatis, dengan masa tenggang rotasi `1,5 detik` agar memutar HP tidak salah dihitung sebagai pelanggaran.
   - Tampilan portrait HP (topbar 2 baris kompak, footer muat layar 360px, modal nomor soal 5 kolom) dan landscape HP (topbar 44px, modal 10x4).
4. **Mode Tampilkan Nilai & Salah/Benar Setelah Kumpul (`modeHasilSiswa`):**
   - Atur per jadwal di modal Buat/Edit Jadwal: **Sembunyikan** (default, paling aman untuk ujian resmi), **Tampilkan nilai & jumlah benar/salah saja**, atau **Tampilkan nilai, salah/benar & kunci jawaban per soal** (lengkap dengan filter Semua / Salah / Benar / Uraian).

---

## Langkah Update & Deploy (Wajib Publish Rules Baru!)

1. **Firebase Console (Wajib):**
   - Buka **Realtime Database -> Rules**, salin seluruh isi **`web-guru/database.rules.json`** (memuat `modeHasilSiswa`, `alarmPelanggaran`, dan `kunci_sesi_hasil`), lalu klik **Publish**.
   - Pastikan domain Niagahoster sudah ada di **Authentication -> Settings -> Authorized domains**.
2. **Website Niagahoster (`public_html`):**
   - Unggah dari **`web-guru/`**: `index.html`, `dashboard.html`, `impor-pdf.html`, `ujian.html`, `logo-smpn1.png`, `logo-smpn1.ico`, `.htaccess`, folder `css/`, dan folder `js/`.
   - Lakukan *hard refresh* browser (`Ctrl + Shift + R`).
3. **Build `.apk` Android via GitHub Actions:**
   - Ganti isi folder **`android-apk/`** di repositori GitHub dengan isi dari ZIP ini -> tunggu tab **Actions** centang hijau -> unduh **`CBT-SPENSA-EXAM-APK`** di **Artifacts** -> **Uninstall** versi lama di HP -> instal **`CBT-SPENSA-EXAM.apk`** baru.
4. **Build `.exe` Windows PC:**
   - Ekstrak ZIP ke folder tanpa spasi, buka `web-guru/`, jalankan **`build_exe.bat`**, lalu ambil **`web-guru\dist\CBT-SPENSA-EXAM.exe`**.

---

## Catatan Batas Teknis
- Pada rekaman layar HP, tampilan aplikasi CBT akan terlihat hitam karena **`FLAG_SECURE`** (anti-screenshot & anti-rekam layar) aktif. Gunakan kamera HP lain jika ingin merekam tampilan ujian.
- Pada HP pribadi siswa (non-*Device Owner*), sistem operasi Android tetap memberi kontrol akhir kepada pemilik perangkat untuk keluar lewat tombol/gestur sistem. Untuk penguncian penuh level OS, gunakan HP/tablet sekolah dengan mode *Device Owner* via ADB.
- Tanpa server backend (Cloud Functions), mode **Tampilkan Nilai** menyalin kunci ke `kunci_sesi_hasil/{sesiId}`. Untuk ujian resmi berisiko tinggi, gunakan mode **Sembunyikan**.
