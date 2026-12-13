import { onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { ref, get, set, push, update, onDisconnect, query, orderByChild, equalTo } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { auth, db } from "./firebase-config.js";

if (window.pdfjsLib) {
  window.pdfjsLib.GlobalWorkerOptions.workerSrc =
    "https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js";
}

let currentUser = null;
let currentProfile = null;
let questions = [];
let currentSourceType = "pdf";
let isExtracting = false;

function safeImgSrc(src) {
  const s = String(src || "").trim();
  if (/^data:image\/(?:jpeg|jpg|png|webp|gif);base64,[A-Za-z0-9+/=]+$/i.test(s)) return s;
  if (/^https:\/\//i.test(s)) return esc(s);
  return "";
}

const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function showAlert(type, msg) {
  const el = document.getElementById("impAlert");
  el.className = `alert alert-${type}`;
  el.textContent = msg;
  el.classList.remove("hidden");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function setDropBusy(busy, text = "Sedang membaca soal dari PDF...") {
  isExtracting = busy;
  document.getElementById("pdfDropIdle").classList.toggle("hidden", busy);
  document.getElementById("pdfDropBusy").classList.toggle("hidden", !busy);
  document.getElementById("pdfBusyText").textContent = text;
}

function normalizeQuestionItem(raw) {
  let tipe = String(raw?.tipe || "pg").toLowerCase().trim();
  if (!["pg", "pg_kompleks", "uraian"].includes(tipe)) tipe = "pg";

  const opsiRaw = raw?.opsi || {};
  const opsi = {
    A: String(opsiRaw.A || "").trim(),
    B: String(opsiRaw.B || "").trim(),
    C: String(opsiRaw.C || "").trim(),
    D: String(opsiRaw.D || "").trim(),
    E: String(opsiRaw.E || "").trim()
  };

  if (tipe !== "uraian" && !opsi.A && !opsi.B) tipe = "uraian";

  let kunci = "A";
  let kunciKompleks = ["A"];
  let kunciUraian = String(raw?.kunciUraian || raw?.jawabanUraian || "").trim();

  if (tipe === "pg_kompleks") {
    const arr = Array.isArray(raw?.kunci) ? raw.kunci : String(raw?.kunci || "A").split(/[,;\s]+/);
    const clean = [...new Set(arr.map((x) => String(x).trim().toUpperCase()).filter((x) => ["A", "B", "C", "D", "E"].includes(x)))];
    kunciKompleks = clean.length ? clean : ["A"];
    kunci = kunciKompleks[0];
  } else if (tipe === "pg") {
    const k = Array.isArray(raw?.kunci) ? String(raw.kunci[0] || "A") : String(raw?.kunci || "A");
    const first = k.trim().toUpperCase().slice(0, 1);
    kunci = ["A", "B", "C", "D", "E"].includes(first) ? first : "A";
    kunciKompleks = [kunci];
  }

  const defaultBobot = tipe === "uraian" ? 5 : (tipe === "pg_kompleks" ? 2 : 1);
  return {
    tipe,
    wacana: String(raw?.wacana || "").trim(),
    gambar: String(raw?.gambar || "").trim(),
    pertanyaan: String(raw?.pertanyaan || "").trim(),
    opsi,
    kunci,
    kunciKompleks,
    kunciUraian,
    bobot: Math.max(1, Number(raw?.bobot) || defaultBobot),
    sumberKunci: raw?.sumberKunci === "pdf" ? "pdf" : (raw?.sumberKunci === "ai" ? "ai" : "manual")
  };
}

function multiplyMatrix(m1, m2) {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5]
  ];
}

async function detectAndCropPageImages(page, pageNum, pageW, pageH) {
  // Lewati halaman sampul (halaman 1) agar ilustrasi sampul tidak ikut masuk ke soal
  if (pageNum === 1) return [];
  const OPS = window.pdfjsLib.OPS;
  const opList = await page.getOperatorList();
  const stack = [];
  let ctm = [1, 0, 0, 1, 0, 0];
  const boxes = [];

  for (let i = 0; i < opList.fnArray.length; i++) {
    const fn = opList.fnArray[i];
    const args = opList.argsArray[i];
    if (fn === OPS.save) {
      stack.push(ctm.slice());
    } else if (fn === OPS.restore) {
      ctm = stack.length ? stack.pop() : [1, 0, 0, 1, 0, 0];
    } else if (fn === OPS.transform) {
      ctm = multiplyMatrix(ctm, args);
    } else if (
      fn === OPS.paintImageXObject ||
      fn === OPS.paintInlineImageXObject ||
      fn === OPS.paintImageXObjectRepeat
    ) {
      // Unit square (0,0)-(1,1) ditransformasikan oleh CTM ke koordinat PDF
      const pts = [
        [ctm[4], ctm[5]],
        [ctm[0] + ctm[4], ctm[1] + ctm[5]],
        [ctm[2] + ctm[4], ctm[3] + ctm[5]],
        [ctm[0] + ctm[2] + ctm[4], ctm[1] + ctm[3] + ctm[5]]
      ];
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      const minX = Math.max(0, Math.min(...xs));
      const maxX = Math.min(pageW, Math.max(...xs));
      const minY = Math.max(0, Math.min(...ys));
      const maxY = Math.min(pageH, Math.max(...ys));
      const bw = maxX - minX;
      const bh = maxY - minY;

      // Ambil gambar konten nyata (bukan ikon kecil <80pt dan bukan background penuh halaman)
      if (bw >= 80 && bh >= 80 && !(bw > pageW * 0.9 && bh > pageH * 0.9)) {
        boxes.push({ x: minX, y: minY, w: bw, h: bh, topY: maxY });
      }
    }
  }

  if (!boxes.length) return [];

  // Render halaman satu kali ke canvas lalu potong (crop) persis di kotak gambar
  const scale = 1.65;
  const viewport = page.getViewport({ scale });
  const fullCanvas = document.createElement("canvas");
  fullCanvas.width = Math.ceil(viewport.width);
  fullCanvas.height = Math.ceil(viewport.height);
  const fullCtx = fullCanvas.getContext("2d");
  fullCtx.fillStyle = "#ffffff";
  fullCtx.fillRect(0, 0, fullCanvas.width, fullCanvas.height);
  await page.render({ canvasContext: fullCtx, viewport }).promise;

  const croppedResults = [];
  for (let bIdx = 0; bIdx < boxes.length; bIdx++) {
    const b = boxes[bIdx];
    const [vx1, vy1] = viewport.convertToViewportPoint(b.x, b.y + b.h);
    const [vx2, vy2] = viewport.convertToViewportPoint(b.x + b.w, b.y);
    const sx = Math.max(0, Math.floor(Math.min(vx1, vx2)));
    const sy = Math.max(0, Math.floor(Math.min(vy1, vy2)));
    const sw = Math.min(fullCanvas.width - sx, Math.ceil(Math.abs(vx2 - vx1)));
    const sh = Math.min(fullCanvas.height - sy, Math.ceil(Math.abs(vy2 - vy1)));
    if (sw < 40 || sh < 40) continue;

    const maxOutW = 760;
    const ratio = sw > maxOutW ? maxOutW / sw : 1;
    const outCanvas = document.createElement("canvas");
    outCanvas.width = Math.round(sw * ratio);
    outCanvas.height = Math.round(sh * ratio);
    const outCtx = outCanvas.getContext("2d");
    outCtx.fillStyle = "#ffffff";
    outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
    outCtx.drawImage(fullCanvas, sx, sy, sw, sh, 0, 0, outCanvas.width, outCanvas.height);

    croppedResults.push({
      id: `__IMG_P${pageNum}_${bIdx}__`,
      y: b.y,
      dataUrl: outCanvas.toDataURL("image/jpeg", 0.78)
    });
  }
  return croppedResults;
}

function buildPageLines(rawItems, pageW, pageNum) {
  if (!rawItems.length) return [];
  const sorted = [...rawItems].sort((a, b) => (b.y - a.y) || (a.x - b.x));
  const bands = [];

  for (const it of sorted) {
    if (bands.length && Math.abs(bands[bands.length - 1].y - it.y) <= 3.5) {
      bands[bands.length - 1].items.push(it);
    } else {
      bands.push({ y: it.y, items: [it] });
    }
  }
  bands.forEach((b) => b.items.sort((a, b) => a.x - b.x));

  const splitX = pageW * 0.59; // ~351pt pada kertas A4 (595pt)
  const out = [];
  let i = 0;

  while (i < bands.length) {
    const b = bands[i];
    const hasRightOnly = b.items.every((it) => it.x >= splitX);
    const hasSplit = b.items.some((it) => it.x2 < splitX) && b.items.some((it) => it.x >= splitX);
    let isSideBlock = false;

    if (b.y > 60 && (hasSplit || (hasRightOnly && i + 1 < bands.length && bands[i + 1].items.some((it) => it.x < splitX - 20)))) {
      let rCount = 0;
      let j = i;
      while (j < bands.length && bands[j].y > 60) {
        const bj = bands[j];
        if (bj.items.some((it) => it.x < splitX - 40 && it.x2 > splitX + 10)) break;
        if (bj.items.some((it) => it.x >= splitX)) rCount++;
        j++;
      }
      if (rCount >= 3) isSideBlock = true;
    }

    if (isSideBlock) {
      const leftLines = [];
      const rightLines = [];
      let j = i;
      while (j < bands.length && bands[j].y > 60) {
        const bj = bands[j];
        if (bj.items.some((it) => it.x < splitX - 40 && it.x2 > splitX + 10)) break;
        const lParts = bj.items.filter((it) => it.x < splitX).map((it) => it.text);
        const rParts = bj.items.filter((it) => it.x >= splitX).map((it) => it.text);
        if (lParts.length) {
          leftLines.push({ y: bj.y, text: lParts.length > 1 ? lParts.join(" | ") : lParts[0], page: pageNum });
        }
        if (rParts.length) {
          rightLines.push({ y: bj.y, text: rParts.join(" "), page: pageNum });
        }
        j++;
      }
      out.push(...leftLines, ...rightLines);
      i = j;
    } else {
      const joined = b.items.map((it) => it.text).join(" ").replace(/\s+/g, " ").trim();
      if (joined) out.push({ y: b.y, text: joined, page: pageNum });
      i++;
    }
  }
  return out;
}

async function extractStructuredPdf(arrayBuffer) {
  if (!window.pdfjsLib) throw new Error("Pembaca PDF gagal dimuat. Periksa koneksi internet.");
  const pdf = await window.pdfjsLib.getDocument({ data: arrayBuffer }).promise;
  const pageEntries = [];
  const footerSigCount = {};
  const imageRegistry = {};

  for (let pNum = 1; pNum <= pdf.numPages; pNum++) {
    setDropBusy(true, `Membaca halaman ${pNum} dari ${pdf.numPages}...`);
    const page = await pdf.getPage(pNum);
    const vp = page.getViewport({ scale: 1.0 });
    const pageW = vp.width;
    const pageH = vp.height;

    const content = await page.getTextContent();
    const rawItems = [];
    for (const item of content.items) {
      const txt = String(item.str || "").replace(/\u00A0/g, " ").replace(/\s+/g, " ").trim();
      if (!txt) continue;
      const x = item.transform[4];
      const y = item.transform[5];
      const w = item.width || txt.length * 5;
      rawItems.push({ x, x2: x + w, y, text: txt });
    }

    const lines = buildPageLines(rawItems, pageW, pNum);

    // Ekstrak gambar infografik/diagram pada halaman
    const pageImages = await detectAndCropPageImages(page, pNum, pageW, pageH);
    for (const img of pageImages) {
      imageRegistry[img.id] = img.dataUrl;
      const imgLine = { y: img.y, text: img.id, page: pNum, isImage: true };
      const insIdx = lines.findIndex((ln) => ln.y < img.y);
      if (insIdx >= 0) lines.splice(insIdx, 0, imgLine);
      else lines.push(imgLine);
    }

    const seenSig = new Set();
    for (const ln of lines) {
      if (ln.isImage) continue;
      if (ln.y < 65 || ln.y > pageH - 55) {
        const sig = ln.text.replace(/\d+/g, "").trim().toLowerCase();
        if (sig && !seenSig.has(sig)) {
          seenSig.add(sig);
          footerSigCount[sig] = (footerSigCount[sig] || 0) + 1;
        }
      }
    }
    pageEntries.push({ pageNum: pNum, pageH, lines });
  }

  const repeatedFooters = new Set(
    Object.entries(footerSigCount).filter(([, cnt]) => cnt >= 2).map(([sig]) => sig)
  );

  let metaMapel = "";
  let metaKelas = "";
  const cleanLines = [];

  for (const pe of pageEntries) {
    for (const ln of pe.lines) {
      if (ln.isImage) {
        cleanLines.push(ln);
        continue;
      }
      const t = ln.text.trim();
      if (!t) continue;

      if (pe.pageNum === 1) {
        const mm = t.match(/^Mata\s+Pelajaran\s*:\s*(.+)$/i);
        if (mm) metaMapel = mm[1].trim();
        const mk = t.match(/^Kelas\s*:\s*(.+)$/i);
        if (mk) {
          const kv = mk[1].toUpperCase();
          if (/\bIX\b|9/.test(kv)) metaKelas = "9";
          else if (/\bVIII\b|8/.test(kv)) metaKelas = "8";
          else if (/\bVII\b|7/.test(kv)) metaKelas = "7";
        }
        // Jangan masukkan teks sampul ke daftar baris soal jika halaman 1 berisi metadata sampul
        if (metaMapel || /^(?:DOKUMEN|SMP|Sumatif|Tahun|Jenjang|Kelas|Hari|Pukul|DINAS|KABUPATEN|TAHUN)\b/i.test(t)) {
          continue;
        }
      }

      const sig = t.replace(/\d+/g, "").trim().toLowerCase();
      if ((ln.y < 65 || ln.y > pe.pageH - 55) && repeatedFooters.has(sig)) continue;
      if (/^\d{1,3}$/.test(t) && (ln.y < 65 || ln.y > pe.pageH - 55)) continue;
      cleanLines.push(ln);
    }
  }

  return { cleanLines, imageRegistry, metaMapel, metaKelas };
}

function parseStructuredLines(cleanLines, imageRegistry = {}) {
  // 1. Lewati bagian Petunjuk / sampul sebelum "Butir Soal:" / "SELAMAT BEKERJA" / "SOAL PILIHAN GANDA"
  let startIdx = 0;
  for (let i = 0; i < cleanLines.length; i++) {
    if (cleanLines[i].isImage) continue;
    if (/^(?:Butir\s+Soal|SELAMAT\s+BEKERJA|A\.\s*PILIHAN\s+GANDA|I\.\s*PILIHAN\s+GANDA|SOAL\s+PILIHAN\s+GANDA|PILIHAN\s+GANDA)\b/i.test(cleanLines[i].text)) {
      startIdx = i + 1;
    }
  }
  const work = cleanLines.slice(startIdx);

  const WACANA_RE = /^(?:Perhatikan|Bacalah|Cermati|Simaklah|Amatilah)\s+(?:teks|bacaan|infografik|puisi|kutipan|tabel|gambar|dialog|penggalan|wacana|cerita|artikel|ilustrasi).*?(?:soal\s+)?(?:nomor|no\.?)\s+(\d+)\s*(?:–|—|-|s\.?d\.?|sampai)\s*(\d+)\b/i;
  const Q_DOT_RE = /^(\d{1,3})\.\s+(.+)$/;
  const Q_PAREN_RE = /^(\d{1,3})\)\s+(.+)$/;

  // Pilih gaya nomor soal dominan (titik "1." atau kurung "1)") setelah startIdx
  const hasDotOne = work.some((l) => !l.isImage && /^1\.\s+/.test(l.text));
  const Q_RE = hasDotOne ? Q_DOT_RE : Q_PAREN_RE;

  let expected = 1;
  const blocks = [];
  let curBlock = null;

  for (let i = 0; i < work.length; i++) {
    const ln = work[i];
    if (ln.isImage) {
      if (curBlock) curBlock.images.push(ln.text);
      continue;
    }

    const txt = ln.text;
    const wm = txt.match(WACANA_RE);
    if (wm) {
      if (curBlock) blocks.push(curBlock);
      curBlock = { kind: "wacana", start: Number(wm[1]), end: Number(wm[2]), lines: [txt], images: [] };
      continue;
    }

    const qm = txt.match(Q_RE);
    if (qm) {
      const num = Number(qm[1]);
      let accept = false;
      if (num === expected) {
        accept = true;
      } else if (num === expected + 1 && expected > 1) {
        const aheadHasExpected = work.slice(i + 1, i + 30).some((w) => {
          if (w.isImage) return false;
          const m2 = w.text.match(Q_RE);
          return m2 && Number(m2[1]) === expected;
        });
        if (!aheadHasExpected) accept = true;
      }

      if (accept) {
        if (curBlock) blocks.push(curBlock);
        curBlock = { kind: "question", num, lines: [qm[2].trim()], images: [] };
        expected = num + 1;
        continue;
      }
    }

    if (curBlock) curBlock.lines.push(txt);
  }
  if (curBlock) blocks.push(curBlock);

  // Petakan wacana + gambar ke rentang nomor soal
  const wacanaMap = {};
  const rawQuestions = [];
  for (const b of blocks) {
    if (b.kind === "wacana") {
      const wText = b.lines.join("\n").trim();
      const firstImg = b.images.length ? (imageRegistry[b.images[0]] || "") : "";
      for (let n = b.start; n <= b.end; n++) {
        wacanaMap[n] = { text: wText, gambar: firstImg };
      }
    } else {
      rawQuestions.push(b);
    }
  }

  // Ekstrak pertanyaan + blok pilihan TERAKHIR A->B->C->D(->E) agar tabel di dalam soal (seperti Q30) tetap utuh
  const OPT_RE = /^([A-Ea-e])[\.\)]\s*(.*)$/;
  const KEY_RE = /^(?:kunci\s*jawaban|kunci|jawaban)\s*[:=\-]\s*(.+)$/i;
  const ORDER = ["A", "B", "C", "D", "E"];

  return rawQuestions.map((rq) => {
    const cleanQ = [];
    let kunciList = [];
    let kunciUraian = "";
    let sumberKunci = "manual";

    for (const ln of rq.lines) {
      // Pecah jika ada pilihan A. B. C. D. dalam satu baris yang sama
      const km = ln.match(KEY_RE);
      if (km) {
        const val = km[1].trim();
        if (/^[A-Ea-e](?:\s*[,;&/dan\s]+\s*[A-Ea-e])*$/i.test(val)) {
          kunciList = [...new Set(val.toUpperCase().match(/[A-E]/g) || [])];
          sumberKunci = "pdf";
        } else {
          kunciUraian = val;
          sumberKunci = "pdf";
        }
      } else {
        cleanQ.push(ln);
      }
    }

    // Cari urutan A -> B -> C -> D (-> E) terakhir di dalam blok soal
    let bestStart = -1;
    let bestOpts = null;

    for (let i = cleanQ.length - 1; i >= 0; i--) {
      const m = cleanQ[i].match(OPT_RE);
      if (m && m[1].toUpperCase() === "A") {
        const opts = { A: m[2].trim(), B: "", C: "", D: "", E: "" };
        let curLtr = "A";
        for (let k = i + 1; k < cleanQ.length; k++) {
          const mk = cleanQ[k].match(OPT_RE);
          if (mk) {
            const nl = mk[1].toUpperCase();
            if (ORDER.indexOf(nl) === ORDER.indexOf(curLtr) + 1) {
              curLtr = nl;
              opts[curLtr] = mk[2].trim();
              continue;
            }
          }
          opts[curLtr] = `${opts[curLtr]} ${cleanQ[k]}`.trim();
        }
        if (opts.A && opts.B && opts.C && opts.D) {
          bestStart = i;
          bestOpts = opts;
          break;
        }
      }
    }

    const wInfo = wacanaMap[rq.num] || { text: "", gambar: "" };
    const qImg = rq.images.length ? (imageRegistry[rq.images[0]] || "") : "";
    const gambar = qImg || wInfo.gambar || "";

    if (bestStart >= 0 && bestOpts) {
      const stem = cleanQ.slice(0, bestStart).join("\n").trim();
      const hintsMulti = /lebih dari (satu|1)|pilih (dua|2|tiga|3|beberapa)|kompleks|multiple/i.test(stem);
      const isMulti = kunciList.length > 1 || hintsMulti;
      return normalizeQuestionItem({
        tipe: isMulti ? "pg_kompleks" : "pg",
        wacana: wInfo.text,
        gambar,
        pertanyaan: stem,
        opsi: bestOpts,
        kunci: isMulti ? (kunciList.length ? kunciList : ["A"]) : (kunciList[0] || "A"),
        sumberKunci
      });
    }

    return normalizeQuestionItem({
      tipe: "uraian",
      wacana: wInfo.text,
      gambar,
      pertanyaan: cleanQ.join("\n").trim(),
      opsi: { A: "", B: "", C: "", D: "", E: "" },
      kunciUraian,
      sumberKunci
    });
  });
}

async function processUploadedFile(file) {
  if (!file || isExtracting) return;
  if (!document.getElementById("pktJudul").value.trim()) {
    document.getElementById("pktJudul").value = file.name.replace(/\.(pdf|txt)$/i, "").replace(/[_-]+/g, " ");
  }

  try {
    if (file.name.toLowerCase().endsWith(".txt")) {
      const txt = await file.text();
      const fakeLines = txt.replace(/\r/g, "\n").split("\n").map((t) => ({ y: 400, text: t.trim(), page: 2 })).filter((l) => l.text);
      questions = parseStructuredLines(fakeLines, {});
      currentSourceType = "pdf";
    } else {
      const buf = await file.arrayBuffer();
      const { cleanLines, imageRegistry, metaMapel, metaKelas } = await extractStructuredPdf(buf);

      if (metaMapel && !document.getElementById("pktMapel").value.trim()) {
        document.getElementById("pktMapel").value = metaMapel;
      }
      if (metaKelas) {
        document.getElementById("pktKelas").value = metaKelas;
      }

      questions = parseStructuredLines(cleanLines, imageRegistry);
      currentSourceType = "pdf";
    }

    renderEditor();
    const imgCount = questions.filter((q) => Boolean(q.gambar)).length;
    const wacanaCount = questions.filter((q) => Boolean(q.wacana)).length;
    const keyFromPdf = questions.filter((q) => q.sumberKunci === "pdf").length;

    if (questions.length) {
      const extraInfo = [];
      if (wacanaCount) extraInfo.push(`${wacanaCount} soal bertaut wacana`);
      if (imgCount) extraInfo.push(`${imgCount} soal bergambar`);
      if (keyFromPdf) extraInfo.push(`${keyFromPdf} kunci terbaca dari PDF`);
      const suffix = extraInfo.length ? ` (${extraInfo.join(", ")})` : "";
      showAlert("success", `${questions.length} soal berhasil dibaca dari PDF${suffix}. Periksa kunci jawaban lalu klik Simpan Paket Soal.`);
    } else {
      showAlert("warning", "Tidak ada teks soal terdeteksi di PDF ini. Pastikan file PDF berisi teks soal (bukan gambar scan kosong) atau tambahkan soal manual.");
    }
  } catch (err) {
    showAlert("error", `Gagal membaca file PDF: ${err?.message || "Coba lagi."}`);
  } finally {
    setDropBusy(false);
    document.getElementById("pdfFileInput").value = "";
  }
}

function tipeLabelBadge(tipe) {
  if (tipe === "pg_kompleks") return '<span class="badge badge-sky">PG Kompleks (&gt;1 Jawaban)</span>';
  if (tipe === "uraian") return '<span class="badge badge-warning">Uraian</span>';
  return '<span class="badge badge-brand">Pilihan Ganda</span>';
}

function renderEditor() {
  const box = document.getElementById("questionsEditorList");
  const summaryEl = document.getElementById("questionSummaryText");
  const saveBtn = document.getElementById("btnSavePaketCbt");

  const cPg = questions.filter((q) => q.tipe === "pg").length;
  const cKom = questions.filter((q) => q.tipe === "pg_kompleks").length;
  const cUra = questions.filter((q) => q.tipe === "uraian").length;

  summaryEl.textContent = questions.length
    ? `${questions.length} soal siap disimpan (${cPg} PG · ${cKom} PG Kompleks · ${cUra} Uraian).`
    : "Soal akan tampil di sini.";
  saveBtn.disabled = questions.length === 0;

  if (!questions.length) {
    box.innerHTML = `<div class="state-panel"><h3>Belum ada soal</h3><p>Unggah file PDF soal di atas, atau klik "+ Tambah Manual".</p></div>`;
    return;
  }

  box.innerHTML = questions.map((q, idx) => {
    const keyTag = q.sumberKunci === "pdf" ? '<span class="badge badge-success">Kunci dari PDF</span>' : "";
    const wacanaHtml = q.wacana
      ? `<div class="form-group">
           <label class="form-label">Teks Bacaan / Wacana <span class="form-optional">(tampil di atas soal siswa)</span></label>
           <textarea class="form-textarea" style="min-height:70px;background:var(--bg-subtle);" data-f="wacana" data-i="${idx}">${esc(q.wacana)}</textarea>
         </div>`
      : "";

    const gambarHtml = q.gambar
      ? `<div class="form-group">
           <div class="form-label-row">
             <label class="form-label">Gambar / Infografik Terlampir</label>
             <button type="button" class="btn-link" style="color:var(--danger-text);" data-del-img="${idx}">Hapus Gambar</button>
           </div>
           <img src="${safeImgSrc(q.gambar)}" alt="Gambar soal ${idx + 1}" class="editor-img-thumb" />
         </div>`
      : "";

    let answerHtml = "";
    if (q.tipe === "uraian") {
      answerHtml = `
        <div class="form-group" style="margin-bottom:0;">
          <label class="form-label">Kunci / Acuan Jawaban Uraian</label>
          <textarea class="form-textarea" style="min-height:74px;" data-f="kunciUraian" data-i="${idx}" placeholder="Tulis poin kunci jawaban uraian...">${esc(q.kunciUraian)}</textarea>
        </div>
      `;
    } else {
      const opts = `
        <div class="form-grid-2">
          ${["A", "B", "C", "D"].map((ltr) => `
            <div class="form-group" style="margin-bottom:8px;">
              <label class="form-label">Pilihan ${ltr}</label>
              <input type="text" class="form-input" data-f="opsi-${ltr}" data-i="${idx}" value="${esc(q.opsi[ltr])}" />
            </div>
          `).join("")}
        </div>
        <div class="form-group" style="margin-bottom:10px;">
          <label class="form-label">Pilihan E <span class="form-optional">(opsional)</span></label>
          <input type="text" class="form-input" data-f="opsi-E" data-i="${idx}" value="${esc(q.opsi.E)}" placeholder="Kosongkan jika hanya A–D" />
        </div>
      `;

      if (q.tipe === "pg_kompleks") {
        answerHtml = opts + `
          <div>
            <label class="form-label">Kunci Jawaban Benar (pilih lebih dari 1)</label>
            <div class="checkbox-key-row">
              ${["A", "B", "C", "D", "E"].map((ltr) => {
                const checked = q.kunciKompleks.includes(ltr);
                return `<label class="checkbox-key-pill${checked ? " is-checked" : ""}"><input type="checkbox" data-f="kunciKompleks" data-i="${idx}" value="${ltr}" ${checked ? "checked" : ""} /><span>${ltr}</span></label>`;
              }).join("")}
            </div>
          </div>
        `;
      } else {
        answerHtml = opts + `
          <div style="max-width:220px;">
            <label class="form-label">Kunci Jawaban</label>
            <select class="form-select" data-f="kunci" data-i="${idx}">
              ${["A", "B", "C", "D", "E"].map((ltr) => `<option value="${ltr}" ${q.kunci === ltr ? "selected" : ""}>Pilihan ${ltr}</option>`).join("")}
            </select>
          </div>
        `;
      }
    }

    return `
      <div class="question-editor-card">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="color:var(--brand-primary);font-size:15px;">Soal #${idx + 1}</strong>
            ${tipeLabelBadge(q.tipe)}
            ${keyTag}
          </div>
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <label class="btn btn-ghost btn-sm" style="cursor:pointer;">
              <span>+ Gambar</span>
              <input type="file" accept="image/*" class="hidden" data-upload-img="${idx}" />
            </label>
            <select class="form-select" style="width:auto;min-height:34px;padding:4px 8px;font-size:12.5px;" data-f="tipe" data-i="${idx}" aria-label="Tipe soal">
              <option value="pg" ${q.tipe === "pg" ? "selected" : ""}>Pilihan Ganda</option>
              <option value="pg_kompleks" ${q.tipe === "pg_kompleks" ? "selected" : ""}>PG Kompleks (&gt;1)</option>
              <option value="uraian" ${q.tipe === "uraian" ? "selected" : ""}>Uraian</option>
            </select>
            <button type="button" class="btn btn-ghost btn-sm" style="color:var(--danger-text);" data-del-q="${idx}">Hapus</button>
          </div>
        </div>
        ${wacanaHtml}
        ${gambarHtml}
        <div class="form-group">
          <label class="form-label">Pertanyaan</label>
          <textarea class="form-textarea" style="min-height:66px;" data-f="pertanyaan" data-i="${idx}" placeholder="Tulis pertanyaan...">${esc(q.pertanyaan)}</textarea>
        </div>
        ${answerHtml}
      </div>
    `;
  }).join("");

  box.querySelectorAll("[data-f]").forEach((el) => {
    const f = el.getAttribute("data-f");
    const i = Number(el.getAttribute("data-i"));
    if (f === "tipe") {
      el.onchange = () => {
        questions[i].tipe = el.value;
        questions[i].bobot = el.value === "uraian" ? 5 : (el.value === "pg_kompleks" ? 2 : 1);
        renderEditor();
      };
    } else if (f === "kunciKompleks") {
      el.onchange = () => {
        const setK = new Set(questions[i].kunciKompleks);
        if (el.checked) setK.add(el.value);
        else setK.delete(el.value);
        questions[i].kunciKompleks = ["A", "B", "C", "D", "E"].filter((x) => setK.has(x));
        el.closest(".checkbox-key-pill")?.classList.toggle("is-checked", el.checked);
      };
    } else {
      el.oninput = () => {
        if (f === "pertanyaan") questions[i].pertanyaan = el.value;
        else if (f === "wacana") questions[i].wacana = el.value;
        else if (f === "kunci") questions[i].kunci = el.value;
        else if (f === "kunciUraian") questions[i].kunciUraian = el.value;
        else if (f.startsWith("opsi-")) questions[i].opsi[f.split("-")[1]] = el.value;
      };
    }
  });

  box.querySelectorAll("[data-del-img]").forEach((btn) => {
    btn.onclick = () => { questions[Number(btn.getAttribute("data-del-img"))].gambar = ""; renderEditor(); };
  });

  box.querySelectorAll("[data-upload-img]").forEach((inp) => {
    inp.onchange = (e) => {
      const f = e.target.files?.[0];
      if (!f) return;
      const idx = Number(inp.getAttribute("data-upload-img"));
      const reader = new FileReader();
      reader.onload = () => {
        const img = new Image();
        img.onload = () => {
          const maxW = 760;
          const r = img.width > maxW ? maxW / img.width : 1;
          const c = document.createElement("canvas");
          c.width = Math.round(img.width * r);
          c.height = Math.round(img.height * r);
          c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
          questions[idx].gambar = c.toDataURL("image/jpeg", 0.78);
          renderEditor();
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(f);
    };
  });

  box.querySelectorAll("[data-del-q]").forEach((btn) => {
    btn.onclick = () => { questions.splice(Number(btn.getAttribute("data-del-q")), 1); renderEditor(); };
  });
}

async function savePaketToCbt() {
  if (!currentUser || !currentProfile) { showAlert("error", "Sesi login tidak valid."); return; }

  const judul = document.getElementById("pktJudul").value.trim();
  const mapel = document.getElementById("pktMapel").value.trim();
  const kelas = document.getElementById("pktKelas").value;
  const acakSoal = document.getElementById("pktAcakSoal")?.value === "ya";

  if (!judul || !mapel || !questions.length) {
    showAlert("warning", "Lengkapi Judul Ujian, Mata Pelajaran, dan minimal 1 soal.");
    return;
  }

  for (let i = 0; i < questions.length; i++) {
    const q = questions[i];
    if (!q.pertanyaan.trim()) { showAlert("warning", `Pertanyaan Soal #${i + 1} masih kosong.`); return; }
    if (q.tipe !== "uraian") {
      if (!q.opsi.A.trim() || !q.opsi.B.trim() || !q.opsi.C.trim() || !q.opsi.D.trim()) {
        showAlert("warning", `Soal #${i + 1} belum lengkap (Pilihan A sampai D wajib diisi).`);
        return;
      }
      if (q.tipe === "pg_kompleks") {
        if (!q.kunciKompleks.length) { showAlert("warning", `Soal #${i + 1} belum memiliki centang kunci jawaban.`); return; }
        if (q.kunciKompleks.includes("E") && !q.opsi.E.trim()) { showAlert("warning", `Soal #${i + 1} mencentang E tetapi Pilihan E kosong.`); return; }
      } else if (q.kunci === "E" && !q.opsi.E.trim()) {
        showAlert("warning", `Soal #${i + 1} memilih kunci E tetapi Pilihan E kosong.`);
        return;
      }
    }
  }

  const btn = document.getElementById("btnSavePaketCbt");
  btn.disabled = true;
  btn.querySelector(".spinner").classList.remove("hidden");

  try {
    const existingId = document.getElementById("editPaketId").value.trim();
    const paketId = existingId || push(ref(db, "bank_soal")).key;
    const now = Date.now();
    const isiList = [];
    const kunciMap = {};
    const ringkasanTipe = { pg: 0, pg_kompleks: 0, uraian: 0 };

    questions.forEach((q, idx) => {
      ringkasanTipe[q.tipe] = (ringkasanTipe[q.tipe] || 0) + 1;
      const item = {
        nomor: idx + 1,
        tipe: q.tipe,
        pertanyaan: q.pertanyaan.trim(),
        bobot: q.bobot
      };
      if (q.wacana) item.wacana = q.wacana;
      if (q.gambar) item.gambar = q.gambar;
      if (q.tipe !== "uraian") {
        const opsi = { A: q.opsi.A.trim(), B: q.opsi.B.trim(), C: q.opsi.C.trim(), D: q.opsi.D.trim() };
        if (q.opsi.E && q.opsi.E.trim()) opsi.E = q.opsi.E.trim();
        item.opsi = opsi;
      }
      isiList.push(item);

      if (q.tipe === "uraian") kunciMap[String(idx)] = { tipe: "uraian", kunciUraian: q.kunciUraian.trim(), bobot: q.bobot };
      else if (q.tipe === "pg_kompleks") kunciMap[String(idx)] = { tipe: "pg_kompleks", kunci: q.kunciKompleks, bobot: q.bobot };
      else kunciMap[String(idx)] = { tipe: "pg", kunci: q.kunci, bobot: q.bobot };
    });

    await set(ref(db, `bank_soal/${paketId}`), {
      judul,
      mapel,
      kelas,
      acakSoal,
      sumber: currentSourceType,
      jumlahSoal: isiList.length,
      ringkasanTipe,
      pembuatUid: currentUser.uid,
      pembuatNama: currentProfile.nama || currentUser.email,
      dibuatPada: now,
      diperbaruiPada: now
    });
    await set(ref(db, `bank_soal_isi/${paketId}`), isiList);
    await set(ref(db, `kunci_jawaban/${paketId}`), kunciMap);

    // Sinkronkan otomatis ke soal_sesi_publik jika paket soal ini sedang dipakai di jadwal ujian
    if (existingId) {
      try {
        const sSnap = await get(ref(db, "sesi_ujian"));
        if (sSnap.exists()) {
          const syncUpdates = {};
          Object.entries(sSnap.val()).forEach(([sid, sVal]) => {
            if (sVal && sVal.paketId === paketId && (currentProfile.role === "admin" || sVal.pembuatUid === currentUser.uid)) {
              syncUpdates[`soal_sesi_publik/${sid}`] = isiList;
              syncUpdates[`sesi_ujian/${sid}/judul`] = judul;
              syncUpdates[`sesi_ujian/${sid}/mapel`] = mapel;
              syncUpdates[`sesi_ujian/${sid}/jumlahSoal`] = isiList.length;
              syncUpdates[`sesi_ujian/${sid}/acakSoal`] = acakSoal;
            }
          });
          if (Object.keys(syncUpdates).length > 0) {
            await update(ref(db), syncUpdates);
          }
        }
      } catch {}
    }

    try {
      const device = navigator.userAgent.includes("Windows") ? "Windows PC" : "Perangkat Web";
      const logEntry = {
        id: `L_${now}`,
        uid: currentUser.uid,
        nama: currentProfile.nama || currentUser.email,
        email: currentProfile.email || currentUser.email,
        role: currentProfile.role || "guru",
        aksi: existingId ? "Edit Paket Soal" : "Buat Paket Soal PDF",
        detail: `${judul} (${mapel} · Kls ${kelas} · ${isiList.length} soal)`,
        perangkat: device,
        waktu: now
      };
      const prevLogs = Array.isArray(currentProfile.riwayatLog)
        ? currentProfile.riwayatLog
        : (currentProfile.riwayatLog && typeof currentProfile.riwayatLog === "object" ? Object.values(currentProfile.riwayatLog) : []);
      const nextLogs = [logEntry, ...prevLogs].slice(0, 40);
      currentProfile.riwayatLog = nextLogs;

      await update(ref(db, `users/${currentUser.uid}`), {
        terakhirAktif: now,
        sedangOnline: true,
        halamanAktif: "Buat Soal PDF",
        aktivitasTerakhir: `${existingId ? "Edit" : "Buat"} soal "${judul}" (${isiList.length} soal)`,
        waktuAktivitasTerakhir: now,
        riwayatLog: nextLogs
      });
      try {
        const logRef = push(ref(db, "log_aktivitas"));
        await set(logRef, logEntry);
      } catch {}
    } catch {}

    showAlert("success", `Paket "${judul}" (${isiList.length} soal) berhasil disimpan & disinkronkan ke database!`);
    setTimeout(() => { window.location.href = "dashboard.html"; }, 950);
  } catch (err) {
    const raw = String(err?.code || err?.message || "");
    showAlert("error", raw.toUpperCase().includes("PERMISSION_DENIED")
      ? "Akses ditolak. Hubungi admin."
      : `Gagal menyimpan: ${raw}`);
  } finally {
    btn.disabled = false;
    btn.querySelector(".spinner").classList.add("hidden");
  }
}

document.addEventListener("DOMContentLoaded", () => {
  const dz = document.getElementById("pdfDropzone");
  document.getElementById("pdfFileInput").onchange = (e) => processUploadedFile(e.target.files?.[0]);
  dz.ondragover = (e) => { e.preventDefault(); dz.classList.add("is-drag"); };
  dz.ondragleave = () => dz.classList.remove("is-drag");
  dz.ondrop = (e) => { e.preventDefault(); dz.classList.remove("is-drag"); processUploadedFile(e.dataTransfer.files?.[0]); };

  document.getElementById("btnAddBlankQ").onclick = () => {
    questions.push(normalizeQuestionItem({ tipe: "pg", pertanyaan: "", opsi: { A: "", B: "", C: "", D: "", E: "" } }));
    renderEditor();
  };

  document.getElementById("btnSavePaketCbt").onclick = savePaketToCbt;

  const params = new URLSearchParams(window.location.search);

  onAuthStateChanged(auth, async (user) => {
    if (!user) { window.location.href = "index.html"; return; }
    currentUser = user;

    try {
      const uSnap = await get(ref(db, `users/${user.uid}`));
      if (!uSnap.exists() || uSnap.val().status === "rejected") {
        window.location.href = "index.html";
        return;
      }
      currentProfile = uSnap.val();
      try {
        const uRef = ref(db, `users/${user.uid}`);
        onDisconnect(ref(db, `users/${user.uid}/sedangOnline`)).set(false);
        await update(uRef, {
          status: "approved",
          sedangOnline: true,
          terakhirAktif: Date.now(),
          halamanAktif: "Buat Soal PDF"
        });
      } catch {}
    } catch (err) {
      showAlert("error", `Gagal memverifikasi akun: ${err?.message || "Periksa koneksi internet."}`);
      return;
    }

    const paketId = params.get("paketId");
    if (paketId) {
      try {
        const metaSnap = await get(ref(db, `bank_soal/${paketId}`));
        if (!metaSnap.exists()) {
          showAlert("error", "Paket soal tidak ditemukan.");
          return;
        }
        const m = metaSnap.val();
        const isAdminUser = currentProfile.role === "admin";
        if (!isAdminUser && m.pembuatUid !== user.uid) {
          showAlert("error", "Anda tidak memiliki izin mengakses paket soal milik akun lain.");
          setTimeout(() => { window.location.href = "dashboard.html"; }, 1200);
          return;
        }

        const [isiSnap, kunciSnap] = await Promise.all([
          get(ref(db, `bank_soal_isi/${paketId}`)),
          get(ref(db, `kunci_jawaban/${paketId}`))
        ]);

        document.getElementById("editPaketId").value = paketId;
        document.getElementById("importerPageTitle").textContent = `Edit: ${m.judul}`;
        document.getElementById("pktJudul").value = m.judul || "";
        document.getElementById("pktMapel").value = m.mapel || "";
        document.getElementById("pktKelas").value = m.kelas || "9";
        const acakEl = document.getElementById("pktAcakSoal");
        if (acakEl) acakEl.value = m.acakSoal ? "ya" : "tidak";
        currentSourceType = m.sumber || "manual";
        const isiList = isiSnap.exists() ? Object.values(isiSnap.val()) : [];
        const kunciObj = kunciSnap.exists() ? kunciSnap.val() : {};
        questions = isiList.map((q, idx) => {
          const kEntry = kunciObj[idx] || kunciObj[String(idx)] || {};
          const kVal = typeof kEntry === "string" ? kEntry : kEntry.kunci;
          return normalizeQuestionItem({
            tipe: q.tipe || kEntry.tipe || "pg",
            wacana: q.wacana || "",
            gambar: q.gambar || "",
            pertanyaan: q.pertanyaan,
            opsi: q.opsi,
            kunci: kVal,
            kunciUraian: kEntry.kunciUraian || "",
            bobot: q.bobot || kEntry.bobot
          });
        });
        renderEditor();
      } catch (err) {
        showAlert("error", `Gagal memuat paket soal: ${err?.message || "Periksa Rules Firebase."}`);
      }
    }
  });
});
