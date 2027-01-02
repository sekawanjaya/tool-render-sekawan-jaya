// Tool Render Sekawan Jaya v1.4.2 — Electron shell (sumber bersih).
// Render FFmpeg/GPU lewat src/ffmpeg-render.js, bukan canvas realtime.
// Renderer: src/app (vanilla JS). Data pengguna + lisensi di
// %APPDATA%\tool-render-sekawan-jaya, tidak disentuh update.
const { app, BrowserWindow, dialog, ipcMain, protocol, shell, powerSaveBlocker } = require('electron');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');
const ffmpegRender = require('./ffmpeg-render');
const updater = require('./updater');

protocol.registerSchemesAsPrivileged([
  { scheme: 'sjapp', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'sjfile', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

app.setName('tool-render-sekawan-jaya');
const USER_DATA_DIR = path.join(app.getPath('appData'), 'tool-render-sekawan-jaya');
try {
  const legacyDir = path.join(app.getPath('appData'), 'Tool Render Sekawan Jaya');
  if (!fs.existsSync(USER_DATA_DIR) && fs.existsSync(legacyDir)) fs.cpSync(legacyDir, USER_DATA_DIR, { recursive: true });
} catch { /* instal bersih */ }
app.setPath('userData', USER_DATA_DIR);

const APP_DIR = path.join(__dirname, 'app');
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json',
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.mkv': 'video/x-matroska', '.m4v': 'video/x-m4v', '.avi': 'video/x-msvideo',
  '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.ogg': 'audio/ogg', '.flac': 'audio/flac', '.aac': 'audio/aac',
  '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.bmp': 'image/bmp' };

function dataFile(name) { return path.join(app.getPath('userData'), name); }
function readJson(name, fallback) {
  try { return JSON.parse(fs.readFileSync(dataFile(name), 'utf8')); } catch { /* backup */ }
  try { return JSON.parse(fs.readFileSync(dataFile(name + '.bak'), 'utf8')); } catch { return fallback; }
}
function writeJson(name, value) {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  const target = dataFile(name);
  fs.writeFileSync(target + '.tmp', JSON.stringify(value));
  try { if (fs.existsSync(target)) fs.copyFileSync(target, target + '.bak'); } catch { /* abaikan */ }
  fs.renameSync(target + '.tmp', target);
}

async function licenseProxy(args) {
  const empty = { connected: false, ok: false, status: 0, reason: '', message: '', plan: '', is_lifetime: false, expires_at: '', offline_grace_until: '', user_name: '', days_remaining: null };
  const paths = { health: '/health', activate: '/v1/licenses/activate', check: '/v1/licenses/check', transfer: '/v1/licenses/transfer/release' };
  if (!paths[args.op]) return empty;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const res = await fetch(`https://lisensi.sekawanjaya.web.id${paths[args.op]}`, {
      method: args.op === 'health' ? 'GET' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      ...(args.op === 'health' ? {} : { body: JSON.stringify({
        license_key: (args.licenseKey || '').trim().toUpperCase(),
        device_code: (args.deviceCode || '').trim(),
        request_code: (args.requestCode || '').trim().toUpperCase(),
        user_name: (args.userName || '').replace(/\s+/g, ' ').trim().slice(0, 60),
        app: 'tool-render-sekawan-jaya',
      }) }),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    const str = (v) => (typeof v === 'string' ? v : '');
    return { connected: true, ok: data.ok === true, status: res.status,
      reason: str(data.reason) || str(data.error), message: str(data.message),
      plan: str(data.plan), is_lifetime: data.is_lifetime === true || str(data.plan) === 'lifetime',
      expires_at: str(data.expires_at), offline_grace_until: str(data.offline_grace_until),
      user_name: str(data.user_name), days_remaining: typeof data.days_remaining === 'number' ? data.days_remaining : null };
  } catch { return empty; } finally { clearTimeout(timer); }
}

async function transcribeGroq(args) {
  const fail = (status, message) => ({ ok: false, status, message, segments: [], words: [] });
  let bytes;
  try { bytes = Buffer.from(args.audioBase64, 'base64'); } catch { return fail(400, 'Data audio tidak terbaca.'); }
  if (bytes.length > 24 * 1024 * 1024) return fail(413, 'File audio melebihi batas gratis Groq 25 MB. Pakai lagu lebih pendek atau kompres dulu.');
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'audio/wav' }), args.fileName || 'lagu.wav');
  form.append('model', 'whisper-large-v3');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('timestamp_granularities[]', 'segment');
  if (args.language && args.language !== 'otomatis') form.append('language', args.language);
  let res;
  try { res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { Authorization: `Bearer ${args.apiKey}` }, body: form }); }
  catch { return fail(0, 'Tidak bisa menghubungi Groq. Cek internet lalu coba lagi.'); }
  if (!res.ok) return fail(res.status, res.status === 401 ? 'API key Groq ditolak (401).' : res.status === 429 ? 'Batas gratis Groq tercapai (429). Tunggu sebentar.' : `Groq menjawab error ${res.status}.`);
  const data = await res.json().catch(() => null);
  if (!data) return fail(502, 'Jawaban Groq tidak terbaca.');
  const segments = (data.segments || []).filter(s => (s.text || '').trim()).map(s => ({ text: s.text.trim(), start: s.start ?? 0, end: s.end ?? (s.start ?? 0) + 2 }));
  const words = (data.words || []).filter(w => (w.word || '').trim()).map(w => ({ word: w.word.trim(), start: w.start ?? 0, end: w.end ?? (w.start ?? 0) + 0.3 }));
  return { ok: true, status: 200, message: segments.length ? `Groq mendeteksi ${segments.length} baris lirik.` : 'Groq tidak menemukan lirik di lagu ini.', segments, words };
}

async function handleAction(action, args) {
  switch (action) {
    case 'listProjects': return { projects: readJson('projects.json', []) };
    case 'saveProject': {
      const projects = readJson('projects.json', []);
      const now = new Date().toISOString();
      const existing = projects.find(p => p.name === args.name);
      if (existing) { existing.settings = args.settings; existing.updated_at = now; writeJson('projects.json', projects); return { id: existing.id }; }
      const id = projects.reduce((m, p) => Math.max(m, p.id || 0), 0) + 1;
      projects.unshift({ id, name: args.name, settings: args.settings, created_at: now, updated_at: now });
      writeJson('projects.json', projects);
      return { id };
    }
    case 'deleteProject': writeJson('projects.json', readJson('projects.json', []).filter(p => p.id !== args.id)); return { ok: true };
    case 'listLyrics': return { records: readJson('lyrics.json', []) };
    case 'saveLyrics': {
      const records = readJson('lyrics.json', []);
      const rec = { fingerprint: args.fingerprint, audio_name: args.audioName, duration: args.duration, payload: args.payload, updated_at: new Date().toISOString() };
      const i = records.findIndex(r => r.fingerprint === args.fingerprint);
      if (i >= 0) records[i] = rec; else records.unshift(rec);
      writeJson('lyrics.json', records);
      return { ok: true };
    }
    case 'deleteLyrics': writeJson('lyrics.json', readJson('lyrics.json', []).filter(r => r.fingerprint !== args.fingerprint)); return { ok: true };
    case 'licenseProxy': return licenseProxy(args);
    case 'transcribeGroq': return transcribeGroq(args);
    default: throw new Error(`Aksi tidak dikenal: ${action}`);
  }
}

const VIDEO = ['.mp4', '.mov', '.webm', '.mkv', '.avi', '.m4v'];
const IMAGE = ['.jpg', '.jpeg', '.png', '.webp', '.bmp'];
const AUDIO = ['.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac'];
function fileFingerprint(p, size) {
  try {
    const fd = fs.openSync(p, 'r');
    const head = Buffer.alloc(Math.min(262144, size));
    fs.readSync(fd, head, 0, head.length, 0);
    const tail = Buffer.alloc(Math.min(262144, size));
    if (size > 262144) fs.readSync(fd, tail, 0, tail.length, size - tail.length);
    fs.closeSync(fd);
    return crypto.createHash('sha256').update(String(size)).update(head).update(tail).digest('hex').slice(0, 32);
  } catch { return ''; }
}
function scanFolder(dir, kinds) {
  const out = [];
  const usedFingerprints = [];
  const usedAudioFiles = []; // hanya audio Sudah Dipakai: pengisi acak bila audio kurang
  const walk = (d, inUsed = false) => {
    let entries = [];
    try { entries = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { walk(p, inUsed || e.name.toLowerCase() === 'sudah dipakai'); }
      else {
        const ext = path.extname(e.name).toLowerCase();
        let kind = VIDEO.includes(ext) ? 'video' : IMAGE.includes(ext) ? 'image' : AUDIO.includes(ext) ? 'audio' : null;
        if (kind && kinds.includes(kind)) {
          let size = 0; try { size = fs.statSync(p).size; } catch { /* abaikan */ }
          const fingerprint = fileFingerprint(p, size);
          // Isi Sudah Dipakai tidak masuk daftar bahan, tetapi sidik
          // jarinya dicatat: salinan isi sama di luar folder itu pun
          // tetap dikecualikan permanen, terutama visual.
          if (inUsed) { if (fingerprint) usedFingerprints.push(fingerprint);
            if (kind === 'audio') usedAudioFiles.push({ path: p, name: e.name, kind, size, fingerprint, used: true }); }
          else out.push({ path: p, name: e.name, kind, size, fingerprint });
        }
      }
    }
  };
  walk(dir);
  const usedSet = new Set(usedFingerprints);
  return { files: out.filter(f => !f.fingerprint || !usedSet.has(f.fingerprint)), usedFingerprints, usedAudioFiles };
}

let blockerId = null;
function registerIpc() {
  ipcMain.handle('pick-folder', async (_e, kinds) => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory'] });
    if (r.canceled || !r.filePaths[0]) return null;
    const dir = r.filePaths[0];
    const scan = scanFolder(dir, kinds || ['video', 'image', 'audio']);
    return { dir, name: path.basename(dir), files: scan.files, usedFingerprints: scan.usedFingerprints, usedAudioFiles: scan.usedAudioFiles };
  });
  ipcMain.handle('pick-output-dir', async () => {
    const r = await dialog.showOpenDialog({ properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('save-file', async (_e, defaultName) => {
    const r = await dialog.showSaveDialog({ defaultPath: defaultName });
    return r.canceled ? null : r.filePath;
  });
  ipcMain.handle('write-file', async (_e, filePath, base64) => { fs.writeFileSync(filePath, Buffer.from(base64, 'base64')); return true; });
  ipcMain.handle('write-file-bytes', async (_e, filePath, bytes) => { fs.writeFileSync(filePath, Buffer.from(bytes)); return true; });
  ipcMain.handle('file-exists', async (_e, p) => fs.existsSync(p));
  ipcMain.handle('file-size', async (_e, p) => { try { return fs.statSync(p).size; } catch { return 0; } });
  ipcMain.handle('move-used-files', async (_e, items) => {
    // items: [{path, root}] -> pindah ke <root>/Sudah Dipakai, nama bentrok diberi nomor.
    let moved = 0; const failed = [];
    const seenMove = new Set();
    for (const it of items || []) {
      try {
        if (!it.path || !it.root || !fs.existsSync(it.path)) continue;
        if (seenMove.has(it.path)) continue; seenMove.add(it.path);
        if (/[\\/]sudah dipakai[\\/]/i.test(it.path)) continue; // pengisi lama tidak dipindah berulang
        const destDir = path.join(it.root, 'Sudah Dipakai');
        fs.mkdirSync(destDir, { recursive: true });
        let dest = path.join(destDir, path.basename(it.path));
        const ext = path.extname(dest); const base = dest.slice(0, dest.length - ext.length);
        let n = 1; while (fs.existsSync(dest)) dest = `${base} (${n++})${ext}`;
        try { fs.renameSync(it.path, dest); } catch { fs.copyFileSync(it.path, dest); fs.unlinkSync(it.path); }
        moved++;
      } catch { failed.push(it.path); }
    }
    return { moved, failed };
  });
  ipcMain.handle('render-awake', async (_e, on) => {
    if (on && blockerId === null) blockerId = powerSaveBlocker.start('prevent-app-suspension');
    if (!on && blockerId !== null) { powerSaveBlocker.stop(blockerId); blockerId = null; }
    return true;
  });
  ipcMain.handle('open-external', async (_e, url) => { if (/^https:\/\//.test(url)) await shell.openExternal(url); return true; });
  ipcMain.handle('pick-file', async (_e, exts) => {
    const r = await dialog.showOpenDialog({ properties: ['openFile'],
      filters: [{ name: 'Gambar', extensions: exts || ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }] });
    if (r.canceled || !r.filePaths[0]) return null;
    return { path: r.filePaths[0], name: path.basename(r.filePaths[0]) };
  });
  ipcMain.handle('ffmpeg-info', async () => {
    const probe = await ffmpegRender.probeEncoders(ffmpegRender.findFfmpeg());
    const gpu = await ffmpegRender.probeGpu().catch(() => null);
    return { version: probe.version, chosen: probe.chosen, available: probe.available, gpu };
  });
  ipcMain.handle('open-folder', async (_e, dir) => {
    if (!dir) return false;
    const err = await shell.openPath(dir);
    return !err;
  });
  ipcMain.handle('shutdown-pc', async () => {
    // Shutdown sesudah render selesai atas pilihan pengguna sendiri.
    // Jeda 60 detik: masih bisa dibatalkan dengan shutdown /a.
    if (process.platform === 'win32') {
      spawn('shutdown.exe', ['/s', '/t', '60', '/c', 'Tool Render Sekawan Jaya: render selesai, komputer dimatikan. Batalkan dengan shutdown /a'], { windowsHide: true });
      return true;
    }
    return false;
  });
  ipcMain.handle('render-start', async (e, { jobId, plan, outputPath }) => {
    const logDir = path.join(app.getPath('userData'), 'render-logs');
    try { fs.mkdirSync(logDir, { recursive: true }); } catch { /* abaikan */ }
    const logPath = path.join(logDir, String(jobId).replace(/[^a-zA-Z0-9_.-]/g, '_') + '.log');
    return ffmpegRender.startRender({ jobId, plan, outputPath, logPath,
      onProgress: (p) => { try { e.sender.send('render-progress', p); } catch { /* jendela tertutup */ } } });
  });
  ipcMain.handle('render-pause', async (_e, jobId, pause) => ffmpegRender.pauseRender(jobId, pause));
  // Update kecil sesudah full installer: cek release GitHub, unduh
  // paket .csjupdate (file berubah saja), pasang, restart.
  // Lisensi/data userData tidak disentuh.
  ipcMain.handle('app-version', async () => app.getVersion());
  ipcMain.handle('check-update', async () => updater.listNewerReleases(app.getVersion()));
  // Pop-up update seperti referensi: download + checksum + ekstrak
  // dulu di belakang, pop-up PASANG/TUTUP baru muncul sesudah siap.
  const stagedUpdates = new Map();
  ipcMain.handle('prepare-update', async (e, asset) => {
    const send = (p) => { try { e.sender.send('update-progress', p); } catch { /* jendela tertutup */ } };
    try {
      const destDir = path.join(app.getPath('userData'), 'updates');
      const staged = await updater.prepareUpdate(asset, destDir, app.getVersion(), null, send);
      const id = 'upd-' + staged.version;
      stagedUpdates.set(id, staged);
      return { ok: true, id, version: staged.version, files: staged.files };
    } catch (e2) { return { ok: false, error: e2.message }; }
  });
  ipcMain.handle('install-prepared-update', async (e, id) => {
    const send = (p) => { try { e.sender.send('update-progress', p); } catch { /* jendela tertutup */ } };
    const staged = stagedUpdates.get(id);
    if (!staged) return { ok: false, error: 'Paket update belum siap. Cek update lagi.' };
    try {
      const r = await updater.applyUpdatePackage(staged.packagePath, process.resourcesPath, app.getVersion(),
        path.join(app.getPath('userData'), 'update-backup'), send);
      return { ok: true, ...r };
    } catch (e2) {
      // Folder instal tidak bisa ditulis: minta izin administrator
      // lewat UAC Windows, pasang dengan Electron sebagai Node.
      if (process.platform === 'win32' && /EPERM|EACCES|permission|access/i.test(e2.message)) {
        try {
          const script = path.join(app.getPath('userData'), 'updates', 'pasang-update.js');
          fs.mkdirSync(path.dirname(script), { recursive: true });
          fs.writeFileSync(script,
            `const u=require(${JSON.stringify(path.join(process.resourcesPath, 'app', 'src', 'updater.js'))});` +
            `u.applyUpdatePackage(${JSON.stringify(staged.packagePath)},${JSON.stringify(process.resourcesPath)},` +
            `${JSON.stringify(app.getVersion())},${JSON.stringify(path.join(app.getPath('userData'), 'update-backup'))})` +
            `.then(()=>process.exit(0)).catch(()=>process.exit(1));`, 'utf8');
          const ps = `$env:ELECTRON_RUN_AS_NODE='1'; $p=Start-Process -FilePath '${process.execPath.replace(/'/g, "''")}' ` +
            `-ArgumentList '"${script.replace(/'/g, "''")}"' -Verb RunAs -Wait -PassThru; exit $p.ExitCode`;
          const r = await new Promise((resolve) => {
            const { execFile } = require('child_process');
            execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps],
              { timeout: 300000, windowsHide: true }, (err) => resolve({ ok: !err }));
          });
          if (r.ok) return { ok: true, version: staged.version, files: staged.files, elevated: true };
          return { ok: false, error: 'Pemasangan update ditolak izin administrator. Lanjut versi lama, atau instal Setup terbaru manual.' };
        } catch { /* jatuh ke pesan umum */ }
      }
      return { ok: false, error: e2.message };
    }
  });
  ipcMain.handle('apply-update', async (e, asset) => {
    const send = (p) => { try { e.sender.send('update-progress', p); } catch { /* jendela tertutup */ } };
    try {
      const destDir = path.join(app.getPath('userData'), 'updates');
      const pkg = await updater.downloadUpdate(asset, destDir, null, send);
      const r = await updater.applyUpdatePackage(pkg, process.resourcesPath, app.getVersion(),
        path.join(app.getPath('userData'), 'update-backup'), send);
      return { ok: true, ...r };
    } catch (e2) { return { ok: false, error: e2.message }; }
  });
  ipcMain.handle('apply-update-file', async (e) => {
    const send = (p) => { try { e.sender.send('update-progress', p); } catch { /* jendela tertutup */ } };
    const r = await dialog.showOpenDialog({ properties: ['openFile'],
      filters: [{ name: 'Paket Update Sekawan Jaya', extensions: ['csjupdate', 'zip'] }] });
    if (r.canceled || !r.filePaths[0]) return { ok: false, cancelled: true };
    try {
      const applied = await updater.applyUpdatePackage(r.filePaths[0], process.resourcesPath, app.getVersion(),
        path.join(app.getPath('userData'), 'update-backup'), send);
      return { ok: true, ...applied };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('restart-app', async () => { app.relaunch(); app.exit(0); return true; });
  ipcMain.handle('render-cancel', async (_e, jobId) => ffmpegRender.cancelRender(jobId));
  // Proxy reverse untuk preview: Chromium tidak bisa memutar video mundur,
  // seek berulang membuat preview diam/melompat. FFmpeg membuat salinan
  // terbalik sekali, di-cache, lalu preview memutarnya maju seperti biasa.
  const reverseJobs = new Map();
  ipcMain.handle('reverse-proxy', async (_e, srcPath) => {
    try {
      const stat = fs.statSync(srcPath);
      const key = crypto.createHash('sha1').update(`${srcPath}|${stat.size}|${stat.mtimeMs}`).digest('hex');
      const dir = path.join(app.getPath('userData'), 'reverse-cache');
      fs.mkdirSync(dir, { recursive: true });
      const out = path.join(dir, key + '.mp4');
      if (fs.existsSync(out) && fs.statSync(out).size > 1024) return out;
      if (reverseJobs.has(key)) return reverseJobs.get(key);
      const job = new Promise((resolve) => {
        const tmp = out + '.tmp.mp4';
        const ff = spawn(ffmpegRender.findFfmpeg(), ['-hide_banner','-loglevel','error','-nostdin','-y','-i',srcPath,
          '-vf','reverse,scale=min(960\,iw):-2,fps=30','-an','-c:v','libx264','-preset','veryfast','-crf','20','-g','15',tmp]);
        ff.on('error', () => resolve(null));
        ff.on('close', (code) => {
          try { if (code === 0 && fs.statSync(tmp).size > 1024) { fs.renameSync(tmp, out); resolve(out); return; } } catch { /* gagal */ }
          try { fs.unlinkSync(tmp); } catch { /* abaikan */ }
          resolve(null);
        });
      });
      reverseJobs.set(key, job);
      const result = await job;
      reverseJobs.delete(key);
      return result;
    } catch { return null; }
  });
}

function serveFile(file, request) {
  const stat = fs.statSync(file);
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const range = request.headers.get('range');
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const start = m[1] ? parseInt(m[1], 10) : 0;
      const end = m[2] ? Math.min(parseInt(m[2], 10), stat.size - 1) : stat.size - 1;
      const stream = fs.createReadStream(file, { start, end });
      return new Response(stream, { status: 206, headers: { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${stat.size}`, 'Accept-Ranges': 'bytes', 'Content-Length': String(end - start + 1) } });
    }
  }
  return new Response(fs.createReadStream(file), { headers: { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Content-Length': String(stat.size) } });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 1024, minHeight: 640,
    backgroundColor: '#0b0e13', title: 'Tool Render Sekawan Jaya v1.4.2',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.setMenuBarVisibility(false);
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
  win.loadURL('sjapp://app/index.html');
}

app.whenReady().then(() => {
  protocol.handle('sjapp', async (request) => {
    const url = new URL(request.url);
    if (url.pathname === '/actions' && request.method === 'POST') {
      try { const body = await request.json(); return Response.json(await handleAction(body.action, body.args || {})); }
      catch (e) { return Response.json({ error: String((e && e.message) || e) }, { status: 500 }); }
    }
    const rel = decodeURIComponent(url.pathname).replace(/^\/+/, '') || 'index.html';
    const file = path.join(APP_DIR, rel);
    if (!file.startsWith(APP_DIR) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('Not found', { status: 404 });
    return serveFile(file, request);
  });
  protocol.handle('sjfile', async (request) => {
    // sjfile://f/<path ter-encodeURIComponent>
    const url = new URL(request.url);
    const file = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
    if (!file || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('Not found', { status: 404 });
    return serveFile(file, request);
  });
  registerIpc();
  createWindow();
});
app.on('window-all-closed', () => app.quit());
