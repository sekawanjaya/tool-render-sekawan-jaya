'use strict';
/* Tool Render Sekawan Jaya v1.4.3 — sumber bersih.
   Aturan inti: mulai bersih (batch tidak dimuat dari sesi lama),
   preview hanya bahan folder lokal sesi ini, klip menutup durasi
   audio penuh tanpa jeda, satu state untuk preview dan render. */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const fmtTime = (s) => { if (!isFinite(s) || s < 0) s = 0; const m = Math.floor(s / 60), d = Math.floor(s % 60); return `${m}:${String(d).padStart(2, '0')}`; };
const fmtClock = (s) => { if (!isFinite(s) || s < 0) s = 0; s = Math.round(s); const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60), d = s % 60;
  return (h ? h + ':' : '') + `${String(m).padStart(h ? 2 : 1, '0')}:${String(d).padStart(2, '0')}`; };
const fmtId = (v, dec = 1) => Number(v || 0).toFixed(dec).replace('.', ',');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function mulberry32(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
function shuffleSeeded(arr, seed) { const r = mulberry32(seed); const a = [...arr]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const fileUrl = (p) => 'sjfile://f/' + encodeURIComponent(p);
async function action(name, args) {
  const res = await fetch('/actions', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: name, args }) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Aksi ${name} gagal`);
  return data;
}
const _toastSeen = new Map();
function toast(msg, err = false, ms = 4200) {
  const now = Date.now();
  if (now - (_toastSeen.get(msg) || 0) < 6000) return; // tidak menumpuk berulang
  _toastSeen.set(msg, now);
  const root = $('#toastRoot');
  while (root.children.length >= 3) root.firstChild.remove();
  const el = document.createElement('div'); el.className = 'toast' + (err ? ' err' : ''); el.textContent = msg;
  root.appendChild(el); setTimeout(() => el.remove(), ms);
}
function modal(html) {
  const root = $('#modalRoot');
  root.innerHTML = `<div class="modal-back"><div class="modal">${html}</div></div>`;
  $('.modal-back', root).addEventListener('click', (e) => { if (e.target.classList.contains('modal-back')) closeModal(); });
  return $('.modal', root);
}
function closeModal() { $('#modalRoot').innerHTML = ''; }

/* ================= Lisensi =================
   Lifetime yang pernah aktif di perangkat ini membuka selamanya,
   termasuk offline dan sesudah update. Keadaan lama bundle sebelumnya
   dikenali dari penyimpanan lokal yang sama (userData tidak berubah). */
const LS_LICENSE = 'sjtr_license_v1';
const LS_DEVICE = 'sjtr_device_code';
const LS_USERCODE = 'sjtr_user_code';
const LS_SEQ = 'sjtr_register_seq';
const LS_REGISTER = 'sjtr_register';
const LS_PROJECTS = 'sjtr_projects';
const LS_ACTIVE_PROJECT = 'sjtr_active_project';
const LS_QUEUE = 'sjtr_render_queue';
const LS_OUTPUT_DIR = 'sjtr_output_dir';
function randHex(bytes) { const a = new Uint8Array(bytes); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); }
function deviceCode() {
  let d = localStorage.getItem(LS_DEVICE);
  if (!d) { d = 'SJ-' + randHex(8).toUpperCase(); localStorage.setItem(LS_DEVICE, d); }
  return d;
}
function requestCode() {
  // Kode Permintaan 10 karakter dua kelompok, paten dari Kode Perangkat.
  const d = deviceCode().replace(/[^A-Z0-9]/gi, '').toUpperCase();
  let h = 0; for (const c of d) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const r = mulberry32(h); let s = '';
  for (let i = 0; i < 10; i++) s += chars[Math.floor(r() * chars.length)];
  return s.slice(0, 5) + '-' + s.slice(5);
}
function scanLegacyLifetime() {
  // Kenali keadaan aktif lama (bundle Space/EXE sebelumnya) tanpa aktivasi ulang.
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); if (!k || k === LS_LICENSE) continue;
      const v = localStorage.getItem(k) || '';
      if (v.length > 20000) continue;
      const low = v.toLowerCase();
      if (low.includes('lifetime') && (low.includes('"aktif"') || low.includes('aktif') && low.includes('license'))) {
        try { const o = JSON.parse(v); if (o && (o.plan === 'lifetime' || o.is_lifetime) && (o.status === 'aktif' || o.status === 'active' || o.ok)) return true; } catch { /* bukan JSON */ }
        if (/"plan"\s*:\s*"lifetime"/.test(low) && /"status"\s*:\s*"(aktif|active)"/.test(low)) return true;
      }
    }
  } catch { /* abaikan */ }
  return false;
}
function loadLicense() {
  try { const o = JSON.parse(localStorage.getItem(LS_LICENSE) || 'null'); if (o) return o; } catch { /* abaikan */ }
  if (scanLegacyLifetime()) {
    const o = { status: 'aktif', plan: 'lifetime', legacy: true, activated_at: new Date().toISOString() };
    localStorage.setItem(LS_LICENSE, JSON.stringify(o));
    return o;
  }
  return null;
}
function saveLicense(o) { if (o) localStorage.setItem(LS_LICENSE, JSON.stringify(o)); else localStorage.removeItem(LS_LICENSE); }
function licenseOpen(lic) {
  if (!lic || lic.status !== 'aktif') return false;
  if (lic.plan === 'lifetime') return true; // selamanya, termasuk offline
  const until = lic.offline_grace_until || lic.expires_at;
  return !until || new Date(until) > new Date();
}

/* ================= State ================= */
const MENUS = [
  ['media', '▦', 'Media'], ['otomatis', '✦', 'Otomatis'], ['judul', '♪', 'Judul Lagu'],
  ['branding', '✎', 'Branding'], ['effects', '◐', 'Effects'],
  ['overlay', '▤', 'Overlay'], ['spectrum', '▥', 'Spectrum'], ['stickers', '★', 'Stickers'],
  ['filters', '◑', 'Filters'], ['transitions', '⇄', 'Transitions'], ['lirik', '♫', 'Auto Lirik'],
  ['mixpro', '♬', 'Mix Pro'], ['antrian', '☰', 'Antrean'],
];
function defaultBatchSettings() {
  return {
    effect: 'none', effectStrength: 50, effectOpacity: 100,
    overlay: 'none', overlayMode: 'auto', overlayStrength: 35, overlayOpacity: 100, overlayX: 50, overlayY: 50, overlaySize: 100,
    filter: 'none', filterStrength: 60, sticker: 'none', stickerX: 82, stickerY: 16, stickerSize: 90, stickerOpacity: 100,
    spectrum: 'bars', spectrumX: 50, spectrumY: 84, spectrumSize: 70, spectrumLine: 'bawah', spectrumOpacity: 100,
    spectrumW: 43, spectrumH: 16, spectrumBars: 48, spectrumThick: 70, spectrumGap: 2,
    spectrumColor1: '#14c8b8', spectrumColor2: '#0ea5e9', spectrumColor3: '#f5b83d', spectrumGlow: 8,
    spectrumBeat: true, spectrumBeatStrength: 60,
    particles: 'none', particlesX: 50, particlesY: 50, particlesSize: 100, particlesOpacity: 70,
    effectMode: 'auto', effectSet: ['jedug'], effectAutoSet: [],
    particles1: { mode:'auto', set:['debu'], type:'debu', count:60, size:100, speed:100, opacity:70, color:'#ffd98a', x:50, y:50 },
    particles2: { mode:'auto', set:['bintang'], type:'none', count:40, size:80, speed:70, opacity:55, color:'#7dd3fc', x:50, y:50 },
    // Judul Lagu dan Branding Text adalah dua hal terpisah.
    title: { enabled: true, mode: 'walking', x: 50, y: 6, size: 30, speed: 90,
      baseColor: '#ffffff', activeColor: '#14c8b8', opacity: 100, showNumber: false, eqBar: true },
    branding: '', brandingMode: 'diam', brandingX: 50, brandingY: 94, brandingSize: 28,
    brandingOpacity: 100, brandingColor: '#ffffff', brandingSpeed: 90,
    logo: { path: '', name: '', x: 88, y: 14, size: 140, opacity: 100 },
    freeText: { text: '', x: 50, y: 50, size: 36, color: '#ffffff', opacity: 100 },
    transition: 'fade', transitionDur: 0.8, transitionMode: 'auto', transitionSet: ['fade','blur','whip','zoom','geser','iris'], speed: 'lambat', style: 'sinematik',
    adjust: { cerah: 0, kontras: 0, saturasi: 0, suhu: 0 },
    mix: { genre: 'umum', bass: 0, vokal: 0, ruang: 10, limiter: -1, applied: false },
    layers: [], lyrics: [], lyricStyle: { size: 34, color: '#ffffff', highlight: '#14c8b8', x: 50, y: 86, mode: 'karaoke', opacity: 100 },
    hidden: {},
  };
}
const S = {
  menu: 'media', license: loadLicense(),
  // Media (L1-L4)
  media: { visualDir: '', visualName: '', visualFiles: [], audioDir: '', audioName: '', audioFiles: [],
    mode: 'L1', visualCount: 4, audioCount: 3, batchCount: 5, l1Style: 'mix', l2Checked: new Set() },
  // Otomatis mandiri (folder & nilai sendiri)
  auto: { visualDir: '', visualName: '', visualFiles: [], audioDir: '', audioName: '', audioFiles: [],
    visualCount: 8, audioCount: 3, batchCount: 5, style: 'sinematik', speed: 'lambat',
    // 'gaya' = ikut gaya template; pilihan lain menimpa gaya itu.
    ovTransition: 'gaya', ovEffect: 'gaya', ovOverlay: 'gaya', ovFilter: 'gaya',
    ovSpectrum: 'gaya', ovSticker: 'gaya', ovTitle: 'gaya', ovBranding: 'gaya', ovBeatFlash: 'gaya', advancedOpen: false },
  output: { orientation: 'landscape', res: 720, fps: 30, bitrateK: 5000, mode: 'VBR', locked: true },
  batches: [], activeBatch: -1, queue: [], selected: null, project: null, // proyek aktif {id,name,createdAt,...}
  playing: false, time: 0, tlZoom: 1,
  groqKey: '', // hanya memori sesi
};
const activeBatch = () => S.batches[S.activeBatch] || null;
const batchSettings = () => { const b = activeBatch(); return b ? b.settings : defaultBatchSettings(); };


/* ================= New Project & metadata unik =================
   Tiap Acak & Susun adalah PROYEK BARU: ID proyek 128-bit baru, nama
   proyek, waktu buat sebenarnya, dan ID metadata unik baru per batch.
   Yang tetap melanjutkan hanya ingatan Sudah Dipakai (sidik jari bahan)
   dan nomor urut global yang naik terus, supaya bahan tidak kepakai
   ulang dan nomor hasil tidak pernah dobel. Proyek lama tersimpan dan
   bisa dibuka lagi tanpa mengubah metadata hasil lamanya. */
function loadProjects() {
  try { const a = JSON.parse(localStorage.getItem(LS_PROJECTS) || '[]'); return Array.isArray(a) ? a : []; }
  catch { return []; }
}
function saveProjects(list) {
  let a = list.slice(-20); // 20 proyek terakhir, yang tertua dibuang bila penuh
  while (a.length) {
    try { localStorage.setItem(LS_PROJECTS, JSON.stringify(a)); return a; }
    catch { a = a.slice(1); } // penyimpanan penuh: buang proyek tertua
  }
  return a;
}
function serializeBatch(b) {
  const a = b.analysis || {};
  return { ...b,
    analysis: { hop: a.hop || 0.02, beats: a.beats || [], beatStrengths: a.beatStrengths || [], jedugBeats: a.jedugBeats || [], onsets: a.onsets || [], phrases: a.phrases || [],
      bpm: a.bpm || 0, duration: a.duration || b.duration, songBoundaries: a.songBoundaries || [],
      envelope: a.envelope ? [...a.envelope].map(v => Math.round(v * 1000) / 1000) : [] },
    segments: b.segments.map(seg => { const { file, ...rest } = seg; return { ...rest, filePath: file.path }; }) };
}
function deserializeBatch(sb) {
  const byPath = new Map([...(sb.visuals || []), ...(sb.songs || [])].map(f => [f.path, f]));
  const a = sb.analysis || {};
  return { ...sb,
    analysis: { ...a, envelope: Float32Array.from(a.envelope || []) },
    segments: (sb.segments || []).map(seg => { const { filePath, ...rest } = seg;
      return { ...rest, file: byPath.get(filePath) || { path: filePath, name: String(filePath).split(/[\\/]/).pop(), kind: 'video', duration: 8 } }; }) };
}
function createProject(batches, sourceLabel) {
  const now = new Date();
  const first = batches[0] || {};
  const songName = first.songs && first.songs[0] ? first.songs[0].name.replace(/\.[^.]+$/, '').slice(0, 36) : '';
  const projNo = parseInt(localStorage.getItem('sjtr_project_seq') || '0', 10) + 1;
  localStorage.setItem('sjtr_project_seq', String(projNo));
  const proj = {
    id: randHex(16), // ID proyek unik 128-bit, baru tiap susun batch
    number: projNo,
    name: `Proyek ${projNo} · ${first.mode || sourceLabel}${songName ? ' · ' + songName : ''}`,
    createdAt: now.toISOString(), // waktu buat sebenarnya
    source: sourceLabel, mode: first.mode || '', batchCount: batches.length,
    userCode: userCode(),
  };
  batches.forEach((b, i) => {
    b.projectId = proj.id; b.projectName = proj.name; b.projectCreatedAt = proj.createdAt;
    b.batchIndex = i + 1;
    b.metadataId = randHex(16); // metadata unik baru per batch proyek ini
  });
  proj.batches = batches.map(serializeBatch);
  const list = loadProjects().filter(p => p.id !== proj.id);
  list.push(proj); saveProjects(list);
  localStorage.setItem(LS_ACTIVE_PROJECT, proj.id);
  const { batches: _b, ...meta } = proj;
  S.project = meta;
  return meta;
}
function persistActiveProject() {
  if (!S.project || !S.batches.length) return;
  const list = loadProjects();
  const i = list.findIndex(p => p.id === S.project.id);
  if (i < 0) return;
  list[i] = { ...list[i], batchCount: S.batches.length, batches: S.batches.map(serializeBatch) };
  saveProjects(list);
}
/* Antrean render tersimpan permanen: job tidak hilang karena aplikasi
   tertutup/muat ulang/crash. Status gagal/selesai tetap tampil dengan
   sebabnya; job yang terputus di tengah render ditandai Gagal dengan
   sebab jelas dan bisa diulangi, bukan lenyap tanpa hasil. */
function persistQueue() {
  try {
    const jobs = S.queue.slice(-30).map(j => {
      const { batch, ...rest } = j;
      return { ...rest, batch: serializeBatch(batch) };
    });
    localStorage.setItem(LS_QUEUE, JSON.stringify(jobs));
  } catch { /* penyimpanan penuh: antrean sesi ini tetap jalan */ }
}
function restoreQueue() {
  let jobs = [];
  try { jobs = JSON.parse(localStorage.getItem(LS_QUEUE) || '[]'); } catch { jobs = []; }
  if (!Array.isArray(jobs) || !jobs.length) return;
  S.queue = jobs.filter(j => j && j.batch).map(j => {
    const job = { ...j, batch: deserializeBatch(j.batch) };
    if (job.status === 'render') {
      job.status = 'gagal'; job.stage = 'Gagal';
      job.message = 'Render terputus sebelum selesai (aplikasi tertutup atau muat ulang). File hasil belum jadi; tekan Ulangi yang Gagal untuk merender ulang job ini.';
    }
    return job;
  });
  persistQueue();
}
async function copyText(text, okMsg) {
  try { await navigator.clipboard.writeText(text); toast(okMsg); return; } catch { /* cadangan di bawah */ }
  const ta = document.createElement('textarea');
  ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
  document.body.appendChild(ta); ta.select();
  let ok = false; try { ok = document.execCommand('copy'); } catch { ok = false; }
  ta.remove();
  toast(ok ? okMsg : 'Salin gagal. Blok teks detail lalu tekan Ctrl+C.', !ok, 8000);
}
function jobErrorDetail(job) {
  return ['Tool Render Sekawan Jaya v1.4.3 — Detail Error Render',
    `Job: ${job.name || '-'}`, `Proyek: ${job.projectName || '-'}`,
    `Status: ${job.status || '-'}`, `Sebab: ${job.message || '-'}`,
    `Output: ${job.outputPath || '-'}`, `Encoder: ${job.encoder || '-'}`,
    `Log: ${job.logPath || '-'}`, '', job.detail || '(detail teknis tidak tersedia)'].join('\n');
}
function openProject(id) {
  const proj = loadProjects().find(p => p.id === id);
  if (!proj) { toast('Proyek itu tidak ditemukan lagi.', true); return false; }
  const batches = (proj.batches || []).map(deserializeBatch);
  if (!batches.length) { toast('Proyek itu tidak punya batch tersimpan.', true); return false; }
  const { batches: _b, ...meta } = proj;
  S.project = meta;
  localStorage.setItem(LS_ACTIVE_PROJECT, proj.id);
  setBatches(batches, proj.name, { existingProject: true });
  toast(`Proyek lama dibuka: ${proj.name}. Metadata hasil lamanya tidak berubah.`);
  return true;
}
function newProject() {
  if (S.batches.length && !confirm('Mulai New Project bersih? Batch sekarang tetap tersimpan sebagai proyek lama dan bisa dibuka lagi dari tombol Proyek.')) return;
  persistActiveProject();
  stopPlayback();
  S.batches = []; S.activeBatch = -1; S.time = 0; S.selected = null; S.project = null;
  localStorage.removeItem(LS_ACTIVE_PROJECT);
  renderBatchChips(); renderTimeline(); renderItemBar(); renderPanel(); updateHeader(); updateTransport(); drawFrame(0);
  toast('New Project bersih. Acak & Susun berikutnya membuat ID proyek dan metadata unik baru. Sudah Dipakai dan nomor urut tetap melanjutkan.');
}
function openProjectList() {
  const list = [...loadProjects()].reverse();
  const m = modal(`<h2>Proyek Tersimpan</h2>
    <p class="note">Tiap Acak &amp; Susun adalah proyek baru dengan ID dan metadata unik. Membuka proyek lama tidak mengubah metadata hasil lamanya.</p>
    ${list.length ? list.map(p => `<div class="kv"><span>${esc(p.name)}<br><small>${new Date(p.createdAt).toLocaleString('id-ID')} · ${p.batchCount} batch · ID ${esc(p.id.slice(0, 8))}…${S.project && S.project.id === p.id ? ' · AKTIF' : ''}</small></span>
      <button class="btn btn-small" data-open-project="${esc(p.id)}">Buka</button></div>`).join('')
      : '<p class="note">Belum ada proyek tersimpan. Acak &amp; Susun batch untuk membuat proyek pertama.</p>'}
    <div class="actions"><button class="btn" id="plClose">Tutup</button>
    <button class="btn btn-primary" id="plNew">＋ New Project</button></div>`);
  $('#plClose', m).onclick = closeModal;
  $('#plNew', m).onclick = () => { closeModal(); newProject(); };
  $$('[data-open-project]', m).forEach(btn => btn.onclick = () => { closeModal(); openProject(btn.dataset.openProject); });
}

/* ================= Folder & durasi ================= */
async function pickFolderInto(target, kinds) {
  if (!window.sj) { toast('Pemilih folder hanya di aplikasi EXE.', true); return; }
  const r = await window.sj.pickFolder(kinds);
  if (!r) return;
  if (kinds.includes('audio') && !kinds.includes('video')) { target.audioDir = r.dir; target.audioName = r.name; target.audioFiles = r.files; target.audioUsedFingerprints = r.usedFingerprints || []; target.audioUsedFiles = r.usedAudioFiles || []; }
  else { target.visualDir = r.dir; target.visualName = r.name; target.visualFiles = r.files; target.visualUsedFingerprints = r.usedFingerprints || []; }
  rememberUsedFingerprints((r.usedFingerprints || []).map(fp => ({ fingerprint: fp })));
  toast(`Folder ${r.name} terkunci: ${r.files.length} bahan siap (Sudah Dipakai tidak terbaca).`);
  probeDurations(r.files);
  renderPanel(); updateHeader();
}
const durationCache = new Map();
function probeDuration(file) {
  if (durationCache.has(file.path)) return Promise.resolve(durationCache.get(file.path));
  return new Promise((resolve) => {
    const el = document.createElement(file.kind === 'audio' ? 'audio' : 'video');
    el.preload = 'metadata'; el.muted = true;
    const done = (d) => { durationCache.set(file.path, d); el.removeAttribute('src'); resolve(d); };
    el.onloadedmetadata = () => done(isFinite(el.duration) ? el.duration : 0);
    el.onerror = () => done(0);
    setTimeout(() => done(durationCache.get(file.path) || 0), 8000);
    el.src = fileUrl(file.path);
  });
}
async function probeDurations(files) {
  const list = files.filter(f => f.kind !== 'image');
  let i = 0;
  const workers = Array.from({ length: 4 }, async () => {
    while (i < list.length) { const f = list[i++]; f.duration = await probeDuration(f); }
  });
  await Promise.all(workers);
  renderPanel(); renderTimeline();
}

/* Analisis energi/beat lagu (sekali per lagu, dipakai gerakan & potongan). */
const analysisCache = new Map();
async function analyzeAudio(file) {
  if (analysisCache.has(file.path)) return analysisCache.get(file.path);
  const fallback = { envelope: new Float32Array(0), hop: 0.02, beats: [], beatStrengths: [], jedugBeats: [], onsets: [], phrases: [], bpm: 0, duration: file.duration || 0 };
  try {
    const buf = await (await fetch(fileUrl(file.path))).arrayBuffer();
    const ctx = new OfflineAudioContext(1, 44100, 44100);
    const audio = await ctx.decodeAudioData(buf);
    const ch = audio.getChannelData(0);
    // Hop 20ms (dulu 100ms): titik beat/jedug tidak lagi meleset
    // sampai 0,1 detik dari kick sebenarnya.
    const hopSec = 0.02, hop = Math.floor(audio.sampleRate * hopSec);
    const frames = Math.floor(ch.length / hop);
    const env = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      let sum = 0; const off = i * hop;
      for (let j = 0; j < hop; j += 4) sum += Math.abs(ch[off + j]);
      env[i] = sum / (hop / 4);
    }
    const sorted = [...env].sort((a, b) => a - b);
    const p98 = sorted[Math.floor(sorted.length * 0.98)] || 0.001;
    for (let i = 0; i < frames; i++) env[i] = Math.min(1.2, env[i] / Math.max(p98, 0.001));
    // Beat = puncak energi sesudah lonjakan (serangan kick), dengan
    // kekuatan 0..1 dari tinggi puncak + besar lonjakan.
    const beats = [], beatStrengths = [];
    for (let i = 3; i < frames - 3; i++) {
      const rise = env[i] - env[i - 3];
      if (env[i] > 0.5 && env[i] >= env[i - 1] && env[i] > env[i + 1] && rise > 0.1) {
        const t = i * hopSec, str = clamp(0.45 * env[i] + 1.6 * rise, 0, 1);
        if (!beats.length || t - beats[beats.length - 1] > 0.24) { beats.push(t); beatStrengths.push(str); }
        else if (str > beatStrengths[beatStrengths.length - 1]) { beats[beats.length - 1] = t; beatStrengths[beatStrengths.length - 1] = str; }
      }
    }
    let bpm = 0;
    if (beats.length > 4) { const gaps = beats.slice(1).map((b, i) => b - beats[i]).sort((a, b) => a - b); bpm = Math.round(60 / gaps[Math.floor(gaps.length / 2)]); }
    // Jedug HANYA di kick/onset kuat: beat berkekuatan tinggi, jarak
    // minimum mengikuti tempo, bukan tiap beat berkala asal.
    const jedugBeats = [];
    beats.forEach((t, i) => {
      if (beatStrengths[i] < 0.55) return;
      const last = jedugBeats[jedugBeats.length - 1];
      if (last && t - last.t < 0.26) { if (beatStrengths[i] > last.s) { last.t = t; last.s = beatStrengths[i]; } return; }
      jedugBeats.push({ t, s: Math.round(beatStrengths[i] * 100) / 100 });
    });
    const onsets = [];
    for (let i = 3; i < frames - 2; i++) {
      const rise = env[i] - env[i - 3];
      if (rise > 0.13 && env[i] > 0.3) {
        const t = i * hopSec;
        if (!onsets.length || t - onsets[onsets.length - 1] > 0.2) onsets.push(t);
      }
    }
    const phrases = [], W = Math.round(0.6 / hopSec);
    for (let i = W; i < frames - W; i += 5) {
      let before = 0, after = 0;
      for (let j = i - W; j < i; j++) before = Math.max(before, env[j]);
      for (let j = i; j < i + W; j++) after = Math.max(after, env[j]);
      if (env[i] < 0.32 && before > 0.55 && after > 0.45) {
        const t = i * hopSec;
        if (!phrases.length || t - phrases[phrases.length - 1] > 2.5) phrases.push(t);
      }
    }
    beats.forEach((bt, i) => { if (i > 0 && i % 8 === 0 && !phrases.some(ph => Math.abs(ph - bt) < 1.5)) phrases.push(bt); });
    phrases.sort((a, b) => a - b);
    const out = { envelope: env, hop: hopSec, beats, beatStrengths, jedugBeats, onsets, phrases, bpm, duration: audio.duration };
    analysisCache.set(file.path, out);
    return out;
  } catch { analysisCache.set(file.path, fallback); return fallback; }
}
const energyAt = (analysis, t) => {
  if (!analysis || !analysis.envelope.length) return 0.5;
  return analysis.envelope[clamp(Math.floor(t / (analysis.hop || 0.1)), 0, analysis.envelope.length - 1)] || 0;
};
/* Denyut jedug: naik tepat di kick kuat, turun halus ~0,25 detik.
   Di bagian tenang/vokal tanpa kick kuat nilainya 0. */
function jedugPulse(analysis, t) {
  const list = (analysis && analysis.jedugBeats) || [];
  let lo = 0, hi = list.length - 1, found = null;
  while (lo <= hi) { const mid = (lo + hi) >> 1; if (list[mid].t <= t) { found = list[mid]; lo = mid + 1; } else hi = mid - 1; }
  if (!found) return 0;
  const dt = t - found.t;
  return dt < 0.4 ? found.s * Math.exp(-dt / 0.09) : 0;
}

/* ================= Susun batch =================
   Bahan dibagi per batch tanpa pengembalian, urutan dalam batch diacak
   lagi, klip visual mempartisi durasi audio penuh (tanpa jeda). */
const SPEED = { lambat: { minClip: 7, trans: 1.1 }, sedang: { minClip: 4.5, trans: 0.7 }, cepat: { minClip: 2.5, trans: 0.4 } };
function shortagePopup(kind, need, have, maxBatch, onReduce) {
  const m = modal(`<div class="big-warn">⚠️</div><h2 style="text-align:center">Bahan ${kind} kurang</h2>
    <div class="kv"><span>Dibutuhkan</span><b>${need}</b></div>
    <div class="kv"><span>Tersedia di folder</span><b>${have}</b></div>
    <div class="kv"><span>Kurang</span><b>${need - have}</b></div>
    <p class="note">Bahan tidak didobelkan dan folder Sudah Dipakai tidak diambil. Kurangi batch jadi ${maxBatch} atau tambah bahan ke folder.</p>
    <div class="actions"><button class="btn" id="spClose">Tambah Bahan</button>
    <button class="btn btn-primary" id="spReduce" ${maxBatch < 1 ? 'disabled' : ''}>Kurangi Batch Jadi ${maxBatch}</button></div>`);
  $('#spClose', m).onclick = closeModal;
  $('#spReduce', m).onclick = () => { closeModal(); onReduce(maxBatch); };
}
/* Analisis gabungan semua lagu batch (beat/onset/frasa/energi dengan
   offset antar lagu), agar potongan lagu ke-2 dan seterusnya juga
   mengikuti audionya sendiri, bukan lagu pertama saja. */
async function analyzeSongs(songs) {
  const parts = [];
  for (const song of songs) parts.push(await analyzeAudio(song));
  const totalFrames = parts.reduce((n, a) => n + a.envelope.length, 0);
  const envelope = new Float32Array(Math.max(1, totalFrames));
  const beats = [], onsets = [], phrases = [], jedugBeats = [], beatStrengths = [];
  let acc = 0, frameOff = 0;
  songs.forEach((song, i) => {
    const a = parts[i];
    envelope.set(a.envelope, frameOff);
    frameOff += a.envelope.length;
    for (const bt of a.beats || []) beats.push(acc + bt);
    for (const bs of a.beatStrengths || []) beatStrengths.push(bs);
    for (const jb of a.jedugBeats || []) jedugBeats.push({ t: acc + jb.t, s: jb.s });
    for (const o of a.onsets || []) onsets.push(acc + o);
    for (const ph of a.phrases || []) phrases.push(acc + ph);
    acc += song.duration || a.duration || 0;
    if (i < songs.length - 1) phrases.push(acc); // batas lagu = batas frasa
  });
  return { envelope, hop: (parts[0] && parts[0].hop) || 0.02, beats, beatStrengths, jedugBeats, onsets, phrases, bpm: parts[0] ? parts[0].bpm : 0,
    duration: acc, songBoundaries: songs.slice(0, -1).reduce((arr, s2) => [...arr, (arr[arr.length - 1] || 0) + (s2.duration || 0)], []) };
}

/* Gaya template Otomatis: ritme potong, gerakan, transisi, efek,
   overlay, filter, spectrum, stiker, judul, branding. Pilihan pengguna
   di panel Otomatis ('gaya' = ikut gaya) menimpa nilai gaya ini. */
const AUTO_STYLES = {
  sinematik: { label: 'Sinematik', clipFactor: 1.25, zoom: 0.10, pan: 0.05, transition: 'fade', transitionDur: 1.1, transPool: ['fade', 'blur', 'lightleak', 'zoom'],
    effect: 'none', effectStrength: 40, overlay: 'letterbox', overlayStrength: 60, filter: 'sinematik', filterStrength: 70,
    particles: 'none', spectrum: 'bars', spectrumLine: 'bawah', spectrumBeatStrength: 45,
    spectrumColor1: '#e8dcc0', spectrumColor2: '#c9a86a', spectrumColor3: '#8a6d3b', sticker: 'none',
    titleMode: 'walking', titleActive: '#e8dcc0', brandingMode: 'diam', beatFlash: 35 },
  beatkuat: { label: 'Beat Kuat', clipFactor: 0.68, zoom: 0.20, pan: 0.08, transition: 'fade', transitionDur: 0.35, transPool: ['zoom', 'whip', 'fade', 'blur', 'geser'],
    effect: 'jedug', effectStrength: 80, overlay: 'vignette', overlayStrength: 45, filter: 'vivid', filterStrength: 65,
    particles: 'none', spectrum: 'bars', spectrumLine: 'center', spectrumBeatStrength: 90,
    spectrumColor1: '#14c8b8', spectrumColor2: '#0ea5e9', spectrumColor3: '#f43f5e', sticker: 'none',
    titleMode: 'walking', titleActive: '#14c8b8', brandingMode: 'walking', beatFlash: 90 },
  lembut: { label: 'Lembut', clipFactor: 1.45, zoom: 0.06, pan: 0.03, transition: 'blur', transitionDur: 1.4, transPool: ['blur', 'fade', 'lightleak'],
    effect: 'none', effectStrength: 30, overlay: 'lightleak', overlayStrength: 35, filter: 'kulit', filterStrength: 55,
    particles: 'debu', spectrum: 'gelombang', spectrumLine: 'bawah', spectrumBeatStrength: 30,
    spectrumColor1: '#fcd9b8', spectrumColor2: '#f9a8d4', spectrumColor3: '#fde68a', sticker: 'none',
    titleMode: 'walking', titleActive: '#f9a8d4', brandingMode: 'memudar', beatFlash: 20 },
  colorful: { label: 'Colorful', clipFactor: 0.9, zoom: 0.14, pan: 0.06, transition: 'fade', transitionDur: 0.55, transPool: ['zoom', 'whip', 'lightleak', 'fade', 'geser'],
    effect: 'colorful', effectStrength: 70, overlay: 'warna', overlayStrength: 30, filter: 'vivid', filterStrength: 80,
    particles: 'debu', spectrum: 'bars', spectrumLine: 'cermin', spectrumBeatStrength: 70,
    spectrumColor1: '#f43f5e', spectrumColor2: '#f59e0b', spectrumColor3: '#22c55e', sticker: 'none',
    titleMode: 'walking', titleActive: '#f59e0b', brandingMode: 'walking', beatFlash: 60 },
  rave: { label: 'Rave', clipFactor: 0.52, zoom: 0.26, pan: 0.10, transition: 'fade', transitionDur: 0.22, transPool: ['zoom', 'whip', 'geser', 'fade', 'blur'],
    effect: 'glitch', effectStrength: 85, overlay: 'grain', overlayStrength: 40, filter: 'neon', filterStrength: 85,
    particles: 'api', spectrum: 'lingkaran', spectrumLine: 'center', spectrumBeatStrength: 100,
    spectrumColor1: '#e879f9', spectrumColor2: '#22d3ee', spectrumColor3: '#a3e635', sticker: 'none',
    titleMode: 'walking', titleActive: '#e879f9', brandingMode: 'walking', beatFlash: 100 },
  blues: { label: 'Blues Tenang', clipFactor: 1.55, zoom: 0.05, pan: 0.025, transition: 'fade', transitionDur: 1.3, transPool: ['fade', 'blur', 'lightleak', 'zoom'],
    effect: 'spotlight', effectStrength: 45, overlay: 'vignette', overlayStrength: 65, filter: 'hangat', filterStrength: 60,
    particles: 'debu', spectrum: 'bars', spectrumLine: 'bawah', spectrumBeatStrength: 35,
    spectrumColor1: '#d6b48a', spectrumColor2: '#b08968', spectrumColor3: '#7c5a36', sticker: 'none',
    titleMode: 'walking', titleActive: '#d6b48a', brandingMode: 'diam', beatFlash: 25 },
};
function applyAutoStyle(settings, styleKey, ov = {}) {
  const g = AUTO_STYLES[styleKey] || AUTO_STYLES.sinematik;
  settings.style = styleKey;
  settings.transition = ov.ovTransition && ov.ovTransition !== 'gaya' ? ov.ovTransition : g.transition;
  settings.transitionDur = g.transitionDur;
  settings.effect = ov.ovEffect && ov.ovEffect !== 'gaya' ? ov.ovEffect : g.effect;
  settings.effectStrength = g.effectStrength;
  settings.overlay = ov.ovOverlay && ov.ovOverlay !== 'gaya' ? ov.ovOverlay : g.overlay;
  settings.overlayStrength = g.overlayStrength;
  settings.filter = ov.ovFilter && ov.ovFilter !== 'gaya' ? ov.ovFilter : g.filter;
  settings.filterStrength = g.filterStrength;
  settings.particles = g.particles;
  settings.spectrum = ov.ovSpectrum && ov.ovSpectrum !== 'gaya' ? ov.ovSpectrum : g.spectrum;
  settings.spectrumLine = g.spectrumLine;
  settings.spectrumBeat = true;
  settings.spectrumBeatStrength = g.spectrumBeatStrength;
  settings.spectrumColor1 = g.spectrumColor1; settings.spectrumColor2 = g.spectrumColor2; settings.spectrumColor3 = g.spectrumColor3;
  settings.sticker = ov.ovSticker && ov.ovSticker !== 'gaya' ? ov.ovSticker : 'none'; // stiker opsional, ditambah sendiri pengguna
  settings.title.enabled = ov.ovTitle === 'sembunyi' ? false : true;
  settings.title.mode = ov.ovTitle === 'diam' ? 'diam' : g.titleMode;
  settings.title.activeColor = g.titleActive;
  settings.brandingMode = ov.ovBranding && ov.ovBranding !== 'gaya' ? ov.ovBranding : g.brandingMode;
  // Beat flash transisi: kilat putih singkat di titik potong beat kuat.
  settings.beatFlash = ov.ovBeatFlash === 'sembunyi' ? false : true;
  settings.beatFlashStrength = ov.ovBeatFlash === 'kuat' ? 100 : ov.ovBeatFlash === 'lembut' ? 35 : g.beatFlash;
  return settings;
}


// Identitas bahan dari sidik jari isi file, bukan hanya nama/path:
// lagu sama yang tersalin dengan nama lain tetap satu lagu.
function fileKey(f) {
  return f.fingerprint ? 'fp:' + f.fingerprint
    : 'path:' + String(f.path || f.name || '').toLowerCase().replace(/\\/g, '/');
}
const LS_USED_FP = 'sjtr_used_fingerprints';
function usedFingerprintSet() {
  try { return new Set(JSON.parse(localStorage.getItem(LS_USED_FP) || '[]')); } catch { return new Set(); }
}
function rememberUsedFingerprints(files) {
  const set = usedFingerprintSet();
  for (const f of files || []) if (f.fingerprint) set.add(f.fingerprint);
  try { localStorage.setItem(LS_USED_FP, JSON.stringify([...set].slice(-20000))); } catch { /* abaikan */ }
}
function dedupeFiles(files, extraUsed = []) {
  const used = usedFingerprintSet();
  for (const fp of extraUsed || []) used.add(fp);
  const seen = new Set(); const out = [];
  for (const f of files) {
    if (/[\\/]sudah dipakai[\\/]/i.test(f.path || '')) continue; // Sudah Dipakai tidak terbaca
    if (f.fingerprint && used.has(f.fingerprint)) continue; // Sudah Dipakai permanen, dicek sidik jari
    const k = fileKey(f);
    if (seen.has(k)) continue;
    seen.add(k); out.push(f);
  }
  return out;
}
async function buildBatches(cfg, source) {
  // cfg: {visualFiles, audioFiles, visualCount, audioCount, batchCount, mode,
  //       style, speed, visualDir, audioDir, l1Style, l2Files}
  // Aturan paten: bahan dibagi per batch TANPA pengembalian. Footage yang
  // sudah dipakai batch sebelumnya tidak dipakai lagi, folder Sudah Dipakai
  // tidak dibaca, bahan kurang = pop-up angka, tidak didobelkan.
  const videos = dedupeFiles(cfg.visualFiles.filter(f => f.kind === 'video'), cfg.visualUsedFingerprints);
  const images = dedupeFiles(cfg.visualFiles.filter(f => f.kind === 'image'), cfg.visualUsedFingerprints);
  // Lagu yang sudah terkunci di antrean render tidak dipakai lagi.
  const queuedKeys = new Set(S.queue.flatMap(j => (j.batch.songs || []).map(fileKey)));
  const audios = dedupeFiles(cfg.audioFiles.filter(f => f.kind === 'audio'), cfg.audioUsedFingerprints)
    .filter(f => !queuedKeys.has(fileKey(f)));
  // Pool pengisi: semua audio yang ada di folder audio (segar, antrean,
  // dan Sudah Dipakai khusus audio). Visual Sudah Dipakai tetap haram.
  const audioPool = [];
  { const seen = new Set();
    for (const f of [...audios,
      ...cfg.audioFiles.filter(f => f.kind === 'audio'),
      ...(cfg.audioUsedFiles || []).filter(f => f.kind === 'audio')]) {
      const k = fileKey(f); if (seen.has(k)) continue; seen.add(k); audioPool.push(f);
    } }
  if (!cfg.visualDir || !cfg.audioDir) { toast('Pilih Folder Visual dan Folder Audio dulu.', true); return null; }
  if (!audioPool.length) { toast('Folder Audio kosong, tidak ada lagu untuk batch.', true); return null; }

  // Jumlah batch efektif per mode.
  let batchCount = Math.max(1, cfg.batchCount || 1);
  if (cfg.mode === 'L2') batchCount = (cfg.l2Files || []).length; // tiap footage tercentang = 1 video
  if (cfg.mode === 'L2' && !batchCount) { toast('Centang footage L2 dulu.', true); return null; }

  // Kebutuhan bahan unik per mode.
  let needVisual = 0, poolVisual = videos;
  if (cfg.mode === 'L1') { needVisual = batchCount; poolVisual = videos; } // tepat 1 footage per batch
  else if (cfg.mode === 'L2') { needVisual = 0; poolVisual = dedupeFiles(cfg.l2Files, cfg.visualUsedFingerprints); cfg = { ...cfg, l2Files: poolVisual }; batchCount = poolVisual.length; }
  else if (cfg.mode === 'L4') { needVisual = cfg.visualCount * batchCount; poolVisual = videos; }
  else if (cfg.mode === 'L3') {
    const wantImg = Math.floor(cfg.visualCount / 2), wantVid = cfg.visualCount - wantImg;
    if (wantVid * batchCount > videos.length) {
      const maxB = Math.floor(videos.length / wantVid);
      shortagePopup('video', wantVid * batchCount, videos.length, maxB, (n) => { cfg.batchCount = n; renderPanel(); });
      return null;
    }
    if (wantImg * batchCount > images.length) {
      const maxB = wantImg ? Math.floor(images.length / wantImg) : batchCount;
      shortagePopup('gambar', wantImg * batchCount, images.length, maxB, (n) => { cfg.batchCount = n; renderPanel(); });
      return null;
    }
    poolVisual = dedupeFiles(cfg.visualFiles, cfg.visualUsedFingerprints);
  } else { // Otomatis
    needVisual = cfg.visualCount * batchCount;
    poolVisual = dedupeFiles(cfg.visualFiles, cfg.visualUsedFingerprints);
  }
  if (!poolVisual.length) { toast('Folder Visual tidak punya bahan yang cocok untuk mode ini.', true); return null; }
  if (needVisual > poolVisual.length) {
    const per = cfg.mode === 'L1' ? 1 : cfg.visualCount;
    const maxB = Math.floor(poolVisual.length / per);
    shortagePopup('visual', needVisual, poolVisual.length, maxB, (n) => { cfg.batchCount = n; renderPanel(); });
    return null;
  }
  const needAudio = cfg.audioCount * batchCount;
  // Audio kurang TIDAK menghentikan batch (perintah pengguna
  // 2027-01-01): kekurangan diisi acak dari audio yang ada di folder
  // sampai permintaan batch terpenuhi persis.
  await probeDurations([...audioPool, ...poolVisual]);
  const seed = (Date.now() % 2147483647) ^ (batchCount * 7919) ^ ((cfg.visualCount || 1) * 104729);
  const rng = mulberry32(seed ^ 0x51ab);
  const freshQueue = shuffleSeeded(audios, seed);
  const useCount = new Map(audioPool.map(f => [fileKey(f), 0]));
  let prevSongKey = '';
  const pickFiller = () => {
    const unallocatedFresh = new Set(freshQueue.map(fileKey));
    let cands = audioPool.filter(f => !unallocatedFresh.has(fileKey(f)));
    if (!cands.length) cands = audioPool;
    if (cands.length > 1) {
      const notPrev = cands.filter(f => fileKey(f) !== prevSongKey);
      if (notPrev.length) cands = notPrev;
    }
    const minUse = Math.min(...cands.map(f => useCount.get(fileKey(f)) || 0));
    const least = cands.filter(f => (useCount.get(fileKey(f)) || 0) === minUse);
    return least[Math.floor(rng() * least.length)];
  };
  const batchSongs = [];
  for (let b = 0; b < batchCount; b++) {
    const songs = [];
    for (let i = 0; i < cfg.audioCount; i++) {
      let f, filler = false;
      if (freshQueue.length) {
        // Segar unik dulu; hindari sama dengan lagu sebelumnya bila bisa.
        let idx = freshQueue.findIndex(x => fileKey(x) !== prevSongKey);
        if (idx < 0) idx = 0;
        f = freshQueue.splice(idx, 1)[0];
      } else { f = pickFiller(); filler = true; }
      useCount.set(fileKey(f), (useCount.get(fileKey(f)) || 0) + 1);
      prevSongKey = fileKey(f);
      songs.push({ ...f, filler, reuseCount: useCount.get(fileKey(f)) });
    }
    batchSongs.push(songs);
  }
  const totalFiller = batchSongs.flat().filter(s => s.filler).length;
  if (totalFiller) toast(`Audio segar kurang: ${needAudio - totalFiller} lagu segar + ${totalFiller} pengisi acak dari folder audio, batch tetap ${batchCount}.`);
  const shuffledVideos = shuffleSeeded(videos, seed ^ 0x9e3779b9);
  const shuffledImages = shuffleSeeded(images, seed ^ 0x85ebca6b);
  const shuffledPool = shuffleSeeded(poolVisual, seed ^ 0x27d4eb2f);
  const batches = [];
  for (let b = 0; b < batchCount; b++) {
    const songs = batchSongs[b];
    let visuals;
    if (cfg.mode === 'L1') {
      visuals = [shuffledVideos[b]]; // tepat 1 footage, unik per batch
    } else if (cfg.mode === 'L2') {
      visuals = [cfg.l2Files[b]]; // tepat footage tercentang ini
    } else if (cfg.mode === 'L3') {
      const wantImg = Math.floor(cfg.visualCount / 2), wantVid = cfg.visualCount - wantImg;
      const vids = shuffledVideos.slice(b * wantVid, (b + 1) * wantVid);
      const imgs = shuffledImages.slice(b * wantImg, (b + 1) * wantImg);
      visuals = shuffleSeeded([...vids, ...imgs], seed + b * 13);
    } else if (cfg.mode === 'L4') {
      visuals = shuffleSeeded(shuffledVideos.slice(b * cfg.visualCount, (b + 1) * cfg.visualCount), seed + b * 17);
    } else {
      visuals = shuffleSeeded(shuffledPool.slice(b * cfg.visualCount, (b + 1) * cfg.visualCount), seed + b * 19);
    }
    const duration = songs.reduce((sum, f) => sum + (f.duration || 0), 0);
    if (duration <= 0) { toast('Durasi lagu belum terbaca. Tunggu sebentar lalu Acak lagi.', true); return null; }
    const analysis = await analyzeSongs(songs);
    const segments = makeSegments(visuals, duration, cfg, seed + b * 101, analysis, songs);
    const settings = defaultBatchSettings();
    settings.style = cfg.style || 'sinematik'; settings.speed = cfg.speed || 'lambat';
    if (cfg.mode === 'Otomatis') applyAutoStyle(settings, settings.style, cfg);
    else settings.transitionDur = SPEED[settings.speed].trans;
    const nb = { id: 'b' + (seed + b), source, mode: cfg.mode || 'Otomatis', songs, visuals, segments, duration,
      audioInfo: { fresh: songs.filter(s => !s.filler).length, filler: songs.filter(s => s.filler).length,
        fillerNames: songs.filter(s => s.filler).map(s => s.name) },
      visualDir: cfg.visualDir, audioDir: cfg.audioDir, settings, analysis, seed: seed + b * 101 };
    assignTransitions(nb); batches.push(nb); assignOverlayAuto(batches); assignEffectParticleAuto(batches); assignBatchVariation(batches);
  }
  // Pagar terakhir: jumlah lagu terpenuhi persis permintaan batch;
  // lagu sama berturut-turut hanya bila pool memang satu lagu.
  const allSongs = batches.flatMap(b => b.songs);
  if (allSongs.length !== needAudio) {
    toast('Jumlah lagu batch tidak terpenuhi, susunan dibatalkan.', true);
    return null;
  }
  return batches;
}
function segmentBounds(duration, count, cfg, analysis) {
  // Batas potong mengikuti frasa/beat lagu, partisi penuh tanpa jeda.
  const speed = SPEED[cfg.speed || 'lambat'];
  const bounds = [0];
  const beats = (analysis && analysis.beats) || [];
  for (let i = 1; i < count; i++) {
    const ideal = (duration / count) * i;
    const prev = bounds[bounds.length - 1];
    let best = ideal, bestScore = -1;
    for (const bt of beats) {
      if (bt < prev + speed.minClip * 0.7 || bt > duration - speed.minClip * 0.5) continue;
      const score = energyAt(analysis, bt) - Math.abs(bt - ideal) / duration;
      if (score > bestScore && Math.abs(bt - ideal) < duration / count * 0.45) { bestScore = score; best = bt; }
    }
    bounds.push(clamp(best, prev + 1.2, duration - 1.2 * (count - i)));
  }
  bounds.push(duration);
  return bounds;
}
function makeSegments(visuals, duration, cfg, seed, analysis, songs) {
  const speed = SPEED[cfg.speed || 'lambat'];
  const r = mulberry32(seed);
  const mk = (file, start, end, extra = {}) => {
    const mid = (start + end) / 2;
    const e = energyAt(analysis, mid);
    return { file, start, end, srcStart: 0, srcDur: file.duration || 0, reverse: false,
      zoomFrom: 1.02 + r() * 0.05, zoomTo: 1.08 + e * 0.14 + r() * 0.05,
      panX: (r() - 0.5) * 0.06, energy: e, ...extra };
  };
  if (cfg.mode === 'L1' || cfg.mode === 'L2') {
    // Satu footage di-looping menutup durasi audio penuh.
    const file = visuals[0];
    const fd = Math.max(0.5, file.duration || 8);
    const style = cfg.mode === 'L2' ? 'mix' : (cfg.l1Style || 'mix');
    const segments = [];
    if (style === 'reverse') {
      // Ping-pong: maju lalu mundur footage yang sama. Potongan maks 6
      // detik agar filter reverse FFmpeg tidak menahan memori besar.
      let t = 0, dir = 1, pos = 0; // pos = posisi di dalam footage
      while (t < duration - 0.01) {
        const room = dir > 0 ? fd - pos : pos;
        const len = Math.min(6, room, duration - t);
        if (len <= 0.05) { dir = -dir; pos = dir > 0 ? 0 : fd; continue; }
        const srcStart = dir > 0 ? pos : pos - len;
        const prev = segments[segments.length - 1];
        const turn = !!prev && prev.reverse !== (dir < 0);
        segments.push(mk(file, t, t + len, { srcStart, reverse: dir < 0,
          zoomFrom: 1.04, zoomTo: 1.04, panX: 0,
          transIn: !prev ? 'none' : turn ? 'fade' : 'none',
          transDur: turn ? 0.35 : 0.04 }));
        pos += dir * len; t += len;
        if (pos >= fd - 0.01) { dir = -1; pos = fd; }
        else if (pos <= 0.01 && dir < 0) { dir = 1; pos = 0; }
      }
      return segments;
    }
    // Mix: footage yang sama dipotong segmen, titik mulai segmen diacak
    // (tidak sama berturut-turut), transisi antar segmen.
    const count = clamp(Math.round(duration / (speed.minClip + 3)), 1, 400);
    const bounds = segmentBounds(duration, count, cfg, analysis);
    let lastBucket = -1;
    return bounds.slice(0, -1).map((start, i) => {
      const end = bounds[i + 1], len = end - start;
      const maxStart = Math.max(0, fd - len);
      let bucket = 0, srcStart = 0;
      if (maxStart > 0.2) {
        do { bucket = Math.floor(r() * 8); } while (Math.abs(bucket - lastBucket) < 2);
        srcStart = ((bucket + 0.5) / 8) * maxStart;
      }
      lastBucket = bucket;
      return mk(file, start, end, { srcStart });
    });
  }
  if (cfg.mode === 'Otomatis') return autoCutSegments(visuals, duration, cfg, seed, analysis, mk, r);
  // L3/L4: tiap visual batch tampil sekali, partisi durasi penuh.
  const count = visuals.length;
  const bounds = segmentBounds(duration, count, cfg, analysis);
  return bounds.slice(0, -1).map((start, i) => mk(visuals[i], start, bounds[i + 1]));
}

/* Auto-cut Otomatis: bahan visual per batch adalah SUMBER, bukan jumlah
   klip. Footage dipotong menjadi klip-klip pendek mengikuti beat,
   onset, energi, dan frasa semua lagu; durasi klip bervariasi (bagian
   kuat dipotong lebih rapat, bagian tenang lebih panjang), zoom in/out
   dan pan bergantian, transisi overlap sesuai energi tanpa hitam,
   tidak ada footage sama berturut-turut. Bahan tidak dipakai ulang
   lintas batch (pembagian di buildBatches); di dalam batch footage
   sumber boleh tampil lagi sebagai klip baru sesudah footage lain. */
function autoCutSegments(visuals, duration, cfg, seed, analysis, mk, r) {
  const g = AUTO_STYLES[cfg.style] || AUTO_STYLES.sinematik;
  const speedBase = { lambat: 6.5, sedang: 4.0, cepat: 2.2 }[cfg.speed || 'lambat'];
  // Batas segmen agar render FFmpeg lagu sangat panjang tetap sanggup:
  // ritme tetap jauh lebih rapat dari segmen raksasa per footage.
  const base = Math.max(speedBase * g.clipFactor, duration / 240);
  const minLen = Math.max(0.9, base * 0.42), maxLen = base * 2.3;
  const beats = (analysis && analysis.beats) || [];
  const onsets = (analysis && analysis.onsets) || [];
  const phrases = (analysis && analysis.phrases) || [];
  const lyricWords = cfg.lyricWords || [];
  const snapPoints = [
    ...phrases.map(t => ({ t, w: 3 })),
    ...beats.map(t => ({ t, w: 2 })),
    ...onsets.map(t => ({ t, w: 1 })),
  ].sort((a, b) => a.t - b.t);
  // Urutan footage: bahan 8-10 detik diprioritaskan, lalu yang paling
  // dekat rentang itu. Acak per putaran, tidak sama berturut-turut.
  const tierOf = (f) => {
    if (f.kind !== 'video') return 2;
    const d = f.duration || 0;
    if (d >= 8 && d <= 10) return 0;
    if (d >= 6 && d <= 14) return 1;
    return 2;
  };
  const makeOrder = (sd) => [0, 1, 2].flatMap(tier =>
    shuffleSeeded(visuals.map((f, i) => i).filter(i => tierOf(visuals[i]) === tier), sd ^ (tier * 7919)));
  let order = makeOrder(seed ^ 0x51ab);
  let orderPos = 0, lastFile = null;
  const nextVisual = () => {
    if (orderPos >= order.length) {
      order = makeOrder((seed ^ (orderPos * 2654435761)) >>> 0);
      if (visuals.length > 1 && visuals[order[0]] === lastFile) [order[0], order[1]] = [order[1], order[0]];
      orderPos = 0;
    }
    const f = visuals[order[orderPos++]];
    lastFile = f;
    return f;
  };
  const segments = [];
  let t = 0, dir = 1;
  while (t < duration - 0.01) {
    // Energi rata-rata jendela berikutnya menentukan rapat potong.
    let eSum = 0, eN = 0;
    for (let dt = 0; dt < base; dt += 0.3) { eSum += energyAt(analysis, t + dt); eN++; }
    const e = eN ? eSum / eN : 0.5;
    let len = clamp(base * (1.38 - 0.78 * e) * (0.88 + r() * 0.28), minLen, maxLen);
    let end = Math.min(duration, t + len);
    if (end < duration - 0.01) {
      // Geser titik potong ke beat/onset/frasa terdekat (frasa menang).
      let best = end, bestScore = -1;
      for (const sp of snapPoints) {
        if (sp.t < t + minLen || sp.t > t + maxLen) continue;
        const score = sp.w + energyAt(analysis, sp.t) * 1.6 - Math.abs(sp.t - end) / base;
        if (score > bestScore) { bestScore = score; best = sp.t; }
      }
      end = best;
      // Jangan memotong di tengah kata vokal bila lirik diketahui.
      for (const w of lyricWords) {
        if (end > w.start + 0.05 && end < w.end - 0.05) { end = Math.min(duration, w.end + 0.05); break; }
      }
      if (duration - end < minLen * 0.8) end = duration; // sisa kecil digabung
    }
    len = end - t;
    const file = nextVisual();
    const fd = Math.max(0.5, file.duration || 8);
    // Segmen diambil dari rentang bahan 8-10 detik: footage panjang
    // dipilih jendela 8-10 detiknya dulu, klip dipotong dari jendela itu
    // mengikuti durasi potongan audio yang cocok.
    const winLen = file.kind === 'video' ? clamp(fd, Math.min(8, fd), 10) : fd;
    // Ambil bagian terbaik: hindari diam/kosong di awal dan akhir footage.
    const margin = file.kind === 'video' && fd > winLen + 1 ? 0.5 : 0;
    const winStart = file.kind === 'video' && fd > winLen
      ? margin + r() * Math.max(0, fd - winLen - margin * 2) : 0;
    const rate0 = e >= 0.42 && segments.length % 2 === 0 ? 0.78 + (1 - e) * 0.18 : e >= 0.42 ? 1.07 : 1;
    const maxStart = Math.max(0, winLen - len * rate0);
    const srcStart = file.kind === 'video' ? winStart + (maxStart > 0.2 ? r() * maxStart : 0) : 0;
    dir = -dir;
    // Gerakan MENYAMBUNG antar klip: zoom akhir klip sebelumnya =
    // zoom awal klip ini, pan berlanjut dari posisi terakhir, jadi
    // tidak ada lompatan skala/posisi di titik potong.
    const prev = segments[segments.length - 1];
    const zoomAmt = Math.max(0.10, g.zoom * (0.8 + e * 1.1));
    const seg = mk(file, t, end, { srcStart });
    seg.zoomFrom = prev ? prev.zoomTo : 1.03;
    // Zoom tidak pernah di-reset mendadak: bila sudah tinggi, klip ini
    // zoom out halus kembali, tetap menyambung dari klip sebelumnya.
    const amt = seg.zoomFrom > 1.16 ? -Math.min(0.08, zoomAmt * 0.5) : zoomAmt;
    seg.zoomPeak = seg.zoomFrom + amt;
    seg.zoomTo = seg.zoomFrom + amt * 0.45;
    const panDir = Math.floor(segments.length / 3) % 2 ? 1 : -1;
    seg.panFrom = prev ? prev.panTo : 0;
    seg.panTo = Math.max(-0.09, Math.min(0.09, seg.panFrom + panDir * g.pan * (0.5 + r() * 0.8)));
    seg.panX = seg.panTo - seg.panFrom;
    // Speed ramp: bagian kuat zoom cepat di awal lalu melambat,
    // bagian tenang zoom perlahan makin cepat.
    seg.rampExp = 0.65; // zoom in halus melambat ke puncak
    // Slowmotion mengikuti beat: klip di bagian kuat diputar lambat
    // (0,55-0,75x) bergantian dengan klip normal/cepat sebagai speed
    // ramp antar klip, tanpa jeda diam.
    seg.slowmo = e >= 0.42 && segments.length % 2 === 0;
    seg.rate = seg.slowmo ? 0.78 + (1 - e) * 0.18 : e >= 0.42 ? 1.07 : 1;
    seg.energy = e;
    // Transisi masuk klip ini: overlap sesuai energi & gaya, tanpa hitam
    // kecuali pengguna sendiri memilih Fade Hitam di panel.
    if (cfg.ovTransition && cfg.ovTransition !== 'gaya') seg.transIn = cfg.ovTransition;
    else {
      const pool = g.transPool || [g.transition];
      const strong = pool.filter(x => ['whip', 'glitch', 'zoom', 'split', 'rotasi'].includes(x));
      const calm = pool.filter(x => ['fade', 'blur', 'lightleak'].includes(x));
      const choices = (e >= 0.55 && strong.length ? strong : calm.length ? calm : pool)
        .filter(x => x !== (segments[segments.length - 1] || {}).transIn);
      seg.transIn = (e >= 0.65 && pool.includes('zoom') && r() < 0.6) ? 'zoom'
        : r() < 0.45 ? 'fade' : (choices[Math.floor(r() * choices.length)] || pool[0]);
    }
    seg.transDur = clamp(g.transitionDur * (1.35 - e * 0.45), 0.32, Math.min(1.8, len / 2)); // overlap cukup panjang = mulus
    seg.srcWindow = [winStart, winStart + winLen];
    seg.srcDur = fd;
    // Beat flash dipasang di titik transisi ke footage lain saat beat
    // di titik potong itu kuat.
    const nearJedug = ((analysis && analysis.jedugBeats) || []).find(jb => Math.abs(jb.t - t) < 0.12);
    seg.flash = segments.length > 0 && !!nearJedug;
    seg.flashStrength = nearJedug ? nearJedug.s : 0;
    segments.push(seg);
    t = end;
  }
  return segments;
}
function setBatches(batches, sourceLabel, opts = {}) {
  // Tiap susun batch = New Project (kecuali membuka proyek lama).
  if (!opts.existingProject && batches.length) createProject(batches, sourceLabel);
  S.batches = batches; S.activeBatch = batches.length ? 0 : -1; S.time = 0; S.selected = null;
  stopPlayback();
  renderBatchChips(); renderTimeline(); renderItemBar(); updateHeader(); drawFrame(0);
  toast(`${batches.length} batch terkunci dari ${sourceLabel}${S.project && !opts.existingProject ? ' · ' + S.project.name + ' (ID ' + S.project.id.slice(0, 8) + '…)' : ''}. Cek tiap batch di timeline, lalu Tambahkan ke Antrean.`);
}

/* ================= Preview =================
   Dua elemen video (sekarang + berikutnya) agar tidak ada jeda kosong.
   Klip gagal dimuat diganti klip lain dari batch yang sama. */
const canvas = () => $('#preview');
const vidA = document.createElement('video'); const vidB = document.createElement('video');
[vidA, vidB].forEach(v => { v.muted = true; v.playsInline = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; });
const imgCache = new Map();
function loadImage(file) {
  if (!imgCache.has(file.path)) { const im = new Image(); im.src = fileUrl(file.path); imgCache.set(file.path, im); }
  return imgCache.get(file.path);
}
let curVid = vidA, nextVid = vidB, curSegIdx = -1, preparedNext = -1;
const snapshotCv = document.createElement('canvas');
const mirrorCv = document.createElement('canvas');
function mirrorSourceCanvas(cv, W, H) {
  if (mirrorCv.width !== W) { mirrorCv.width = W; mirrorCv.height = H; }
  mirrorCv.getContext('2d').drawImage(cv, 0, 0);
  return mirrorCv;
}
let snapshotAt = 0;
function saveSnapshot(cv) {
  const now = performance.now();
  if (now - snapshotAt < 1500) return;
  snapshotAt = now;
  if (snapshotCv.width !== cv.width) { snapshotCv.width = cv.width; snapshotCv.height = cv.height; }
  snapshotCv.getContext('2d').drawImage(cv, 0, 0);
}
function drawSnapshot(ctx, W, H) {
  if (!snapshotCv.width) return false;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.drawImage(snapshotCv, 0, 0);
  ctx.restore();
  return true;
}
const audioEl = document.createElement('audio'); audioEl.preload = 'auto'; audioEl.crossOrigin = 'anonymous';
let audioCtx = null, analyser = null, mixNodes = null, renderDest = null;
function ensureAudioGraph() {
  if (audioCtx) return;
  audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  const src = audioCtx.createMediaElementSource(audioEl);
  const bass = audioCtx.createBiquadFilter(); bass.type = 'lowshelf'; bass.frequency.value = 120;
  const vocal = audioCtx.createBiquadFilter(); vocal.type = 'peaking'; vocal.frequency.value = 2800; vocal.Q.value = 0.8;
  const air = audioCtx.createBiquadFilter(); air.type = 'highshelf'; air.frequency.value = 8000;
  const delay = audioCtx.createDelay(1); delay.delayTime.value = 0.16;
  const fb = audioCtx.createGain(); fb.gain.value = 0.25;
  const wet = audioCtx.createGain(); wet.gain.value = 0.1;
  const comp = audioCtx.createDynamicsCompressor();
  const master = audioCtx.createGain();
  analyser = audioCtx.createAnalyser(); analyser.fftSize = 2048; analyser.smoothingTimeConstant = 0.72;
  src.connect(bass); bass.connect(vocal); vocal.connect(air); air.connect(comp);
  air.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(comp);
  comp.connect(master); master.connect(analyser); analyser.connect(audioCtx.destination);
  renderDest = audioCtx.createMediaStreamDestination(); master.connect(renderDest);
  mixNodes = { bass, vocal, air, wet, comp, master };
  applyMix();
}
function applyMix() {
  if (!mixNodes) return;
  const m = batchSettings().mix;
  const on = m.applied || S.menu === 'mixpro';
  mixNodes.bass.gain.value = on ? m.bass : 0;
  mixNodes.vocal.gain.value = on ? m.vokal : 0;
  mixNodes.air.gain.value = on ? m.bass * 0.3 : 0;
  mixNodes.wet.gain.value = on ? m.ruang / 100 * 0.35 : 0;
  mixNodes.comp.threshold.value = on ? m.limiter - 6 : 0;
  mixNodes.comp.ratio.value = on ? 12 : 1;
}
let songIdx = 0, songOffset = 0;
function batchTimeNow() {
  const b = activeBatch(); if (!b) return 0;
  if (!S.playing) return S.time;
  return clamp(songOffset + (audioEl.currentTime || 0), 0, b.duration);
}
function seekBatch(t) {
  const b = activeBatch(); if (!b) return;
  t = clamp(t, 0, Math.max(0, b.duration - 0.05));
  S.time = t;
  let acc = 0; songIdx = 0; songOffset = 0;
  for (let i = 0; i < b.songs.length; i++) {
    const d = b.songs[i].duration || 0;
    if (t < acc + d || i === b.songs.length - 1) { songIdx = i; songOffset = acc; break; }
    acc += d;
  }
  const src = fileUrl(b.songs[songIdx].path);
  if (audioEl.dataset.path !== b.songs[songIdx].path) { audioEl.src = src; audioEl.dataset.path = b.songs[songIdx].path; }
  audioEl.currentTime = t - songOffset;
  curSegIdx = -1; preparedNext = -1;
  drawFrame(t); updateTransport();
}
audioEl.addEventListener('ended', () => {
  const b = activeBatch(); if (!b) return;
  if (songIdx < b.songs.length - 1) {
    songOffset += b.songs[songIdx].duration || 0; songIdx++;
    audioEl.src = fileUrl(b.songs[songIdx].path); audioEl.dataset.path = b.songs[songIdx].path;
    audioEl.play().catch(() => {});
  } else stopPlayback();
});
let rafId = null, lastDrawAt = 0;
const previewStats = { frames: 0, dropped: 0, drawMs: 0, startedAt: 0 };
// Kualitas preview tersimpan, hanya preview: render akhir tidak berubah.
const PREVIEW_QUALITIES = {
  low: { label: 'Low', scale: 0.34, fps: 15, glow: 0, particles: 0.25, barsCap: 24, blur: false },
  medium: { label: 'Medium', scale: 0.62, fps: 30, glow: 0.6, particles: 0.6, barsCap: 48, blur: true },
  high: { label: 'High', scale: 1, fps: 60, glow: 1, particles: 1, barsCap: 96, blur: true },
};
let previewQuality = localStorage.getItem('sjtr_preview_quality') || 'low';
if (!PREVIEW_QUALITIES[previewQuality]) previewQuality = 'low';
const pq = () => PREVIEW_QUALITIES[previewQuality];
function setPreviewQuality(q) {
  if (!PREVIEW_QUALITIES[q]) return;
  previewQuality = q;
  localStorage.setItem('sjtr_preview_quality', q);
  const sel = $('#previewQuality'); if (sel) sel.value = q;
  drawFrame(S.time);
}
function playLoop(now) {
  if (!S.playing) return;
  rafId = requestAnimationFrame(playLoop);
  // FPS dibatasi sesuai kualitas preview terpilih (Low 15/Medium 30/High 60).
  const frameMs = 1000 / pq().fps;
  if (now && now - lastDrawAt < frameMs - 2) return;
  if (now && lastDrawAt && now - lastDrawAt > frameMs * 2.2) previewStats.dropped++;
  lastDrawAt = now || performance.now();
  const t0 = performance.now();
  const t = batchTimeNow(); S.time = t;
  drawFrame(t); updateTransport(); movePlayhead(t);
  previewStats.frames++; previewStats.drawMs += performance.now() - t0;
}
async function startPlayback() {
  const b = activeBatch(); if (!b) { toast('Belum ada batch. Acak & Susun dulu.', true); return; }
  ensureAudioGraph(); await audioCtx.resume();
  if (S.time >= b.duration - 0.1) seekBatch(0);
  else if (!audioEl.src) seekBatch(S.time);
  S.playing = true; $('#btnPlay').textContent = '❚❚';
  await audioEl.play().catch(() => toast('Audio tidak bisa diputar. Cek file lagunya.', true));
  cancelAnimationFrame(rafId); lastDrawAt = 0; previewStats.frames = 0; previewStats.dropped = 0; previewStats.drawMs = 0; previewStats.startedAt = performance.now(); rafId = requestAnimationFrame(playLoop);
}
function stopPlayback() {
  S.playing = false; audioEl.pause();
  const btn = $('#btnPlay'); if (btn) btn.textContent = '▶';
  [vidA, vidB].forEach(v => v.pause());
}
function segmentAt(b, t) {
  let lo = 0, hi = b.segments.length - 1;
  while (lo <= hi) { const mid = (lo + hi) >> 1; const s = b.segments[mid];
    if (t < s.start) hi = mid - 1; else if (t >= s.end) lo = mid + 1; else return mid; }
  return clamp(lo, 0, b.segments.length - 1);
}
function ensureReverseProxy(file) {
  if (!file || file.kind !== 'video' || file.reverseProxy || file._revReq || !window.sj?.reverseProxy) return;
  file._revReq = true;
  window.sj.reverseProxy(file.path).then((p) => { if (p) { file.reverseProxy = p; curSegIdx = -1; preparedNext = -1; } })
    .catch(() => {}).finally(() => { file._revReq = false; });
}
function prepareVideo(el, seg, localT, force = false) {
  if (seg.file.kind !== 'video') return;
  if (seg.reverse) ensureReverseProxy(seg.file);
  const useProxy = seg.reverse && seg.file.reverseProxy;
  const srcPath = useProxy ? seg.file.reverseProxy : seg.file.path;
  if (el.dataset.path !== srcPath) { el.src = fileUrl(srcPath); el.dataset.path = srcPath; force = true; }
  const dur = seg.file.duration || 0;
  const segLen = seg.end - seg.start;
  const rate = seg.rate || 1;
  let vt = seg.reverse
    ? (useProxy
        ? Math.max(0, dur - ((seg.srcStart || 0) + segLen * rate)) + localT * rate
        : (seg.srcStart || 0) + segLen * rate - localT * rate)
    : (seg.srcStart || 0) + localT * rate;
  if (dur > 0) vt = ((vt % dur) + dur) % dur;
  if (seg.reverse && !useProxy) {
    // Reverse preview benar-benar mundur: elemen dijeda dan di-seek ke
    // frame mundur tiap gambar. Memutar elemen seperti biasa membuat
    // preview maju lalu melompat, bukan ping-pong.
    if (!el.paused) el.pause();
    if (!el.seeking && Math.abs((el.currentTime || 0) - vt) > 0.08) {
      try { el.currentTime = vt; } catch { /* abaikan */ }
    }
    return;
  }
  // Mix/ganti segmen: paksa seek ke titik mulai segmen teracak, jangan
  // meneruskan posisi footage sebelumnya.
  if (force || Math.abs((el.currentTime || 0) - vt) > 0.45) {
    try { el.currentTime = vt; } catch { /* abaikan */ }
  }
  el.playbackRate = rate;
  if (S.playing && el.paused) el.play().catch(() => {});
}
const FILTERS = { none: '', sinematik: 'contrast(1.12) saturate(0.85) sepia(0.25)', danau: 'saturate(1.25) hue-rotate(-12deg) brightness(1.05)',
  alam: 'saturate(1.35) contrast(1.05)', vintage: 'sepia(0.55) contrast(0.92) brightness(1.02)', neon: 'saturate(1.8) contrast(1.2) hue-rotate(18deg)',
  hangat: 'sepia(0.35) saturate(1.2)', dingin: 'hue-rotate(-18deg) saturate(0.9) brightness(1.03)', mono: 'grayscale(1) contrast(1.1)',
  vivid: 'saturate(1.6) contrast(1.12)', kulit: 'sepia(0.18) saturate(1.1) brightness(1.06)', malam: 'brightness(0.82) contrast(1.18) saturate(0.9)' };
function drawCover(ctx, media, W, H, zoom, panX) {
  const mw = media.videoWidth || media.naturalWidth || 0, mh = media.videoHeight || media.naturalHeight || 0;
  if (!mw || !mh) return false;
  const scale = Math.max(W / mw, H / mh) * zoom;
  const w = mw * scale, h = mh * scale;
  ctx.drawImage(media, (W - w) / 2 + panX * W, (H - h) / 2, w, h);
  return true;
}
// Skala preview mengikuti kualitas terpilih, render tetap penuh.
function drawFrame(t) {
  const cv = canvas(); const ctx = cv.getContext('2d');
  const { w: W, h: H } = outputSize();
  const pScale = pq().scale;
  const pw = Math.round(W * pScale), ph = Math.round(H * pScale);
  if (cv.width !== pw || cv.height !== ph) { cv.width = pw; cv.height = ph; }
  ctx.setTransform(pScale, 0, 0, pScale, 0, 0);
  const b = activeBatch();
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  $('#previewEmpty').style.display = b ? 'none' : 'block';
  if (!b) return;
  const st = b.settings;
  if (b.segments.some(sg => sg.reverse)) ensureReverseProxy(b.visuals[0]);
  const idx = segmentAt(b, t);
  const seg = b.segments[idx];
  const segT = (t - seg.start) / Math.max(0.001, seg.end - seg.start);
  if (idx !== curSegIdx) {
    // Tukar elemen: yang sudah disiapkan jadi utama, siapkan berikutnya.
    if (preparedNext === idx) { [curVid, nextVid] = [nextVid, curVid]; }
    curSegIdx = idx; preparedNext = -1;
  }
  prepareVideo(curVid, seg, t - seg.start, seg._preparedIdx !== idx); seg._preparedIdx = idx;
  const next = b.segments[idx + 1];
  if (next && preparedNext !== idx + 1 && seg.end - t < 2.5) { prepareVideo(nextVid, next, 0); preparedNext = idx + 1; }
  const zoom = seg.zoomPeak
    ? (segT < 0.7
      ? seg.zoomFrom + (seg.zoomPeak - seg.zoomFrom) * Math.pow(segT / 0.7, seg.rampExp || 0.45)
      : seg.zoomPeak + (seg.zoomTo - seg.zoomPeak) * ((segT - 0.7) / 0.3))
    : seg.zoomFrom + (seg.zoomTo - seg.zoomFrom) * Math.pow(segT, seg.rampExp || 1);
  const beatPulse = st.spectrumBeat ? jedugPulse(b.analysis, t) * st.spectrumBeatStrength / 100 * 0.035 : 0;
  ctx.save();
  const adj = st.adjust;
  ctx.filter = [FILTERS[st.filter] || '', `brightness(${1 + adj.cerah / 100}) contrast(${1 + adj.kontras / 100}) saturate(${1 + adj.saturasi / 100}) sepia(${Math.max(0, adj.suhu) / 200})`].join(' ');
  let drawn = false;
  const panNow = (seg.panFrom ?? 0) + ((seg.panTo ?? seg.panX ?? 0) - (seg.panFrom ?? 0)) * segT;
  if (seg.file.kind === 'image') drawn = drawCover(ctx, loadImage(seg.file), W, H, zoom + beatPulse, panNow);
  else drawn = drawCover(ctx, curVid, W, H, zoom + beatPulse, panNow);
  ctx.restore();
  if (drawn) saveSnapshot(cv);
  else if (!drawSnapshot(ctx, W, H)) {
    // Frame pertama belum siap: latar gelap bergradasi, bukan hitam kosong.
    const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#101826'); g.addColorStop(1, '#05070c');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  // Transisi antar klip (fade lembut mengikuti kecepatan terpilih)
  const transType = (next && next.transIn) || st.transition;
  const transDur = Math.min((next && next.transDur) || st.transitionDur, (seg.end - seg.start) / 2);
  if (next && transType !== 'none' && seg.end - t < transDur) {
    const p = 1 - (seg.end - t) / transDur;
    ctx.save(); ctx.globalAlpha = transType === 'fadehitam' ? 0 : p;
    const drawNext = (zoom, pan) => {
      if (next.file.kind === 'image') drawCover(ctx, loadImage(next.file), W, H, zoom, pan);
      else drawCover(ctx, nextVid, W, H, zoom, pan);
    };
    if (transType === 'whip') {
      // Whip diagonal: klip berikut meluncur masuk dengan blur arah.
      ctx.filter = pq().blur ? `blur(${Math.sin(p * Math.PI) * 10}px)` : 'none';
      drawNext(next.zoomFrom + 0.06, (1 - p) * 0.35);
    } else if (transType === 'split') {
      // Split mirror: irisan vertikal klip berikut membuka dari tengah.
      const slices = 6;
      for (let i2 = 0; i2 < slices; i2++) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(W * i2 / slices, 0, W / slices * p, H);
        ctx.clip();
        drawNext(next.zoomFrom, 0);
        ctx.restore();
      }
    } else if (transType === 'glitch') {
      drawNext(next.zoomFrom, 0);
      ctx.globalAlpha = Math.sin(p * Math.PI) * 0.5;
      ctx.fillStyle = 'rgba(255,60,80,0.5)';
      for (let i2 = 0; i2 < 4; i2++) ctx.fillRect((Math.sin(i2 * 37 + p * 9) * 18), H * (i2 + 0.5) / 4, W, 5);
      ctx.fillStyle = 'rgba(60,220,255,0.5)';
      for (let i2 = 0; i2 < 4; i2++) ctx.fillRect((Math.cos(i2 * 53 + p * 7) * 18), H * (i2 + 0.25) / 4, W, 4);
    } else if (transType === 'zoom') {
      drawNext(next.zoomFrom + (1 - p) * 0.55, 0);
    } else if (transType === 'rotasi') {
      // Dutch roll: klip berikut masuk sambil berputar melurus.
      ctx.translate(W / 2, H / 2);
      ctx.rotate((1 - p) * -0.14);
      ctx.translate(-W / 2, -H / 2);
      drawNext(next.zoomFrom + 0.12, 0);
    } else if (transType === 'geser' || transType === 'cover') {
      drawNext(next.zoomFrom, (1 - p) * 0.5);
    } else if (transType === 'uncover') {
      ctx.globalAlpha = 1; drawNext(next.zoomFrom, 0);
      ctx.save(); ctx.beginPath(); ctx.rect(p * W, 0, W, H); ctx.clip();
      if (seg.file.kind === 'image') drawCover(ctx, loadImage(seg.file), W, H, zoom, 0); else drawCover(ctx, curVid, W, H, zoom, 0);
      ctx.restore();
    } else if (transType === 'iris' || transType === 'clock' || transType === 'radial') {
      ctx.save(); ctx.beginPath();
      if (transType === 'iris') ctx.arc(W/2, H/2, p * Math.hypot(W,H)/2, 0, 7);
      else { ctx.moveTo(W/2,H/2); ctx.arc(W/2,H/2,Math.hypot(W,H)/2,-Math.PI/2,-Math.PI/2+p*Math.PI*2); ctx.closePath(); }
      ctx.clip(); ctx.globalAlpha = 1; drawNext(next.zoomFrom, 0); ctx.restore();
    } else if (transType === 'wipediag') {
      ctx.save(); ctx.beginPath(); const d = p * (W + H);
      ctx.moveTo(0,0); ctx.lineTo(Math.min(d,W),0); ctx.lineTo(Math.max(0,d-H),H); ctx.lineTo(0,H); ctx.closePath();
      ctx.clip(); ctx.globalAlpha = 1; drawNext(next.zoomFrom, 0); ctx.restore();
    } else if (transType === 'pixelize') {
      drawNext(next.zoomFrom, 0);
      ctx.globalAlpha = Math.sin(p*Math.PI)*0.6; ctx.fillStyle='rgba(255,255,255,0.25)';
      const cell = 8 + Math.sin(p*Math.PI)*40;
      for(let x=0;x<W;x+=cell) for(let y=0;y<H;y+=cell) if(((x+y)/cell)%2<1) ctx.fillRect(x,y,cell,cell);
    } else if (transType === 'squeeze') {
      ctx.save(); ctx.translate(W/2,0); ctx.scale(Math.max(0.05,p),1); ctx.translate(-W/2,0);
      ctx.globalAlpha = 1; drawNext(next.zoomFrom, 0); ctx.restore();
    } else if (transType === 'lightleak') {
      drawNext(next.zoomFrom, 0);
      const lg = ctx.createRadialGradient(W * 0.85, H * 0.95, 10, W * 0.85, H * 0.95, W * 0.8);
      lg.addColorStop(0, `rgba(255,190,100,${Math.sin(p * Math.PI) * 0.75})`);
      lg.addColorStop(1, 'rgba(255,190,100,0)');
      ctx.globalAlpha = 1; ctx.fillStyle = lg; ctx.fillRect(0, 0, W, H);
    } else drawNext(next.zoomFrom, 0);
    ctx.restore();
    if (transType === 'fadehitam') { ctx.fillStyle = `rgba(0,0,0,${Math.sin(p * Math.PI) * 0.9})`; ctx.fillRect(0, 0, W, H); }
    if (transType === 'blur' && pq().blur) { ctx.save(); ctx.filter = `blur(${Math.sin(p * Math.PI) * 6}px)`; ctx.globalAlpha = 0.35; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(cv, 0, 0); ctx.restore(); }
  }
  // Beat flash transisi: kilat singkat tepat sesudah titik potong.
  if (st.beatFlash !== false && seg.flash && t - seg.start < 0.22) {
    const fa = (1 - (t - seg.start) / 0.22) * 0.55 *
      clamp((st.beatFlashStrength ?? 60) / 100, 0, 1) * clamp(seg.flashStrength ?? 0.7, 0, 1);
    ctx.fillStyle = `rgba(255,255,255,${fa.toFixed(3)})`;
    ctx.fillRect(0, 0, W, H);
  }
  drawOverlayEffect(ctx, W, H, st, t, b);
  if (!st.hidden.spectrum) drawSpectrum(ctx, W, H, st, t, b);
  if (!st.hidden.logo) drawLogo(ctx, W, H, st);
  if (!st.hidden.sticker) drawSticker(ctx, W, H, st, t, b);
  if (!st.hidden.judul) drawTitle(ctx, W, H, st, t, b);
  if (!st.hidden.branding) drawBranding(ctx, W, H, st, t, b);
  if (!st.hidden.teks) drawFreeText(ctx, W, H, st);
  if (!st.hidden.lirik) drawLyrics(ctx, W, H, st, t);
  drawSelection(ctx, W, H, st, b);
}
function drawOverlayEffect(ctx, W, H, st, t, b) {
  const e = jedugPulse(b.analysis, t); // denyut hanya di kick kuat
  if (st.overlay !== 'none' && !st.hidden.overlay) {
    const a = st.overlayStrength / 100 * (st.overlayOpacity ?? 100) / 100;
    if (st.overlay === 'vignette') { const g = ctx.createRadialGradient(W/2, H/2, H*0.35, W/2, H/2, H*0.95); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${0.75*a})`); ctx.fillStyle = g; ctx.fillRect(0,0,W,H); }
    if (st.overlay === 'lightleak') { const g = ctx.createRadialGradient(W*0.85, H*0.1, 10, W*0.85, H*0.1, W*0.7); g.addColorStop(0, `rgba(255,180,90,${0.55*a})`); g.addColorStop(1, 'rgba(255,180,90,0)'); ctx.fillStyle = g; ctx.fillRect(0,0,W,H); }
    if (st.overlay === 'grain' && previewQuality !== 'low') { const r = mulberry32(Math.floor(t * 12) + 7); ctx.fillStyle = `rgba(255,255,255,${0.16*a})`; for (let i=0;i<260;i++) ctx.fillRect(r()*W, r()*H, 1.6, 1.6); }
    if (st.overlay === 'letterbox') { ctx.fillStyle = '#000'; const bh = H * 0.09 * a + H * 0.02; ctx.fillRect(0,0,W,bh); ctx.fillRect(0,H-bh,W,bh); }
    if (st.overlay === 'warna') { ctx.fillStyle = `rgba(20,120,200,${0.18*a})`; ctx.fillRect(0,0,W,H); }
    if (['bokeh','cahaya','asap','hujan','salju','api','debum','neon'].includes(st.overlay)) {
      const r = mulberry32(4242); ctx.save(); ctx.globalAlpha = Math.min(1,a+0.25);
      if (st.overlay==='asap') { ctx.fillStyle='rgba(220,225,235,0.16)'; for(let i=0;i<7;i++){const y=H*(0.25+0.1*i)+Math.sin(t*0.4+i)*14;ctx.beginPath();ctx.ellipse(W/2+Math.sin(t*0.3+i)*60,y,W*0.55,34,0,0,7);ctx.fill();} }
      else if (st.overlay==='neon') { ctx.strokeStyle='rgba(34,211,238,0.85)';ctx.lineWidth=3;ctx.shadowColor='#e879f9';ctx.shadowBlur=14;ctx.strokeRect(14,14,W-28,H-28); }
      else if (st.overlay==='hujan') { ctx.strokeStyle='rgba(165,220,255,0.65)';ctx.lineWidth=1.4;for(let i=0;i<110;i++){const x=(r()*W+t*90)%W,y=(r()*H+t*520)%H;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x-5,y+16);ctx.stroke();} }
      else { const col={bokeh:'rgba(253,230,138,',cahaya:'rgba(255,255,255,',salju:'rgba(255,255,255,',api:'rgba(255,150,60,',debum:'rgba(251,191,36,'}[st.overlay];
        for(let i=0;i<70;i++){const bx=r()*W,by=r()*H,sp=10+r()*36;const y=st.overlay==='api'?(by-t*sp)%H:(by+t*sp*0.6)%H;
        ctx.fillStyle=col+(st.overlay==='bokeh'?0.20:0.8)+')';ctx.beginPath();ctx.arc(bx+Math.sin(t+i)*9,y<0?y+H:y,(st.overlay==='bokeh'?10+r()*26:1.4+r()*2.6),0,7);ctx.fill();} }
      ctx.restore(); }
  }
  if (!st.hidden.effect) {
    const a = st.effectStrength / 100 * (st.effectOpacity ?? 100) / 100;
    for (const fx of activeEffects(st)) {
    if (fx === 'flash' && e > 0.55) { ctx.fillStyle = `rgba(255,255,255,${(e-0.82)*2.2*a})`; ctx.fillRect(0,0,W,H); }
    if (fx === 'glitch' && e > 0.6) { const r = mulberry32(Math.floor(t*24)); for (let i=0;i<5;i++){ const y=r()*H; ctx.fillStyle=`rgba(${r()>0.5?'255,60,80':'60,220,255'},${0.35*a})`; ctx.fillRect((r()-0.5)*30*a, y, W, 3+r()*8);} }
    if (fx === 'jedug') { ctx.fillStyle = `rgba(20,200,184,${0.10*a*e})`; ctx.fillRect(0,0,W,H); }
    if (fx === 'colorful' || fx === 'hue') { const hue = (t*40)%360; ctx.fillStyle = `hsla(${hue},90%,60%,${0.14*a})`; ctx.fillRect(0,0,W,H); }
    if (fx === 'spotlight' || fx === 'bluredge') { const g = ctx.createRadialGradient(W/2,H/2,10,W/2,H/2,H*0.8); g.addColorStop(0,`rgba(255,240,200,${0.28*a})`); g.addColorStop(1,'rgba(0,0,0,0.35)'); ctx.fillStyle=g; ctx.fillRect(0,0,W,H); }
    if (fx === 'shake' && e > 0.6) { ctx.fillStyle=`rgba(249,115,22,${0.08*a*e})`; ctx.fillRect(0,0,W,H); }
    if (fx === 'pulse') { ctx.fillStyle=`rgba(34,211,238,${0.09*a*e})`; ctx.fillRect(0,0,W,H); }
    if (fx === 'chromatic') { ctx.fillStyle=`rgba(255,0,76,${0.10*a})`; ctx.fillRect(-6,0,W,H); ctx.fillStyle=`rgba(0,229,255,${0.10*a})`; ctx.fillRect(6,0,W,H); }
    if (fx === 'mirror' || fx === 'kaleido') {
      // Cermin sungguhan seperti render, BUKAN garis pemisah tengah.
      const src = mirrorSourceCanvas(ctx.canvas, W, H);
      ctx.save(); ctx.globalAlpha = a;
      const hw = W / 2, hh = H / 2;
      ctx.save(); ctx.translate(W, 0); ctx.scale(-1, 1);
      ctx.drawImage(src, 0, 0, hw, H, 0, 0, hw, H); ctx.restore();
      if (fx === 'kaleido') {
        ctx.save(); ctx.translate(0, H); ctx.scale(1, -1);
        ctx.drawImage(src, 0, 0, W, hh, 0, 0, W, hh); ctx.restore();
        ctx.save(); ctx.translate(W, H); ctx.scale(-1, -1);
        ctx.drawImage(src, 0, 0, hw, hh, 0, 0, hw, hh); ctx.restore();
      }
      ctx.restore();
    }
    if (fx === 'strobe' && Math.floor(t*6)%2===0) { ctx.fillStyle=`rgba(255,255,255,${0.10*a})`; ctx.fillRect(0,0,W,H); }
    if (fx === 'sharpen') { ctx.fillStyle=`rgba(226,232,240,${0.05*a})`; ctx.fillRect(0,0,W,H); }
    if (fx === 'satpulse') { ctx.fillStyle=`hsla(${320+40*Math.sin(t*3)},95%,60%,${0.16*a*e})`; ctx.fillRect(0,0,W,H); }
    }
  }
  if (!st.hidden.particles) { ensureParticles(st);
    const cols={debu:'255,217,138',salju:'255,255,255',api:'255,160,60',bintang:'255,240,180',gelembung:'160,220,255',daun:'140,220,140',confetti:'244,114,182',neon:'34,211,238',hujancahaya:'190,230,255'};
    [st.particles1,st.particles2].forEach((p,pi)=>{
      const types=(p.mode==='multi'?p.set:[p.type]).filter(x=>x&&x!=='none'); if(!types.length)return;
      const r=mulberry32(1234+pi*999); const n=Math.round((p.count||60)*pq().particles);
      ctx.save(); ctx.globalAlpha=(p.opacity??70)/100;
      const ox=((p.x??50)-50)/100*W, oy=((p.y??50)-50)/100*H;
      ctx.translate(W/2+ox,H/2+oy); ctx.scale((p.size||100)/100,(p.size||100)/100); ctx.translate(-W/2,-H/2);
      for(let i=0;i<n;i++){ const type=types[i%types.length]; const bx=r()*W,by=r()*H,sp=(12+r()*30)*(p.speed||100)/100;
        const up=['api','gelembung','bintang'].includes(type);
        const y=up?(by-t*sp)%H:(by+t*sp)%H;
        ctx.fillStyle=`rgba(${cols[type]||'255,255,255'},0.9)`;
        if(type==='confetti') ctx.fillRect(bx+Math.sin(t+i)*8,y<0?y+H:y,5,3);
        else if(type==='daun'){ctx.beginPath();ctx.ellipse(bx+Math.sin(t+i)*12,y<0?y+H:y,5,2.6,t+i,0,7);ctx.fill();}
        else{ctx.beginPath();ctx.arc(bx+Math.sin(t+i)*8,y<0?y+H:y,type==='gelembung'?3+r()*4:1.4+r()*2.2,0,7);ctx.fill();} }
      ctx.restore(); });
  }

  // Lapisan tambahan pengguna: berlapis, masing-masing opacity/posisi/ukuran.
  for (const l of (st.layers || [])) {
    if (!l || l.hidden) continue;
    const a = clamp(l.opacity ?? 100, 0, 100) / 100;
    const lx = (l.x ?? 50) / 100 * W, ly = (l.y ?? 50) / 100 * H;
    const lsize = clamp(l.size ?? 100, 10, 300) / 100;
    ctx.save(); ctx.globalAlpha = a;
    if (l.kind === 'effect') {
      if (l.type === 'colorful') { ctx.fillStyle = `hsla(${(t*40)%360},90%,60%,0.16)`; ctx.fillRect(0,0,W,H); }
      else if (l.type === 'flash' && e > 0.55) { ctx.fillStyle = `rgba(255,255,255,${(e-0.82)*2.2})`; ctx.fillRect(0,0,W,H); }
      else if (l.type === 'glitch' && e > 0.6) { const r = mulberry32(Math.floor(t*24)+99); for (let i=0;i<5;i++){ ctx.fillStyle = i%2?'rgba(255,60,80,0.35)':'rgba(60,220,255,0.35)'; ctx.fillRect((r()-0.5)*30, r()*H, W, 3+r()*8);} }
      else if (l.type === 'jedug') { ctx.fillStyle = `rgba(20,200,184,${0.10*e})`; ctx.fillRect(0,0,W,H); }
      else if (l.type === 'spotlight') { const g = ctx.createRadialGradient(lx,ly,10,lx,ly,H*0.8*lsize); g.addColorStop(0,'rgba(255,240,200,0.30)'); g.addColorStop(1,'rgba(0,0,0,0.35)'); ctx.fillStyle=g; ctx.fillRect(0,0,W,H); }
    } else if (l.kind === 'overlay') {
      if (l.type === 'vignette') { const g = ctx.createRadialGradient(lx,ly,H*0.3,H*0.95,0,0); const g2 = ctx.createRadialGradient(lx,ly,H*0.3,lx,ly,H*0.95); g2.addColorStop(0,'rgba(0,0,0,0)'); g2.addColorStop(1,'rgba(0,0,0,0.75)'); ctx.fillStyle=g2; ctx.fillRect(0,0,W,H); }
      else if (l.type === 'lightleak') { const g = ctx.createRadialGradient(lx,ly,10,lx,ly,W*0.7*lsize); g.addColorStop(0,'rgba(255,180,90,0.55)'); g.addColorStop(1,'rgba(255,180,90,0)'); ctx.fillStyle=g; ctx.fillRect(0,0,W,H); }
      else if (l.type === 'grain') { const r = mulberry32(Math.floor(t*12)+31); ctx.fillStyle='rgba(255,255,255,0.16)'; for (let i=0;i<260;i++) ctx.fillRect(r()*W,r()*H,1.6,1.6); }
      else if (l.type === 'letterbox') { ctx.fillStyle='#000'; const bh=H*0.09*lsize; ctx.fillRect(0,0,W,bh); ctx.fillRect(0,H-bh,W,bh); }
      else if (l.type === 'warna') { ctx.fillStyle='rgba(20,120,200,0.20)'; ctx.fillRect(0,0,W,H); }
      else { ctx.fillStyle='rgba(255,220,150,0.14)'; ctx.fillRect(0,0,W,H); }
    } else if (l.kind === 'filter') {
      const cols = { sinematik:'rgba(120,80,40,0.14)', danau:'rgba(20,160,180,0.14)', alam:'rgba(40,180,80,0.12)', vintage:'rgba(180,130,60,0.16)', neon:'rgba(200,40,220,0.14)', hangat:'rgba(255,140,40,0.14)', dingin:'rgba(60,120,255,0.14)', mono:'rgba(128,128,128,0.25)', vivid:'rgba(255,80,160,0.12)', malam:'rgba(10,10,40,0.25)' };
      ctx.fillStyle = cols[l.type] || 'rgba(255,255,255,0.08)'; ctx.fillRect(0,0,W,H);
    } else if (l.kind === 'partikel') {
      const r = mulberry32(777); ctx.fillStyle = l.type==='api'?'rgba(255,160,60,0.9)':l.type==='salju'?'rgba(255,255,255,0.9)':'rgba(255,217,138,0.9)';
      for (let i=0;i<70;i++){ const bx=r()*W, by=r()*H, sp=12+r()*30; const y=l.type==='api'?(by-t*sp)%H:(by+t*sp)%H; ctx.beginPath(); ctx.arc(bx+Math.sin(t+i)*8, y<0?y+H:y, (1.4+r()*2.2)*lsize, 0, 7); ctx.fill(); }
    } else if (l.kind === 'sticker') {
      const size = clamp(l.size ?? 90, 24, 260); const bw=size*2.3, bh=size*0.72;
      ctx.fillStyle='rgba(15,118,110,0.88)'; ctx.beginPath(); ctx.roundRect(lx-bw/2, ly-bh/2, bw, bh, bh/2); ctx.fill();
      ctx.fillStyle='#fff'; ctx.font=`700 ${Math.max(13,size*0.34)}px sans-serif`; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.fillText((STICKERS[l.type]||[])[1] || l.type || 'Stiker', lx, ly);
    } else if (l.kind === 'teks') {
      const size = clamp(l.size ?? 36, 10, 120);
      ctx.font=`700 ${size}px sans-serif`; ctx.textAlign='center'; ctx.textBaseline='middle';
      ctx.strokeStyle='rgba(0,0,0,0.75)'; ctx.lineWidth=4; ctx.strokeText(l.text||'', lx, ly);
      ctx.fillStyle=l.color||'#fff'; ctx.fillText(l.text||'', lx, ly);
    } else if (l.kind === 'spectrum') {
      const bands = spectrumBands(b, t, 32); const sw=W*0.43*lsize, sh=H*0.16*lsize;
      const grad=ctx.createLinearGradient(lx-sw/2,0,lx+sw/2,0); grad.addColorStop(0,'#14c8b8'); grad.addColorStop(0.5,'#0ea5e9'); grad.addColorStop(1,'#f5b83d');
      ctx.fillStyle=grad; const slot=sw/bands.length;
      bands.forEach((v,i)=>{ const bh=Math.max(2,v*sh); ctx.fillRect(lx-sw/2+i*slot, ly-bh, Math.max(1,slot*0.7), bh); });
    }
    ctx.restore();
  }
}
function ensureSpec(st) {
  // Batch lama (sebelum v1.3.7) belum punya lebar/tinggi/jumlah bar:
  // turunkan dari spectrumSize lama agar tampilan tidak berubah tiba-tiba.
  const size = st.spectrumSize ?? 70;
  if (st.spectrumW == null) st.spectrumW = Math.round(62 * size / 100);
  if (st.spectrumH == null) st.spectrumH = Math.round(20 * size / 100 + 2);
  if (st.spectrumBars == null) st.spectrumBars = 48;
  if (st.spectrumThick == null) st.spectrumThick = 70;
  if (st.spectrumGap == null) st.spectrumGap = 2;
  if (!st.spectrumColor1) st.spectrumColor1 = '#14c8b8';
  if (!st.spectrumColor2) st.spectrumColor2 = '#0ea5e9';
  if (!st.spectrumColor3) st.spectrumColor3 = '#f5b83d';
  if (st.spectrumGlow == null) st.spectrumGlow = 8;
  return st;
}
function specDims(st, W, H) {
  ensureSpec(st);
  return { w: clamp(st.spectrumW, 5, 98) / 100 * W, h: clamp(st.spectrumH, 3, 70) / 100 * H };
}
function spectrumBands(b, t, n) {
  const N = clamp(Math.round(n || 48), 4, 128); const bands = new Float32Array(N);
  if (analyser && S.playing) {
    const data = new Uint8Array(analyser.frequencyBinCount);
    analyser.getByteFrequencyData(data);
    for (let i = 0; i < N; i++) {
      // Normalisasi per pita log: kiri, tengah, kanan semua bergerak.
      const f0 = Math.floor(Math.pow(i / N, 1.6) * data.length * 0.72);
      const f1 = Math.max(f0 + 1, Math.floor(Math.pow((i + 1) / N, 1.6) * data.length * 0.72));
      let m = 0; for (let j = f0; j < f1; j++) m = Math.max(m, data[j]);
      bands[i] = clamp(m / 255 * (0.75 + i / N * 0.7), 0.03, 1);
    }
  } else {
    const e = energyAt(b.analysis, t);
    for (let i = 0; i < N; i++) bands[i] = clamp(0.15 + e * (0.55 + 0.4 * Math.sin(t * 6 + i * 0.7)), 0.04, 1);
  }
  return bands;
}
function drawSpectrum(ctx, W, H, st, t, b) {
  if (st.spectrum === 'none') return;
  ensureSpec(st);
  const bands = spectrumBands(b, t, Math.min(st.spectrumBars, pq().barsCap));
  const N = bands.length;
  const cx = st.spectrumX / 100 * W, cy = st.spectrumY / 100 * H;
  const { w, h: maxH } = specDims(st, W, H);
  ctx.save(); ctx.globalAlpha = clamp(st.spectrumOpacity ?? 100, 0, 100) / 100;
  const grad = ctx.createLinearGradient(cx - w / 2, 0, cx + w / 2, 0);
  grad.addColorStop(0, st.spectrumColor1); grad.addColorStop(0.5, st.spectrumColor2); grad.addColorStop(1, st.spectrumColor3);
  ctx.fillStyle = grad; ctx.strokeStyle = grad;
  ctx.shadowColor = st.spectrumColor1; ctx.shadowBlur = clamp(st.spectrumGlow ?? 8, 0, 10) * pq().glow;
  if (st.spectrum === 'lingkaran' || st.spectrum === 'orbit') {
    const R = Math.max(18, Math.min(w, maxH * 2.2) / 2 - maxH * 0.35);
    for (let i = 0; i < N; i++) {
      const ang = i / N * Math.PI * 2 - Math.PI / 2;
      const len = bands[i] * maxH * 0.8 + 3;
      ctx.lineWidth = Math.max(1, (2 * Math.PI * R / N) * clamp(st.spectrumThick, 10, 100) / 100);
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * R, cy + Math.sin(ang) * R);
      ctx.lineTo(cx + Math.cos(ang) * (R + len), cy + Math.sin(ang) * (R + len));
      ctx.stroke();
    }
  } else if (st.spectrum === 'gelombang') {
    ctx.lineWidth = Math.max(1, clamp(st.spectrumThick, 10, 100) / 100 * 5);
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const x = cx - w / 2 + (N === 1 ? 0 : i / (N - 1) * w);
      const y = st.spectrumLine === 'center' ? cy + (0.5 - bands[i]) * maxH
        : st.spectrumLine === 'atas' ? cy + bands[i] * maxH : cy - bands[i] * maxH;
      i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    }
    ctx.stroke();
  } else {
    // Batang: jumlah kotak, ketebalan, dan jarak diatur pengguna.
    // Garis: bawah (tumbuh ke atas), atas (ke bawah), center (tumbuh
    // atas-bawah dari garis tengah), cermin (gerakan seimbang dari
    // tengah ke kanan dan kiri), kiri/kanan saja (separuh sisi itu).
    const mirror = st.spectrumLine === 'cermin';
    const side = st.spectrumLine === 'kiri' ? -1 : st.spectrumLine === 'kanan' ? 1 : 0;
    const drawW = side ? w / 2 : w;
    const x0 = side > 0 ? cx : cx - w / 2;
    const slot = drawW / N;
    const bw = Math.max(1, Math.min(slot * clamp(st.spectrumThick, 10, 100) / 100, slot - clamp(st.spectrumGap ?? 2, 0, 30)));
    for (let i = 0; i < N; i++) {
      const v = mirror ? bands[i < N / 2 ? i : N - 1 - i] : bands[i];
      const bh = Math.max(2, v * maxH);
      const x = x0 + i * slot + (slot - bw) / 2;
      if (st.spectrumLine === 'center' || mirror) ctx.fillRect(x, cy - bh / 2, bw, bh);
      else if (st.spectrumLine === 'atas') ctx.fillRect(x, cy, bw, bh);
      else ctx.fillRect(x, cy - bh, bw, bh);
    }
    if (st.spectrumLine === 'center' || mirror) {
      ctx.save(); ctx.shadowBlur = 0; ctx.globalAlpha *= 0.55;
      ctx.fillRect(cx - w / 2, cy - 0.75, w, 1.5); ctx.restore();
    }
  }
  ctx.restore();
}
const STICKERS = { subscribe: ['🔔', 'SUBSCRIBE'], like: ['👍', 'LIKE'], lonceng: ['🔔', 'Notifikasi'], komentar: ['💬', 'Komentar'],
  bagikan: ['↗', 'Bagikan'], play: ['▶', 'Play'], vinyl: ['💿', 'Vinyl'], equalizer: ['🎚', 'Equalizer'],
  speaker: ['🔊', 'Speaker'], mikrofon: ['🎤', 'Mikrofon'], headphone: ['🎧', 'Headphone'], notmusik: ['♪', 'Musik'] };
function drawSticker(ctx, W, H, st, t, b) {
  const s = STICKERS[st.sticker]; if (!s) return;
  const pulse = 1 + jedugPulse(b.analysis, t) * 0.08;
  const size = st.stickerSize * pulse;
  const x = st.stickerX / 100 * W, y = st.stickerY / 100 * H;
  const bw = size * 2.3, bh = size * 0.72;
  ctx.save();
  ctx.globalAlpha = (st.stickerOpacity ?? 100) / 100;
  ctx.fillStyle = 'rgba(15,118,110,0.88)';
  ctx.beginPath(); ctx.roundRect(x - bw / 2, y - bh / 2, bw, bh, bh / 2); ctx.fill();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.font = `700 ${Math.max(13, size * 0.34)}px sans-serif`;
  ctx.fillStyle = '#fff';
  ctx.fillText(`${s[0]} ${s[1]}`, x, y + 1);
  ctx.restore();
}
function songTitlesOf(b) {
  let acc = 0;
  return b.songs.map((s, i) => {
    const out = { title: s.name.replace(/\.[^.]+$/, ''), start: acc, end: acc + (s.duration || 0), index: i };
    acc += s.duration || 0;
    return out;
  });
}
function drawTitle(ctx, W, H, st, t, b) {
  const ti = st.title; if (!ti || ti.enabled === false) return;
  const titles = songTitlesOf(b);
  if (!titles.length) return;
  const parts = titles.map((s, i) => (ti.showNumber ? `${i + 1}. ` : '') + s.title);
  const sep = '   ♪   ';
  ctx.save();
  ctx.globalAlpha = (ti.opacity ?? 100) / 100;
  ctx.font = `700 ${ti.size}px sans-serif`;
  ctx.textBaseline = 'alphabetic';
  const y = ti.y / 100 * H;
  ctx.lineWidth = 5; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
  if ((ti.mode || 'walking') === 'walking') {
    // Kiri ke kanan dari arah pandang penonton (dibalik atas perintah
    // pengguna): teks masuk dari tepi kiri, bergerak ke kanan, keluar
    // di tepi kanan, lalu masuk lagi.
    const widths = parts.map(p => ctx.measureText(p).width);
    const sepW = ctx.measureText(sep).width;
    const totalW = widths.reduce((a, w) => a + w, 0) + sepW * parts.length;
    let x = -totalW + ((t * (ti.speed || 90)) % (totalW + W));
    ctx.textAlign = 'left';
    parts.forEach((p, i) => {
      const active = t >= titles[i].start && t < titles[i].end;
      ctx.fillStyle = active ? (ti.activeColor || '#14c8b8') : (ti.baseColor || '#ffffff');
      ctx.strokeText(p, x, y); ctx.fillText(p, x, y);
      x += widths[i];
      ctx.fillStyle = ti.baseColor || '#ffffff';
      ctx.strokeText(sep, x, y); ctx.fillText(sep, x, y);
      x += sepW;
    });
    if (ti.eqBar) {
      const e = energyAt(b.analysis, t);
      ctx.fillStyle = ti.activeColor || '#14c8b8';
      const bw = W * 0.12, bh = 3 + e * 7;
      ctx.fillRect(W / 2 - bw / 2, y + 8, bw * (0.25 + e * 0.75), bh);
    }
  } else {
    ctx.textAlign = 'center';
    ctx.fillStyle = ti.baseColor || '#ffffff';
    const text = parts.join(sep);
    ctx.strokeText(text, ti.x / 100 * W, y); ctx.fillText(text, ti.x / 100 * W, y);
  }
  ctx.restore();
}
function drawBranding(ctx, W, H, st, t, b) {
  const text = (st.branding || '').trim();
  if (!text) return;
  ctx.save();
  ctx.globalAlpha = (st.brandingOpacity ?? 100) / 100;
  ctx.font = `700 ${st.brandingSize}px sans-serif`;
  const y = st.brandingY / 100 * H;
  ctx.fillStyle = st.brandingColor || '#ffffff';
  ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 5;
  if (st.brandingMode === 'walking') {
    const tw = ctx.measureText(text).width;
    const x = -tw + ((t * (st.brandingSpeed || 90)) % (tw + W));
    ctx.textAlign = 'left';
    ctx.strokeText(text, x, y); ctx.fillText(text, x, y);
  } else {
    ctx.textAlign = 'center';
    if (st.brandingMode === 'memudar') ctx.globalAlpha *= clamp(0.55 + 0.45 * Math.sin(t * 1.6), 0.15, 1);
    ctx.strokeText(text, st.brandingX / 100 * W, y);
    ctx.fillText(text, st.brandingX / 100 * W, y);
  }
  ctx.restore();
}
function drawLogo(ctx, W, H, st) {
  if (!st.logo || !st.logo.path) return;
  const im = loadImage({ path: st.logo.path });
  if (!im.naturalWidth) return;
  const w = st.logo.size, h = w * im.naturalHeight / im.naturalWidth;
  ctx.save();
  ctx.globalAlpha = (st.logo.opacity ?? 100) / 100;
  ctx.drawImage(im, st.logo.x / 100 * W - w / 2, st.logo.y / 100 * H - h / 2, w, h);
  ctx.restore();
}
function drawFreeText(ctx, W, H, st) {
  const ft = st.freeText;
  if (!ft || !ft.text) return;
  ctx.save();
  ctx.globalAlpha = (ft.opacity ?? 100) / 100;
  ctx.font = `700 ${ft.size}px sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillStyle = ft.color || '#ffffff';
  ctx.strokeStyle = 'rgba(0,0,0,0.75)'; ctx.lineWidth = 5;
  ctx.strokeText(ft.text, ft.x / 100 * W, ft.y / 100 * H);
  ctx.fillText(ft.text, ft.x / 100 * W, ft.y / 100 * H);
  ctx.restore();
}

/* ================= Elemen preview: klik, seret, besar-kecil =================
   Apa pun bisa diatur pakai mouse: spectrum, judul lagu, branding,
   stiker, overlay, efek, partikel, lirik/CC, logo/gambar, teks bebas.
   Seret badan = pindah, seret pegangan sudut = besar-kecil, garis
   bantu tengah muncul dan menempel lembut. Detail + opacity di sidebar
   masing-masing. Posisi/ukuran tersimpan per batch, preview = render. */
const ELEMENTS = [
  { id: 'spectrum', track: 'Spectrum', menu: 'spectrum', label: 'Spectrum',
    visible: st => st.spectrum !== 'none' && !st.hidden.spectrum,
    bbox: (st, W, H) => { const { w, h } = specDims(st, W, H);
      const cx = st.spectrumX / 100 * W, cy = st.spectrumY / 100 * H;
      const y = (st.spectrumLine === 'center' || st.spectrumLine === 'cermin') ? cy - h / 2 : st.spectrumLine === 'atas' ? cy : cy - h;
      return { x: cx - w / 2, y, w, h }; },
    move: (st, dx, dy, W, H) => { ensureSpec(st);
      // Elemen tidak keluar preview: spectrum tidak terpotong tepi bawah.
      st.spectrumX = clamp(st.spectrumX + dx / W * 100, st.spectrumW / 2, 100 - st.spectrumW / 2);
      st.spectrumY = clamp(st.spectrumY + dy / H * 100, st.spectrumH / 2, 100 - st.spectrumH / 2); },
    // Lebar dan tinggi terpisah: pegangan sisi kiri/kanan memendekkan,
    // pegangan atas/bawah mengatur tinggi, sudut keduanya.
    snapshot: (st) => { ensureSpec(st); return { w: st.spectrumW, h: st.spectrumH }; },
    resizeAbs: (st, fw, fh, snap) => { st.spectrumW = clamp(snap.w * fw, 5, 98); st.spectrumH = clamp(snap.h * fh, 3, 70);
      st.spectrumSize = clamp(Math.round(st.spectrumW / 0.62), 10, 200); },
    resize: (st, f) => { ensureSpec(st); st.spectrumW = clamp(st.spectrumW * f, 5, 98);
      st.spectrumH = clamp(st.spectrumH * f, 3, 70); st.spectrumSize = clamp(st.spectrumSize * f, 10, 200); } },
  { id: 'judul', track: 'Judul', menu: 'judul', label: 'Judul Lagu',
    visible: st => st.title && st.title.enabled !== false && !st.hidden.judul,
    bbox: (st, W, H) => ({ x: W * 0.06, y: st.title.y / 100 * H - st.title.size, w: W * 0.88, h: st.title.size * 1.5 }),
    move: (st, dx, dy, W, H) => { st.title.x = clamp(st.title.x + dx / W * 100, 0, 100); st.title.y = clamp(st.title.y + dy / H * 100, 0, 100); },
    resize: (st, f) => { st.title.size = clamp(st.title.size * f, 10, 96); } },
  { id: 'branding', track: 'Branding', menu: 'branding', label: 'Branding Text',
    visible: st => !!(st.branding || '').trim() && !st.hidden.branding,
    bbox: (st, W, H) => ({ x: W * 0.14, y: st.brandingY / 100 * H - st.brandingSize, w: W * 0.72, h: st.brandingSize * 1.5 }),
    move: (st, dx, dy, W, H) => { st.brandingX = clamp(st.brandingX + dx / W * 100, 0, 100); st.brandingY = clamp(st.brandingY + dy / H * 100, 0, 100); },
    resize: (st, f) => { st.brandingSize = clamp(st.brandingSize * f, 10, 96); } },
  { id: 'sticker', track: 'Sticker', menu: 'stickers', label: 'Stiker',
    visible: st => st.sticker !== 'none' && !st.hidden.sticker,
    bbox: (st, W, H) => { const w = st.stickerSize * 2.3, h = st.stickerSize * 0.72;
      return { x: st.stickerX / 100 * W - w / 2, y: st.stickerY / 100 * H - h / 2, w, h }; },
    move: (st, dx, dy, W, H) => { st.stickerX = clamp(st.stickerX + dx / W * 100, 0, 100); st.stickerY = clamp(st.stickerY + dy / H * 100, 0, 100); },
    resize: (st, f) => { st.stickerSize = clamp(st.stickerSize * f, 24, 260); } },
  { id: 'overlay', track: 'Overlay', menu: 'overlay', label: 'Overlay',
    visible: st => st.overlay !== 'none' && !st.hidden.overlay,
    bbox: (st, W, H) => { const w = W * 0.9 * (st.overlaySize ?? 100) / 100, h = H * 0.9 * (st.overlaySize ?? 100) / 100;
      return { x: (st.overlayX ?? 50) / 100 * W - w / 2, y: (st.overlayY ?? 50) / 100 * H - h / 2, w, h }; },
    move: (st, dx, dy, W, H) => { st.overlayX = clamp((st.overlayX ?? 50) + dx / W * 100, 0, 100); st.overlayY = clamp((st.overlayY ?? 50) + dy / H * 100, 0, 100); },
    resize: (st, f) => { st.overlaySize = clamp((st.overlaySize ?? 100) * f, 20, 220); } },
  { id: 'effect', track: 'Effect', menu: 'effects', label: 'Effect',
    visible: st => st.effect !== 'none' && !st.hidden.effect,
    bbox: (st, W, H) => ({ x: W * 0.05, y: H * 0.05, w: W * 0.9, h: H * 0.9 }),
    move: () => {}, resize: (st, f) => { st.effectStrength = clamp(st.effectStrength * f, 0, 100); } },
  { id: 'particles', track: 'Partikel', menu: 'effects', label: 'Partikel',
    visible: st => st.particles !== 'none' && !st.hidden.particles,
    bbox: (st, W, H) => { const w = W * 0.86 * (st.particlesSize ?? 100) / 100, h = H * 0.86 * (st.particlesSize ?? 100) / 100;
      return { x: (st.particlesX ?? 50) / 100 * W - w / 2, y: (st.particlesY ?? 50) / 100 * H - h / 2, w, h }; },
    move: (st, dx, dy, W, H) => { st.particlesX = clamp((st.particlesX ?? 50) + dx / W * 100, 0, 100); st.particlesY = clamp((st.particlesY ?? 50) + dy / H * 100, 0, 100); },
    resize: (st, f) => { st.particlesSize = clamp((st.particlesSize ?? 100) * f, 20, 240); } },
  { id: 'lirik', track: 'Lirik', menu: 'lirik', label: 'Lirik / CC',
    visible: st => st.lyrics.length > 0 && !st.hidden.lirik,
    bbox: (st, W, H) => ({ x: W * 0.1, y: st.lyricStyle.y / 100 * H - st.lyricStyle.size, w: W * 0.8, h: st.lyricStyle.size * 1.5 }),
    move: (st, dx, dy, W, H) => { st.lyricStyle.x = clamp((st.lyricStyle.x ?? 50) + dx / W * 100, 0, 100); st.lyricStyle.y = clamp(st.lyricStyle.y + dy / H * 100, 0, 100); },
    resize: (st, f) => { st.lyricStyle.size = clamp(st.lyricStyle.size * f, 12, 96); } },
  { id: 'logo', track: 'Logo', menu: 'branding', label: 'Logo / Gambar',
    visible: st => !!(st.logo && st.logo.path) && !st.hidden.logo,
    bbox: (st, W, H) => ({ x: st.logo.x / 100 * W - st.logo.size / 2, y: st.logo.y / 100 * H - st.logo.size / 2, w: st.logo.size, h: st.logo.size }),
    move: (st, dx, dy, W, H) => { st.logo.x = clamp(st.logo.x + dx / W * 100, 0, 100); st.logo.y = clamp(st.logo.y + dy / H * 100, 0, 100); },
    resize: (st, f) => { st.logo.size = clamp(st.logo.size * f, 24, 640); } },
  { id: 'teks', track: 'Teks', menu: 'branding', label: 'Teks Bebas',
    visible: st => !!(st.freeText && st.freeText.text) && !st.hidden.teks,
    bbox: (st, W, H) => ({ x: W * 0.2, y: st.freeText.y / 100 * H - st.freeText.size, w: W * 0.6, h: st.freeText.size * 1.5 }),
    move: (st, dx, dy, W, H) => { st.freeText.x = clamp(st.freeText.x + dx / W * 100, 0, 100); st.freeText.y = clamp(st.freeText.y + dy / H * 100, 0, 100); },
    resize: (st, f) => { st.freeText.size = clamp(st.freeText.size * f, 10, 120); } },
];
let dragState = null;
function elementAt(st, W, H, px, py) {
  // Elemen kecil di atas elemen layar-penuh: urutan terbalik daftar,
  // overlay/effect/partikel paling belakang.
  const order = ['teks', 'logo', 'sticker', 'judul', 'branding', 'lirik', 'spectrum', 'particles', 'overlay', 'effect'];
  for (const id of order) {
    const el = ELEMENTS.find(e => e.id === id);
    if (!el || !el.visible(st)) continue;
    const b = el.bbox(st, W, H);
    if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) return el;
  }
  return null;
}
function handlePoints(box) {
  const mx = box.x + box.w / 2, my = box.y + box.h / 2;
  return [[box.x, box.y, 'corner'], [mx, box.y, 'v'], [box.x + box.w, box.y, 'corner'],
    [box.x + box.w, my, 'h'], [box.x + box.w, box.y + box.h, 'corner'],
    [mx, box.y + box.h, 'v'], [box.x, box.y + box.h, 'corner'], [box.x, my, 'h']];
}
function selectedElement() {
  if (!S.selected) return null;
  return ELEMENTS.find(e => e.track === S.selected.track) || null;
}
function drawSelection(ctx, W, H, st, b) {
  const el = selectedElement();
  if (!el || !el.visible(st)) return;
  const box = el.bbox(st, W, H);
  ctx.save();
  // Garis bantu tengah saat elemen dekat tengah.
  const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
  ctx.strokeStyle = 'rgba(245,184,61,0.9)'; ctx.lineWidth = 1; ctx.setLineDash([6, 5]);
  if (Math.abs(cx - W / 2) < W * 0.02) { ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke(); }
  if (Math.abs(cy - H / 2) < H * 0.02) { ctx.beginPath(); ctx.moveTo(0, H / 2); ctx.lineTo(W, H / 2); ctx.stroke(); }
  ctx.setLineDash([]);
  ctx.strokeStyle = '#14c8b8'; ctx.lineWidth = 2;
  ctx.strokeRect(box.x, box.y, box.w, box.h);
  ctx.fillStyle = '#14c8b8';
  for (const [hx, hy] of handlePoints(box)) {
    ctx.fillStyle = '#14c8b8'; ctx.fillRect(hx - 6, hy - 6, 12, 12);
    ctx.strokeStyle = '#04241f'; ctx.lineWidth = 1.5; ctx.strokeRect(hx - 6, hy - 6, 12, 12);
  }
  ctx.font = '700 15px sans-serif'; ctx.textAlign = 'left';
  const label = el.label;
  const tw = ctx.measureText(label).width + 14;
  ctx.fillStyle = 'rgba(8,30,28,0.9)';
  ctx.fillRect(box.x, Math.max(0, box.y - 24), tw, 22);
  ctx.fillStyle = '#7ef0df';
  ctx.fillText(label, box.x + 7, Math.max(0, box.y - 24) + 16);
  ctx.restore();
}
function canvasPoint(e) {
  const cv = canvas(); const r = cv.getBoundingClientRect();
  const { w: W, h: H } = outputSize();
  return { x: (e.clientX - r.left) / r.width * W, y: (e.clientY - r.top) / r.height * H, W, H };
}
function bindPreviewDrag() {
  const cv = canvas();
  cv.style.touchAction = 'none';
  cv.addEventListener('pointerdown', (e) => {
    const b = activeBatch(); if (!b) return;
    const st = b.settings;
    const p = canvasPoint(e);
    const sel = selectedElement();
    // Pegangan sudut DAN sisi elemen terpilih = besar-kecil.
    // Sisi kiri/kanan: lebar saja (dipendekkan/dipanjangkan).
    // Sisi atas/bawah: tinggi saja. Sudut: lebar + tinggi.
    if (sel && sel.visible(st)) {
      const box = sel.bbox(st, p.W, p.H);
      const hit = handlePoints(box).find(([hx, hy]) => Math.abs(p.x - hx) < 20 && Math.abs(p.y - hy) < 20);
      if (hit) {
        dragState = { el: sel, mode: 'resize', handle: hit[2], startBox: { ...box },
          snap: sel.snapshot ? sel.snapshot(st) : null,
          prevOffX: Math.max(8, Math.abs(p.x - (box.x + box.w / 2))),
          prevOffY: Math.max(8, Math.abs(p.y - (box.y + box.h / 2))) };
        try { cv.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
        return;
      }
    }
    // Elemen yang sudah terpilih (dari timeline/sidebar) didahulukan,
    // agar overlay/partikel layar-penuh tetap bisa diseret walau
    // tertutup elemen lain di tengah.
    let el = null;
    if (sel && sel.visible(st)) {
      const sb = sel.bbox(st, p.W, p.H);
      if (p.x >= sb.x && p.x <= sb.x + sb.w && p.y >= sb.y && p.y <= sb.y + sb.h) el = sel;
    }
    if (!el) el = elementAt(st, p.W, p.H, p.x, p.y);
    if (el) {
      S.selected = { track: el.track, index: 0 };
      dragState = { el, mode: 'move', startX: p.x, startY: p.y };
      try { cv.setPointerCapture(e.pointerId); } catch { /* abaikan */ }
      setMenu(el.menu);
      renderTimeline();
    } else {
      S.selected = { track: 'Video', index: segmentAt(b, S.time) };
      renderTimeline();
    }
    drawFrame(S.time);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!dragState) {
      const b0 = activeBatch(); const sel0 = selectedElement();
      if (b0 && sel0 && sel0.visible(b0.settings)) {
        const p0 = canvasPoint(e); const box0 = sel0.bbox(b0.settings, p0.W, p0.H);
        const hit0 = handlePoints(box0).find(([hx, hy]) => Math.abs(p0.x - hx) < 20 && Math.abs(p0.y - hy) < 20);
        cv.style.cursor = hit0 ? (hit0[2] === 'h' ? 'ew-resize' : hit0[2] === 'v' ? 'ns-resize' : 'nwse-resize') : 'grab';
      }
      return;
    }
    const b = activeBatch(); if (!b) return;
    const st = b.settings;
    const p = canvasPoint(e);
    if (dragState.mode === 'move') {
      const dx = p.x - dragState.startX, dy = p.y - dragState.startY;
      dragState.el.move(st, dx, dy, p.W, p.H);
      // Menempel lembut ke tengah.
      const box = dragState.el.bbox(st, p.W, p.H);
      const cx = box.x + box.w / 2, cy = box.y + box.h / 2;
      if (Math.abs(cx - p.W / 2) < p.W * 0.012) dragState.el.move(st, p.W / 2 - cx, 0, p.W, p.H);
      if (Math.abs(cy - p.H / 2) < p.H * 0.012) dragState.el.move(st, 0, p.H / 2 - cy, p.W, p.H);
      dragState.startX = p.x; dragState.startY = p.y;
    } else {
      const sb = dragState.startBox;
      const cx = sb.x + sb.w / 2, cy = sb.y + sb.h / 2;
      let fw = Math.max(8, Math.abs(p.x - cx)) / Math.max(8, sb.w / 2);
      let fh = Math.max(8, Math.abs(p.y - cy)) / Math.max(8, sb.h / 2);
      if (dragState.handle === 'h') fh = 1;
      if (dragState.handle === 'v') fw = 1;
      if (dragState.el.resizeAbs && dragState.snap) {
        dragState.el.resizeAbs(st, fw, fh, dragState.snap);
      } else {
        const offX = Math.max(8, Math.abs(p.x - cx)), offY = Math.max(8, Math.abs(p.y - cy));
        const f = dragState.handle === 'h' ? offX / dragState.prevOffX
          : dragState.handle === 'v' ? offY / dragState.prevOffY
          : Math.sqrt((offX / dragState.prevOffX) * (offY / dragState.prevOffY));
        dragState.el.resize(st, clamp(f, 0.6, 1.7));
        dragState.prevOffX = offX; dragState.prevOffY = offY;
      }
    }
    drawFrame(S.time);
  });
  const endDrag = () => {
    if (!dragState) return;
    dragState = null;
    renderPanel(); drawFrame(S.time);
  };
  cv.addEventListener('pointerup', endDrag);
  cv.addEventListener('pointercancel', endDrag);
  cv.addEventListener('wheel', (e) => {
    const b = activeBatch(); const sel = selectedElement();
    if (!b || !sel) return;
    e.preventDefault();
    sel.resize(b.settings, e.deltaY < 0 ? 1.06 : 0.94);
    drawFrame(S.time);
  }, { passive: false });
}
function drawLyrics(ctx, W, H, st, t) {
  if (!st.lyrics.length) return;
  const line = st.lyrics.find(l => t >= l.start && t <= l.end);
  if (!line) return;
  const ls = st.lyricStyle;
  ctx.save(); ctx.textAlign = 'center'; ctx.globalAlpha = (ls.opacity ?? 100) / 100;
  ctx.font = `800 ${ls.size}px sans-serif`;
  const y = ls.y / 100 * H;
  ctx.lineWidth = 6; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
  if (ls.mode === 'karaoke' && line.words && line.words.length) {
    const totalW = ctx.measureText(line.text).width;
    let x = (ls.x ?? 50) / 100 * W - totalW / 2; ctx.textAlign = 'left';
    for (const w of line.words) {
      ctx.fillStyle = t >= w.start ? ls.highlight : ls.color;
      ctx.strokeText(w.word + ' ', x, y); ctx.fillText(w.word + ' ', x, y);
      x += ctx.measureText(w.word + ' ').width;
    }
  } else {
    ctx.fillStyle = ls.color;
    ctx.strokeText(line.text, (ls.x ?? 50) / 100 * W, y); ctx.fillText(line.text, (ls.x ?? 50) / 100 * W, y);
  }
  ctx.restore();
}
function outputSize() {
  const r = S.output.res, o = S.output.orientation;
  if (o === 'portrait') return { w: Math.round(r * 9 / 16 / 2) * 2, h: r === 1080 ? 1920 : r === 720 ? 1280 : 854 };
  if (o === 'square') return { w: r, h: r };
  return { w: r === 1080 ? 1920 : r === 720 ? 1280 : 854, h: r };
}
function updateTransport() {
  // Hanya sentuh DOM bila berubah: bar bawah tidak bergetar saat play.
  const b = activeBatch();
  const tl = $('#timeLabel');
  const txt = `${fmtTime(S.time)} / ${fmtTime(b ? b.duration : 0)}`;
  if (tl.textContent !== txt) tl.textContent = txt;
  const seek = $('#seek');
  const v = b && b.duration ? Math.round(S.time / b.duration * 1000) : 0;
  if (Math.abs(Number(seek.value) - v) >= 1 && document.activeElement !== seek) seek.value = v;
  const bl = $('#batchLabel');
  const bt = b ? `Batch ${S.activeBatch + 1} · ${b.songs.length} lagu · ${b.segments.length} klip` : 'Belum ada batch';
  if (bl.textContent !== bt) bl.textContent = bt;
}
function updateHeader() {
  const b = activeBatch();
  const proj = S.project ? `📁 ${S.project.name} · ID ${S.project.id.slice(0, 8)}… · ` : '';
  $('#projectInfo').textContent = b
    ? `${proj}Batch ${S.activeBatch + 1}/${S.batches.length} · ${b.mode} · ${fmtTime(b.duration)} · ${S.output.orientation} ${S.output.res}p · ${S.output.fps} FPS`
    : 'New Project · belum ada batch (mulai bersih)';
  $('#queueCount').textContent = S.queue.filter(j => j.status === 'menunggu' || j.status === 'render').length;
}

/* ================= Panel ================= */
function sliderRow(label, key, min, max, step, def, fmt = v => Math.round(v * 10) / 10) {
  const st = batchSettings();
  const val = key.includes('.') ? st[key.split('.')[0]][key.split('.')[1]] : st[key];
  return `<div class="slider-row"><label>${label}</label>
    <input type="range" min="${min}" max="${max}" step="${step}" value="${val}" data-slider="${key}">
    <span class="val" data-slider-val="${key}">${fmt(val)}</span>
    <button class="reset-btn" data-reset="${key}" data-def="${def}" title="Kembali ke ${def}">Reset</button></div>`;
}
function bindSliders(root) {
  $$('[data-slider]', root).forEach(inp => {
    inp.addEventListener('input', () => {
      const st = batchSettings(); const k = inp.dataset.slider; const v = parseFloat(inp.value);
      if (k.includes('.')) st[k.split('.')[0]][k.split('.')[1]] = v; else st[k] = v;
      const valEl = $(`[data-slider-val="${k}"]`, root); if (valEl) valEl.textContent = Math.round(v * 10) / 10;
      applyMix(); drawFrame(S.time);
    });
  });
  $$('[data-reset]', root).forEach(btn => {
    btn.onclick = () => {
      const st = batchSettings(); const k = btn.dataset.reset; const v = parseFloat(btn.dataset.def);
      if (k.includes('.')) st[k.split('.')[0]][k.split('.')[1]] = v; else st[k] = v;
      renderPanel(); drawFrame(S.time);
    };
  });
}
function chips(name, options, current) {
  return `<div class="chips">${options.map(([v, label]) => `<button class="chip ${v === current ? 'active' : ''}" data-chip="${name}" data-val="${v}">${label}</button>`).join('')}</div>`;
}
function bindChips(root, handler) {
  $$('[data-chip]', root).forEach(c => c.onclick = () => handler(c.dataset.chip, c.dataset.val));
}
function cards(name, options, current) {
  return `<div class="cards">${options.map(([v, label, sw]) => `<button class="card ${v === current ? 'active' : ''}" data-card="${name}" data-val="${v}">${sw ? `<div class="sw" style="background:${sw}"></div>` : ''}${esc(label)}</button>`).join('')}</div>`;
}
function folderBlock(target, kind, label) {
  const dir = kind === 'audio' ? target.audioDir : target.visualDir;
  const name = kind === 'audio' ? target.audioName : target.visualName;
  const files = kind === 'audio' ? target.audioFiles : target.visualFiles;
  const vids = files.filter(f => f.kind === 'video').length, imgs = files.filter(f => f.kind === 'image').length;
  const count = kind === 'audio' ? `${files.length} lagu siap` : `${files.length} bahan (${vids} video + ${imgs} gambar)`;
  return `<div class="field"><label>${label}</label>
    ${dir ? `<div class="folder-line"><span class="fname" title="${esc(dir)}">📁 ${esc(name)}</span><span class="fcount">${count}</span></div>` : ''}
    <button class="btn btn-block" data-pick="${kind}">${dir ? 'Ganti Folder' : 'Pilih Folder'} ${kind === 'audio' ? 'Audio' : 'Visual'}</button>
    <div class="note">Folder terkunci, bahan diacak dari folder lokal. Sudah Dipakai tidak terbaca.</div></div>`;
}
function bindFolderButtons(root, target) {
  $$('[data-pick]', root).forEach(btn => btn.onclick = () => pickFolderInto(target, btn.dataset.pick === 'audio' ? ['audio'] : ['video', 'image']));
}
function outputBlock() {
  const o = S.output;
  const est = activeBatch() ? (o.bitrateK + 192) * 1000 / 8 * activeBatch().duration / 1048576 : 0;
  return `<div class="group"><h3>Output Render</h3>
    <div class="row"><div class="field"><label>Orientasi</label><select id="outOrient">
      ${['landscape', 'portrait', 'square'].map(v => `<option ${o.orientation === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="field"><label>Resolusi</label><select id="outRes">${[480, 720, 1080].map(v => `<option ${o.res === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
    <div class="field"><label>FPS</label><select id="outFps">${[24, 25, 30, 60].map(v => `<option ${o.fps === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="row"><div class="field"><label>Bitrate (ketik, mis. 6000k)</label><input id="outBitrate" value="${o.bitrateK}k" ${o.locked ? 'disabled' : ''}></div>
    <div class="field"><label>Mode</label><select id="outMode">${['VBR', 'CBR'].map(v => `<option ${o.mode === v ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
    <div class="row"><button class="btn" id="outUnlock">${o.locked ? 'Ubah Sendiri' : 'Kembali ke Default'}</button>
    <div class="note" style="align-self:center">${est ? `Perkiraan ukuran ±${est.toFixed(0)} MB` : 'Default 480p 2,5 · 720p 5 · 1080p 8 Mbps'}</div></div>
    <div class="note">Render FFmpeg: encoder GPU perangkat diutamakan (NVENC/QSV/AMF), fallback CPU x264. Hasil MP4 H.264 + AAC.</div></div>`;
}
function bindOutput(root) {
  const o = S.output;
  const defBitrate = () => o.res === 1080 ? 8000 : o.res === 720 ? 5000 : 2500;
  $('#outOrient', root).onchange = e => { o.orientation = e.target.value; drawFrame(S.time); updateHeader(); };
  $('#outRes', root).onchange = e => { o.res = parseInt(e.target.value); if (o.locked) o.bitrateK = defBitrate(); renderPanel(); drawFrame(S.time); updateHeader(); };
  $('#outFps', root).onchange = e => { o.fps = parseInt(e.target.value); updateHeader(); };
  $('#outMode', root).onchange = e => { o.mode = e.target.value; };
  const br = $('#outBitrate', root);
  if (br) br.onchange = () => { const v = parseInt(br.value); if (v > 0) o.bitrateK = v; renderPanel(); };
  $('#outUnlock', root).onclick = () => { o.locked = !o.locked; if (o.locked) o.bitrateK = defBitrate(); renderPanel(); };
}
const MODE_DESC = { L1: '1 footage per video, di-looping Reverse/Mix sampai audio selesai', L2: 'Footage centang pilihanmu, tiap footage 1 video masuk Antrean', L3: 'Campuran video + gambar 1:1 per petak, tanpa pakai ulang', L4: 'Semua video per petak, tanpa pakai ulang' };
function panelMedia() {
  const m = S.media;
  return `<h2>Media</h2><div class="sub">Bahan, mode L1–L4, dan output.</div>
  <div class="group"><h3>Folder Bahan</h3>${folderBlock(m, 'visual', 'Folder Visual')}${folderBlock(m, 'audio', 'Folder Audio')}</div>
  <div class="group mode-logika"><h3>Mode Logika</h3>
    ${chips('mode', ['L1', 'L2', 'L3', 'L4'].map(v => [v, v]), m.mode)}
    <div class="note">${MODE_DESC[m.mode]}</div>
    ${m.mode === 'L1' ? `<div class="field" style="margin-top:8px"><label>Gaya L1</label>${chips('l1Style', [['mix', 'Mix Acak'], ['reverse', 'Reverse']], m.l1Style)}</div>` : ''}
    ${m.mode === 'L2' ? l2Picker() : ''}
    <div class="mode-nums">
      <div class="field"><label>Nilai Visual / Video</label><input type="number" min="1" id="mVisualCount" value="${m.visualCount}"></div>
      <div class="field"><label>Nilai Lagu / Video</label><input type="number" min="1" id="mAudioCount" value="${m.audioCount}"></div>
      <div class="field"><label>Total Batch</label><input type="number" min="1" id="mBatchCount" value="${m.batchCount}"></div>
    </div>
    <button class="btn btn-primary btn-block" id="mBuild">Acak &amp; Susun Batch</button>
    <button class="btn btn-block" id="mQueue" ${S.batches.length ? '' : 'disabled'}>Tambahkan ke Antrean</button>
    ${S.batches.length ? '' : '<div class="note">Tambahkan ke Antrean aktif sesudah batch tersusun.</div>'}
  </div>
  <div class="group"><h3>Adjustments</h3>
    ${sliderRow('Kecerahan', 'adjust.cerah', -50, 50, 1, 0)}${sliderRow('Kontras', 'adjust.kontras', -50, 50, 1, 0)}
    ${sliderRow('Saturasi', 'adjust.saturasi', -50, 50, 1, 0)}${sliderRow('Suhu', 'adjust.suhu', -50, 50, 1, 0)}
  </div>
  ${outputBlock()}`;
}
function l2Picker() {
  const m = S.media;
  const vids = m.visualFiles.filter(f => f.kind === 'video');
  if (!vids.length) return '<div class="note warn">Pilih Folder Visual dulu untuk memilih footage L2.</div>';
  return `<div class="field" style="margin-top:8px"><label>Centang footage L2 (${m.l2Checked.size} terpilih)</label>
    <div style="max-height:150px;overflow-y:auto">${vids.map(f => `<label style="display:flex;gap:7px;align-items:center;padding:3px 0;color:var(--text);font-size:12px">
      <input type="checkbox" data-l2="${esc(f.path)}" ${m.l2Checked.has(f.path) ? 'checked' : ''} style="width:auto">
      <span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(f.name)}</span></label>`).join('')}</div>
    <div class="note">Hanya L2 yang masuk Antrean dari daftar ini.</div></div>`;
}

const LAYER_TYPES = {
  effect: [['colorful','Colorful'],['flash','Beat Flash'],['glitch','Glitch RGB'],['jedug','Objek Jedug'],['spotlight','Spotlight']],
  overlay: [['vignette','Vignette'],['lightleak','Light Leak'],['grain','Grain Film'],['letterbox','Letterbox'],['warna','Tint Biru'],['bokeh','Bokeh'],['cahaya','Partikel Cahaya'],['asap','Asap Tipis'],['hujan','Hujan'],['salju','Salju'],['api','Api Kecil'],['debum','Debu Emas'],['neon','Garis Neon']],
  filter: [['sinematik','Sinematik'],['danau','Lake/Danau'],['alam','Alam'],['vintage','Vintage'],['neon','Neon'],['hangat','Hangat'],['dingin','Dingin'],['mono','Mono'],['vivid','Vivid'],['malam','Malam']],
  spectrum: [['bars','Batang']],
  sticker: [['subscribe','Subscribe'],['like','Like'],['lonceng','Lonceng'],['komentar','Komentar'],['bagikan','Bagikan'],['play','Play']],
  partikel: [['debu','Debu Emas'],['salju','Salju'],['api','Api']],
  teks: [['teks','Teks Bebas']],
};
const LAYER_LABEL = { effect:'Effect', overlay:'Overlay', filter:'Filter', spectrum:'Spectrum', sticker:'Stiker', partikel:'Partikel', teks:'Teks' };
function ensureLayers(st) { if (!Array.isArray(st.layers)) st.layers = []; return st.layers; }
function layerListHtml() {
  const layers = ensureLayers(batchSettings());
  if (!layers.length) return '<div class="note" style="margin-top:6px">Belum ada lapisan tambahan.</div>';
  return layers.map((l, i) => `<div class="group" style="margin-top:8px;padding:8px">
    <div style="display:flex;justify-content:space-between;align-items:center"><b>${LAYER_LABEL[l.kind] || l.kind} ${i + 1}</b>
    <button class="reset-btn" data-del-layer="${i}">Hapus</button></div>
    <div class="field" style="margin-top:6px"><label>Jenis</label>
    <select data-layer-type="${i}" style="width:100%">${(LAYER_TYPES[l.kind] || []).map(([v, lab]) => `<option value="${v}" ${v === l.type ? 'selected' : ''}>${lab}</option>`).join('')}</select></div>
    ${l.kind === 'teks' ? `<div class="field" style="margin-top:6px"><label>Isi Teks</label><input type="text" data-layer-text="${i}" value="${esc(l.text || '')}"></div>` : ''}
    ${[['opacity','Opacity',0,100],['x','Geser X',0,100],['y','Geser Y',0,100],['size','Ukuran',10,300]].map(([k, lab, mn, mx]) =>
      `<div class="slider-row"><label>${lab}</label><input type="range" min="${mn}" max="${mx}" step="1" value="${l[k] ?? (k === 'size' ? 100 : k === 'opacity' ? 100 : 50)}" data-layer-slider="${i}:${k}"><span class="val">${Math.round(l[k] ?? 0)}</span></div>`).join('')}
  </div>`).join('');
}
function panelOtomatis() {
  const a = S.auto;
  // Langkah pendek jelas. Pilihan rumit di Pengaturan Lanjutan tertutup.
  return `<h2>Otomatis Jadi Video</h2><div class="sub">Empat langkah, hasil auto-cut mengikuti beat lagu.</div>
  <div class="group"><h3>1 · Folder Visual &amp; Audio</h3>${folderBlock(a, 'visual', 'Folder Visual')}${folderBlock(a, 'audio', 'Folder Audio')}</div>
  <div class="group"><h3>2 · Jumlah Visual, Lagu &amp; Batch</h3>
    <div class="row">
      <div class="field"><label>Visual / Video</label><input type="number" min="1" id="aVisualCount" value="${a.visualCount}"></div>
      <div class="field"><label>Lagu / Video</label><input type="number" min="1" id="aAudioCount" value="${a.audioCount}"></div>
      <div class="field"><label>Total Batch</label><input type="number" min="1" id="aBatchCount" value="${a.batchCount}"></div>
    </div>
    <div class="note">Jumlah bebas sesuai maumu. Visual kurang muncul pop-up angka; audio kurang diisi acak dari folder audio sampai batch terpenuhi.</div></div>
  <div class="group"><h3>3 · Pilih Gaya</h3>
    ${chips('autoStyle', [['sinematik', 'Sinematik'], ['beatkuat', 'Beat Kuat'], ['lembut', 'Lembut'], ['colorful', 'Colorful'], ['rave', 'Rave'], ['blues', 'Blues Tenang']], a.style)}
    <div class="field" style="margin-top:8px"><label>Kecepatan Potong</label>
    ${chips('autoSpeed', [['lambat', 'Lambat'], ['sedang', 'Sedang'], ['cepat', 'Cepat']], a.speed)}</div>
    <div class="note">Gaya mengatur potongan, transisi, efek, dan spectrum sekaligus.</div></div>
  <div class="group"><h3>4 · Acak, Cek, Antrean</h3>
    <button class="btn btn-primary btn-block" id="aBuild">Acak &amp; Susun</button>
    <button class="btn btn-block" id="aReshuffle" ${S.batches.length ? '' : 'disabled'}>Acak Ulang Susunan</button>
    <button class="btn btn-block" id="aQueue" ${S.batches.length ? '' : 'disabled'}>Tambahkan ke Antrean</button>
    <div class="note">${S.batches.length ? `${S.batches.length} batch tersusun. Cek di timeline, lalu tambahkan ke antrean.` : 'Sesudah Acak &amp; Susun, cek hasilnya di timeline.'}</div></div>
  <details class="group" id="autoAdvanced" ${a.advancedOpen ? 'open' : ''}><summary style="cursor:pointer;font-weight:700">Pengaturan Lanjutan</summary>
    <div class="note" style="margin:8px 0">Kosongkan dengan Ikuti Gaya bila tidak mau ribet.</div>
    <div class="field"><label>Transisi Antar Klip</label>
    ${chips('ovTransition', [['gaya', 'Ikuti Gaya'], ['fade', 'Fade'], ['blur', 'Blur'], ['whip', 'Whip'], ['split', 'Split'], ['glitch', 'Glitch RGB'], ['lightleak', 'Light Leak'], ['zoom', 'Zoom'], ['rotasi', 'Rotasi'], ['none', 'Potong Langsung'], ['fadehitam', 'Fade Hitam']], a.ovTransition)}</div>
    <div class="field" style="margin-top:8px"><label>Effect</label>
    ${chips('ovEffect', [['gaya', 'Ikuti Gaya'], ...EFFECTS.map(([v, l]) => [v, l])], a.ovEffect)}</div>
    <div class="field" style="margin-top:8px"><label>Overlay</label>
    ${chips('ovOverlay', [['gaya', 'Ikuti Gaya'], ...OVERLAYS.map(([v, l]) => [v, l])], a.ovOverlay)}</div>
    <div class="field" style="margin-top:8px"><label>Filter</label>
    ${chips('ovFilter', [['gaya', 'Ikuti Gaya'], ...FILTER_LIST.map(([v, l]) => [v, l])], a.ovFilter)}</div>
    <div class="field" style="margin-top:8px"><label>Spectrum</label>
    ${chips('ovSpectrum', [['gaya', 'Ikuti Gaya'], ['bars', 'Batang'], ['lingkaran', 'Lingkaran'], ['orbit', 'Orbit'], ['gelombang', 'Gelombang'], ['none', 'Tidak Ada']], a.ovSpectrum)}</div>
    <div class="field" style="margin-top:8px"><label>Stiker</label>
    ${chips('ovSticker', [['gaya', 'Ikuti Gaya'], ['none', 'Tidak Ada'], ...Object.entries(STICKERS).map(([v, x]) => [v, x[1]])], a.ovSticker)}</div>
    <div class="field" style="margin-top:8px"><label>Judul Lagu</label>
    ${chips('ovTitle', [['gaya', 'Ikuti Gaya'], ['walking', 'Walking'], ['diam', 'Diam'], ['sembunyi', 'Sembunyi']], a.ovTitle)}</div>
    <div class="field" style="margin-top:8px"><label>Beat Flash Transisi</label>
    ${chips('ovBeatFlash', [['gaya', 'Ikuti Gaya'], ['kuat', 'Kuat'], ['lembut', 'Lembut'], ['sembunyi', 'Sembunyi']], a.ovBeatFlash)}</div>
    <div class="field" style="margin-top:8px"><label>Branding</label>
    ${chips('ovBranding', [['gaya', 'Ikuti Gaya'], ['diam', 'Diam'], ['walking', 'Walking'], ['memudar', 'Memudar']], a.ovBranding)}</div>
    <div class="field" style="margin-top:12px"><label>Lapisan Tambahan (bisa banyak sekaligus)</label>
    <div class="note">Tambahkan effect, overlay, filter, spectrum, stiker, partikel, atau teks berlapis di atas hasil Otomatis.</div>
    <div class="chips" style="margin-top:6px">
      ${[['effect','+ Effect'],['overlay','+ Overlay'],['filter','+ Filter'],['spectrum','+ Spectrum'],['sticker','+ Stiker'],['partikel','+ Partikel'],['teks','+ Teks']].map(([k,l])=>`<button class="chip" data-add-layer="${k}">${l}</button>`).join('')}
    </div>
    ${layerListHtml()}
    </div>
  </details>`;
}
const EFFECTS = [['none', 'Tidak Ada', 'linear-gradient(135deg,#222,#444)'], ['colorful', 'Colorful', 'linear-gradient(135deg,#f43f5e,#f59e0b,#22c55e,#3b82f6)'],
  ['flash', 'Beat Flash', 'linear-gradient(135deg,#fff,#fde68a)'], ['glitch', 'Glitch RGB', 'linear-gradient(135deg,#ff3c50,#3cdcff)'],
  ['jedug', 'Objek Jedug', 'linear-gradient(135deg,#14c8b8,#0ea5e9)'], ['spotlight', 'Spotlight', 'radial-gradient(circle,#fff2c8,#111)'],
  ['shake','Shake Beat','linear-gradient(135deg,#f97316,#111)'],['pulse','Pulse Zoom','radial-gradient(circle,#22d3ee,#111)'],
  ['chromatic','Chromatic','linear-gradient(90deg,#ff004c,#00e5ff)'],['mirror','Mirror','linear-gradient(90deg,#a78bfa,#111,#a78bfa)'],
  ['kaleido','Kaleidoscope','conic-gradient(#f43f5e,#f59e0b,#22c55e,#3b82f6,#f43f5e)'],['strobe','Strobe Lembut','linear-gradient(135deg,#fff,#64748b)'],
  ['bluredge','Blur Tepi','radial-gradient(circle,#cbd5e1,#111)'],['sharpen','Sharpen','linear-gradient(135deg,#e2e8f0,#334155)'],
  ['satpulse','Saturasi Berdenyut','linear-gradient(135deg,#ec4899,#f59e0b)'],['hue','Hue Geser','linear-gradient(90deg,#ef4444,#eab308,#22c55e,#3b82f6,#a855f7)']];
const EFFECT_AUTO_POOL=['jedug','flash','glitch','colorful','shake','pulse','chromatic','satpulse','spotlight'];
function activeEffects(st){ if(st.effectMode==='multi') return (st.effectSet||[]).filter(x=>x!=='none');
  if(st.effectMode==='auto') return (st.effectAutoSet&&st.effectAutoSet.length?st.effectAutoSet:[st.effect]).filter(x=>x&&x!=='none');
  return st.effect&&st.effect!=='none'?[st.effect]:[]; }
function assignEffectParticleAuto(batches){ const seenFx=new Set(); (batches||[]).forEach((b,i)=>{ const st=b.settings; if(!st)return;
  let r=mulberry32((b.seed||1)^0x3d7a^(i*271));
  if(st.effectMode==='auto'){ let attempt=0;
    do { r=mulberry32((b.seed||1)^0x3d7a^(i*271)^(attempt*104729)); const pool=[...EFFECT_AUTO_POOL]; st.effectAutoSet=[];
      for(let k=0;k<3;k++) st.effectAutoSet.push(pool.splice(Math.floor(r()*pool.length),1)[0]);
      attempt++; } while(seenFx.has([...st.effectAutoSet].sort().join('+')) && attempt<40);
    seenFx.add([...st.effectAutoSet].sort().join('+'));
    st.effectStrength=45+Math.floor(r()*40); }
  ensureParticles(st);
  [st.particles1,st.particles2].forEach((p,pi)=>{ if(p.mode==='auto'){ const pool=PARTICLE_TYPES.map(x=>x[0]);
    p.type=pool[Math.floor(r()*pool.length)]; p.set=[p.type]; } });
}); }
function ensureParticles(st){ if(!st.particles1) st.particles1={mode:'multi',set:[st.particles&&st.particles!=='none'?st.particles:'debu'],type:st.particles||'debu',count:60,size:st.particlesSize||100,speed:100,opacity:st.particlesOpacity||70,color:'#ffd98a',x:st.particlesX||50,y:st.particlesY||50};
  if(!st.particles2) st.particles2={mode:'auto',set:['bintang'],type:'none',count:40,size:80,speed:70,opacity:55,color:'#7dd3fc',x:50,y:50};
  return st; }
const OVERLAYS = [['none', 'Tidak Ada', 'linear-gradient(135deg,#222,#444)'], ['vignette', 'Vignette', 'radial-gradient(circle,#555,#000)'],
  ['lightleak', 'Light Leak', 'linear-gradient(135deg,#f59e0b,#7c2d12)'], ['grain', 'Grain Film', 'repeating-linear-gradient(45deg,#333 0 3px,#555 3px 6px)'],
  ['letterbox', 'Letterbox', 'linear-gradient(#000 20%,#666 20% 80%,#000 80%)'], ['warna', 'Tint Biru', 'linear-gradient(135deg,#1d4ed8,#0ea5e9)'],
  ['bokeh','Bokeh','radial-gradient(circle at 30% 40%,#fde68a,#92400e)'], ['cahaya','Partikel Cahaya','radial-gradient(circle,#fff,#0ea5e9)'],
  ['asap','Asap Tipis','linear-gradient(180deg,#e5e7eb,#6b7280)'], ['hujan','Hujan','repeating-linear-gradient(100deg,#38bdf8 0 2px,#0c4a6e 2px 8px)'],
  ['salju','Salju','radial-gradient(circle,#fff,#93c5fd)'], ['api','Api Kecil','linear-gradient(0deg,#f97316,#7c2d12)'],
  ['debum','Debu Emas','radial-gradient(circle,#fbbf24,#78350f)'], ['neon','Garis Neon','linear-gradient(90deg,#22d3ee,#e879f9)']];
const OVERLAY_AUTO_POOL = ['vignette','lightleak','bokeh','cahaya','asap','hujan','salju','api','debum','grain','warna'];
function assignBatchVariation(batches) {
  // Tiap batch kombinasi Auto berbeda nyata: seed beda per batch dan
  // tanda kombinasi tidak boleh sama antar batch.
  const seen = new Set();
  const specTypes=['bars','lingkaran','orbit','gelombang'], specLines=['bawah','center','cermin','atas'];
  const filters=['sinematik','danau','alam','vintage','neon','hangat','dingin','vivid','kulit','malam'];
  const stickers=['subscribe','like','lonceng','komentar','bagikan','play','vinyl','equalizer','speaker','mikrofon','headphone','notmusik'];
  const palettes=[['#14c8b8','#0ea5e9','#f43f5e'],['#f59e0b','#ef4444','#8b5cf6'],['#22c55e','#84cc16','#facc15'],['#e879f9','#22d3ee','#a3e635'],['#fda4af','#fb7185','#fde68a'],['#93c5fd','#60a5fa','#c084fc']];
  (batches||[]).forEach((b,i)=>{
    const st=b.settings; if(!st) return;
    let attempt=0, sig='';
    do {
      const r=mulberry32((b.seed||1)^0x9e37^(i*1009)^(attempt*7919));
      if (b.mode==='Otomatis' || st.overlayMode==='auto' || st.effectMode==='auto') {
        st.spectrum=specTypes[Math.floor(r()*specTypes.length)];
        st.spectrumLine=specLines[Math.floor(r()*specLines.length)];
        const pal=palettes[Math.floor(r()*palettes.length)];
        st.spectrumColor1=pal[0]; st.spectrumColor2=pal[1]; st.spectrumColor3=pal[2];
        st.filter=filters[Math.floor(r()*filters.length)];
        st.spectrumX=42+Math.floor(r()*17); st.spectrumY=78+Math.floor(r()*13); // stiker tidak diacak/ditambahkan
      }
      sig=[st.transitionMode,st.overlay,activeEffects(st).join('+'),
        st.particles1&&st.particles1.type,st.particles2&&st.particles2.type,
        st.spectrum,st.spectrumLine,st.spectrumColor1,st.filter,st.sticker,
        (b.segments||[]).slice(1,7).map(x=>x.transIn).join(',')].join('|');
      attempt++;
    } while (seen.has(sig) && attempt<24);
    seen.add(sig); b.variationSignature=sig;
  });
}
function assignOverlayAuto(batches) {
  const seen=new Set();
  (batches||[]).forEach((b,i)=>{ if(!b.settings || b.settings.overlayMode!=='auto') return;
    const r=mulberry32((b.seed||1)^0x77c1^(i*131)); let pick, guard=0;
    do { pick=OVERLAY_AUTO_POOL[Math.floor(r()*OVERLAY_AUTO_POOL.length)]; } while(seen.has(pick) && ++guard<40);
    b.settings.overlay=pick; seen.add(pick); });
}
const PARTICLE_TYPES = [['debu','Debu Emas'],['salju','Salju'],['api','Api'],['bintang','Bintang'],['gelembung','Gelembung'],['daun','Daun'],['confetti','Confetti'],['neon','Percikan Neon'],['hujancahaya','Hujan Cahaya']];
const PARTICLES = [['none', 'Tidak Ada'], ...PARTICLE_TYPES];

function panelJudul() {
  const st = batchSettings(); const ti = st.title;
  return `<h2>Judul Lagu</h2><div class="sub">Judul lagu berjalan kiri ke kanan. Terpisah dari Branding.</div>
  <div class="group"><h3>Tampil</h3>
    ${chips('titleEnabled', [['1', 'Tampil'], ['0', 'Sembunyi']], ti.enabled === false ? '0' : '1')}
    <div class="field" style="margin-top:8px"><label>Mode</label>
    ${chips('titleMode', [['walking', 'Walking'], ['diam', 'Diam']], ti.mode || 'walking')}</div>
    <div class="note">Walking bergerak kiri ke kanan dari arah pandang penonton. Judul lagu aktif berwarna beda.</div></div>
  <div class="group"><h3>Posisi &amp; Ukuran</h3>
    <div class="note">Bisa juga diseret dan dibesar-kecilkan langsung di preview pakai mouse.</div>
    <div style="margin-top:6px">${sliderRow('Geser X', 'title.x', 0, 100, 1, 50)}${sliderRow('Geser Y', 'title.y', 0, 100, 1, 6)}
    ${sliderRow('Ukuran', 'title.size', 10, 96, 1, 30)}${sliderRow('Kecepatan', 'title.speed', 10, 400, 5, 90)}
    ${sliderRow('Opacity', 'title.opacity', 0, 100, 1, 100)}</div></div>
  <div class="group"><h3>Warna &amp; Bar EQ</h3>
    <div class="row"><div class="field"><label>Warna Base</label><input type="color" data-color="title.baseColor" value="${ti.baseColor}"></div>
    <div class="field"><label>Warna Aktif</label><input type="color" data-color="title.activeColor" value="${ti.activeColor}"></div></div>
    ${chips('titleNumber', [['0', 'Tanpa Nomor'], ['1', 'Nomor Urut']], ti.showNumber ? '1' : '0')}
    <div style="margin-top:6px">${chips('titleEq', [['1', 'Bar EQ Tampil'], ['0', 'Bar EQ Sembunyi']], ti.eqBar ? '1' : '0')}</div></div>`;
}
function panelBranding() {
  const st = batchSettings();
  return `<h2>Branding</h2><div class="sub">Branding text, logo/gambar, dan teks bebas. Terpisah dari Judul Lagu.</div>
  <div class="group"><h3>Branding Text</h3>
    <div class="field"><label>Teks branding (kosong = tidak tampil)</label><input id="brandText" value="${esc(st.branding)}" placeholder="mis. Sekawan Jaya Multimedia"></div>
    ${chips('brandMode', [['diam', 'Diam'], ['walking', 'Walking'], ['memudar', 'Memudar']], st.brandingMode)}
    <div style="margin-top:8px">${sliderRow('Geser X', 'brandingX', 0, 100, 1, 50)}${sliderRow('Geser Y', 'brandingY', 0, 100, 1, 94)}
    ${sliderRow('Ukuran', 'brandingSize', 10, 96, 1, 28)}${sliderRow('Opacity', 'brandingOpacity', 0, 100, 1, 100)}
    ${sliderRow('Kec. Walking', 'brandingSpeed', 10, 400, 5, 90)}</div>
    <div class="field"><label>Warna</label><input type="color" data-color="brandingColor" value="${st.brandingColor}"></div>
    <div class="note">Bisa diseret dan dibesar-kecilkan langsung di preview pakai mouse.</div></div>
  <div class="group"><h3>Logo / Gambar</h3>
    ${st.logo.path ? `<div class="folder-line"><span class="fname">${esc(st.logo.name)}</span></div>` : '<div class="note">Belum ada logo/gambar.</div>'}
    <button class="btn btn-block" id="logoPick">Pilih Gambar Logo</button>
    ${st.logo.path ? '<button class="btn btn-block" id="logoClear">Hapus Logo</button>' : ''}
    <div style="margin-top:8px">${sliderRow('Geser X', 'logo.x', 0, 100, 1, 88)}${sliderRow('Geser Y', 'logo.y', 0, 100, 1, 14)}
    ${sliderRow('Ukuran', 'logo.size', 24, 640, 2, 140)}${sliderRow('Opacity', 'logo.opacity', 0, 100, 1, 100)}</div></div>
  <div class="group"><h3>Teks Bebas</h3>
    <div class="field"><label>Teks apa pun</label><input id="freeText" value="${esc(st.freeText.text)}" placeholder="Tulis teks bebas..."></div>
    <div style="margin-top:8px">${sliderRow('Geser X', 'freeText.x', 0, 100, 1, 50)}${sliderRow('Geser Y', 'freeText.y', 0, 100, 1, 50)}
    ${sliderRow('Ukuran', 'freeText.size', 10, 120, 1, 36)}${sliderRow('Opacity', 'freeText.opacity', 0, 100, 1, 100)}</div>
    <div class="field"><label>Warna</label><input type="color" data-color="freeText.color" value="${st.freeText.color}"></div></div>`;
}
function panelEffects() {
  const st = ensureParticles(batchSettings());
  const fxSet = st.effectSet || [], partGroup = (key,label) => { const p=st[key];
    return `<div class="group"><h3>${label}</h3>${chips(key+'Mode', [['auto','Auto (acak per batch)'],['multi','Multi-pilih']], p.mode)}
    <div class="note">${p.mode==='auto'?'Auto sekarang: '+(p.type||'-')+'.':'Centang beberapa jenis, tampil bersamaan.'}</div>
    ${p.mode==='multi'?`<div class="chips" style="margin-top:6px">${PARTICLE_TYPES.map(([v,l])=>`<button class="chip ${p.set.includes(v)?'active':''}" data-part-check="${key}:${v}">${p.set.includes(v)?'✓ ':''}${l}</button>`).join('')}</div>`:''}
    <div style="margin-top:8px">${sliderRow('Jumlah',key+'.count',0,240,2,60)}${sliderRow('Ukuran',key+'.size',20,240,1,100)}
    ${sliderRow('Kecepatan',key+'.speed',10,300,5,100)}${sliderRow('Opacity',key+'.opacity',0,100,1,70)}
    ${sliderRow('Geser X',key+'.x',0,100,1,50)}${sliderRow('Geser Y',key+'.y',0,100,1,50)}</div>
    <div class="field"><label>Warna</label><input type="color" data-color="${key}.color" value="${p.color}"></div></div>`; };
  return `<h2>Effects</h2><div class="sub">Efek multi-pilih atau Auto mengikuti beat.</div>
  <div class="group"><h3>Effect</h3>${chips('effectMode', [['auto','Auto (acak per batch)'],['multi','Multi-pilih']], st.effectMode || 'multi')}
    <div class="note">${st.effectMode==='auto'?'Auto sekarang: '+activeEffects(st).join(', ')+'.':'Centang lebih dari 1 efek, tampil bersamaan.'}</div>
    ${st.effectMode!=='auto'?`<div class="chips" style="margin-top:6px">${EFFECTS.filter(([v])=>v!=='none').map(([v,l])=>`<button class="chip ${fxSet.includes(v)?'active':''}" data-effect-check="${v}">${fxSet.includes(v)?'✓ ':''}${l}</button>`).join('')}</div>`:''}
    <div style="margin-top:8px">${sliderRow('Kekuatan', 'effectStrength', 0, 100, 1, 50)}${sliderRow('Opacity', 'effectOpacity', 0, 100, 1, 100)}</div></div>
  ${partGroup('particles1','Partikel 1')}${partGroup('particles2','Partikel 2')}`;
}
function panelOverlay() {
  const st = batchSettings();
  return `<h2>Overlay</h2><div class="sub">Lapisan di atas footage batch aktif.</div>
  <div class="group"><h3>Cara Pilih</h3>${chips('overlayMode', [['auto','Auto (acak per batch)'],['manual','Pilih Sendiri']], st.overlayMode || 'manual')}
    <div class="note">${st.overlayMode==='auto' ? 'Auto: overlay diacak sendiri sesuai jumlah batch, tiap batch beda. Sekarang: '+st.overlay+'.' : 'Pilih overlay untuk batch aktif. Lapisan tambahan tetap bisa ditambah.'}</div></div>
  <div class="group"><h3>Overlay</h3>${cards('overlay', OVERLAYS, st.overlay)}
    <div style="margin-top:8px">${sliderRow('Kekuatan', 'overlayStrength', 0, 100, 1, 35)}${sliderRow('Opacity', 'overlayOpacity', 0, 100, 1, 100)}
    ${sliderRow('Geser X', 'overlayX', 0, 100, 1, 50)}${sliderRow('Geser Y', 'overlayY', 0, 100, 1, 50)}
    ${sliderRow('Ukuran', 'overlaySize', 20, 220, 1, 100)}</div>
    <div class="note">Overlay bisa diseret dan dibesar-kecilkan di preview.</div></div>`;
}
function panelSpectrum() {
  const st = ensureSpec(batchSettings());
  return `<h2>Spectrum</h2><div class="sub">Seret di preview untuk memindah. Pegangan sisi kiri/kanan memendekkan, atas/bawah mengatur tinggi, sudut keduanya.</div>
  <div class="group"><h3>Jenis</h3>${chips('spectrum', [['none', 'Tidak Ada'], ['bars', 'Batang'], ['lingkaran', 'Lingkaran'], ['orbit', 'Orbit'], ['gelombang', 'Gelombang']], st.spectrum)}
    <div class="field" style="margin-top:8px"><label>Garis Gerakan</label>
    ${chips('spectrumLine', [['bawah', 'Bawah'], ['center', 'Center'], ['atas', 'Atas'], ['cermin', 'Cermin Kiri-Kanan'], ['kiri', 'Kiri Saja'], ['kanan', 'Kanan Saja']], st.spectrumLine)}</div>
    <div class="note">Center: batang tumbuh atas-bawah dari garis tengah. Cermin: gerakan seimbang dari tengah ke kanan dan kiri.</div></div>
  <div class="group"><h3>Kotak Batang</h3>
    ${sliderRow('Jumlah Kotak', 'spectrumBars', 8, 96, 1, 48)}
    ${sliderRow('Lebar', 'spectrumW', 5, 98, 1, 43)}
    ${sliderRow('Tinggi', 'spectrumH', 3, 70, 1, 16)}
    ${sliderRow('Ketebalan', 'spectrumThick', 10, 100, 1, 70)}
    ${sliderRow('Jarak Kotak', 'spectrumGap', 0, 20, 1, 2)}
    ${sliderRow('Opacity', 'spectrumOpacity', 0, 100, 1, 100)}
    ${sliderRow('Glow', 'spectrumGlow', 0, 30, 1, 8)}
    <div class="row" style="margin-top:4px">
      <div class="field"><label>Warna Kiri</label><input type="color" data-color="spectrumColor1" value="${st.spectrumColor1}"></div>
      <div class="field"><label>Warna Tengah</label><input type="color" data-color="spectrumColor2" value="${st.spectrumColor2}"></div>
      <div class="field"><label>Warna Kanan</label><input type="color" data-color="spectrumColor3" value="${st.spectrumColor3}"></div>
    </div></div>
  <div class="group"><h3>Posisi</h3>
    ${sliderRow('Geser X', 'spectrumX', 0, 100, 1, 50)}${sliderRow('Geser Y', 'spectrumY', 0, 100, 1, 84)}
    <div class="chips" style="margin-top:6px">${[['50,50', 'Center'], ['22,84', 'Kiri Bawah'], ['78,84', 'Kanan Bawah'], ['50,84', 'Bawah'], ['50,16', 'Atas']].map(([v, l]) => `<button class="chip" data-spec-pos="${v}">${l}</button>`).join('')}</div></div>
  <div class="group"><h3>Beat</h3>
    ${chips('spectrumBeat', [['1', 'Ikuti Beat'], ['0', 'Tidak Ikuti Beat']], st.spectrumBeat ? '1' : '0')}
    <div style="margin-top:8px">${sliderRow('Kekuatan Beat', 'spectrumBeatStrength', 0, 100, 1, 60)}</div>
    <div class="note">Batang dinormalisasi per pita: kiri, tengah, kanan semua bergerak.</div></div>`;
}
function panelStickers() {
  const st = batchSettings();
  return `<h2>Stickers</h2><div class="sub">Opsional: stiker tidak ditambahkan otomatis. Tambah sendiri bila mau.</div>
  <div class="group"><h3>Pilih Stiker</h3>
    <div class="cards">
      <button class="card ${st.sticker === 'none' ? 'active' : ''}" data-card="sticker" data-val="none"><span class="emo">∅</span>Tidak Ada</button>
      ${Object.entries(STICKERS).map(([v, [emo, label]]) => `<button class="card ${st.sticker === v ? 'active' : ''}" data-card="sticker" data-val="${v}"><span class="emo">${emo}</span>${label}</button>`).join('')}
    </div></div>
  <div class="group"><h3>Posisi</h3>${sliderRow('Geser X', 'stickerX', 0, 100, 1, 82)}${sliderRow('Geser Y', 'stickerY', 0, 100, 1, 16)}${sliderRow('Ukuran', 'stickerSize', 24, 260, 1, 90)}${sliderRow('Opacity', 'stickerOpacity', 0, 100, 1, 100)}</div>`;
}
const FILTER_LIST = [['none', 'Asli', 'linear-gradient(135deg,#888,#bbb)'], ['sinematik', 'Sinematik', 'linear-gradient(135deg,#3f3a30,#14100a)'],
  ['danau', 'Lake / Danau', 'linear-gradient(135deg,#38bdf8,#0e7490)'], ['alam', 'Alam', 'linear-gradient(135deg,#22c55e,#14532d)'],
  ['vintage', 'Vintage', 'linear-gradient(135deg,#d6b48a,#7c5a36)'], ['neon', 'Neon', 'linear-gradient(135deg,#e879f9,#22d3ee)'],
  ['hangat', 'Hangat', 'linear-gradient(135deg,#fb923c,#9a3412)'], ['dingin', 'Dingin', 'linear-gradient(135deg,#93c5fd,#1e3a8a)'],
  ['mono', 'Mono', 'linear-gradient(135deg,#e5e5e5,#262626)'], ['vivid', 'Vivid', 'linear-gradient(135deg,#f43f5e,#facc15,#22c55e)'],
  ['kulit', 'Kulit', 'linear-gradient(135deg,#fcd9b8,#c98a5e)'], ['malam', 'Malam', 'linear-gradient(135deg,#1e293b,#020617)']];
function panelFilters() {
  const st = batchSettings();
  return `<h2>Filters</h2><div class="sub">Klik filter langsung mengubah preview dan render.</div>
  <div class="group"><h3>Filter</h3>${cards('filter', FILTER_LIST, st.filter)}
    <div style="margin-top:8px">${sliderRow('Kekuatan', 'filterStrength', 0, 100, 1, 60)}</div>
    <div class="note">Kekuatan tercatat per batch; tampilan filter mengikuti pilihan.</div></div>`;
}
const TRANSITION_LIST = [['fade','Fade'],['blur','Blur'],['whip','Whip'],['split','Split'],['glitch','Glitch RGB'],['lightleak','Light Leak'],['zoom','Zoom'],['rotasi','Rotasi'],['geser','Geser Dorong'],['iris','Iris Lingkaran'],['wipediag','Wipe Diagonal'],['pixelize','Pixelize'],['radial','Radial'],['squeeze','Squeeze'],['cover','Cover'],['uncover','Uncover'],['clock','Clock Wipe'],['fadehitam','Fade Hitam'],['none','Potong Langsung']];
const TRANS_STRONG = ['zoom','whip','geser','cover','fade','blur']; // auto mulus; glitch/split/pixelize hanya pilihan manual
const TRANS_CALM = ['fade','blur','lightleak','iris','zoom','geser'];
function assignTransitions(b) {
  if (!b || !b.segments || b.mode === 'L1') return; // L1 Reverse/Mix transisinya tetap lembut
  const st = b.settings, r = mulberry32((b.seed || 1) ^ 0x51ab);
  const poolAll = (AUTO_STYLES[st.style] || {}).transPool || TRANS_CALM;
  let last = '';
  b.segments.forEach((seg, i) => {
    if (i === 0) { seg.transIn = 'none'; return; }
    if (seg.transIn === 'none' && b.mode === 'L1') return; // sambungan Reverse tetap mulus
    let pool;
    if (st.transitionMode === 'multi' && (st.transitionSet || []).length) pool = st.transitionSet;
    else { const e = seg.energy ?? energyAt(b.analysis, seg.start);
      pool = e >= 0.55 ? [...poolAll.filter(x=>TRANS_STRONG.includes(x)), ...TRANS_STRONG]
           : [...poolAll.filter(x=>TRANS_CALM.includes(x)), ...TRANS_CALM]; }
    const choices = [...new Set(pool)].filter(x => x !== last);
    seg.transIn = choices[Math.floor(r() * choices.length)] || pool[0] || 'fade';
    last = seg.transIn;
    if (!seg.transDur) seg.transDur = st.transitionDur;
  });
}
function panelTransitions() {
  const st = batchSettings();
  const mode = st.transitionMode || 'auto', set = st.transitionSet || [];
  return `<h2>Transitions</h2><div class="sub">Transisi antar klip diacak per potongan, tidak monoton.</div>
  <div class="group"><h3>Cara Pilih</h3>${chips('transitionMode', [['auto','Auto (ikut beat/energi)'],['multi','Multi-pilih Manual']], mode)}
    <div class="note">${mode === 'auto' ? 'Auto: sistem memilih transisi per potongan mengikuti beat, energi, dan mood gaya.' : 'Centang beberapa transisi, tiap potongan diacak dari yang dipilih tanpa pengulangan berturut-turut.'}</div>
    ${mode === 'multi' ? `<div class="chips" style="margin-top:8px">${TRANSITION_LIST.map(([v,l]) => `<button class="chip ${set.includes(v) ? 'active' : ''}" data-trans-check="${v}">${set.includes(v) ? '✓ ' : ''}${l}</button>`).join('')}</div>` : `<div class="note">Pilihan Auto: ${TRANSITION_LIST.filter(([v])=>v!=='none'&&v!=='fadehitam').map(([,l])=>l).join(', ')}.</div>`}
    <div class="field" style="margin-top:8px"><label>Kecepatan Potong</label>
    ${chips('speed', [['lambat', 'Lambat'], ['sedang', 'Sedang'], ['cepat', 'Cepat']], st.speed)}</div>
    <div style="margin-top:8px">${sliderRow('Durasi (detik)', 'transitionDur', 0, 2.5, 0.1, 0.8)}</div>
    <div class="note">Kecepatan berlaku saat Acak &amp; Susun berikutnya. Durasi transisi langsung terlihat di preview.</div></div>`;
}
function panelLirik() {
  const st = batchSettings();
  const b = activeBatch();
  return `<h2>Auto Lirik</h2><div class="sub">Lirik tersimpan otomatis per lagu.</div>
  <div class="group"><h3>Deteksi Otomatis Penuh (Groq Gratis)</h3>
    <div class="field"><label>API Key Groq (hanya memori sesi)</label><input type="password" id="groqKey" value="${esc(S.groqKey)}" placeholder="gsk_..."></div>
    <div class="note">Buat key gratis di console.groq.com/keys. Key tidak disimpan.</div>
    <button class="btn btn-block" id="openGroq">Buka console.groq.com/keys</button>
    <button class="btn btn-primary btn-block" id="lyricDetect" ${b ? '' : 'disabled'}>Deteksi &amp; Sinkron Lirik</button>
    ${b ? `<div class="note">Lagu aktif: ${esc(b.songs[0].name)}</div>` : '<div class="note warn">Susun batch dulu agar ada lagu aktif.</div>'}
  </div>
  <div class="group"><h3>Tempel Lirik + Sinkron Otomatis</h3>
    <textarea id="lyricText" placeholder="Satu baris lirik per baris...">${esc(st.lyrics.map(l => l.text).join('\n'))}</textarea>
    <button class="btn btn-block" id="lyricPaste" ${b ? '' : 'disabled'}>Sinkron Otomatis</button>
    <div class="row" style="margin-top:6px">
      <button class="btn" id="lyricImport">Impor .lrc/.srt/.txt</button>
      <button class="btn" id="lyricClear">Tanpa Lirik</button>
    </div>
    <input type="file" id="lyricFile" accept=".lrc,.srt,.txt" class="hidden">
    <div class="note">${st.lyrics.length ? `${st.lyrics.length} baris lirik tersimpan untuk batch ini.` : 'Belum ada lirik di batch ini.'}</div>
  </div>
  <div class="group"><h3>Gaya CC</h3>
    ${chips('lyricMode', [['karaoke', 'Karaoke'], ['datar', 'Datar'], ['rolling', 'Rolling']], st.lyricStyle.mode)}
    <div style="margin-top:8px">${sliderRow('Geser X', 'lyricStyle.x', 0, 100, 1, 50)}${sliderRow('Geser Y', 'lyricStyle.y', 0, 100, 1, 86)}${sliderRow('Ukuran', 'lyricStyle.size', 12, 96, 1, 34)}${sliderRow('Opacity', 'lyricStyle.opacity', 0, 100, 1, 100)}</div>
    <div class="row"><div class="field"><label>Warna</label><input type="color" id="lyricColor" value="${st.lyricStyle.color}"></div>
    <div class="field"><label>Highlight</label><input type="color" id="lyricHi" value="${st.lyricStyle.highlight}"></div></div>
  </div>`;
}
const GENRES = { umum: { bass: 2, vokal: 2, ruang: 12, limiter: -1 }, hardtechno: { bass: 5, vokal: 1, ruang: 18, limiter: -1 },
  blues: { bass: 2, vokal: 3, ruang: 22, limiter: -2 }, jazz: { bass: 1, vokal: 2, ruang: 16, limiter: -2 },
  pop: { bass: 3, vokal: 4, ruang: 14, limiter: -1 }, dangdut: { bass: 4, vokal: 3, ruang: 20, limiter: -1 },
  reggae: { bass: 5, vokal: 2, ruang: 18, limiter: -1.5 } };
function panelMixPro() {
  const st = batchSettings(); const m = st.mix;
  return `<h2>Mix Pro</h2><div class="sub">Mastering lagu proyek, tempo dan vokal terjaga.</div>
  <div class="group"><h3>Kontrol Genre</h3>
    ${chips('genre', Object.keys(GENRES).map(g => [g, g === 'hardtechno' ? 'Hard Techno' : g[0].toUpperCase() + g.slice(1)]), m.genre)}
    <div style="margin-top:8px">
    ${sliderRow('Bass (dB)', 'mix.bass', -6, 8, 0.5, 0)}${sliderRow('Vokal (dB)', 'mix.vokal', -6, 8, 0.5, 0)}
    ${sliderRow('Ruang %', 'mix.ruang', 0, 60, 1, 10)}${sliderRow('Limiter (dB)', 'mix.limiter', -6, 0, 0.5, -1)}</div>
    <div class="note">Slider langsung mengubah suara saat lagu diputar. Bass dijaga tidak menutupi vokal.</div></div>
  <div class="group"><h3>Terapkan</h3>
    <button class="btn btn-primary btn-block" id="mixApply">${m.applied ? 'Mastering Terpasang ✓' : 'Terapkan ke Proyek'}</button>
    <button class="btn btn-block" id="mixReset">Kembalikan Asli</button>
    <button class="btn btn-block" id="mixDownload" ${activeBatch() ? '' : 'disabled'}>Download Mastering WAV</button>
    <div class="note">A/B: putar lagu, ubah slider, dengar bedanya. Render memakai mastering terpasang.</div></div>`;
}

/* Panel RENDERING: keterangan proses render yang sedang berjalan,
   nilai nyata dari FFmpeg yang berubah selama render. */
function gpuLabel() {
  const g = encoderInfo && encoderInfo.gpu;
  if (!g || !g.name) return ''; // tidak terbaca: jangan menebak GPU
  return g.name + (g.vramGB ? ` · VRAM ${fmtId(g.vramGB)} GB` : '');
}
function renderingPanelHtml(prefix = 'r') {
  const job = currentJob || S.queue.find(j => j.status === 'render') || null;
  const shutdown = localStorage.getItem('sjtr_shutdown_after') === '1';
  if (!job && !rendering) return '';
  const j = job || {};
  const b = j.batch || {};
  const out = outputSize();
  const elapsed = j.startedAt ? (Date.now() - j.startedAt) / 1000 : (j.elapsed || 0);
  const totalEst = elapsed + (j.eta || 0);
  const pct = Math.round((j.progress || 0) * 100);
  const row = (k, v) => `<div class="kv"><span>${k}</span><b>${v}</b></div>`;
  return `<div class="group rendering-panel"><h3>RENDERING</h3>
    ${row('Status', esc(renderPaused ? 'Dijeda' : (j.stage || (j.status === 'render' ? 'Merender' : j.status || 'Menyiapkan'))))}
    ${row('Antrian', `${j.queuePos || 1} dari ${j.queueTotal || S.queue.length || 1} job`)}
    ${row('Batch', `${b.batchIndex || j.queuePos || 1}/${(S.project && S.project.batchCount) || j.queueTotal || S.batches.length || 1}${j.projectName ? ' · ' + esc(j.projectName) : ''}`)}
    ${row('Output', esc(j.outputPath || (outputDir ? outputDir + ' · ' + (j.name || '') + '.mp4' : (j.name || '-') + '.mp4')))}
    ${row('Resolusi', `${out.w}×${out.h} · ${S.output.orientation}`)}
    ${row('FPS', `${S.output.fps} fps${j.fps ? ` · proses ${fmtId(j.fps, 0)} fps` : ''}${j.frame ? ` · frame ${j.frame}` : ''}`)}
    ${row('Bitrate', `${S.output.bitrateK} kbps${j.bitrateKbps ? ` · aktual ${Math.round(j.bitrateKbps)} kbps` : ''} · audio 192 kbps`)}
    ${row('Mode', esc(S.output.mode))}
    ${row('Encoder', esc(j.encoder || (encoderInfo ? encoderInfo.chosen.label : 'memeriksa…')))}
    ${gpuLabel() ? row('GPU', esc(gpuLabel())) : ''}
    ${row('Render (menit:detik)', `${fmtClock(elapsed)} berjalan / ±${fmtClock(totalEst)} total · sisa ±${fmtClock(j.eta || 0)} · video ${fmtClock(j.outTime || 0)}/${fmtClock(b.duration || 0)}`)}
    ${row('Speed', `${fmtId(j.speed || 0)}x`)}
    <div class="progress" style="height:14px;margin:8px 0 4px"><div style="width:${pct}%"></div></div>
    <div class="note" style="text-align:center"><b>${pct}%</b></div>
    <label class="check-row"><input type="checkbox" id="${prefix}Shutdown" ${shutdown ? 'checked' : ''}>
      Shutdown setelah render selesai</label>
    <div class="row" style="margin-top:6px">
      <button class="btn" id="${prefix}Pause" ${rendering ? '' : 'disabled'}>${renderPaused ? 'Lanjut' : 'Jeda'}</button>
      <button class="btn btn-danger-ghost" id="${prefix}Cancel" ${rendering ? '' : 'disabled'}>Cancel</button>
      <button class="btn" id="${prefix}OpenFolder" ${outputDir ? '' : 'disabled'}>Buka Folder</button>
      ${prefix === 'rp' ? '<button class="btn" id="rpClose">Tutup</button>' : ''}
    </div></div>`;
}
/* Pop-up RENDERING tengah layar: muncul begitu render mulai, tetap
   tampil selama render berjalan, isi sama dengan panel Antrean
   (status/antrian/batch/output/FPS/bitrate/mode/encoder/GPU/waktu
   menit:detik/speed/progress/shutdown/Cancel/Buka Folder). */
let renderingPopupHidden = false;
function updateRenderingPopup() {
  const root = $('#renderingPopupRoot');
  if (!root) return;
  if (!rendering || renderingPopupHidden) { root.innerHTML = ''; return; }
  root.innerHTML = `<div class="rendering-popup-back"><div class="rendering-popup">${renderingPanelHtml('rp')}</div></div>`;
  const rsh = $('#rpShutdown', root);
  if (rsh) rsh.onchange = () => { localStorage.setItem('sjtr_shutdown_after', rsh.checked ? '1' : '0');
    toast(rsh.checked ? 'Komputer akan shutdown 60 detik sesudah semua render selesai.' : 'Shutdown sesudah render dimatikan.'); };
  const rp = $('#rpPause', root); if (rp) rp.onclick = toggleRenderPause;
  const rc = $('#rpCancel', root); if (rc) rc.onclick = async () => { if (currentJob && window.sj) await window.sj.renderCancel(currentJob.jobId); };
  const ro = $('#rpOpenFolder', root); if (ro) ro.onclick = async () => { if (outputDir && window.sj.openFolder) await window.sj.openFolder(outputDir); };
  const rx = $('#rpClose', root); if (rx) rx.onclick = () => { renderingPopupHidden = true; updateRenderingPopup();
    toast('Pop-up rendering ditutup. Render tetap berjalan, buka lagi dari menu Antrean.'); };
}
function panelAntrian() {
  const jobs = S.queue;
  return `<h2>Antrean Render</h2><div class="sub">Render berurutan satu per satu dari antrean.</div>
  ${renderingPanelHtml()}
  ${rendering ? '<button class="btn btn-block" id="qShowPopup">Tampilkan Pop-up Rendering</button>' : ''}
  <div class="group"><h3>Job (${jobs.length})</h3>
    ${jobs.length ? jobs.map((j, i) => jobHtml(j, i)).join('') : '<div class="note">Antrean kosong. Susun batch lalu Tambahkan ke Antrean.</div>'}
    <button class="btn btn-primary btn-block" id="qRender" ${jobs.some(j => j.status === 'menunggu' || j.status === 'gagal') ? '' : 'disabled'}>Render Semua Antrean</button>
    <div class="row" style="margin-top:6px"><button class="btn" id="qPause" ${rendering ? '' : 'disabled'}>${renderPaused ? 'Lanjut' : 'Jeda'}</button>
    <button class="btn" id="qCancel" ${rendering ? '' : 'disabled'}>Batalkan Job Ini</button></div>
    <button class="btn btn-block" id="qRetry" ${jobs.some(j => j.status === 'gagal') ? '' : 'disabled'}>Ulangi yang Gagal</button>
    <div class="note">Render FFmpeg, bukan realtime: progress nyata per job, encoder GPU gagal/macet diulangi otomatis sampai CPU, job gagal tetap tampil dengan sebab dan tombol Salin Detail Error.</div>
    <div class="note">${gpuLabel() ? `GPU terdeteksi: <b>${esc(gpuLabel())}</b><br>` : ''}${encoderInfo ? `Encoder terpilih: <b>${esc(encoderInfo.chosen.label)}</b>${encoderInfo.available.length > 1 ? ' · cadangan: ' + encoderInfo.available.slice(1).map(e => esc(e.label)).join(', ') : ''}` : 'Encoder GPU perangkat diperiksa saat aplikasi dibuka.'}</div></div>
  <div class="group"><h3>Register Hasil</h3>
    <div class="note">${S.project ? `Proyek aktif: ${esc(S.project.name)} · ID ${esc(S.project.id.slice(0, 8))}… · dibuat ${new Date(S.project.createdAt).toLocaleString('id-ID')}<br>` : ''}Kode Pengguna: ${esc(userCode().slice(0, 8))}… · Nomor urut berikutnya: ${nextSeq(false)} · Proyek tersimpan: ${loadProjects().length}</div>
    <button class="btn btn-block" id="regExport">Ekspor Register CSV</button>
    <div class="row" style="margin-top:6px"><button class="btn" id="updCheck">Cek Update</button>
    <button class="btn" id="updFile">Pasang Update Kecil</button></div>
    <div class="note">Full installer untuk pengguna baru. Update berikutnya cukup paket kecil file yang berubah, lisensi tetap.</div></div>`;
}
function jobHtml(j, i) {
  const stMap = { menunggu: 'Menunggu', render: 'Merender', selesai: 'Selesai ✓', gagal: 'Gagal', batal: 'Dibatalkan' };
  const cls = j.status === 'selesai' ? 'status-ok' : j.status === 'gagal' ? 'status-err' : j.status === 'render' ? 'status-run' : '';
  return `<div class="job"><div class="jname">${esc(j.name)}</div>
    <div class="jmeta">${j.projectName ? esc(j.projectName) + ' · ' : ''}${j.batch.mode} · ${fmtTime(j.batch.duration)} · ${j.batch.songs.length} lagu${j.batch.audioInfo && j.batch.audioInfo.filler ? ` (${j.batch.audioInfo.fresh} segar + ${j.batch.audioInfo.filler} pengisi acak: ${esc(j.batch.audioInfo.fillerNames.join(', '))})` : ''} · <span class="${cls}">${stMap[j.status]}</span>${j.message ? ' · ' + esc(j.message) : ''}</div>
    <div class="progress"><div style="width:${Math.round(j.progress * 100)}%"></div></div>
    ${j.status === 'selesai' && j.outputPath ? `<div class="jmeta">Hasil: ${esc(j.outputPath)}</div>` : ''}
    <div class="jrow"><span class="muted">${Math.round(j.progress * 100)}%${j.eta ? ' · sisa ±' + fmtTime(j.eta) : ''}</span>
    ${j.status === 'gagal' ? `<button class="btn btn-small" data-job-copy="${i}">Salin Detail Error</button>` : ''}
    ${j.status === 'menunggu' || j.status === 'gagal' || j.status === 'batal' || j.status === 'selesai' ? `<button class="btn btn-small" data-job-del="${i}">Hapus</button>` : ''}</div></div>`;
}
function userCode() {
  let c = localStorage.getItem(LS_USERCODE);
  if (!c) { c = randHex(16); localStorage.setItem(LS_USERCODE, c); }
  return c;
}
function nextSeq(commit = true) {
  const n = parseInt(localStorage.getItem(LS_SEQ) || '0', 10) + 1;
  if (commit) localStorage.setItem(LS_SEQ, String(n));
  return n;
}
function addBatchesToQueue() {
  if (!S.batches.length) { toast('Belum ada batch tersusun.', true); return; }
  let added = 0;
  for (const b of S.batches) {
    if (S.queue.some(j => j.batch.id === b.id && (j.status === 'menunggu' || j.status === 'render'))) continue;
    const seq = nextSeq(); // nomor urut global naik terus, tidak didaur ulang
    const name = `SekawanJaya-${String(seq).padStart(4, '0')}-${b.songs[0].name.replace(/\.[^.]+$/, '').slice(0, 40)}`;
    S.queue.push({ batch: b, name, seq, status: 'menunggu', progress: 0, eta: 0, message: '',
      projectId: b.projectId || (S.project && S.project.id) || '',
      projectName: b.projectName || (S.project && S.project.name) || '',
      projectCreatedAt: b.projectCreatedAt || (S.project && S.project.createdAt) || '',
      metadataId: b.metadataId || randHex(16),
      resultId: randHex(16) }); // ID hasil unik baru per job
    added++;
  }
  if (added) { persistActiveProject(); persistQueue(); }
  toast(added ? `${added} batch masuk antrean render.` : 'Batch ini sudah ada di antrean.');
  updateHeader(); renderPanel();
}

/* ================= Render antrean (FFmpeg) =================
   Render tidak lagi merekam canvas realtime. Rencana batch dikirim ke
   proses utama, FFmpeg merender dengan encoder GPU perangkat apa pun
   (NVENC/QSV/AMF/VideoToolbox) fallback CPU x264, MP4 H.264 + AAC.
   Progress nyata, watchdog macet 4 menit lalu ulangi encoder berikutnya, jeda/lanjut/batal. */
let rendering = false, renderPaused = false, currentJob = null, outputDir = '';
let encoderInfo = null;
async function refreshEncoderInfo() {
  if (!window.sj || !window.sj.ffmpegInfo) return;
  try {
    encoderInfo = await window.sj.ffmpegInfo();
    const el = $('#gpuInfo');
    if (el && encoderInfo) el.textContent = (gpuLabel() ? 'GPU: ' + gpuLabel() + ' · ' : '') + 'Encoder: ' + encoderInfo.chosen.label;
    if (S.menu === 'antrian') renderPanel();
  } catch { /* abaikan */ }
}
function buildPlan(job) {
  const b = job.batch;
  const { w, h } = outputSize();
  // analysis gabungan: beat sudah absolut terhadap awal batch.
  const beats = ((b.analysis && b.analysis.beats) || []).filter(bt => bt > 0 && bt < b.duration);
  const jedugBeats = ((b.analysis && b.analysis.jedugBeats) || []).filter(jb => jb.t > 0 && jb.t < b.duration);
  return {
    duration: b.duration,
    title: job.name,
    metadata: { projectId: job.projectId || '', projectName: job.projectName || '',
      projectCreatedAt: job.projectCreatedAt || '', batchMetadataId: job.metadataId || '',
      resultId: job.resultId || '', seq: job.seq, userCode: userCode(),
      createdAt: new Date().toISOString() },
    output: { w, h, fps: S.output.fps, bitrateK: S.output.bitrateK, mode: S.output.mode },
    segments: b.segments.map(seg => ({
      path: seg.file.path, kind: seg.file.kind, start: seg.start, end: seg.end,
      srcStart: seg.srcStart || 0, reverse: !!seg.reverse,
      zoomFrom: seg.zoomFrom, zoomTo: seg.zoomTo, zoomPeak: seg.zoomPeak || null, panX: seg.panX, panFrom: seg.panFrom ?? null, panTo: seg.panTo ?? null,
      transIn: seg.transIn || null, transDur: seg.transDur || null, flash: !!seg.flash, flashStrength: seg.flashStrength || 0, rampExp: seg.rampExp || 1, rate: seg.rate || 1, slowmo: !!seg.slowmo,
    })),
    songs: b.songs.map(song => ({ path: song.path, duration: song.duration || 0, filler: !!song.filler,
      title: song.name.replace(/\.[^.]+$/, '') })),
    audioInfo: b.audioInfo || { fresh: b.songs.length, filler: 0, fillerNames: [] },
    beats, jedugBeats,
    settings: JSON.parse(JSON.stringify(b.settings)),
  };
}
function releaseFolders() {
  // Sesudah render selesai tidak ada folder terkunci: pengguna bebas
  // ganti folder Visual/Audio. Bahan terpakai sudah pindah Sudah Dipakai.
  for (const t of [S.media, S.auto]) {
    t.visualDir = ''; t.visualName = ''; t.visualFiles = [];
    t.audioDir = ''; t.audioName = ''; t.audioFiles = []; t.audioUsedFiles = [];
  }
  if (S.media.l2Checked) S.media.l2Checked.clear();
}
async function renderQueue() {
  if (rendering) { toast('Render sedang berjalan. Tunggu job ini selesai atau tekan Cancel.'); setMenu('antrian'); return; }
  const pending = S.queue.filter(j => j.status === 'menunggu' || j.status === 'gagal');
  if (!pending.length) { toast('Tidak ada job menunggu di antrean.', true); return; }
  if (!window.sj || !window.sj.renderStart) { toast('Render FFmpeg hanya di aplikasi EXE.', true); return; }
  if (!outputDir) outputDir = localStorage.getItem(LS_OUTPUT_DIR) || '';
  if (!outputDir) {
    outputDir = await window.sj.pickOutputDir();
    if (!outputDir) { toast('Render dibatalkan: folder hasil belum dipilih.', true); return; }
    localStorage.setItem(LS_OUTPUT_DIR, outputDir);
  }
  rendering = true; renderPaused = false; renderingPopupHidden = false;
  window.sj.renderAwake(true);
  updateRenderingPopup(); // pop-up tengah layar begitu render mulai
  pending.forEach((job, i) => { job.queuePos = i + 1; job.queueTotal = pending.length; });
  setMenu('antrian'); // panel RENDERING langsung terlihat
  try {
    for (const job of pending) {
      if (!rendering) break;
      await renderJob(job);
    }
  } finally {
    rendering = false; currentJob = null; persistQueue(); updateRenderingPopup();
  }
  window.sj.renderAwake(false);
  const allDone = pending.every(j => j.status === 'selesai');
  if (allDone) releaseFolders();
  if (allDone && localStorage.getItem('sjtr_shutdown_after') === '1' && window.sj.shutdownPc) {
    const ok = await window.sj.shutdownPc();
    if (ok) toast('Render selesai. Komputer shutdown dalam 60 detik, batalkan dengan shutdown /a bila berubah pikiran.', false, 30000);
  }
  updateHeader(); renderPanel();
  toast(allDone
    ? 'Antrean render selesai. Kunci folder dilepas, silakan ganti folder bebas.'
    : 'Antrean render selesai diproses.');
}
async function renderJob(job) {
  currentJob = job; job.status = 'render'; job.progress = 0; job.eta = 0; job.message = '';
  job.detail = ''; job.logPath = '';
  job.stage = 'Menyiapkan render'; job.speed = 0; job.fps = 0; job.bitrateKbps = 0;
  job.frame = 0; job.outTime = 0; job.elapsed = 0; job.startedAt = Date.now();
  persistQueue(); updateRenderingPopup();
  renderPanel(); updateHeader();
  const sep = outputDir.includes('\\') ? '\\' : '/';
  let target = outputDir + sep + job.name + '.mp4'; let n = 1;
  while (await window.sj.fileExists(target)) target = outputDir + sep + `${job.name} (${n++}).mp4`;
  job.outputPath = target; job.stage = 'Merender'; persistQueue(); renderPanel();
  const jobId = 'job-' + job.seq + '-' + Date.now();
  job.jobId = jobId;
  let lastPanelAt = 0;
  const off = window.sj.onRenderProgress((p) => {
    if (p.jobId !== jobId) return;
    job.progress = p.progress; job.eta = p.eta || 0;
    if (p.encoder) job.encoder = p.encoder.label;
    if (p.stage) job.stage = p.stage;
    if (p.speed) job.speed = p.speed; // speed nyata FFmpeg, berubah selama render
    if (p.fps) job.fps = p.fps;
    if (p.bitrateKbps) job.bitrateKbps = p.bitrateKbps;
    if (p.frame) job.frame = p.frame;
    if (p.outTime) job.outTime = p.outTime;
    if (p.elapsed) job.elapsed = p.elapsed;
    if (p.note) toast(p.note);
    const now = Date.now();
    if (now - (job._persistAt || 0) > 5000) { job._persistAt = now; persistQueue(); }
    if (now - lastPanelAt > 250) { lastPanelAt = now; updateRenderingPopup(); if (S.menu === 'antrian') renderPanel(); }
    updateHeader();
  });
  // Keterangan panel diperbarui berkala tiap 0,5 detik (waktu berjalan
  // dan sisa), tidak menunggu blok progress berikutnya.
  const ticker = setInterval(() => {
    job.elapsed = (Date.now() - job.startedAt) / 1000;
    updateRenderingPopup();
    if (S.menu === 'antrian') renderPanel();
    updateHeader();
  }, 500);
  let result;
  try {
    result = await window.sj.renderStart({ jobId, plan: buildPlan(job), outputPath: target });
  } catch (e) {
    result = { ok: false, error: e.message };
  } finally { clearInterval(ticker); if (off) off(); }
  job.detail = result.detail || job.detail || '';
  job.logPath = result.logPath || job.logPath || '';
  if (result.ok) {
    // Selesai hanya bila file hasil benar-benar ada dan tidak kosong.
    let outSize = result.outputSize || 0;
    try { if (window.sj.fileSize) outSize = await window.sj.fileSize(target); } catch { /* pakai ukuran dari mesin render */ }
    if (!(outSize > 1024)) {
      result = { ok: false, detail: job.detail, logPath: job.logPath,
        error: 'Mesin render mengaku selesai tetapi file hasil tidak ditemukan/kosong di folder hasil. Periksa ruang disk dan folder hasil, lalu ulangi job ini.' };
    }
  }
  if (result.ok) {
    job.status = 'selesai'; job.progress = 1; job.eta = 0; job.stage = 'Selesai';
    job.encoder = result.encoder ? result.encoder.label : job.encoder;
    job.message = target;
    registerResult(job, 'mp4', 0);
    const stillNeeded = new Set(S.queue
      .filter(j => j !== job && (j.status === 'menunggu' || j.status === 'gagal' || j.status === 'render'))
      .flatMap(j => [...(j.batch.visuals || []), ...(j.batch.songs || [])].map(f => f.path)));
    const items = [
      ...job.batch.visuals.map(f => ({ path: f.path, root: job.batch.visualDir })),
      ...job.batch.songs.filter(f => !stillNeeded.has(f.path))
        .map(f => ({ path: f.path, root: job.batch.audioDir })),
    ].filter(it => !stillNeeded.has(it.path));
    rememberUsedFingerprints([...job.batch.visuals, ...job.batch.songs]);
    const r = await window.sj.moveUsedFiles(items);
    toast(`${job.name} selesai (${job.encoder || 'FFmpeg'}, ${Math.round(result.seconds || 0)} detik).${r.moved ? ` ${r.moved} bahan pindah ke Sudah Dipakai.` : ''}`);
  } else if (result.cancelled) {
    job.status = 'batal'; job.stage = 'Dibatalkan'; job.message = 'Dibatalkan pengguna';
  } else {
    job.status = 'gagal'; job.stage = 'Gagal'; job.message = result.error || 'Render gagal';
    showFailPopup(job, job.message);
  }
  persistQueue();
  renderPanel(); updateHeader();
}
function registerResult(job, ext, size) {
  let reg = [];
  try { reg = JSON.parse(localStorage.getItem(LS_REGISTER) || '[]'); } catch { reg = []; }
  reg.push({ seq: job.seq, user: userCode(), job: job.resultId || randHex(16), name: `${job.name}.${ext}`, size,
    at: new Date().toISOString(), mode: job.batch.mode,
    project_id: job.projectId || '', project_name: job.projectName || '',
    project_created_at: job.projectCreatedAt || '', batch_metadata_id: job.metadataId || '',
    audio_fresh: job.batch.audioInfo ? job.batch.audioInfo.fresh : job.batch.songs.length,
    audio_filler: job.batch.audioInfo ? job.batch.audioInfo.filler : 0,
    audio_filler_songs: job.batch.audioInfo ? job.batch.audioInfo.fillerNames.join('|') : '' });
  localStorage.setItem(LS_REGISTER, JSON.stringify(reg));
}
function showFailPopup(job, reason) {
  const m = modal(`<div class="big-warn">⚠️</div><h2 style="text-align:center">Render Gagal</h2>
    <div class="kv"><span>Job</span><b>${esc(job.name)}</b></div>
    <p class="note">${esc(reason)}</p>
    ${job.logPath ? `<p class="note">Log render tersimpan: ${esc(job.logPath)}</p>` : ''}
    <div class="actions"><button class="btn" id="fpClose">Tutup</button>
    <button class="btn" id="fpCopy">Salin Detail Error</button>
    <button class="btn btn-primary" id="fpRetry">Ulangi yang Gagal</button></div>`);
  $('#fpClose', m).onclick = closeModal;
  $('#fpCopy', m).onclick = () => copyText(jobErrorDetail(job), 'Detail error tersalin. Tempel ke chat admin untuk diperiksa.');
  $('#fpRetry', m).onclick = () => { closeModal(); job.status = 'menunggu'; job.progress = 0; renderQueue(); };
}

/* ================= Timeline ================= */
function renderBatchChips() {
  const el = $('#batchChips');
  if (!S.batches.length) { el.innerHTML = '<span class="muted">Belum ada batch terkunci</span>'; return; }
  el.innerHTML = S.batches.map((b, i) => `<button class="batch-chip ${i === S.activeBatch ? 'active' : ''}" data-batch="${i}">Batch ${i + 1} · ${fmtTime(b.duration)}</button>`).join('');
  $$('[data-batch]', el).forEach(c => c.onclick = () => selectBatch(parseInt(c.dataset.batch)));
}
function selectBatch(i, announce = true) {
  if (i < 0 || i >= S.batches.length) return;
  stopPlayback(); S.activeBatch = i; S.time = 0; S.selected = null; curSegIdx = -1; preparedNext = -1;
  seekBatch(0);
  renderBatchChips(); renderTimeline(); renderItemBar(); renderPanel(); updateHeader(); updateTransport();
  if (announce) toast(`Batch ${i + 1} ditampilkan persis seperti yang akan dirender.`);
}
const TRACK_COLORS = { Video: '#38bdf8', Audio: '#34d399', Judul: '#f5b83d', Branding: '#f59e0b', Spectrum: '#14c8b8', Sticker: '#f472b6', Effect: '#a78bfa', Overlay: '#fb923c', Partikel: '#fda4af', Logo: '#93c5fd', Teks: '#c4b5fd', Lirik: '#facc15' };
function timelineTracks(b) {
  const st = b.settings;
  const tracks = [
    { name: 'Video', clips: b.segments.map((s, i) => ({ start: s.start, end: s.end, label: s.file.name, track: 'Video', index: i })) },
    { name: 'Audio', clips: (() => { let acc = 0; return b.songs.map((s, i) => { const c = { start: acc, end: acc + (s.duration || 0), label: s.name + (s.filler ? ' (pengisi acak)' : ''), track: 'Audio', index: i }; acc += s.duration || 0; return c; }); })() },
  ];
  if (st.title && st.title.enabled !== false) tracks.push({ name: 'Judul', clips: [{ start: 0, end: b.duration, label: 'Judul Lagu', track: 'Judul', index: 0 }] });
  if ((st.branding || '').trim()) tracks.push({ name: 'Branding', clips: [{ start: 0, end: b.duration, label: 'Branding Text', track: 'Branding', index: 0 }] });
  if (st.spectrum !== 'none') tracks.push({ name: 'Spectrum', clips: [{ start: 0, end: b.duration, label: 'Spectrum', track: 'Spectrum', index: 0 }] });
  if (st.sticker !== 'none') tracks.push({ name: 'Sticker', clips: [{ start: 0, end: b.duration, label: STICKERS[st.sticker][1], track: 'Sticker', index: 0 }] });
  if (st.effect !== 'none') tracks.push({ name: 'Effect', clips: [{ start: 0, end: b.duration, label: st.effect, track: 'Effect', index: 0 }] });
  if (st.overlay !== 'none') tracks.push({ name: 'Overlay', clips: [{ start: 0, end: b.duration, label: st.overlay, track: 'Overlay', index: 0 }] });
  if (st.particles !== 'none') tracks.push({ name: 'Partikel', clips: [{ start: 0, end: b.duration, label: 'Partikel', track: 'Partikel', index: 0 }] });
  if (st.logo && st.logo.path) tracks.push({ name: 'Logo', clips: [{ start: 0, end: b.duration, label: st.logo.name || 'Logo', track: 'Logo', index: 0 }] });
  if (st.freeText && st.freeText.text) tracks.push({ name: 'Teks', clips: [{ start: 0, end: b.duration, label: st.freeText.text, track: 'Teks', index: 0 }] });
  if (st.lyrics.length) tracks.push({ name: 'Lirik', clips: st.lyrics.map((l, i) => ({ start: l.start, end: l.end, label: l.text, track: 'Lirik', index: i })) });
  return tracks;
}
function renderTimeline() {
  const el = $('#timeline'); const b = activeBatch();
  const keepScrollL = el.scrollLeft, keepScrollT = el.scrollTop;
  $('#tlZoomLabel').textContent = Math.round(S.tlZoom * 100) + '%';
  if (!b) { el.innerHTML = '<div class="tl-empty">Timeline kosong — pilih folder lalu Acak &amp; Susun. Bahan terkunci tampil di sini.</div>'; $('#tlInfo').textContent = ''; return; }
  const widthPct = S.tlZoom * 100;
  const ticks = [];
  const step = b.duration > 600 ? 60 : b.duration > 180 ? 30 : 10;
  for (let t = 0; t <= b.duration; t += step) ticks.push(`<span class="tl-tick" style="left:${t / b.duration * 100}%">${fmtTime(t)}</span>`);
  const tracks = timelineTracks(b);
  el.innerHTML = `<div class="tl-inner" style="width:${widthPct}%">
    <div class="tl-ruler"><div class="tl-head">Timeline</div><div class="tl-ticks" id="tlTicks">${ticks.join('')}</div></div>
    ${tracks.map(tr => `<div class="tl-track">
      <div class="tl-head"><span class="tname">${tr.name}</span>
      <button data-eye="${tr.name}" class="${b.settings.hidden[tr.name.toLowerCase()] ? 'off' : ''}" title="Tampil / Sembunyi">👁</button></div>
      <div class="tl-lane">${tr.clips.map(c => `<div class="tl-clip ${S.selected && S.selected.track === c.track && S.selected.index === c.index ? 'sel' : ''}"
        style="left:${c.start / b.duration * 100}%;width:${Math.max(0.4, (c.end - c.start) / b.duration * 100)}%;background:${TRACK_COLORS[tr.name]}"
        data-clip="${c.track}:${c.index}" title="${esc(c.label)}">${(c.end - c.start) / b.duration * 100 > 1.6 ? esc(c.label) : ''}</div>`).join('')}</div>
    </div>`).join('')}
    <div class="tl-playhead" id="tlPlayhead"></div>
  </div>`;
  el.scrollLeft = keepScrollL; el.scrollTop = keepScrollT;
  movePlayhead(S.time);
  $('#tlInfo').textContent = `Batch ${S.activeBatch + 1} · ${b.mode}: ${b.visuals.length} footage · ${b.segments.length} segmen menutup ${fmtTime(b.duration)} penuh, tanpa jeda`;
  $$('[data-clip]', el).forEach(c => c.onclick = () => {
    const [track, index] = c.dataset.clip.split(':');
    S.selected = { track, index: parseInt(index) };
    renderTimeline(); renderItemBar();
    const el = ELEMENTS.find(e => e.track === track);
    if (el) setMenu(el.menu);
    drawFrame(S.time);
  });
  $$('[data-eye]', el).forEach(btn => btn.onclick = () => {
    const k = btn.dataset.eye.toLowerCase();
    b.settings.hidden[k] = !b.settings.hidden[k];
    renderTimeline(); drawFrame(S.time);
  });
  const ticksEl = $('#tlTicks', el);
  ticksEl.onclick = (e) => {
    const r = ticksEl.getBoundingClientRect();
    seekBatch((e.clientX - r.left) / r.width * b.duration);
  };
}
function movePlayhead(t) {
  // Transform saja (tanpa layout): kotak timeline tidak bergetar saat play.
  const b = activeBatch(); const ph = $('#tlPlayhead'); const el = $('#timeline');
  if (!b || !ph || !el) return;
  const innerW = Math.max(el.clientWidth, el.clientWidth * S.tlZoom);
  const x = 128 + Math.max(0, innerW - 128) * clamp(t / b.duration, 0, 1);
  ph.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
}
function renderItemBar() { /* bar bawah preview dihapus: elemen diatur langsung pakai mouse di preview */ }
function deleteSelectedItem() {
  const b = activeBatch(); if (!b || !S.selected) return;
  const { track, index } = S.selected;
  if (track === 'Spectrum') b.settings.spectrum = 'none';
  else if (track === 'Sticker') b.settings.sticker = 'none';
  else if (track === 'Effect') b.settings.effect = 'none';
  else if (track === 'Overlay') b.settings.overlay = 'none';
  else if (track === 'Branding') b.settings.hidden.branding = true;
  else if (track === 'Judul') b.settings.title.enabled = false;
  else if (track === 'Partikel') b.settings.particles = 'none';
  else if (track === 'Logo') { b.settings.logo.path = ''; b.settings.logo.name = ''; }
  else if (track === 'Teks') b.settings.freeText.text = '';
  else if (track === 'Lirik') b.settings.lyrics.splice(index, 1);
  else { toast('Klip Video/Audio adalah kuncian batch. Acak & Susun ulang untuk mengganti bahan.', true); return; }
  S.selected = null; renderTimeline(); renderItemBar(); renderPanel(); drawFrame(S.time);
  toast(`${track} dihapus dari batch ini.`);
}

/* ================= Render panel & binding ================= */
function renderSidebar() {
  $('#sidebar').innerHTML = MENUS.map(([id, ic, label]) =>
    `<button class="side-btn ${S.menu === id ? 'active' : ''}" data-menu="${id}"><span class="ic">${ic}</span>${label}</button>`).join('');
  $$('[data-menu]').forEach(btn => btn.onclick = () => setMenu(btn.dataset.menu));
}
function setMenu(id) { S.menu = id; renderSidebar(); renderPanel(); applyMix(); }
function renderPanel() {
  const p = $('#panel');
  const html = { media: panelMedia, otomatis: panelOtomatis, judul: panelJudul, branding: panelBranding, effects: panelEffects, overlay: panelOverlay,
    spectrum: panelSpectrum, stickers: panelStickers, filters: panelFilters, transitions: panelTransitions,
    lirik: panelLirik, mixpro: panelMixPro, antrian: panelAntrian }[S.menu]();
  p.innerHTML = html;
  bindPanel(p);
}
function bindPanel(p) {
  bindSliders(p);
  bindChips(p, (name, val) => {
    const st = batchSettings();
    if (name === 'mode') S.media.mode = val;
    else if (name === 'l1Style') S.media.l1Style = val;
    else if (name === 'autoStyle') { S.auto.style = val; const b = activeBatch(); if (b) applyAutoStyle(b.settings, val, S.auto); }
    else if (name === 'autoSpeed') S.auto.speed = val;
    else if (name.startsWith('ov')) { S.auto[name] = val; const b = activeBatch(); if (b) applyAutoStyle(b.settings, S.auto.style, S.auto); }
    else if (name === 'effectMode') { S.batches.forEach(b=>b.settings.effectMode=val); st.effectMode=val; if(val==='auto') assignEffectParticleAuto(S.batches); }
    else if (name === 'particles1Mode' || name === 'particles2Mode') { const k=name.replace('Mode',''); S.batches.forEach(b=>{ensureParticles(b.settings);b.settings[k].mode=val;}); if(val==='auto') assignEffectParticleAuto(S.batches); }
    else if (name === 'overlayMode') { S.batches.forEach(b=>b.settings.overlayMode=val); st.overlayMode=val; if(val==='auto') assignOverlayAuto(S.batches); }
    else if (name === 'transitionMode') { st.transitionMode = val; assignTransitions(activeBatch()); }
    else if (name === 'brandMode') st.brandingMode = val;
    else if (name === 'titleEnabled') st.title.enabled = val === '1';
    else if (name === 'titleMode') st.title.mode = val;
    else if (name === 'titleNumber') st.title.showNumber = val === '1';
    else if (name === 'titleEq') st.title.eqBar = val === '1';
    else if (name === 'spectrumBeat') st.spectrumBeat = val === '1';
    else if (name === 'lyricMode') st.lyricStyle.mode = val;
    else if (name === 'genre') { st.mix.genre = val; Object.assign(st.mix, GENRES[val]); }
    else st[name] = val;
    renderPanel(); renderTimeline(); drawFrame(S.time); applyMix();
  });
  $$('[data-trans-check]', p).forEach(btn => btn.onclick = () => {
    const st = batchSettings(); st.transitionSet = st.transitionSet || [];
    const v = btn.dataset.transCheck, i = st.transitionSet.indexOf(v);
    if (i >= 0) { if (st.transitionSet.length > 1) st.transitionSet.splice(i, 1); }
    else st.transitionSet.push(v);
    assignTransitions(activeBatch()); renderPanel(); drawFrame(S.time);
  });
  $$('[data-effect-check]', p).forEach(btn=>btn.onclick=()=>{const st=batchSettings();st.effectSet=st.effectSet||[];const v=btn.dataset.effectCheck,i=st.effectSet.indexOf(v);
    if(i>=0)st.effectSet.splice(i,1);else st.effectSet.push(v);renderPanel();drawFrame(S.time);});
  $$('[data-part-check]', p).forEach(btn=>btn.onclick=()=>{const st=ensureParticles(batchSettings());const [k,v]=btn.dataset.partCheck.split(':');const set=st[k].set,i=set.indexOf(v);
    if(i>=0)set.splice(i,1);else set.push(v);renderPanel();drawFrame(S.time);});
  $$('[data-color]', p).forEach(inp => inp.oninput = () => {
    const st = batchSettings(); const k = inp.dataset.color;
    if (k.includes('.')) st[k.split('.')[0]][k.split('.')[1]] = inp.value; else st[k] = inp.value;
    drawFrame(S.time);
  });
  $$('[data-card]', p).forEach(c => c.onclick = () => {
    batchSettings()[c.dataset.card] = c.dataset.val; if(c.dataset.card==='overlay') batchSettings().overlayMode='manual';
    renderPanel(); renderTimeline(); drawFrame(S.time);
  });
  $$('[data-spec-pos]', p).forEach(btn => btn.onclick = () => {
    const [x, y] = btn.dataset.specPos.split(',').map(Number);
    batchSettings().spectrumX = x; batchSettings().spectrumY = y;
    renderPanel(); drawFrame(S.time);
  });
  if (S.menu === 'media') {
    bindFolderButtons(p, S.media); bindOutput(p);
    $$('[data-l2]', p).forEach(cb => cb.onchange = () => { cb.checked ? S.media.l2Checked.add(cb.dataset.l2) : S.media.l2Checked.delete(cb.dataset.l2); renderPanel(); });
    const num = (id, key) => { const el = $(id, p); if (el) el.onchange = () => { S.media[key] = Math.max(1, parseInt(el.value) || 1); }; };
    num('#mVisualCount', 'visualCount'); num('#mAudioCount', 'audioCount'); num('#mBatchCount', 'batchCount');
    $('#mBuild', p).onclick = async () => {
      const m = S.media;
      const cfg = { ...m, style: 'sinematik', speed: batchSettings().speed,
        l2Files: m.visualFiles.filter(f => m.l2Checked.has(f.path)) };
      if (m.mode === 'L2' && !cfg.l2Files.length) { toast('Centang footage L2 dulu.', true); return; }
      if (m.mode === 'L2') cfg.visualCount = cfg.l2Files.length;
      const batches = await buildBatches(cfg, 'media');
      if (batches) setBatches(batches, `mode ${m.mode}`);
      renderPanel();
    };
    const q = $('#mQueue', p); if (q) q.onclick = addBatchesToQueue;
  }
  if (S.menu === 'otomatis') {
    bindFolderButtons(p, S.auto);
    const num = (id, key) => { const el = $(id, p); if (el) el.onchange = () => { S.auto[key] = Math.max(1, parseInt(el.value) || 1); }; };
    num('#aVisualCount', 'visualCount'); num('#aAudioCount', 'audioCount'); num('#aBatchCount', 'batchCount');
    $('#aBuild', p).onclick = async () => {
      const batches = await buildBatches({ ...S.auto, mode: 'Otomatis' }, 'otomatis');
      if (batches) setBatches(batches, 'Otomatis');
      renderPanel();
    };
    const rs = $('#aReshuffle', p);
    if (rs) rs.onclick = () => {
      // Susunan baru dari bahan terkunci yang sama: potongan, urutan
      // footage, gerakan, dan transisi diacak ulang per batch.
      let n = 0;
      for (const b of S.batches) {
        if (b.mode !== 'Otomatis') continue;
        b.seed = (Date.now() % 2147483647) ^ (n * 99991) ^ Math.floor(Math.random() * 1e9);
        const cfg = { ...S.auto, mode: 'Otomatis' };
        b.segments = makeSegments(b.visuals, b.duration, cfg, b.seed, b.analysis, b.songs);
        applyAutoStyle(b.settings, S.auto.style, S.auto);
        n++;
      }
      if (n) { curSegIdx = -1; preparedNext = -1; renderTimeline(); drawFrame(S.time); toast('Susunan auto-cut diacak ulang dari bahan yang sama.'); }
      else toast('Acak Ulang hanya untuk batch Otomatis.', true);
      renderPanel();
    };
    const q = $('#aQueue', p); if (q) q.onclick = addBatchesToQueue;
    const adv = $('#autoAdvanced', p);
    if (adv) adv.addEventListener('toggle', () => { S.auto.advancedOpen = adv.open; });
    $$('[data-add-layer]', p).forEach(btn => btn.onclick = () => {
      const st = batchSettings(); const kind = btn.dataset.addLayer;
      ensureLayers(st).push({ kind, type: (LAYER_TYPES[kind] || [['']])[0][0],
        opacity: 80, x: 50, y: kind === 'spectrum' ? 84 : 50, size: kind === 'sticker' ? 90 : kind === 'teks' ? 36 : 100,
        text: kind === 'teks' ? 'Teks Saya' : '' });
      S.auto.advancedOpen = true; renderPanel(); drawFrame(S.time);
    });
    $$('[data-del-layer]', p).forEach(btn => btn.onclick = () => {
      ensureLayers(batchSettings()).splice(parseInt(btn.dataset.delLayer), 1);
      S.auto.advancedOpen = true; renderPanel(); drawFrame(S.time);
    });
    $$('[data-layer-type]', p).forEach(sel => sel.onchange = () => {
      const l = ensureLayers(batchSettings())[parseInt(sel.dataset.layerType)];
      if (l) l.type = sel.value; drawFrame(S.time);
    });
    $$('[data-layer-text]', p).forEach(inp => inp.oninput = () => {
      const l = ensureLayers(batchSettings())[parseInt(inp.dataset.layerText)];
      if (l) l.text = inp.value; drawFrame(S.time);
    });
    $$('[data-layer-slider]', p).forEach(inp => inp.addEventListener('input', () => {
      const [i, k] = inp.dataset.layerSlider.split(':');
      const l = ensureLayers(batchSettings())[parseInt(i)];
      if (l) { l[k] = parseFloat(inp.value); const v = inp.parentElement.querySelector('.val'); if (v) v.textContent = Math.round(l[k]); }
      drawFrame(S.time);
    }));
  }
  if (S.menu === 'branding') {
    const bt = $('#brandText', p); if (bt) bt.oninput = () => { batchSettings().branding = bt.value; drawFrame(S.time); renderTimeline(); };
    const ft = $('#freeText', p); if (ft) ft.oninput = () => { batchSettings().freeText.text = ft.value; drawFrame(S.time); renderTimeline(); };
    const lp = $('#logoPick', p);
    if (lp) lp.onclick = async () => {
      if (!window.sj || !window.sj.pickFile) { toast('Pemilih gambar hanya di aplikasi EXE.', true); return; }
      const r = await window.sj.pickFile(['jpg', 'jpeg', 'png', 'webp', 'bmp']);
      if (r) { batchSettings().logo.path = r.path; batchSettings().logo.name = r.name; renderPanel(); renderTimeline(); drawFrame(S.time); }
    };
    const lc = $('#logoClear', p);
    if (lc) lc.onclick = () => { batchSettings().logo.path = ''; batchSettings().logo.name = ''; renderPanel(); renderTimeline(); drawFrame(S.time); };
  }
  if (S.menu === 'lirik') bindLirik(p);
  if (S.menu === 'mixpro') {
    $('#mixApply', p).onclick = () => { batchSettings().mix.applied = true; applyMix(); renderPanel(); toast('Mastering terpasang ke proyek batch ini.'); };
    $('#mixReset', p).onclick = () => { batchSettings().mix.applied = false; applyMix(); renderPanel(); };
    const dl = $('#mixDownload', p); if (dl) dl.onclick = downloadMasteredWav;
  }
  if (S.menu === 'antrian') {
    $$('[data-job-del]', p).forEach(btn => btn.onclick = () => { S.queue.splice(parseInt(btn.dataset.jobDel), 1); persistQueue(); renderPanel(); updateHeader(); });
    $$('[data-job-copy]', p).forEach(btn => btn.onclick = () => { const j = S.queue[parseInt(btn.dataset.jobCopy)]; if (j) copyText(jobErrorDetail(j), 'Detail error tersalin. Tempel ke chat admin untuk diperiksa.'); });
    const r = $('#qRender', p); if (r) r.onclick = renderQueue;
    const pause = $('#qPause', p); if (pause) pause.onclick = toggleRenderPause;
    const cancel = $('#qCancel', p); if (cancel) cancel.onclick = async () => { if (currentJob && window.sj) await window.sj.renderCancel(currentJob.jobId); };
    const retry = $('#qRetry', p); if (retry) retry.onclick = () => { S.queue.forEach(j => { if (j.status === 'gagal') { j.status = 'menunggu'; j.progress = 0; j.message = ''; } }); persistQueue(); renderQueue(); };
    const reg = $('#regExport', p); if (reg) reg.onclick = exportRegister;
    const uc = $('#updCheck', p); if (uc) uc.onclick = () => checkUpdatePopup(true);
    const uf = $('#updFile', p); if (uf) uf.onclick = async () => {
      if (!window.sj || !window.sj.applyUpdateFile) { toast('Pasang update hanya di aplikasi EXE.', true); return; }
      const r = await window.sj.applyUpdateFile();
      if (r && r.ok) { toast(`Update v${r.version} terpasang (${r.files} file). Restart…`, false, 8000);
        setTimeout(() => window.sj.restartApp(), 1200); }
      else if (r && !r.cancelled) toast(r.error || 'Pasang update gagal.', true, 8000);
    };
    const rsh = $('#rShutdown', p);
    if (rsh) rsh.onchange = () => { localStorage.setItem('sjtr_shutdown_after', rsh.checked ? '1' : '0');
      toast(rsh.checked ? 'Komputer akan shutdown 60 detik sesudah semua render selesai.' : 'Shutdown sesudah render dimatikan.'); };
    const rp = $('#rPause', p); if (rp) rp.onclick = toggleRenderPause;
    const rc = $('#rCancel', p); if (rc) rc.onclick = async () => { if (currentJob && window.sj) await window.sj.renderCancel(currentJob.jobId); };
    const ro = $('#rOpenFolder', p); if (ro) ro.onclick = async () => { if (outputDir && window.sj.openFolder) await window.sj.openFolder(outputDir); };
    const qsp = $('#qShowPopup', p); if (qsp) qsp.onclick = () => { renderingPopupHidden = false; updateRenderingPopup(); };
  }
}
async function toggleRenderPause() {
  if (!currentJob || !window.sj) return;
  renderPaused = !renderPaused;
  await window.sj.renderPause(currentJob.jobId, renderPaused);
  toast(renderPaused ? 'Render dijeda.' : 'Render dilanjutkan.');
  renderPanel();
}
function exportRegister() {
  let reg = []; try { reg = JSON.parse(localStorage.getItem(LS_REGISTER) || '[]'); } catch { reg = []; }
  const csv = 'seq,user_code,job_id,name,size,at,mode,project_id,project_name,project_created_at,batch_metadata_id\n' +
    reg.map(r => [r.seq, r.user, r.job, `"${r.name}"`, r.size, r.at, r.mode, r.project_id || '', `"${r.project_name || ''}"`, r.project_created_at || '', r.batch_metadata_id || ''].join(',')).join('\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
  a.download = 'register-hasil-sekawan-jaya.csv'; a.click();
}
async function downloadMasteredWav() {
  const b = activeBatch(); if (!b) return;
  toast('Menyiapkan WAV mastering...');
  const buf = await (await fetch(fileUrl(b.songs[0].path))).arrayBuffer();
  const tmp = new OfflineAudioContext(2, 44100, 44100);
  const audio = await tmp.decodeAudioData(buf);
  const off = new OfflineAudioContext(2, audio.length, audio.sampleRate);
  const src = off.createBufferSource(); src.buffer = audio;
  const m = batchSettings().mix;
  const bass = off.createBiquadFilter(); bass.type = 'lowshelf'; bass.frequency.value = 120; bass.gain.value = m.bass;
  const vocal = off.createBiquadFilter(); vocal.type = 'peaking'; vocal.frequency.value = 2800; vocal.gain.value = m.vokal;
  const comp = off.createDynamicsCompressor(); comp.threshold.value = m.limiter - 6; comp.ratio.value = 12;
  src.connect(bass); bass.connect(vocal); vocal.connect(comp); comp.connect(off.destination);
  src.start();
  const rendered = await off.startRendering();
  const wav = encodeWav(rendered);
  if (window.sj) {
    const target = await window.sj.saveFile(b.songs[0].name.replace(/\.[^.]+$/, '') + '-mastering.wav');
    if (target) { await window.sj.writeFileBytes(target, new Uint8Array(wav)); toast('WAV mastering tersimpan.'); }
  } else {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([wav], { type: 'audio/wav' })); a.download = 'mastering.wav'; a.click();
  }
}
function encodeWav(buffer) {
  const ch = Math.min(2, buffer.numberOfChannels), len = buffer.length * ch * 2 + 44;
  const out = new DataView(new ArrayBuffer(len));
  const wstr = (o, s) => { for (let i = 0; i < s.length; i++) out.setUint8(o + i, s.charCodeAt(i)); };
  wstr(0, 'RIFF'); out.setUint32(4, len - 8, true); wstr(8, 'WAVEfmt ');
  out.setUint32(16, 16, true); out.setUint16(20, 1, true); out.setUint16(22, ch, true);
  out.setUint32(24, buffer.sampleRate, true); out.setUint32(28, buffer.sampleRate * ch * 2, true);
  out.setUint16(32, ch * 2, true); out.setUint16(34, 16, true); wstr(36, 'data');
  out.setUint32(40, len - 44, true);
  let off = 44;
  const chans = Array.from({ length: ch }, (_, i) => buffer.getChannelData(i));
  for (let i = 0; i < buffer.length; i++) for (let c = 0; c < ch; c++) {
    out.setInt16(off, clamp(chans[c][i], -1, 1) * 32767, true); off += 2;
  }
  return out.buffer;
}

/* ================= Auto Lirik ================= */
function lyricFingerprint(song) { return `${song.name}|${song.size}|${Math.round(song.duration || 0)}`; }
async function saveLyricsForBatch() {
  const b = activeBatch(); if (!b) return;
  try { await action('saveLyrics', { fingerprint: lyricFingerprint(b.songs[0]), audioName: b.songs[0].name, duration: b.songs[0].duration, payload: b.settings.lyrics }); } catch { /* lokal saja */ }
}
async function loadLyricsForBatch() {
  const b = activeBatch(); if (!b || b.settings.lyrics.length) return;
  try {
    const { records } = await action('listLyrics', {});
    const rec = (records || []).find(r => r.fingerprint === lyricFingerprint(b.songs[0]));
    if (rec && Array.isArray(rec.payload)) { b.settings.lyrics = rec.payload; renderTimeline(); drawFrame(S.time); }
  } catch { /* abaikan */ }
}
function bindLirik(p) {
  const key = $('#groqKey', p); if (key) key.oninput = () => { S.groqKey = key.value.trim(); };
  const open = $('#openGroq', p); if (open) open.onclick = () => window.sj ? window.sj.openExternal('https://console.groq.com/keys') : window.open('https://console.groq.com/keys');
  const detect = $('#lyricDetect', p);
  if (detect) detect.onclick = async () => {
    const b = activeBatch(); if (!b) return;
    if (!S.groqKey) { toast('Isi API Key Groq dulu (gratis di console.groq.com/keys).', true); return; }
    detect.disabled = true; detect.textContent = 'Mendeteksi lirik...';
    try {
      const buf = await (await fetch(fileUrl(b.songs[0].path))).arrayBuffer();
      if (buf.byteLength > 24 * 1024 * 1024) { toast('Lagu melebihi batas gratis Groq 25 MB.', true); return; }
      let bin = ''; const bytes = new Uint8Array(buf);
      for (let i = 0; i < bytes.length; i += 32768) bin += String.fromCharCode(...bytes.subarray(i, i + 32768));
      const r = await action('transcribeGroq', { apiKey: S.groqKey, audioBase64: btoa(bin), fileName: b.songs[0].name, language: 'otomatis' });
      if (!r.ok) { toast(r.message, true); return; }
      b.settings.lyrics = r.segments.map(s => ({ ...s, words: (r.words || []).filter(w => w.start >= s.start && w.start <= s.end) }));
      await saveLyricsForBatch();
      toast(r.message + ' Lirik masuk track Lirik dan tersimpan.');
      renderPanel(); renderTimeline(); drawFrame(S.time);
    } catch (e) { toast('Deteksi gagal: ' + e.message, true); }
    finally { detect.disabled = false; detect.textContent = 'Deteksi & Sinkron Lirik'; }
  };
  const paste = $('#lyricPaste', p);
  if (paste) paste.onclick = async () => {
    const b = activeBatch(); if (!b) return;
    const lines = $('#lyricText', p).value.split('\n').map(s => s.trim()).filter(Boolean);
    if (!lines.length) { toast('Tempel lirik dulu, satu baris per baris.', true); return; }
    const totalChars = lines.reduce((s, l) => s + l.length, 0);
    let acc = 0;
    b.settings.lyrics = lines.map(text => {
      const dur = Math.max(1.2, text.length / totalChars * b.duration * 0.96);
      const line = { text, start: acc, end: Math.min(b.duration, acc + dur),
        words: text.split(/\s+/).map((word, i, arr) => ({ word, start: acc + dur * i / arr.length, end: acc + dur * (i + 1) / arr.length })) };
      acc += dur; return line;
    });
    await saveLyricsForBatch();
    toast(`${lines.length} baris lirik tersinkron dan tersimpan.`);
    renderPanel(); renderTimeline(); drawFrame(S.time);
  };
  const imp = $('#lyricImport', p); const file = $('#lyricFile', p);
  if (imp && file) { imp.onclick = () => file.click(); file.onchange = async () => {
    const b = activeBatch(); if (!b || !file.files[0]) return;
    const text = await file.files[0].text();
    b.settings.lyrics = parseLyricFile(text, b.duration);
    await saveLyricsForBatch();
    toast(`${b.settings.lyrics.length} baris lirik terimpor.`);
    renderPanel(); renderTimeline(); drawFrame(S.time);
  }; }
  const clear = $('#lyricClear', p);
  if (clear) clear.onclick = () => { batchSettings().lyrics = []; renderPanel(); renderTimeline(); drawFrame(S.time); };
  const col = $('#lyricColor', p); if (col) col.oninput = () => { batchSettings().lyricStyle.color = col.value; drawFrame(S.time); };
  const hi = $('#lyricHi', p); if (hi) hi.oninput = () => { batchSettings().lyricStyle.highlight = hi.value; drawFrame(S.time); };
}
function parseLyricFile(text, duration) {
  const lines = [];
  for (const raw of text.split('\n')) {
    const lrc = /\[(\d+):(\d+(?:\.\d+)?)\]\s*(.+)/.exec(raw);
    if (lrc) { const start = parseInt(lrc[1]) * 60 + parseFloat(lrc[2]); lines.push({ text: lrc[3].trim(), start, end: start + 3 }); continue; }
    const srt = /(\d+):(\d+):(\d+)[,.](\d+)\s*-->\s*(\d+):(\d+):(\d+)[,.](\d+)/.exec(raw);
    if (srt) { lines.push({ text: '', start: (+srt[1]) * 3600 + (+srt[2]) * 60 + (+srt[3]), end: (+srt[5]) * 3600 + (+srt[6]) * 60 + (+srt[7]) }); continue; }
    const t = raw.trim();
    if (t && !/^\d+$/.test(t)) {
      if (lines.length && !lines[lines.length - 1].text) lines[lines.length - 1].text = t;
      else lines.push({ text: t, start: 0, end: 0 });
    }
  }
  const clean = lines.filter(l => l.text);
  clean.forEach((l, i) => { if (!l.end || l.end <= l.start) l.end = clean[i + 1] ? clean[i + 1].start : duration; });
  if (clean.length && clean.every(l => l.start === 0)) clean.forEach((l, i) => { l.start = duration * i / clean.length; l.end = duration * (i + 1) / clean.length; });
  return clean;
}

/* ================= Pop-up Lisensi ================= */
function openLicense() {
  const lic = S.license; const open = licenseOpen(lic);
  const m = modal(`
    <div class="qris-box">
      <img src="./assets/qris.png" alt="QRIS">
      <div class="qris-t1">Jika Ikhlas Saja</div>
      <div class="qris-t2">Silahkan Kirim Uang Kopi</div>
      <div class="qris-name">Periksa nama penerima: Wahyu Gunawan</div>
    </div>
    <div class="kv"><span>Status</span><b>${open ? 'Aktif' : 'Belum aktif'}</b></div>
    <div class="kv"><span>Masa berlaku</span><b>${lic && lic.plan === 'lifetime' ? 'Lifetime — aktif selamanya' : lic && lic.expires_at ? new Date(lic.expires_at).toLocaleDateString('id-ID') : '-'}</b></div>
    <div class="kv"><span>Kode Permintaan</span><b>${requestCode()}</b></div>
    <div class="kv"><span>Kode Perangkat</span><b>${deviceCode()}</b></div>
    ${open ? '' : `<div class="field" style="margin-top:10px"><label>Nama Pengguna</label><input id="licName" placeholder="Nama kamu"></div>
    <div class="row"><button class="btn" id="licAsk">Minta Kode (WhatsApp Admin)</button>
    <button class="btn" id="licCopyReq">Salin Kode Permintaan</button></div>
    <div class="field" style="margin-top:8px"><label>Kode Aktivasi dari Admin</label><input id="licKey" placeholder="XXXX-XXXX-XXXX-XXXX"></div>
    <button class="btn btn-primary btn-block" id="licActivate">Aktifkan</button>`}
    <div class="row" style="margin-top:8px">
      <button class="btn" id="licCheck">Periksa Lisensi</button>
      <button class="btn" id="licCopyDev">Salin Device ID</button>
    </div>
    ${open ? '<button class="btn btn-block" id="licTransfer">Pindahkan Lisensi ke Perangkat Lain</button>' : ''}
    <p class="note" style="text-align:center;font-style:italic">Jangan menyerah dalam proses jadi YouTuber. Terus berjuang dan berdoa, hasilmu menanti.</p>
    <div class="actions"><button class="btn" id="licClose">Tutup</button></div>`);
  $('#licClose', m).onclick = closeModal;
  const copy = async (text, label) => { try { await navigator.clipboard.writeText(text); toast(label + ' tersalin.'); } catch { toast(text); } };
  const copyDev = $('#licCopyDev', m); if (copyDev) copyDev.onclick = () => copy(deviceCode(), 'Device ID');
  const copyReq = $('#licCopyReq', m); if (copyReq) copyReq.onclick = () => copy(requestCode(), 'Kode Permintaan');
  const ask = $('#licAsk', m);
  if (ask) ask.onclick = () => {
    const name = $('#licName', m).value.trim();
    if (!name) { toast('Isi Nama Pengguna dulu.', true); return; }
    const msg = encodeURIComponent(`Halo Admin, saya ${name}. Minta kode aktivasi Tool Render Sekawan Jaya. Kode Permintaan: ${requestCode()}`);
    const url = `https://wa.me/6281943528888?text=${msg}`;
    window.sj ? window.sj.openExternal(url) : window.open(url);
  };
  const act = $('#licActivate', m);
  if (act) act.onclick = async () => {
    const key = $('#licKey', m).value.trim();
    const name = $('#licName', m).value.trim();
    if (!key) { toast('Isi kode aktivasi dari Admin.', true); return; }
    act.disabled = true; act.textContent = 'Mengaktifkan...';
    try {
      const r = await action('licenseProxy', { op: 'activate', licenseKey: key, deviceCode: deviceCode(), requestCode: requestCode(), userName: name });
      if (r.ok) {
        S.license = { status: 'aktif', plan: r.is_lifetime ? 'lifetime' : (r.plan || 'bulanan'), key: key.toUpperCase(),
          expires_at: r.expires_at, offline_grace_until: r.offline_grace_until, user_name: r.user_name || name, activated_at: new Date().toISOString() };
        saveLicense(S.license);
        toast('Lisensi aktif. Selamat berkarya!');
        closeModal(); applyLicenseGate();
      } else toast(r.message || 'Aktivasi ditolak: ' + (r.reason || 'tidak dikenal'), true);
    } catch (e) { toast('Tidak bisa menghubungi server lisensi: ' + e.message, true); }
    act.disabled = false; act.textContent = 'Aktifkan';
  };
  $('#licCheck', m).onclick = async () => {
    if (S.license && S.license.plan === 'lifetime') { toast('Lifetime aktif selamanya, termasuk offline.'); return; }
    if (!S.license || !S.license.key) { toast('Belum ada lisensi di perangkat ini.', true); return; }
    const r = await action('licenseProxy', { op: 'check', licenseKey: S.license.key, deviceCode: deviceCode(), requestCode: requestCode(), userName: S.license.user_name || '' }).catch(() => null);
    if (r && r.ok) { S.license.expires_at = r.expires_at; S.license.offline_grace_until = r.offline_grace_until; saveLicense(S.license); toast('Lisensi masih aktif.'); }
    else if (r && r.connected && (r.reason === 'revoked' || r.reason === 'expired')) { S.license.status = 'nonaktif'; saveLicense(S.license); applyLicenseGate(); toast('Lisensi tidak aktif lagi: ' + r.reason, true); }
    else toast('Server tidak terjangkau. Lisensi aktif tetap bisa dipakai dalam tenggang offline.');
  };
  const transfer = $('#licTransfer', m);
  if (transfer) transfer.onclick = async () => {
    if (!confirm('Pindahkan lisensi? Perangkat ini akan nonaktif, lalu aktifkan kode yang sama di perangkat baru.')) return;
    if (S.license && S.license.key) {
      const r = await action('licenseProxy', { op: 'transfer', licenseKey: S.license.key, deviceCode: deviceCode(), requestCode: requestCode(), userName: S.license.user_name || '' }).catch(() => null);
      if (!r || !r.ok) { toast('Pindah gagal: server belum melepas ikatan. Coba lagi saat online.', true); return; }
    }
    S.license = null; saveLicense(null); closeModal(); applyLicenseGate();
    toast('Lisensi dilepas. Aktifkan kode yang sama di perangkat baru.');
  };
}
function applyLicenseGate() {
  const open = licenseOpen(S.license);
  $('#app').classList.toggle('hidden', !open);
  $('#lockScreen').classList.toggle('hidden', open);
  $('#btnLicense').classList.toggle('open', open);
  $('#btnLicense').textContent = open ? '🔓' : '🔒';
  if (open) { drawFrame(S.time); }
}

/* ================= GPU & init ================= */
async function probeGpu() {
  let tier = 'Sedang';
  try {
    const gl = document.createElement('canvas').getContext('webgl2') || document.createElement('canvas').getContext('webgl');
    if (!gl) tier = 'CPU saja';
    else {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const renderer = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || '') : '';
      if (/rtx|radeon rx|geforce|apple m/i.test(renderer)) tier = 'Kuat';
      else if (/swiftshader|llvmpipe|software/i.test(renderer)) tier = 'Ringan';
    }
    if (window.VideoEncoder) {
      const cfg = await VideoEncoder.isConfigSupported({ codec: 'avc1.640028', width: 1280, height: 720, bitrate: 5000000, framerate: 30, hardwareAcceleration: 'prefer-hardware' }).catch(() => null);
      if (cfg && cfg.supported && tier === 'Sedang') tier = 'Sedang · GPU encode siap';
    }
  } catch { tier = 'Sedang'; }
  $('#gpuInfo').textContent = 'Perangkat: ' + tier;
  return tier;
}
/* Update kecil: cek release GitHub, pop-up Update Sekarang / Lanjut
   Versi Lama. Download paket file-berubah saja, pasang, restart.
   Lisensi/data tetap. Gagal cek = lanjut versi lama tanpa gangguan. */
async function checkUpdatePopup(force = false) {
  if (!window.sj || !window.sj.checkUpdate) return;
  let info;
  try { info = await window.sj.checkUpdate(); } catch { return; }
  const versions = (info && info.versions && info.versions.length)
    ? info.versions
    : (info && info.available ? [{ version: info.version, notes: info.notes, asset: info.asset }] : []);
  if (!versions.length) {
    if (force) toast('Belum ada update baru. Versi ini sudah yang terbaru yang tersedia.');
    return;
  }
  if (!force && localStorage.getItem('sjtr_update_dismissed') === versions[0].version) return;
  const current = window.sj.appVersion ? await window.sj.appVersion().catch(() => '') : '';
  // Pop-up tengah layar seperti referensi (clean-room, nama Sekawan
  // Jaya sendiri): UPDATE, versi terpasang, status download/checksum/
  // ekstraksi, Pilih Versi, Yang Diperbarui, PASANG / TUTUP.
  const m = modal(`<div style="display:flex;gap:12px;align-items:center">
      <div style="width:44px;height:44px;border-radius:12px;background:#12303a;display:flex;align-items:center;justify-content:center;font-size:22px;color:#22d3ee">↓</div>
      <div><h2 style="margin:0">UPDATE TOOL RENDER SEKAWAN JAYA</h2>
      <p class="note" style="margin:2px 0 0">Versi terpasang v${esc(current || '-')}</p></div></div>
    <div style="border:1px solid #263449;border-radius:12px;padding:12px;margin-top:14px">
      <p class="note" id="updStatus" style="margin:0">Mengunduh update…</p>
      <div class="progress" id="updBarWrap" style="height:12px;margin:10px 0 4px"><div id="updBar" style="width:0%"></div></div>
      <p class="note" id="updDetail" style="text-align:center;margin:0"></p></div>
    <div style="display:flex;gap:12px;align-items:center;margin-top:14px">
      <label class="note" style="margin:0;letter-spacing:.08em">PILIH VERSI</label>
      <select id="updVersion" class="input" style="flex:1">${versions.map(v =>
        `<option value="${esc(v.version)}">v${esc(v.version)}</option>`).join('')}</select></div>
    <p class="note" style="letter-spacing:.08em;margin-top:14px">YANG DIPERBARUI</p>
    <div id="updNotes" style="max-height:150px;overflow:auto;border:1px solid #263449;border-radius:12px;padding:10px 12px;white-space:pre-wrap;font-size:13px;line-height:1.5"></div>
    <div class="actions"><button class="btn btn-primary" id="updInstall" disabled>PASANG</button>
    <button class="btn" id="updClose">TUTUP</button></div>`);
  const status = $('#updStatus', m), detail = $('#updDetail', m), bar = $('#updBar', m);
  const notesEl = $('#updNotes', m), sel = $('#updVersion', m);
  const btnInstall = $('#updInstall', m), btnClose = $('#updClose', m);
  let staged = null, preparing = false;
  const fmtBytes = (n) => n >= 1048576 ? fmtId(n / 1048576) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB';
  let lastMoveAt = Date.now(), stageLabel = 'Mengunduh';
  const off = window.sj.onUpdateProgress ? window.sj.onUpdateProgress((p) => {
    lastMoveAt = Date.now();
    bar.style.width = (p.percent || 0) + '%';
    if (p.stage === 'download') {
      stageLabel = 'Mengunduh';
      status.textContent = 'Mengunduh update… jangan tutup aplikasi.';
      detail.textContent = `${p.percent || 0}% · ${fmtBytes(p.done || 0)}${p.total ? ' / ' + fmtBytes(p.total) : ''}` +
        ` · ${fmtBytes(p.speedBps || 0)}/detik · sisa ±${fmtClock(p.etaSeconds || 0)} (menit:detik)`;
    } else {
      stageLabel = { verifikasi: 'Memeriksa checksum', ekstrak: 'Mengekstrak paket',
        'membuka-paket': 'Membuka paket update', 'memeriksa-paket': 'Memeriksa isi paket',
        memasang: `Memasang ${p.files || ''} file berubah`, selesai: 'Update terpasang',
        siap: 'Siap dipasang' }[p.stage] || p.stage;
      status.textContent = stageLabel + '… jangan tutup aplikasi.';
      detail.textContent = stageLabel + '…';
    }
  }) : null;
  const stallTimer = setInterval(() => {
    const idle = Math.round((Date.now() - lastMoveAt) / 1000);
    if (preparing && idle >= 15) detail.textContent =
      `Peringatan: ${stageLabel.toLowerCase()} tampak macet, tidak bergerak ${idle} detik. Cek internet; bila tetap macet, tekan TUTUP dan coba lagi nanti.`;
  }, 1000);
  const cleanup = () => { clearInterval(stallTimer); if (off) off(); };
  async function prepare(version) {
    const v = versions.find(x => x.version === version) || versions[0];
    notesEl.textContent = v.notes || 'Perbaikan dan peningkatan Tool Render Sekawan Jaya.';
    staged = null; btnInstall.disabled = true; preparing = true;
    bar.style.width = '0%'; lastMoveAt = Date.now();
    status.textContent = 'Mengunduh update… jangan tutup aplikasi.';
    detail.textContent = '';
    let r;
    try { r = await window.sj.prepareUpdate(v.asset); }
    catch { r = { ok: false, error: 'Download update gagal. Cek internet lalu coba lagi.' }; }
    preparing = false;
    if (sel.value !== v.version) return; // pengguna ganti versi di tengah
    if (r && r.ok) {
      staged = r;
      bar.style.width = '100%';
      status.textContent = 'Download, checksum, dan ekstraksi berhasil. Klik PASANG untuk melanjutkan.';
      detail.textContent = `v${r.version} · ${r.files} file berubah · lisensi dan data tetap.`;
      btnInstall.disabled = false;
    } else {
      status.textContent = (r && r.error) || 'Update gagal disiapkan. Lanjut versi lama, coba lagi nanti.';
      detail.textContent = '';
    }
  }
  sel.onchange = () => prepare(sel.value);
  btnClose.onclick = () => {
    localStorage.setItem('sjtr_update_dismissed', sel.value);
    cleanup(); closeModal();
    toast('Lanjut versi lama. Cek update lagi dari menu Antrean bila berubah pikiran.');
  };
  btnInstall.onclick = async () => {
    if (!staged) return;
    if (!confirm(`Pasang v${staged.version}? Aplikasi akan ditutup dan installer meminta izin administrator bila perlu.`)) return;
    btnInstall.disabled = true; btnClose.disabled = true; sel.disabled = true;
    status.textContent = 'Memasang update… jangan tutup aplikasi.';
    let r;
    try { r = await window.sj.installPreparedUpdate(staged.id); }
    catch { r = { ok: false, error: 'Pemasangan update gagal. Lanjut versi lama.' }; }
    if (r && r.ok) {
      status.textContent = `Update v${r.version} terpasang. Aplikasi restart sekarang, lisensi tetap.`;
      toast(`Update v${r.version} terpasang. Restart…`, false, 8000);
      cleanup();
      setTimeout(() => window.sj.restartApp(), 1200);
    } else {
      status.textContent = (r && r.error) || 'Pemasangan update gagal. Lanjut versi lama, coba lagi nanti.';
      btnInstall.disabled = false; btnClose.disabled = false; sel.disabled = false;
    }
  };
  prepare(sel.value);
}
function init() {
  restoreQueue();
  outputDir = localStorage.getItem(LS_OUTPUT_DIR) || '';
  renderSidebar(); renderPanel(); renderBatchChips(); renderTimeline(); renderItemBar(); updateHeader(); updateTransport();
  applyLicenseGate(); probeGpu(); refreshEncoderInfo();
  setTimeout(() => checkUpdatePopup(false), 3500);
  const pqSel = $('#previewQuality');
  if (pqSel) { pqSel.value = previewQuality; pqSel.onchange = () => setPreviewQuality(pqSel.value); }
  drawFrame(0);
  $('#btnLicense').onclick = openLicense;
  $('#btnPlay').onclick = () => S.playing ? stopPlayback() : startPlayback();
  $('#seek').oninput = (e) => { const b = activeBatch(); if (b) seekBatch(e.target.value / 1000 * b.duration); };
  $('#btnQueueTop').onclick = () => setMenu('antrian');
  const bnp = $('#btnNewProject'); if (bnp) bnp.onclick = newProject;
  const bpl = $('#btnProjects'); if (bpl) bpl.onclick = openProjectList;
  $('#btnRenderTop').onclick = () => { setMenu('antrian'); renderQueue(); };
  $('#tlFit').onclick = () => { S.tlZoom = 1; renderTimeline(); };
  $('#tlZoomIn').onclick = () => { S.tlZoom = clamp(S.tlZoom * 1.4, 0.4, 6); renderTimeline(); };
  $('#tlZoomOut').onclick = () => { S.tlZoom = clamp(S.tlZoom / 1.4, 0.4, 6); renderTimeline(); };
  $('#tlDeleteItem').onclick = deleteSelectedItem;
  $('#tlClear').onclick = () => {
    if (!S.batches.length) return;
    if (!confirm('Hapus semua batch terkunci? Bahan di folder tidak berubah.')) return;
    stopPlayback(); S.batches = []; S.activeBatch = -1; S.time = 0; S.selected = null;
    renderBatchChips(); renderTimeline(); renderItemBar(); renderPanel(); updateHeader(); updateTransport(); drawFrame(0);
  };
  bindPreviewDrag();
  document.addEventListener('keydown', (e) => {
    if ((e.key === 'Delete' || e.key === 'Backspace') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) deleteSelectedItem();
    if (e.key === ' ' && !/INPUT|TEXTAREA|SELECT|BUTTON/.test(document.activeElement.tagName)) { e.preventDefault(); S.playing ? stopPlayback() : startPlayback(); }
  });
  // Hook uji sandbox (tidak mengubah perilaku pengguna).
  window.__sjTest = { S, buildBatches, setBatches, selectBatch, drawFrame, seekBatch, addBatchesToQueue, renderQueue, segmentAt, licenseOpen, loadLicense, setMenu, ELEMENTS, elementAt, selectedElement, buildPlan, applyAutoStyle, AUTO_STYLES, analyzeSongs, previewStats, releaseFolders, setPreviewQuality, createProject, openProject, newProject, loadProjects, getProject: () => S.project, renderingPanelHtml, gpuLabel, setOutputDir: (d) => { outputDir = d; }, refreshEncoderInfo, getPreviewQuality: () => previewQuality, PREVIEW_QUALITIES, persistQueue, restoreQueue, jobErrorDetail, updateRenderingPopup, checkUpdatePopup, jedugPulse, autoCutSegments, assignEffectParticleAuto, assignBatchVariation, defaultBatchSettings, activeEffects, analyzeAudio };
}
document.addEventListener('DOMContentLoaded', init);
