// Tool Render Sekawan Jaya — update kecil terpisah sesudah full installer.
// Full installer tetap jalur utama pengguna baru / instal di atas versi
// lama. Sesudah itu, update berikutnya cukup paket kecil berisi file
// yang berubah saja (.csjupdate = zip berisi manifest.json + file di
// bawah resources/app), dipasang dari aplikasi, lalu restart.
// Lisensi dan data di userData tidak pernah disentuh update kecil.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');

const UPDATE_REPO = 'sekawanjaya/tool-render-sekawan-jaya';

function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(String(v || '').trim());
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
}
function compareVersion(a, b) {
  const pa = parseVersion(a), pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) { if (pa[i] !== pb[i]) return pa[i] > pb[i] ? 1 : -1; }
  return 0;
}
function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}
function runCapture(bin, args, timeoutMs = 120000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 4 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}

/* Cek release terbaru di GitHub. Gagal/tidak ada release = tidak ada
   pop-up, aplikasi lanjut versi lama tanpa mengganggu. */
async function checkForUpdate(currentVersion, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await doFetch(`https://api.github.com/repos/${UPDATE_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ToolRenderSekawanJaya' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return { available: false, reason: `github-${res.status}` };
    const rel = await res.json();
    const version = String(rel.tag_name || '').replace(/^v/, '');
    if (!parseVersion(version) || compareVersion(version, currentVersion) <= 0) {
      return { available: false, version, reason: 'sudah-terbaru' };
    }
    // Asset harus persis versi release ini. Release lama bisa ikut
    // terbawa asset versi sebelumnya; memilih .csjupdate pertama
    // membuat pop-up mengunduh paket lama dan PASANG mati.
    const asset = (rel.assets || []).find(a => a.name === `update-v${version}.csjupdate`);
    if (!asset || !asset.browser_download_url) return { available: false, version, reason: 'tidak-ada-paket-update' };
    const url = String(asset.browser_download_url);
    if (!url.startsWith(`https://github.com/${UPDATE_REPO}/releases/download/`)) {
      return { available: false, version, reason: 'url-tidak-dipercaya' };
    }
    return { available: true, version, notes: String(rel.body || '').slice(0, 1200),
      asset: { name: asset.name, url, size: asset.size || 0,
        digest: String(asset.digest || '').replace(/^sha256:/, '') } };
  } catch {
    return { available: false, reason: 'tidak-terhubung' };
  }
}

async function downloadUpdate(asset, destDir, fetchImpl, onProgress) {
  const doFetch = fetchImpl || fetch;
  fs.mkdirSync(destDir, { recursive: true });
  const dest = path.join(destDir, path.basename(asset.name));
  const res = await doFetch(asset.url, { headers: { 'User-Agent': 'ToolRenderSekawanJaya' } });
  if (!res.ok) throw new Error(`Download update gagal (HTTP ${res.status}). Cek internet lalu coba lagi.`);
  const total = asset.size || Number(res.headers && res.headers.get && res.headers.get('content-length')) || 0;
  const started = Date.now();
  const emit = (done) => {
    if (!onProgress) return;
    const secs = Math.max(0.1, (Date.now() - started) / 1000);
    const speedBps = done / secs;
    onProgress({ stage: 'download', done, total,
      percent: total ? Math.min(100, Math.round(done / total * 100)) : 0,
      speedBps: Math.round(speedBps),
      etaSeconds: total && speedBps > 0 ? Math.ceil((total - done) / speedBps) : 0,
      elapsedSeconds: Math.round(secs) });
  };
  emit(0);
  let buf;
  if (res.body && res.body.getReader) {
    const reader = res.body.getReader();
    const chunks = []; let done = 0, lastEmit = 0;
    for (;;) {
      const { done: finished, value } = await reader.read();
      if (finished) break;
      chunks.push(Buffer.from(value)); done += value.length;
      if (Date.now() - lastEmit > 250) { lastEmit = Date.now(); emit(done); }
    }
    buf = Buffer.concat(chunks);
    emit(buf.length);
  } else {
    buf = Buffer.from(await res.arrayBuffer());
    emit(buf.length);
  }
  if (asset.size && buf.length !== asset.size) throw new Error('Download update tidak utuh. Coba lagi.');
  if (onProgress) onProgress({ stage: 'verifikasi', percent: 100, done: buf.length, total: total || buf.length, speedBps: 0, etaSeconds: 0, elapsedSeconds: Math.round((Date.now() - started) / 1000) });
  fs.writeFileSync(dest, buf);
  if (asset.digest && sha256File(dest) !== asset.digest.toLowerCase()) {
    try { fs.unlinkSync(dest); } catch { /* abaikan */ }
    throw new Error('Paket update tidak cocok checksum-nya, dibatalkan demi keamanan.');
  }
  return dest;
}

async function extractZip(zipPath, destDir) {
  fs.mkdirSync(destDir, { recursive: true });
  if (process.platform === 'win32') {
    // Expand-Archive hanya menerima ekstensi .zip.
    const zipCopy = path.join(destDir, '..', 'paket-update.zip');
    fs.copyFileSync(zipPath, zipCopy);
    const ps = `Expand-Archive -LiteralPath '${zipCopy.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`;
    const r = await runCapture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps]);
    if (!r.ok) throw new Error('Paket update tidak bisa dibuka. File mungkin rusak, download ulang.');
    return;
  }
  const r = await runCapture('unzip', ['-qo', zipPath, '-d', destDir]);
  if (!r.ok) throw new Error('Paket update tidak bisa dibuka. File mungkin rusak, download ulang.');
}

/* Pasang paket update kecil: hanya file di bawah resources/app yang
   boleh berubah, versi harus lebih baru, tiap file cocok SHA256
   manifest, file lama dicadangkan dulu. Lisensi/data tidak disentuh. */
async function applyUpdatePackage(packagePath, resourcesDir, currentVersion, backupDir, onStage) {
  const tmpDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'sjupdate-'));
  try {
    const extractDir = path.join(tmpDir, 'isi');
    if (onStage) onStage({ stage: 'membuka-paket', percent: 100 });
    await extractZip(packagePath, extractDir);
    if (onStage) onStage({ stage: 'memeriksa-paket', percent: 100 });
    let manifest;
    try { manifest = JSON.parse(fs.readFileSync(path.join(extractDir, 'manifest.json'), 'utf8')); }
    catch { throw new Error('Paket update tidak punya manifest yang terbaca. Download ulang paketnya.'); }
    if (manifest.app !== 'tool-render-sekawan-jaya') throw new Error('Paket ini bukan update Tool Render Sekawan Jaya.');
    if (!parseVersion(manifest.version) || compareVersion(manifest.version, currentVersion) <= 0) {
      throw new Error(`Paket update versi ${manifest.version || '?'} tidak lebih baru dari versi sekarang ${currentVersion}.`);
    }
    const files = Array.isArray(manifest.files) ? manifest.files : [];
    if (!files.length || files.length > 500) throw new Error('Daftar file paket update tidak wajar, dibatalkan.');
    // Validasi semua dulu sebelum menyentuh instalasi.
    for (const f of files) {
      const rel = String(f.path || '').replace(/\\/g, '/');
      if (!rel.startsWith('resources/app/') || rel.includes('..') || path.isAbsolute(rel)) {
        throw new Error(`Paket update berisi jalur tidak diizinkan: ${rel}`);
      }
      const src = path.join(extractDir, rel);
      if (!fs.existsSync(src)) throw new Error(`File update hilang dari paket: ${rel}`);
      if (f.sha256 && sha256File(src) !== String(f.sha256).toLowerCase()) {
        throw new Error(`File update rusak (checksum tidak cocok): ${rel}`);
      }
    }
    if (onStage) onStage({ stage: 'memasang', percent: 100, files: files.length });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const backup = path.join(backupDir || path.join(resourcesDir, '..', 'update-backup'), `${currentVersion}-${stamp}`);
    for (const f of files) {
      const rel = String(f.path).replace(/\\/g, '/');
      const src = path.join(extractDir, rel);
      const dest = path.join(resourcesDir, rel.slice('resources/'.length));
      if (fs.existsSync(dest)) {
        const bak = path.join(backup, rel);
        fs.mkdirSync(path.dirname(bak), { recursive: true });
        fs.copyFileSync(dest, bak);
      }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.copyFileSync(src, dest);
    }
    if (onStage) onStage({ stage: 'selesai', percent: 100, files: files.length });
    return { ok: true, version: manifest.version, files: files.length, backupDir: backup };
  } finally {
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* abaikan */ }
  }
}

module.exports = { UPDATE_REPO, parseVersion, compareVersion, checkForUpdate, downloadUpdate, applyUpdatePackage, sha256File };

/* Daftar semua release yang lebih baru (untuk Pilih Versi di pop-up).
   Link backend tidak pernah ditampilkan ke pengguna. */
async function listNewerReleases(currentVersion, fetchImpl) {
  const doFetch = fetchImpl || fetch;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await doFetch(`https://api.github.com/repos/${UPDATE_REPO}/releases?per_page=20`, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'ToolRenderSekawanJaya' },
      signal: controller.signal,
    }).finally(() => clearTimeout(timer));
    if (!res.ok) return { available: false, reason: `github-${res.status}`, versions: [] };
    const rels = await res.json();
    const versions = [];
    for (const rel of Array.isArray(rels) ? rels : []) {
      if (rel.draft || rel.prerelease) continue;
      const version = String(rel.tag_name || '').replace(/^v/, '');
      if (!parseVersion(version) || compareVersion(version, currentVersion) <= 0) continue;
      const asset = (rel.assets || []).find(a => a.name === `update-v${version}.csjupdate`);
      if (!asset || !asset.browser_download_url) continue;
      const url = String(asset.browser_download_url);
      if (!url.startsWith(`https://github.com/${UPDATE_REPO}/releases/download/`)) continue;
      versions.push({ version, notes: String(rel.body || '').slice(0, 4000),
        asset: { name: asset.name, url, size: asset.size || 0,
          digest: String(asset.digest || '').replace(/^sha256:/, '') } });
    }
    versions.sort((a, b) => compareVersion(b.version, a.version));
    return { available: versions.length > 0, versions,
      version: versions[0] ? versions[0].version : '',
      notes: versions[0] ? versions[0].notes : '',
      asset: versions[0] ? versions[0].asset : null };
  } catch {
    return { available: false, reason: 'tidak-terhubung', versions: [] };
  }
}

/* Siapkan update: download + checksum + ekstrak + periksa manifest,
   TANPA memasang. Pop-up baru muncul sesudah tahap ini berhasil,
   seperti referensi: "Download, checksum, dan ekstraksi berhasil." */
async function prepareUpdate(asset, destDir, currentVersion, fetchImpl, onProgress) {
  const pkg = await downloadUpdate(asset, destDir, fetchImpl, onProgress);
  if (onProgress) onProgress({ stage: 'ekstrak', percent: 100 });
  const extractDir = path.join(destDir, 'siap-' + path.basename(pkg).replace(/\W+/g, '_'));
  try { fs.rmSync(extractDir, { recursive: true, force: true }); } catch { /* abaikan */ }
  await extractZip(pkg, extractDir);
  let manifest;
  try { manifest = JSON.parse(fs.readFileSync(path.join(extractDir, 'manifest.json'), 'utf8')); }
  catch { throw new Error('Paket update tidak punya manifest yang terbaca. Download ulang paketnya.'); }
  if (manifest.app !== 'tool-render-sekawan-jaya') throw new Error('Paket ini bukan update Tool Render Sekawan Jaya.');
  if (!parseVersion(manifest.version) || compareVersion(manifest.version, currentVersion) <= 0) {
    throw new Error(`Paket update versi ${manifest.version || '?'} tidak lebih baru dari versi sekarang ${currentVersion}.`);
  }
  const files = Array.isArray(manifest.files) ? manifest.files : [];
  if (!files.length || files.length > 500) throw new Error('Daftar file paket update tidak wajar, dibatalkan.');
  for (const f of files) {
    const rel = String(f.path || '').replace(/\\/g, '/');
    if (!rel.startsWith('resources/app/') || rel.includes('..') || path.isAbsolute(rel)) {
      throw new Error(`Paket update berisi jalur tidak diizinkan: ${rel}`);
    }
    const src = path.join(extractDir, rel);
    if (!fs.existsSync(src)) throw new Error(`File update hilang dari paket: ${rel}`);
    if (f.sha256 && sha256File(src) !== String(f.sha256).toLowerCase()) {
      throw new Error(`File update rusak (checksum tidak cocok): ${rel}`);
    }
  }
  if (onProgress) onProgress({ stage: 'siap', percent: 100, version: manifest.version, files: files.length });
  return { packagePath: pkg, version: manifest.version, files: files.length };
}

module.exports.listNewerReleases = listNewerReleases;
module.exports.prepareUpdate = prepareUpdate;
module.exports.extractZip = extractZip;
