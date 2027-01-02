// Tool Render Sekawan Jaya v1.4.3 — mesin render FFmpeg beneran.
// Tidak lagi merekam canvas realtime: rencana batch (plan) diterjemahkan
// ke filtergraph FFmpeg, encoder GPU perangkat diutamakan
// (NVENC/QSV/AMF/VideoToolbox) dengan fallback CPU libx264.
// MP4 H.264 + AAC, progress nyata dari -progress, watchdog macet,
// jeda/lanjut/batal. Modul ini murni Node agar bisa diuji tanpa Electron.
const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const num = (v, d = 0) => (typeof v === 'number' && isFinite(v) ? v : d);

/* ---------- lokasi ffmpeg ---------- */
function ffmpegCandidates() {
  const list = [];
  if (process.env.SJ_FFMPEG) list.push(process.env.SJ_FFMPEG);
  // Paket Windows: resources/ffmpeg/ffmpeg.exe di samping app.asar.
  try {
    if (process.resourcesPath) list.push(path.join(process.resourcesPath, 'ffmpeg', 'ffmpeg.exe'));
  } catch { /* bukan Electron */ }
  list.push(path.join(__dirname, '..', 'ffmpeg', 'ffmpeg.exe'));
  list.push(path.join(__dirname, '..', '..', 'ffmpeg', 'ffmpeg.exe'));
  list.push(process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  return list;
}
function findFfmpeg() {
  for (const c of ffmpegCandidates()) {
    if (c === 'ffmpeg' || c === 'ffmpeg.exe') return c;
    try { if (fs.existsSync(c)) return c; } catch { /* lanjut */ }
  }
  return process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
}
function fontDir() {
  const dirs = [];
  try { if (process.resourcesPath) dirs.push(path.join(process.resourcesPath, 'fonts')); } catch { /* abaikan */ }
  dirs.push(path.join(__dirname, 'fonts'));
  dirs.push(path.join(__dirname, '..', 'fonts'));
  for (const d of dirs) { try { if (fs.existsSync(path.join(d, 'DejaVuSans-Bold.ttf'))) return d; } catch { /* lanjut */ } }
  return null;
}

/* ---------- probe encoder GPU ---------- */
const ENCODER_ORDER = [
  { id: 'h264_nvenc', label: 'NVIDIA NVENC (GPU)', gpu: true },
  { id: 'h264_qsv', label: 'Intel Quick Sync (GPU)', gpu: true },
  { id: 'h264_amf', label: 'AMD AMF (GPU)', gpu: true },
  { id: 'h264_videotoolbox', label: 'VideoToolbox (GPU)', gpu: true },
  { id: 'libx264', label: 'CPU x264', gpu: false },
];
/* Argumen encoder yang sama persis dipakai preflight dan render.
   NVENC generasi lama (mis. GTX 650 / Kepler) menolak preset p1-p7
   SDK baru dan B-frame; preset 'fast' + bf 0 diterima driver lama
   maupun baru. */
function encoderArgs(encoder, output) {
  const variant = encoder.variant || 0;
  if (variant >= 2) { const bk = clamp(num(output && output.bitrateK, 5000), 400, 50000);
    return ['-c:v', encoder.id, '-pix_fmt', 'yuv420p', '-b:v', `${bk}k`, '-maxrate', `${bk}k`, '-bufsize', `${bk * 2}k`]; }
  if (variant === 1) { const bk = clamp(num(output && output.bitrateK, 5000), 400, 50000);
    const a = ['-c:v', encoder.id, '-pix_fmt', 'yuv420p'];
    if (encoder.id === 'libx264') a.push('-preset', 'ultrafast');
    else if (encoder.id === 'h264_amf') a.push('-quality', 'speed');
    else if (encoder.id === 'h264_nvenc') a.push('-preset', 'hp');
    else if (encoder.id === 'h264_qsv') a.push('-preset', 'veryfast');
    a.push('-b:v', `${bk}k`, '-maxrate', `${bk}k`, '-bufsize', `${bk * 2}k`); return a; }
  const bitrateK = clamp(num(output && output.bitrateK, 5000), 400, 50000);
  const cbr = output && output.mode === 'CBR';
  const a = ['-c:v', encoder.id, '-pix_fmt', 'yuv420p', '-profile:v', 'high'];
  // Preset cepat di semua jalur: GPU diskrit lama (GTX 650), VGA
  // bawaan laptop (Intel Quick Sync / AMD AMF), dan CPU fallback.
  // Preset tercepat yang tetap diterima GPU lama: x264 ultrafast,
  // NVENC hp (high performance, ada di Kepler/GTX 650), QSV veryfast.
  // Bitrate target sama, jadi ukuran hasil tetap; yang berubah hanya
  // usaha encoder mencari kompresi.
  if (encoder.id === 'libx264') a.push('-preset', 'ultrafast');
  else if (encoder.id === 'h264_nvenc') a.push('-preset', 'hp', '-bf', '0', '-rc', cbr ? 'cbr' : 'vbr');
  else if (encoder.id === 'h264_amf') a.push('-quality', 'speed', '-bf', '0', '-rc', cbr ? 'cbr' : 'vbr_peak');
  else if (encoder.id === 'h264_qsv') a.push('-preset', 'veryfast', '-bf', '0');
  else if (encoder.id === 'h264_videotoolbox') a.push('-realtime', '1');
  if (cbr) {
    a.push('-b:v', `${bitrateK}k`, '-minrate', `${bitrateK}k`, '-maxrate', `${bitrateK}k`, '-bufsize', `${bitrateK}k`);
    if (encoder.id === 'libx264') a.push('-x264-params', 'nal-hrd=cbr');
  } else {
    a.push('-b:v', `${bitrateK}k`, '-maxrate', `${Math.round(bitrateK * 1.5)}k`, '-bufsize', `${bitrateK * 3}k`);
  }
  return a;
}
let encoderCache = null;
function runCapture(bin, args, timeoutMs = 20000) {
  return new Promise((resolve) => {
    execFile(bin, args, { timeout: timeoutMs, windowsHide: true, maxBuffer: 8 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || '') }));
  });
}
async function probeEncoders(ffmpeg, output, onStage) {
  // Preflight pada ukuran/fps/bitrate/mode output sebenarnya: encoder
  // yang lolos uji kecil 320x180 belum tentu sanggup 1080p di GPU lama.
  const spec = { w: clamp(Math.round(num(output && output.w, 1280)), 160, 3840),
    h: clamp(Math.round(num(output && output.h, 720)), 90, 2160),
    fps: clamp(Math.round(num(output && output.fps, 30)), 12, 60),
    bitrateK: clamp(num(output && output.bitrateK, 5000), 400, 50000),
    mode: output && output.mode === 'CBR' ? 'CBR' : 'VBR' };
  const cacheKey = [ffmpeg, spec.w, spec.h, spec.fps, spec.bitrateK, spec.mode].join('|');
  if (encoderCache && encoderCache.cacheKey === cacheKey) return encoderCache;
  const ver = await runCapture(ffmpeg, ['-hide_banner', '-version'], 10000);
  const versionLine = (ver.stdout.split('\n')[0] || '').trim();
  const enc = await runCapture(ffmpeg, ['-hide_banner', '-encoders'], 10000);
  const listed = new Set();
  for (const line of enc.stdout.split('\n')) {
    const m = /^\s*[A-Z.]{6}\s+(\S+)/.exec(line);
    if (m) listed.add(m[1]);
  }
  const available = [];
  for (const cand of ENCODER_ORDER) {
    if (!listed.has(cand.id)) continue;
    if (onStage) onStage(`Memeriksa encoder ${cand.label} pada ukuran output ${spec.w}×${spec.h}…`);
    // Uji encode sungguhan ukuran output + preset/bitrate render:
    // encoder terdaftar belum tentu GPU-nya ada, drivernya jalan, atau
    // sanggup resolusi/bitrate yang dipilih pengguna.
    const frames = Math.max(24, Math.round(spec.fps * 2));
    // Bila argumen penuh ditolak driver lama (mis. AMF Vega 3),
    // coba varian lebih sederhana sebelum menyerah ke CPU.
    for (let variant = 0; variant < 3; variant++) {
      const t0 = Date.now();
      const test = await runCapture(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin',
        '-f', 'lavfi', '-i', `testsrc2=s=${spec.w}x${spec.h}:r=${spec.fps}:d=2`,
        '-frames:v', String(frames),
        ...encoderArgs({ ...cand, variant }, spec), '-f', 'null', '-'], 60000);
      if (test.ok) {
        const secs = Math.max(0.05, (Date.now() - t0) / 1000);
        available.push({ ...cand, variant, proven: true, speedFps: Math.round(frames / secs) });
        break;
      }
    }
  }
  // Encoder tercepat yang terbukti jalan pada ukuran output dipakai
  // duluan (GTX 650, VGA bawaan Intel/AMD, atau CPU bila memang
  // tercepat di perangkat itu). CPU x264 tetap selalu ada sebagai
  // jalan terakhir walau preflight-nya gagal.
  // Encode GPU membebaskan CPU untuk filter (spectrum/teks/efek yang
  // tetap di CPU), jadi GPU yang kecepatannya dekat CPU tetap menang
  // di render nyata. Angka mentah tetap dicatat di log.
  const eff = (e) => (e.speedFps || 0) * (e.gpu ? 1.3 : 1);
  available.sort((a, b) => eff(b) - eff(a));
  if (!available.some(e => e.id === 'libx264')) {
    available.push({ id: 'libx264', label: 'CPU x264', gpu: false, proven: false, speedFps: 0 });
  }
  encoderCache = { ffmpeg, cacheKey, spec, version: versionLine, available,
    chosen: available[0] || { id: 'libx264', label: 'CPU x264', gpu: false, proven: false } };
  return encoderCache;
}


/* ---------- deteksi GPU asli (nama + VRAM bila terbaca) ----------
   NVIDIA lewat nvidia-smi (nama + VRAM akurat), selain itu Windows
   Win32_VideoController. Bila tidak terbaca kembalikan null: panel
   tidak menampilkan tebakan GPU sebagai fakta. */
let gpuCache;
async function probeGpu() {
  if (gpuCache !== undefined) return gpuCache;
  gpuCache = null;
  try {
    const smi = await runCapture('nvidia-smi',
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], 8000);
    if (smi.ok && smi.stdout.trim()) {
      const [name, mib] = smi.stdout.trim().split('\n')[0].split(',').map(s => s.trim());
      if (name) gpuCache = { name, vramGB: mib ? Math.round(parseFloat(mib) / 1024 * 10) / 10 : null, source: 'nvidia-smi' };
    }
  } catch { /* bukan NVIDIA / tidak ada nvidia-smi */ }
  if (!gpuCache && process.platform === 'win32') {
    try {
      const ps = await runCapture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        "Get-CimInstance Win32_VideoController | Select-Object Name,AdapterRAM | ConvertTo-Json -Compress"], 15000);
      if (ps.ok && ps.stdout.trim()) {
        let arr = JSON.parse(ps.stdout.trim()); if (!Array.isArray(arr)) arr = [arr];
        const pick = arr.find(g => g && g.Name && !/microsoft basic|remote display/i.test(g.Name)) || arr[0];
        if (pick && pick.Name) {
          const ram = Number(pick.AdapterRAM) || 0;
          // AdapterRAM uint32 mentok di ~4GB: nilai mentok tidak dipercaya.
          gpuCache = { name: String(pick.Name).trim(),
            vramGB: ram > 0 && ram < 0xFFF00000 ? Math.round(ram / 1073741824 * 10) / 10 : null,
            source: 'Win32_VideoController' };
        }
      }
    } catch { /* tidak terbaca */ }
  }
  return gpuCache;
}

/* ---------- pemetaan filter/adjust ke FFmpeg ---------- */
const FILTER_FFMPEG = {
  none: {}, sinematik: { contrast: 1.12, saturation: 0.85, warm: 0.10 },
  danau: { saturation: 1.25, brightness: 0.03, hue: -12 },
  alam: { saturation: 1.35, contrast: 1.05 },
  vintage: { contrast: 0.92, brightness: 0.02, saturation: 0.8, warm: 0.16 },
  neon: { saturation: 1.8, contrast: 1.2, hue: 18 },
  hangat: { saturation: 1.2, warm: 0.14 },
  dingin: { saturation: 0.9, brightness: 0.02, hue: -18 },
  mono: { saturation: 0, contrast: 1.1 },
  vivid: { saturation: 1.6, contrast: 1.12 },
  kulit: { brightness: 0.04, saturation: 1.1, warm: 0.06 },
  malam: { brightness: -0.08, contrast: 1.18, saturation: 0.9 },
};
function gradeFilters(st, safe) {
  const f = FILTER_FFMPEG[st.filter] || {};
  const k = clamp(num(st.filterStrength, 60), 0, 100) / 100;
  const adj = st.adjust || {};
  const mix = (target, base) => base + ((target ?? base) - base) * k;
  const brightness = clamp(mix(f.brightness, 0) + num(adj.cerah) / 200, -0.6, 0.6);
  const contrast = clamp(mix(f.contrast, 1) * (1 + num(adj.kontras) / 100), 0.4, 2.2);
  const saturation = clamp(mix(f.saturation, 1) * (1 + num(adj.saturasi) / 100), 0, 3);
  const warm = clamp((f.warm || 0) * k + num(adj.suhu) / 250, -0.5, 0.5);
  const out = [];
  if (Math.abs(brightness) > 0.005 || Math.abs(contrast - 1) > 0.005 || Math.abs(saturation - 1) > 0.005) {
    out.push(`eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}`);
  }
  // Hangat/dingin lewat geser hue di bidang YUV: colorchannelmixer
  // memaksa konversi RGB penuh tiap frame (terukur ~5x lebih lambat).
  const hueShift = safe ? 0 : (f.hue || 0) * k - warm * 55;
  if (Math.abs(hueShift) > 0.5) out.push(`hue=h=${hueShift.toFixed(1)}`);
  return out;
}

/* Metadata unik per proyek/batch/hasil masuk MP4 final. */
function metadataArgs(plan) {
  return ['-metadata', `title=${plan.title || 'Tool Render Sekawan Jaya'}`,
    '-metadata', 'encoder=Sekawan Jaya Multimedia',
    '-metadata', `comment=${['Sekawan Jaya Multimedia',
      plan.metadata && plan.metadata.projectId ? 'project=' + plan.metadata.projectId : '',
      plan.metadata && plan.metadata.batchMetadataId ? 'batch=' + plan.metadata.batchMetadataId : '',
      plan.metadata && plan.metadata.resultId ? 'result=' + plan.metadata.resultId : '',
      plan.metadata && plan.metadata.seq ? 'seq=' + plan.metadata.seq : '',
      plan.metadata && plan.metadata.userCode ? 'user=' + plan.metadata.userCode : ''].filter(Boolean).join(' ')}`,
    '-metadata', `creation_time=${(plan.metadata && plan.metadata.createdAt) || new Date().toISOString()}`];
}

/* ---------- bangun argumen FFmpeg dari plan ---------- */
// plan: { duration, output:{w,h,fps,bitrateK,mode}, segments:[{path,kind,
//   start,end,srcStart,reverse,zoomFrom,zoomTo,panX}], songs:[{path,
//   duration,title}], settings:{...}, beats:[detik], title }
function buildRenderArgs(plan, opts) {
  const { outputPath, encoder, tmpDir } = opts;
  const timeOffset = Math.max(0, num(plan.timeOffset)); // potongan: fase teks/hue menyambung global
  const tExpr = timeOffset > 0 ? `(t+${timeOffset.toFixed(3)})` : 't';
  const W = plan.output.w, H = plan.output.h, FPS = plan.output.fps || 30;
  const D = Math.max(0.1, plan.duration);
  const st = plan.settings || {};
  const safe = Math.round(num(st._safeMode)); // 1=graph aman ringan, 2=ultra aman tanpa teks
  const transDur = st.transition === 'none' ? 0 : clamp(num(st.transitionDur, 0.8), 0, 2.5);
  // Transisi masuk tiap segmen (auto-cut: sesuai energi & gaya).
  const transOf = (i) => {
    const seg = plan.segments[i] || {};
    const type = safe ? 'fade' : (seg.transIn || st.transition || 'fade');
    const dur = type === 'none' ? 0.04 : clamp(num(seg.transDur, transDur), 0.04, 2.5);
    return { type, dur };
  };
  const args = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
  const graph = [];
  const textFiles = [];
  let textSeq = 0;
  const textFile = (text) => {
    const name = `txt${textSeq++}.txt`;
    fs.writeFileSync(path.join(tmpDir, name), String(text ?? ''), 'utf8');
    textFiles.push(name);
    return name;
  };
  const font = 'DejaVuSans-Bold.ttf';
  const escExpr = (e) => `'${String(e).replace(/'/g, "\\'")}'`;
  const drawText = ({ text, size, color, opacity = 1, x, y, enable, border = 2 }) => {
    if (!text) return null;
    let f = `drawtext=fontfile=${font}:textfile=${textFile(text)}:fontsize=${Math.max(8, Math.round(size))}` +
      `:fontcolor=${String(color).startsWith('#') ? '0x' + String(color).slice(1) : color}@${clamp(opacity, 0, 1).toFixed(2)}:borderw=${border}:bordercolor=black@0.75` +
      `:x=${escExpr(x)}:y=${escExpr(y)}`;
    if (enable) f += `:enable=${escExpr(enable)}`;
    return f;
  };

  /* --- input segmen visual --- */
  const segs = plan.segments;
  segs.forEach((seg, i) => {
    const len = Math.max(0.05, seg.end - seg.start);
    const need = (len + (i < segs.length - 1 ? transOf(i + 1).dur : 0)) * clamp(num(seg.rate, 1), 0.4, 1.6);
    if (seg.kind === 'image') {
      args.push('-loop', '1', '-framerate', String(FPS), '-t', need.toFixed(3), '-i', seg.path);
    } else if (seg.reverse) {
      // Rentang sumber segmen mundur termasuk ekor transisi berikutnya:
      // [srcStart-trans, srcStart+len] dibalik di filter.
      const nextTrans = i < segs.length - 1 ? transOf(i + 1).dur : 0;
      args.push('-threads', '1', '-ss', Math.max(0, num(seg.srcStart) - nextTrans).toFixed(3),
        '-t', need.toFixed(3), '-i', seg.path);
    } else if (num(seg.srcDur) > 0 && num(seg.srcStart) + need <= num(seg.srcDur) + 0.05) {
      // Seek di input: FFmpeg langsung lompat ke titik mulai, tidak
      // men-decode footage dari awal hanya untuk dibuang trim.
      args.push('-threads', '1', '-ss', Math.max(0, num(seg.srcStart)).toFixed(3), '-t', need.toFixed(3), '-i', seg.path);
      seg._seeked = true;
    } else {
      // Loop dulu, titik mulai dipotong di filter (trim start) agar
      // segmen yang melewati akhir footage menyambung dari awal,
      // bukan berhenti dan memendekkan hasil render.
      args.push('-threads', '1', '-stream_loop', '-1', '-i', seg.path);
    }
  });
  const songInput0 = segs.length;
  plan.songs.forEach((s) => { if (s.path) args.push('-i', s.path);
    else args.push('-f', 'lavfi', '-t', D.toFixed(3), '-i', 'anullsrc=channel_layout=stereo:sample_rate=44100'); });
  let logoInput = -1;
  if (st.logo && st.logo.path && !st.hidden?.logo) {
    logoInput = songInput0 + plan.songs.length;
    args.push('-loop', '1', '-framerate', '2', '-t', D.toFixed(3), '-i', st.logo.path);
  }
  let extraInput = songInput0 + plan.songs.length + (logoInput >= 0 ? 1 : 0);
  const needLight = !safe && (st.overlay === 'lightleak' && !st.hidden?.overlay) || (st.effect === 'spotlight' && !st.hidden?.effect);
  let lightInput = -1;
  if (needLight) {
    lightInput = extraInput++;
    const c0 = st.overlay === 'lightleak' ? '0xffb45a' : '0xfff2c8';
    args.push('-f', 'lavfi', '-i', `gradients=s=${Math.max(120, Math.round(W / 4 / 2) * 2)}x${Math.max(68, Math.round(H / 4 / 2) * 2)}:c0=${c0}:c1=0x000000:nb_colors=2:speed=0.0001:d=${D.toFixed(2)}:r=${Math.max(10, Math.ceil(FPS / 2))}`);
  }
  const particleSlots = [st.particles1, st.particles2].filter(Boolean);
  const legacyParticles = !particleSlots.length && st.particles && st.particles !== 'none';
  const particleInputs = [];
  if (!safe && !st.hidden?.particles && (legacyParticles || particleSlots.some(p=>(p.count||0)>0 && ((p.mode==='multi'?(p.set||[]).length:p.type&&p.type!=='none'))))) {
    const n = legacyParticles ? 1 : particleSlots.length;
    for (let i=0;i<n;i++){ particleInputs.push(extraInput++);
      const pw = Math.max(96, Math.round(W / 6 / 2) * 2), ph = Math.max(54, Math.round(H / 6 / 2) * 2);
      args.push('-f', 'lavfi', '-i', `color=c=black:s=${pw}x${ph}:r=10:d=${D.toFixed(2)}`); }
  }

  /* --- filter tiap segmen: cover + zoom/pan mengikuti rencana --- */
  segs.forEach((seg, i) => {
    const len = Math.max(0.05, seg.end - seg.start);
    const need = (len + (i < segs.length - 1 ? transOf(i + 1).dur : 0)) * clamp(num(seg.rate, 1), 0.4, 1.6);
    const chain = seg.passthrough ? [`trim=start=${Math.max(0,num(seg.srcStart)).toFixed(3)}:duration=${need.toFixed(3)}`,'setpts=PTS-STARTPTS',`fps=${FPS}`,'setsar=1','format=yuv420p','settb=AVTB'] : seg.kind === 'video' && !seg.reverse && !seg._seeked
      ? [`trim=start=${Math.max(0, num(seg.srcStart)).toFixed(3)}:duration=${need.toFixed(3)}`]
      : [`trim=duration=${need.toFixed(3)}`];
    if (seg.passthrough) { graph.push(`[${i}:v]${chain.join(',')}[seg${i}]`); return; }
    if (seg.reverse) {
      chain.push('reverse');
      const nextTrans = i < segs.length - 1 ? transOf(i + 1).dur : 0;
      const short = nextTrans - num(seg.srcStart);
      if (short > 0.01) chain.push(`tpad=stop_mode=clone:stop_duration=${short.toFixed(3)}`);
    }
    const rate = clamp(num(seg.rate, 1), 0.4, 1.6);
    // Slowmotion/speed ramp: setpts membagi kecepatan putar segmen.
    chain.push(rate !== 1 ? `setpts=(PTS-STARTPTS)/${rate.toFixed(3)}` : 'setpts=PTS-STARTPTS', `fps=${FPS}`);
    const z0 = clamp(num(seg.zoomFrom, 1.04), 1, 1.6), z1 = safe ? z0 : clamp(num(seg.zoomTo, 1.12), 1, 1.8);
    // SATU scale per frame langsung dari sumber ke ukuran cover*zoom
    // (dulu cover scale + crop + scale animasi = dua scale penuh).
    // Faktor cover menjaga aspek sumber apa pun; crop akhir jendela
    // output. Visual sama, kerja per frame jauh lebih ringan.
    const ramp = clamp(num(seg.rampExp, 1), 0.4, 2.2);
    const zp = !safe && seg.zoomPeak ? clamp(num(seg.zoomPeak), 1, 1.8) : null;
    const zRaw = zp
      ? `(if(lt(t\\,${(len * 0.7).toFixed(3)})\\,${z0.toFixed(3)}+(${(zp - z0).toFixed(3)})*pow(t/${(len * 0.7).toFixed(3)}\\,${ramp.toFixed(2)})\\,${zp.toFixed(3)}+(${(z1 - zp).toFixed(3)})*((t-${(len * 0.7).toFixed(3)})/${(len * 0.3).toFixed(3)})))`
      : Math.abs(z1 - z0) > 0.008
      ? `(${z0.toFixed(3)}+(${(z1 - z0).toFixed(3)})*pow(min(t/${len.toFixed(3)}\\,1)\\,${ramp.toFixed(2)}))`
      : z0.toFixed(3);
    // Kuantisasi zoom 1/48: dimensi scale tidak berubah tiap frame,
    // scaler tidak diinisialisasi ulang terus (jauh lebih cepat).
    const zExpr = `(floor(${zRaw}*48)/48)`;
    const evalOpt = (zp || Math.abs(z1 - z0) > 0.008) ? ':eval=frame' : '';
    chain.push(`scale=w='trunc(iw*max(${W}*${zExpr}/iw\,${H}*${zExpr}/ih)/2)*2'` +
      `:h='trunc(ih*max(${W}*${zExpr}/iw\,${H}*${zExpr}/ih)/2)*2'${evalOpt}:flags=fast_bilinear`);
    const panFrom = seg.panFrom != null ? clamp(num(seg.panFrom), -0.2, 0.2) : 0;
    const panTo = safe ? panFrom : (seg.panTo != null ? clamp(num(seg.panTo), -0.2, 0.2) : clamp(num(seg.panX), -0.2, 0.2));
    chain.push(`crop=${W}:${H}:x='(iw-${W})/2+${(panFrom * W).toFixed(1)}+${((panTo - panFrom) * W).toFixed(1)}*min(t/${len.toFixed(3)}\\,1)':y='(ih-${H})/2'`);
    chain.push('setsar=1', 'format=yuv420p', 'settb=AVTB');
    graph.push(`[${i}:v]${chain.join(',')}[seg${i}]`);
  });

  /* --- rangkai segmen: xfade overlap, tidak ada celah hitam --- */
  let cur = 'seg0';
  if (segs.length === 1) {
    graph.push(`[seg0]trim=duration=${D.toFixed(3)},setpts=PTS-STARTPTS[base0]`);
    cur = 'base0';
  } else {
    // xfade overlap berurutan: offset dikurangi semua durasi transisi
    // sebelumnya, total hasil tepat durasi audio, tanpa celah hitam.
    let acc = 0;
    for (let i = 1; i < segs.length; i++) {
      acc += segs[i - 1].end - segs[i - 1].start;
      const tr = transOf(i);
      // Transisi mulai tepat di batas segmen: segmen sebelumnya sudah
      // diperpanjang durasi transisi, segmen berikutnya mulai di batas
      // itu. Total hasil tepat durasi audio.
      const offset = acc;
      const xf = { fadehitam: 'fadeblack', blur: 'hblur', whip: 'smoothleft', split: 'hlslice',
        glitch: 'pixelize', lightleak: 'fadewhite', zoom: 'zoomin', rotasi: 'radial',
        geser: 'slideleft', iris: 'circleopen', wipediag: 'diagtl', pixelize: 'pixelize',
        radial: 'radial', squeeze: 'squeezeh', cover: 'coverleft', uncover: 'revealleft',
        clock: 'wipetl' }[tr.type] || 'fade';
      const out = i === segs.length - 1 ? 'base0' : `xf${i}`;
      graph.push(`[${cur}][seg${i}]xfade=transition=${xf}:duration=${tr.dur.toFixed(3)}:offset=${offset.toFixed(3)}[${out}]`);
      cur = out;
    }
  }
  let stage = 0;
  const applyChain = (filters) => {
    const clean = filters.filter(Boolean);
    if (!clean.length) return;
    const out = `st${stage++}`;
    graph.push(`[${cur}]${[...clean, 'format=yuv420p'].join(',')}[${out}]`);
    cur = out;
  };
  const overlayLayer = (layerLabel, x, y) => {
    const out = `st${stage++}`;
    graph.push(`[${cur}][${layerLabel}]overlay=x=${Math.round(x)}:y=${Math.round(y)}:format=yuv420[${out}]`);
    cur = out;
  };
  // Lapisan berlatar hitam (spectrum): alpha diambil dari luma di
  // ukuran spectrum saja, lalu overlay yuva420p. Tanpa colorkey RGBA
  // frame penuh, dan chroma latar tidak bergeser seperti blend screen.
  const blendLayer = (layerLabel, x, y, opacity = 1) => {
    const id = stage++;
    graph.push(`[${layerLabel}]split[alA${id}][alB${id}]`);
    graph.push(`[alB${id}]extractplanes=y,lut=y='if(gt(val,28),255,0)'[alAlpha${id}]`);
    graph.push(`[alA${id}][alAlpha${id}]alphamerge,format=yuva420p,colorchannelmixer=aa=${clamp(opacity, 0, 1).toFixed(3)}[alOut${id}]`);
    overlayLayer(`alOut${id}`, x, y);
  };
  // Mirror/Kaleidoscope SUNGGUHAN: separuh/kuadran gambar dicerminkan.
  // Dulu efek ini hanya menggambar garis silang tengah putih ke hasil
  // render (tanda pemisah membelah gambar) — itu bug, bukan efek.
  // Garis bantu tengah preview tidak pernah masuk graph render.
  const mirrorEffect = (kind, a) => {
    const id = stage++;
    const hw = Math.floor(W / 2 / 2) * 2, hh = Math.floor(H / 2 / 2) * 2;
    if (kind === 'mirror') {
      graph.push(`[${cur}]split[mirA${id}][mirB${id}]`);
      graph.push(`[mirB${id}]crop=${hw}:${H}:0:0,split[mirL${id}][mirRsrc${id}]`);
      graph.push(`[mirRsrc${id}]hflip[mirR${id}]`);
      graph.push(`[mirL${id}][mirR${id}]hstack=inputs=2,scale=${W}:${H}:flags=fast_bilinear[mirFull${id}]`);
    } else {
      graph.push(`[${cur}]split[mirA${id}][mirB${id}]`);
      graph.push(`[mirB${id}]crop=${hw}:${hh}:0:0,split=4[mirQ${id}][mirQs${id}][mirQbs${id}][mirQcs${id}]`);
      graph.push(`[mirQs${id}]hflip[mirQh${id}]`);
      graph.push(`[mirQbs${id}]vflip[mirQv${id}]`);
      graph.push(`[mirQcs${id}]hflip,vflip[mirQhv${id}]`);
      graph.push(`[mirQ${id}][mirQh${id}]hstack=inputs=2[mirTop${id}]`);
      graph.push(`[mirQv${id}][mirQhv${id}]hstack=inputs=2[mirBot${id}]`);
      graph.push(`[mirTop${id}][mirBot${id}]vstack=inputs=2,scale=${W}:${H}:flags=fast_bilinear[mirFull${id}]`);
    }
    const out = `st${stage++}`;
    graph.push(`[mirA${id}][mirFull${id}]blend=all_mode=normal:all_opacity=${(1 - clamp(a, 0, 1)).toFixed(3)}[${out}]`);
    cur = out;
  };

  applyChain([`trim=duration=${D.toFixed(3)}`, 'setpts=PTS-STARTPTS', ...gradeFilters(st, safe)]);

  /* --- glitch RGB di titik transisi glitch --- */
  const glitchSegs = safe ? [] : segs.filter(sg => sg.transIn === 'glitch' && sg.start > 0.05).slice(0, 16);
  if (glitchSegs.length) {
    const enable = glitchSegs.map(sg =>
      `between(t,${Math.max(0, sg.start - 0.05).toFixed(3)},${(sg.start + Math.min(0.3, num(sg.transDur, 0.3))).toFixed(3)})`).join('+');
    applyChain([`rgbashift=rh=7:bh=-7:enable='${enable}'`]);
  }

  /* --- beat flash transisi: kilat putih singkat di titik potong kuat --- */
  if (!safe && st.beatFlash !== false) {
    const flashSegs = segs.filter(sg => sg.flash && sg.start > 0.05).sort((a,b)=>num(b.flashStrength)-num(a.flashStrength)).slice(0, 24).sort((a,b)=>a.start-b.start);
    if (flashSegs.length) {
      const strength = clamp(num(st.beatFlashStrength, 60), 0, 100) / 100;
      const a = (0.5 * strength * Math.max(...flashSegs.map(sg => clamp(num(sg.flashStrength, 0.7), 0, 1)))).toFixed(3);
      const enable = flashSegs.map(sg =>
        `between(t,${sg.start.toFixed(3)},${(sg.start + 0.18).toFixed(3)})`).join('+');
      applyChain([`drawbox=x=0:y=0:w=${W}:h=${H}:color=white@${a}:t=fill:enable='${enable}'`]);
    }
  }

  /* --- overlay & effect --- */
  const _allBeats=(plan.beats||[]).filter(t=>t>0&&t<D); const beats=_allBeats.length>80?_allBeats.filter((_,i)=>i%Math.ceil(_allBeats.length/80)===0).slice(0,80):_allBeats;
  // Jedug hanya kick kuat terdeteksi (jedugBeats berkekuatan);
  // proyek lama tanpa data itu memakai beat biasa.
  const jedugList = (plan.jedugBeats && plan.jedugBeats.length)
    ? plan.jedugBeats.filter(jb => jb.t > 0 && jb.t < D).slice(0, 400)
    : beats.map(t => ({ t, s: 0.8 }));
  const jedugEnable = (minS, maxS, dur) => {
    const sel = jedugList.filter(jb => jb.s >= minS && jb.s < maxS);
    if (!sel.length) return '0';
    // Ekspresi between() ratusan beat dievaluasi tiap frame di tiap
    // filter enable: itu yang membuat potongan merangkak/macet.
    // Beat lagu teratur: satu ekspresi mod() O(1) menggantikannya.
    if (sel.length >= 8) {
      const iv = [];
      for (let i = 1; i < sel.length; i++) iv.push(sel[i].t - sel[i - 1].t);
      const sorted = [...iv].sort((a, b) => a - b);
      const period = sorted[Math.floor(sorted.length / 2)];
      const regular = period > 0.15 && period < 2 &&
        iv.filter(v => Math.abs(v - period) <= period * 0.2).length >= iv.length * 0.85;
      if (regular) {
        const first = sel[0].t, last = sel[sel.length - 1].t + dur;
        return `between(t,${first.toFixed(3)},${last.toFixed(3)})*lt(mod(t-${first.toFixed(3)},${period.toFixed(3)}),${dur.toFixed(3)})`;
      }
    }
    return sel.slice(0, 32).map(jb => `between(t,${jb.t.toFixed(3)},${(jb.t + dur).toFixed(3)})`).join('+');
  };
  const strongEnable = jedugEnable(0.75, 9, 0.14);
  const beatEnable = jedugList.length ? jedugEnable(0.55, 9, 0.16) : '0';
  if (!safe && !st.hidden?.overlay && st.overlay && st.overlay !== 'none') {
    const a = clamp(num(st.overlayStrength, 35), 0, 100) / 100 * clamp(num(st.overlayOpacity, 100), 0, 100) / 100;
    const ox = clamp(num(st.overlayX, 50), 0, 100) / 100 * W, oy = clamp(num(st.overlayY, 50), 0, 100) / 100 * H;
    const osz = clamp(num(st.overlaySize, 100), 20, 220) / 100;
    if (st.overlay === 'vignette') {
      applyChain([`vignette=angle=${(Math.PI / 5 * (0.4 + a)).toFixed(3)}:dither=0:x0=${Math.round(ox)}:y0=${Math.round(oy)}`]);
    } else if (st.overlay === 'grain') {
      applyChain([`noise=alls=${Math.round(4 + a * 26)}:allf=t+u`]);
    } else if (st.overlay === 'letterbox') {
      const bh = Math.round(H * (0.04 + 0.09 * a) * osz);
      applyChain([`drawbox=x=0:y=0:w=${W}:h=${bh}:color=black@${(0.55 + a * 0.45).toFixed(2)}:t=fill`,
        `drawbox=x=0:y=${H - bh}:w=${W}:h=${bh}:color=black@${(0.55 + a * 0.45).toFixed(2)}:t=fill`]);
    } else if (st.overlay === 'warna') {
      applyChain([`drawbox=x=0:y=0:w=${W}:h=${H}:color=0x1478c8@${(0.22 * a).toFixed(3)}:t=fill`]);
    } else if (['bokeh','cahaya','salju','debum','hujan'].includes(st.overlay)) {
      applyChain([`noise=alls=${Math.round(10 + a * 34)}:allf=t+u`, `eq=brightness=${(0.03*a).toFixed(3)}:saturation=${(1+0.15*a).toFixed(2)}`]);
    } else if (st.overlay === 'asap') {
      applyChain([`eq=brightness=${(0.04*a).toFixed(3)}:contrast=${(1-0.10*a).toFixed(3)}`, `drawbox=x=0:y=0:w=${W}:h=${H}:color=white@${(0.10*a).toFixed(3)}:t=fill`]);
    } else if (st.overlay === 'api') {
      applyChain([`drawbox=x=0:y=${Math.round(H*0.72)}:w=${W}:h=${Math.round(H*0.28)}:color=0xff7a1a@${(0.28*a).toFixed(3)}:t=fill`, `noise=alls=${Math.round(8+a*24)}:allf=t+u`]);
    } else if (st.overlay === 'neon') {
      applyChain([`drawbox=x=12:y=12:w=${W-24}:h=${H-24}:color=0x22d3ee@${(0.85*a).toFixed(2)}:t=3`]);
    }
  }
  if (!safe && !st.hidden?.effect) {
    const a = clamp(num(st.effectStrength, 50), 0, 100) / 100 * clamp(num(st.effectOpacity, 100), 0, 100) / 100;
    const fxList = st.effectMode==='multi' ? (st.effectSet||[]) : st.effectMode==='auto' ? (st.effectAutoSet||[st.effect]) : [st.effect];
    for (const fx of fxList.filter(x=>x&&x!=='none')) {
      if (fx==='colorful'||fx==='hue') applyChain([`hue=h='floor(mod(${tExpr}*40,360)/6)*6':s=${(1+a*0.5).toFixed(2)}`]);
      else if (fx==='flash'||fx==='strobe') applyChain([`drawbox=x=0:y=0:w=${W}:h=${H}:color=white@${(0.35*a).toFixed(3)}:t=fill:enable='${strongEnable}'`]);
      else if (fx==='glitch'||fx==='chromatic') applyChain([`rgbashift=rh=${Math.round(6*a)}:bh=${Math.round(-6*a)}:enable='${strongEnable}'`]);
      else if (fx==='jedug'||fx==='pulse') {
        // Kekuatan mengikuti kick: tier kuat penuh, sedang separuh;
        // jendela pendek 0,13 dtk = naik cepat, tidak jedug berkala.
        applyChain([`eq=contrast=${(1+0.18*a).toFixed(3)}:saturation=${(1+0.38*a).toFixed(3)}:brightness=${(0.035*a).toFixed(3)}:enable='${jedugEnable(0.75,9,0.13)}'`]);
        applyChain([`eq=contrast=${(1+0.09*a).toFixed(3)}:saturation=${(1+0.19*a).toFixed(3)}:brightness=${(0.018*a).toFixed(3)}:enable='${jedugEnable(0.55,0.75,0.13)}'`]);
      }
      else if (fx==='shake')
        applyChain([`rgbashift=rh=${Math.round(5*a)}:bh=${Math.round(-5*a)}:enable='${beatEnable}'`,
          `eq=contrast=${(1+0.12*a).toFixed(3)}:enable='${beatEnable}'`]);
      else if (fx==='mirror'||fx==='kaleido') mirrorEffect(fx, a);
      else if (fx==='bluredge') applyChain([`vignette=angle=${(Math.PI/4*a).toFixed(3)}:dither=0`]);
      else if (fx==='sharpen') applyChain([`eq=contrast=${(1+0.10*a).toFixed(3)}:saturation=${(1+0.12*a).toFixed(3)}`]); // unsharp penuh terukur sangat lambat
      else if (fx==='satpulse') applyChain([`eq=saturation=${(1+0.45*a).toFixed(2)}:eval=frame`]);
      else if (fx==='spotlight') applyChain([`vignette=angle=${(Math.PI/5*(0.4+a)).toFixed(3)}:dither=0`]);
    }
  }
  if (lightInput >= 0) {
    const a = st.overlay === 'lightleak'
      ? clamp(num(st.overlayStrength, 35), 0, 100) / 100 * 0.55
      : clamp(num(st.effectStrength, 50), 0, 100) / 100 * 0.4;
    graph.push(`[${lightInput}:v]scale=${W}:${H}:flags=fast_bilinear,format=yuv420p,settb=AVTB[light]`);
    const out = `st${stage++}`;
    graph.push(`[${cur}][light]blend=all_mode=screen:all_opacity=${a.toFixed(3)}[${out}]`);
    cur = out;
  }
  particleInputs.forEach((inputIdx, pi) => {
    const slot = particleSlots[pi] || { type: st.particles, opacity: st.particlesOpacity, color:'#ffd98a', count:60, size:100 };
    const types = slot.mode==='multi' ? (slot.set||[]) : [slot.type];
    if (!types.filter(x=>x&&x!=='none').length || !(slot.count>0)) return;
    const a = clamp(num(slot.opacity, 70), 0, 100) / 100;
    const col = /^#[0-9a-f]{6}$/i.test(slot.color||'') ? slot.color : '#ffd98a';
    const rgb = [1,3,5].map(i=>parseInt(col.slice(i,i+2),16)/255);
    const label = 'part'+pi;
    graph.push(`[${inputIdx}:v]noise=alls=${Math.round(45+Math.min(50,slot.count/3))}:allf=t+u,curves=all='0/0 0.82/0 1/1',format=rgba,colorkey=black:0.12:0.05,`+
      `colorchannelmixer=rr=${rgb[0].toFixed(2)}:gg=${rgb[1].toFixed(2)}:bb=${rgb[2].toFixed(2)}:aa=${a.toFixed(2)},scale=${W}:${H}:flags=fast_bilinear,fps=${FPS},format=yuva420p[${label}]`);
    overlayLayer(label, Math.round((clamp(num(slot.x,50),0,100)-50)/100*W), Math.round((clamp(num(slot.y,50),0,100)-50)/100*H));
  });

  /* --- audio: concat lagu + Mix Pro + tap spectrum --- */
  const mix = st.mix || {};
  const audioChain = [];
  plan.songs.forEach((s, i) => {
    graph.push(`[${songInput0 + i}:a]atrim=start=${Math.max(0, num(s.startOffset)).toFixed(3)}:duration=${Math.max(0.05, num(s.duration, D)).toFixed(3)},asetpts=PTS-STARTPTS,aresample=44100[song${i}]`);
  });
  if (plan.songs.length > 1) {
    graph.push(`${plan.songs.map((_, i) => `[song${i}]`).join('')}concat=n=${plan.songs.length}:v=0:a=1[amix0]`);
  } else {
    graph.push('[song0]anull[amix0]');
  }
  if (mix.applied) {
    audioChain.push(`equalizer=f=120:width_type=o:width=2:g=${clamp(num(mix.bass), -6, 8).toFixed(1)}`);
    audioChain.push(`equalizer=f=2800:width_type=o:width=1:g=${clamp(num(mix.vokal), -6, 8).toFixed(1)}`);
    if (num(mix.ruang) > 0) audioChain.push(`aecho=0.8:0.7:160:${(num(mix.ruang) / 100 * 0.35).toFixed(3)}`);
    audioChain.push(`alimiter=limit=${Math.pow(10, clamp(num(mix.limiter, -1), -6, 0) / 20).toFixed(3)}`);
  }
  audioChain.push(`atrim=duration=${D.toFixed(3)}`, 'asetpts=PTS-STARTPTS');
  const layers = safe ? [] : (Array.isArray(st.layers) ? st.layers.filter(l=>l && !l.hidden) : []);
  const specLayers = safe ? [] : layers.filter(l=>l.kind==='spectrum');
  const wantSpectrum = !safe && st.spectrum && st.spectrum !== 'none' && !st.hidden?.spectrum;
  const wantEqBar = st.title && st.title.enabled !== false && st.title.eqBar && !st.hidden?.judul;
  const tapCount = (wantSpectrum?1:0)+specLayers.length;
  if (tapCount) {
    const taps=[wantSpectrum?'[aspec]':null,...specLayers.map((_,i)=>`[aspecL${i}]`)].filter(Boolean).join('');
    graph.push(`[amix0]${audioChain.join(',')},asplit=${tapCount+1}[aout]${taps}`);
  } else {
    graph.push(`[amix0]${audioChain.join(',')}[aout]`);
  }

  /* --- spectrum --- */
  if (wantSpectrum) {
    // Lebar/tinggi/jumlah kotak/ketebalan/jarak/opacity/warna/glow sama
    // dengan pengaturan sidebar + seret preview. Batch lama diturunkan
    // dari spectrumSize.
    const size = clamp(num(st.spectrumSize, 70), 10, 200) / 100;
    const specWpct = st.spectrumW != null ? clamp(num(st.spectrumW, 43), 5, 98) : 62 * size;
    const specHpct = st.spectrumH != null ? clamp(num(st.spectrumH, 16), 3, 70) : 20 * size + 2;
    const sw = Math.max(60, Math.round(W * specWpct / 100 / 2) * 2);
    const sh = Math.max(24, Math.round(H * specHpct / 100 / 2) * 2);
    const bars = clamp(Math.round(num(st.spectrumBars, 48)), 8, 96);
    const thick = clamp(num(st.spectrumThick, 70), 10, 100) / 100;
    const gapPx = clamp(num(st.spectrumGap, 2), 0, 20);
    const op = clamp(num(st.spectrumOpacity, 100), 0, 100) / 100;
    const glow = clamp(num(st.spectrumGlow, 8), 0, 30);
    const hex = (c, d) => { const m = /^#?([0-9a-fA-F]{6})$/.exec(String(c || '')); return '0x' + (m ? m[1] : d); };
    const cols = `${hex(st.spectrumColor1, '14c8b8')}|${hex(st.spectrumColor2, '0ea5e9')}|${hex(st.spectrumColor3, 'f5b83d')}`;
    const line = st.spectrumLine || 'bawah';
    const mirror = line === 'cermin';
    const side = line === 'kiri' ? -1 : line === 'kanan' ? 1 : 0;
    // showfreqs digambar selebar jumlah kotak, lalu diskala neighbor agar
    // kotak tetap tegas; cermin = separuh digambar lalu dicerminkan.
    const drawBars = mirror ? Math.max(4, Math.round(bars / 2)) : bars;
    const drawW = mirror || side ? Math.max(40, Math.round(sw / 2 / 2) * 2) : sw;
    let specFilter;
    if (st.spectrum === 'gelombang') {
      specFilter = `showwaves=s=${Math.max(80, Math.round(sw / 2 / 2) * 2)}x${Math.max(24, Math.round(sh / 2 / 2) * 2)}:mode=line:rate=${Math.max(10, Math.ceil(FPS / 2))}:colors=${cols}`;
    } else if (st.spectrum === 'lingkaran' || st.spectrum === 'orbit') {
      specFilter = `showspectrum=s=${Math.max(80, Math.round(sw / 2 / 2) * 2)}x${Math.max(24, Math.round(sh / 2 / 2) * 2)}:mode=combined:color=intensity:scale=cbrt:slide=scroll:saturation=1.4:win_func=hann`;
    } else {
      specFilter = `showfreqs=s=${drawBars}x${Math.max(24, Math.round(sh / 2 / 2) * 2)}:mode=bar:ascale=sqrt:fscale=log:win_size=512:r=${Math.max(10, Math.ceil(FPS / 2))}:colors=${cols}`;
    }
    const slot = drawW / drawBars;
    const barW = Math.max(1, Math.min(slot * thick, slot - gapPx));
    const chain = [specFilter, `fps=${FPS}`, `scale=${drawW}:${sh}:flags=neighbor`];
    if ((st.spectrum === 'bars' || !st.spectrum) && slot - barW >= 1) {
      // Ketebalan + jarak: garis hitam selebar jarak di tiap slot
      // (drawgrid jauh lebih ringan daripada geq per piksel).
      chain.push(`drawgrid=w=${Math.max(2, Math.round(slot))}:h=0:t=${Math.max(1, Math.round(slot - barW))}:color=black@1`);
    }
    chain.push('format=yuv420p'); // hitam transparan lewat alpha luma
    if (mirror) chain.push('split[specL][specR]', '[specR]hflip[specRf]',
      `[specL][specRf]hstack=inputs=2`);
    // Center/cermin: cermin vertikal ditempel sebagai lapisan alpha
    // kedua di posisi sama (blend screen merusak chroma jadi magenta).
    const centerFlip = (line === 'center' || mirror) && (st.spectrum === 'bars' || !st.spectrum);
    const cx = clamp(num(st.spectrumX, 50), 0, 100) / 100 * W;
    const cy = clamp(num(st.spectrumY, 84), 0, 100) / 100 * H;
    const y = (line === 'center' || mirror) ? cy - sh / 2 : line === 'atas' ? cy : cy - sh;
    const x = side > 0 ? cx : side < 0 ? cx - sw / 2 : cx - (mirror ? drawW : sw / 2);
    if (glow > 0) {
      graph.push(`[aspec]${chain.join(',')},split=3[specMain][specGlowSrc][specFlipSrc]`);
      graph.push(`[specGlowSrc]scale=iw/4:ih/4:flags=fast_bilinear,gblur=sigma=${Math.max(1, glow / 6).toFixed(1)},scale=${mirror ? drawW * 2 : drawW}:${sh}:flags=fast_bilinear,format=yuv420p[specGlow]`);
      blendLayer('specGlow', x, y, op * 0.55);
    } else {
      graph.push(`[aspec]${chain.join(',')},split[specMain][specFlipSrc]`);
    }
    if (centerFlip) {
      graph.push('[specFlipSrc]vflip[specFlip]');
      blendLayer('specFlip', x, y, op);
    }
    blendLayer('specMain', x, y, op);
  }

  /* --- logo / gambar --- */
  if (logoInput >= 0) {
    const lw = Math.max(24, Math.round(num(st.logo.size, 140)));
    const op = clamp(num(st.logo.opacity, 100), 0, 100) / 100;
    graph.push(`[${logoInput}:v]scale=${lw}:-1:flags=fast_bilinear,format=rgba,colorchannelmixer=aa=${op.toFixed(2)}[logo]`);
    overlayLayer('logo', clamp(num(st.logo.x, 88), 0, 100) / 100 * W - lw / 2,
      clamp(num(st.logo.y, 12), 0, 100) / 100 * H - lw / 2);
  }

  /* --- teks: judul lagu (terpisah), branding, teks bebas, stiker, lirik --- */
  const textFilters = [];
  const songTitles = (plan.titleSongs && plan.titleSongs.length ? plan.titleSongs : plan.songs).map((s, i, arr) => {
    let acc = 0; for (let j = 0; j < i; j++) acc += num(arr[j].duration);
    const start = s.globalStart != null ? num(s.globalStart) : acc;
    return { title: s.title || String(s.path || '').split(/[\\/]/).pop().replace(/\.[^.]+$/, ''),
      start, end: s.globalEnd != null ? num(s.globalEnd) : start + num(s.duration) };
  });
  const title = st.title || {};
  if (title.enabled !== false && !st.hidden?.judul && songTitles.length) {
    const size = clamp(num(title.size, 30), 10, 96);
    const op = clamp(num(title.opacity, 100), 0, 100) / 100;
    const y = clamp(num(title.y, 6), 0, 100) / 100 * H - size * 0.8;
    const parts = songTitles.map((s, i) => (title.showNumber ? `${i + 1}. ` : '') + s.title);
    const sep = '   ♪   ';
    if ((title.mode || 'walking') === 'walking') {
      // Kiri ke kanan dari arah pandang penonton (dibalik atas perintah
      // pengguna): x mulai di luar tepi kiri, bertambah terus sampai
      // teks keluar di kanan, lalu masuk lagi.
      const speed = clamp(num(title.speed, 90), 10, 400);
      const approxChar = size * 0.58;
      let offset = 0;
      const totalApprox = (parts.join(sep).length + sep.length) * approxChar;
      // Satu drawtext dasar untuk seluruh baris berjalan (dulu satu
      // per lagu + pemisah, semua dievaluasi tiap frame), ditambah
      // satu drawtext warna aktif per lagu yang sedang berbunyi.
      textFilters.push(drawText({ text: parts.join(sep), size, color: title.baseColor || 'white', opacity: op,
        x: `-${Math.round(totalApprox)}+mod(${tExpr}*${speed},${Math.round(totalApprox)}+W)`, y: y.toFixed(0) }));
      parts.forEach((p, i) => {
        const s = songTitles[i];
        const base = `-${Math.round(totalApprox)}+mod(${tExpr}*${speed},${Math.round(totalApprox)}+W)+${Math.round(offset)}`;
        textFilters.push(drawText({ text: p, size, color: title.activeColor || '0x14c8b8', opacity: op, x: base, y: y.toFixed(0),
          enable: `between(${tExpr},${s.start.toFixed(2)},${s.end.toFixed(2)})` }));
        offset += (p.length + sep.length) * approxChar;
      });
    } else {
      const active = songTitles.map(s => s.title).join(sep);
      textFilters.push(drawText({ text: active, size, color: title.baseColor || 'white', opacity: op,
        x: `${(clamp(num(title.x, 50), 0, 100) / 100 * W).toFixed(0)}-text_w/2`, y: y.toFixed(0) }));
    }
    if (wantEqBar) {
      // Bar EQ kecil memakai tap spectrum yang sama sudah terpakai spectrum
      // utama; bar tambahan digambar sebagai kotak berdenyut beat.
      textFilters.push(`drawbox=x=${Math.round(W * 0.44)}:y=${Math.round(y + size + 6)}:w=${Math.round(W * 0.12)}:h=5:color=0x14c8b8@0.85:t=fill:enable='${beatEnable}'`);
    }
  }
  const brandingText = (st.branding || '').trim();
  if (brandingText && !st.hidden?.branding) {
    const size = clamp(num(st.brandingSize, 30), 10, 96);
    const op = clamp(num(st.brandingOpacity, 100), 0, 100) / 100;
    const y = clamp(num(st.brandingY, 94), 0, 100) / 100 * H - size * 0.8;
    if ((st.brandingMode || 'diam') === 'walking') {
      const speed = clamp(num(st.brandingSpeed, 90), 10, 400);
      textFilters.push(drawText({ text: brandingText, size, color: st.brandingColor || 'white', opacity: op,
        x: `-text_w+mod(${tExpr}*${speed},text_w+W)`, y: y.toFixed(0) }));
    } else {
      const alpha = st.brandingMode === 'memudar' ? op * 0.8 : op;
      textFilters.push(drawText({ text: brandingText, size, color: st.brandingColor || 'white', opacity: alpha,
        x: `${(clamp(num(st.brandingX, 50), 0, 100) / 100 * W).toFixed(0)}-text_w/2`, y: y.toFixed(0) }));
    }
  }
  if (st.freeText && st.freeText.text && !st.hidden?.teks) {
    const ft = st.freeText;
    textFilters.push(drawText({ text: ft.text, size: clamp(num(ft.size, 36), 10, 120),
      color: ft.color || 'white', opacity: clamp(num(ft.opacity, 100), 0, 100) / 100,
      x: `${(clamp(num(ft.x, 50), 0, 100) / 100 * W).toFixed(0)}-text_w/2`,
      y: (clamp(num(ft.y, 50), 0, 100) / 100 * H - clamp(num(ft.size, 36), 10, 120) * 0.8).toFixed(0) }));
  }
  const STICKER_LABEL = { subscribe: 'SUBSCRIBE', like: 'LIKE', lonceng: 'Notifikasi', komentar: 'Komentar',
    bagikan: 'Bagikan', play: 'Play', vinyl: 'Vinyl', equalizer: 'Equalizer', speaker: 'Speaker',
    mikrofon: 'Mikrofon', headphone: 'Headphone', notmusik: 'Musik' };
  if (st.sticker && st.sticker !== 'none' && !st.hidden?.sticker) {
    const size = clamp(num(st.stickerSize, 90), 24, 260);
    const op = clamp(num(st.stickerOpacity, 100), 0, 100) / 100;
    const cx = clamp(num(st.stickerX, 82), 0, 100) / 100 * W;
    const cy = clamp(num(st.stickerY, 16), 0, 100) / 100 * H;
    const bw = Math.round(size * 2.3), bh = Math.round(size * 0.72);
    textFilters.push(`drawbox=x=${Math.round(cx - bw / 2)}:y=${Math.round(cy - bh / 2)}:w=${bw}:h=${bh}:color=0x0f766e@${(0.88 * op).toFixed(2)}:t=fill`);
    textFilters.push(drawText({ text: STICKER_LABEL[st.sticker] || st.sticker, size: Math.max(13, size * 0.34),
      color: 'white', opacity: op, x: `${Math.round(cx)}-text_w/2`, y: Math.round(cy - size * 0.2).toFixed(0), border: 0 }));
  }
  const lyrics = safe ? [] : (Array.isArray(st.lyrics) ? st.lyrics : []);
  if (lyrics.length && !st.hidden?.lirik) {
    const ls = st.lyricStyle || {};
    const size = clamp(num(ls.size, 34), 12, 96);
    const op = clamp(num(ls.opacity, 100), 0, 100) / 100;
    const cx = clamp(num(ls.x, 50), 0, 100) / 100 * W;
    const yBase = clamp(num(ls.y, 86), 0, 100) / 100 * H - size * 0.8;
    let wordBudget = 500;
    for (const line of lyrics) {
      if (!line.text || line.end <= line.start) continue;
      const y = ls.mode === 'rolling' ? `${yBase.toFixed(0)}-(t-${line.start.toFixed(2)})*22` : yBase.toFixed(0);
      if (ls.mode === 'karaoke' && Array.isArray(line.words) && line.words.length && wordBudget > 0) {
        // Per kata: kata aktif warna highlight, lainnya warna dasar.
        const approxChar = size * 0.56;
        const totalW = line.text.length * approxChar;
        let offset = -totalW / 2;
        for (const w of line.words) {
          if (wordBudget-- <= 0) break;
          const x = `${Math.round(cx + offset)}`;
          textFilters.push(drawText({ text: w.word, size, color: ls.color || 'white', opacity: op, x, y,
            enable: `between(t,${line.start.toFixed(2)},${line.end.toFixed(2)})*not(between(t,${num(w.start).toFixed(2)},${num(w.end).toFixed(2)}))` }));
          textFilters.push(drawText({ text: w.word, size, color: ls.highlight || '0x14c8b8', opacity: op, x, y,
            enable: `between(t,${num(w.start).toFixed(2)},${num(w.end).toFixed(2)})` }));
          offset += (w.word.length + 1) * approxChar;
        }
      } else {
        textFilters.push(drawText({ text: line.text, size, color: ls.color || 'white', opacity: op,
          x: `${Math.round(cx)}-text_w/2`, y,
          enable: `between(t,${line.start.toFixed(2)},${line.end.toFixed(2)})` }));
      }
    }
  }

  /* --- lapisan tambahan pengguna (berlapis, tidak hanya satu) --- */
  {
    let specLayerIdx = 0;
    for (const l of layers) {
      const op = clamp(num(l.opacity, 100), 0, 100) / 100;
      const lx = clamp(num(l.x, 50), 0, 100) / 100 * W, ly = clamp(num(l.y, 50), 0, 100) / 100 * H;
      const lsize = clamp(num(l.size, 100), 10, 300) / 100;
      if (l.kind === 'effect') {
        if (l.type === 'colorful') applyChain([`hue=h='mod(${tExpr}*40,360)':s=${(1+0.5*op).toFixed(2)}`]);
        else if (l.type === 'flash') applyChain([`drawbox=x=0:y=0:w=${W}:h=${H}:color=white@${(0.4*op).toFixed(3)}:t=fill:enable='${beatEnable}'`]);
        else if (l.type === 'glitch') applyChain([`rgbashift=rh=${Math.round(6*op)}:bh=${Math.round(-6*op)}:enable='${beatEnable}'`]);
        else if (l.type === 'jedug') applyChain([`eq=contrast=${(1+0.16*op).toFixed(3)}:saturation=${(1+0.35*op).toFixed(3)}:enable='${beatEnable}'`]);
        else if (l.type === 'spotlight') applyChain([`vignette=angle=${(Math.PI/4*op).toFixed(3)}:dither=0:x0=${Math.round(lx)}:y0=${Math.round(ly)}`]);
      } else if (l.kind === 'overlay') {
        if (l.type === 'vignette') applyChain([`vignette=angle=${(Math.PI/5*(0.4+op)).toFixed(3)}:dither=0:x0=${Math.round(lx)}:y0=${Math.round(ly)}`]);
        else if (l.type === 'grain') applyChain([`noise=alls=${Math.round(4+26*op)}:allf=t+u`]);
        else if (l.type === 'letterbox') { const bh=Math.round(H*0.09*lsize); applyChain([`drawbox=x=0:y=0:w=${W}:h=${bh}:color=black@${(0.9*op).toFixed(2)}:t=fill`,`drawbox=x=0:y=${H-bh}:w=${W}:h=${bh}:color=black@${(0.9*op).toFixed(2)}:t=fill`]); }
        else if (l.type === 'warna') applyChain([`drawbox=x=0:y=0:w=${W}:h=${H}:color=0x1478c8@${(0.22*op).toFixed(3)}:t=fill`]);
        else if (l.type === 'lightleak') applyChain([`drawbox=x=0:y=0:w=${W}:h=${H}:color=0xffb45a@${(0.18*op).toFixed(3)}:t=fill`]);
        else applyChain([`noise=alls=${Math.round(8+24*op)}:allf=t+u`]);
      } else if (l.kind === 'filter') {
        applyChain(gradeFilters({ filter: l.type, filterStrength: Math.round(op*100), adjust: {} }));
      } else if (l.kind === 'sticker') {
        const size = clamp(num(l.size, 90), 24, 260);
        const bw = Math.round(size*2.3), bh = Math.round(size*0.72);
        textFilters.push(`drawbox=x=${Math.round(lx-bw/2)}:y=${Math.round(ly-bh/2)}:w=${bw}:h=${bh}:color=0x0f766e@${(0.88*op).toFixed(2)}:t=fill`);
        textFilters.push(drawText({ text: STICKER_LABEL[l.type] || l.type || 'Stiker', size: Math.max(13, size*0.34), color: 'white', opacity: op, x: `${Math.round(lx)}-text_w/2`, y: Math.round(ly-size*0.2).toFixed(0), border: 0 }));
      } else if (l.kind === 'teks') {
        if (l.text) textFilters.push(drawText({ text: l.text, size: clamp(num(l.size,36),10,120), color: l.color||'white', opacity: op, x: `${Math.round(lx)}-text_w/2`, y: Math.round(ly-clamp(num(l.size,36),10,120)*0.8).toFixed(0) }));
      } else if (l.kind === 'partikel') {
        applyChain([`noise=alls=${Math.round(10+30*op)}:allf=t+u`]);
      } else if (l.kind === 'spectrum') {
        const sw2 = Math.max(60, Math.round(W*0.43*lsize/2)*2), sh2 = Math.max(24, Math.round(H*0.16*lsize/2)*2);
        const bars2 = clamp(Math.round(num(l.bars, 32)), 8, 96);
        graph.push(`[aspecL${specLayerIdx++}]showfreqs=s=${bars2}x${Math.max(24,Math.round(sh2/2/2)*2)}:mode=bar:ascale=sqrt:fscale=log:win_size=512:r=${FPS}:colors=0x14c8b8|0x0ea5e9|0xf5b83d,scale=${sw2}:${sh2}:flags=neighbor,format=yuv420p[specLayer${specLayerIdx}]`);
        blendLayer(`specLayer${specLayerIdx}`, lx-sw2/2, ly-sh2, op);
      }
    }
  }
  if (safe < 2) applyChain(textFilters);
  applyChain(['format=yuv420p']);
  graph.push(`[${cur}]null[vout]`);

  const scriptPath = path.join(tmpDir, 'filtergraph.txt');
  fs.writeFileSync(scriptPath, graph.join(';\n'), 'utf8');

  const bitrateK = clamp(num(plan.output.bitrateK, 5000), 400, 50000);
  const cbr = plan.output.mode === 'CBR';
  // -/filter_complex membaca graph dari file (pengganti
  // -filter_complex_script yang dihapus di FFmpeg baru, jalan juga di lama).
  const threads = clamp(Math.round(num(opts.threads, Math.max(1, os.cpus().length - 1))), 1, 16);
  const encThreads = clamp(Math.round(num(opts.encodeThreads, 2)), 1, 16);
  args.push('-filter_complex_threads', String(threads), '-/filter_complex', scriptPath,
    '-map', '[vout]', '-map', '[aout]',
    '-t', D.toFixed(3),
    '-r', String(FPS),
    ...encoderArgs(encoder, plan.output), '-threads', String(encThreads));
  if (opts.pcmAudio) {
    // Potongan antara: audio PCM agar gabung akhir tidak menumpuk
    // priming AAC tiap potongan; AAC 192k di-encode sekali saat gabung
    // (audio saja, video stream copy).
    args.push('-c:a', 'pcm_s16le', '-ar', '44100', '-ac', '2');
  } else {
    args.push('-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
      '-movflags', '+faststart', ...metadataArgs(plan));
  }
  args.push('-stats_period', '0.5', '-progress', 'pipe:1', '-nostats', outputPath);
  return { args, scriptPath, textFiles };
}

/* ---------- jalankan render: progress, watchdog, jeda/batal ---------- */
const activeJobs = new Map();
function suspendProcess(pid, resume) {
  if (process.platform === 'win32') {
    // Windows tidak punya SIGSTOP: pakai NtSuspendProcess/NtResumeProcess
    // lewat PowerShell bawaan Windows.
    const fn = resume ? 'NtResumeProcess' : 'NtSuspendProcess';
    const ps = `Add-Type -Namespace SJ -Name Proc -MemberDefinition '[DllImport("ntdll.dll")] public static extern int ${fn}(IntPtr h); [DllImport("kernel32.dll")] public static extern IntPtr OpenProcess(int a,bool b,int p);'; ` +
      `$h=[SJ.Proc]::OpenProcess(0x0800,$false,${pid}); [void][SJ.Proc]::${fn}($h)`;
    return runCapture('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], 15000);
  }
  try { process.kill(pid, resume ? 'SIGCONT' : 'SIGSTOP'); } catch { /* sudah selesai */ }
  return Promise.resolve({ ok: true });
}
function killTree(pid) {
  if (process.platform === 'win32') {
    return runCapture('taskkill.exe', ['/PID', String(pid), '/T', '/F'], 15000);
  }
  try { process.kill(pid, 'SIGTERM'); } catch { /* abaikan */ }
  setTimeout(() => { try { process.kill(pid, 'SIGKILL'); } catch { /* abaikan */ } }, 2500);
  return Promise.resolve({ ok: true });
}

/* Pesan gagal bahasa sederhana: sebab + solusi. Detail teknis hanya
   masuk log dan tombol Salin Detail Error, bukan pop-up utama. */
function classifyError(tail, code) {
  const t = String(tail || '');
  if (/No space left|disk full/i.test(t)) return 'Ruang disk folder hasil penuh. Kosongkan ruang atau pilih folder hasil lain, lalu ulangi job ini.';
  if (/Permission denied|Access is denied|being used by another process|Device or resource busy/i.test(t)) return 'File hasil terkunci atau folder hasil tidak bisa ditulis. Tutup pemutar/file hasil yang terbuka, pilih folder hasil lain bila perlu, lalu ulangi.';
  if (/No such file|does not exist|Invalid data found when processing input/i.test(t)) return 'Ada file bahan yang hilang atau rusak/tidak terbaca. Periksa folder Visual/Audio masih ada dan file-nya bisa diputar, lalu ulangi.';
  if (/nvenc|CUDA|cuInit|OpenEncodeSession|Driver does not support/i.test(t)) return 'Encoder GPU menolak render ini (GPU/driver lama). Render otomatis dicoba ulang dengan CPU; bila tetap gagal, turunkan resolusi ke 720p lalu ulangi.';
  if (/out of memory|Cannot allocate|Memory allocation/i.test(t)) return 'Memori komputer penuh saat render. Tutup aplikasi lain, turunkan resolusi, lalu ulangi job ini.';
  if (/Invalid argument|Error initializing|Unable to find a suitable output|Function not implemented|not supported/i.test(t)) return 'Pengaturan render tidak cocok dengan bahan/perangkat ini. Coba resolusi 720p, bitrate default, lalu ulangi job ini.';
  if (/Error while decoding|corrupt|invalid nal|concealing errors/i.test(t)) return 'Ada footage yang codec-nya rusak/tidak terbaca FFmpeg. Ganti footage itu, lalu ulangi job ini.';
  return 'Mesin render berhenti di tengah jalan. Job sudah dicoba otomatis sampai encoder CPU; tekan Salin Detail Error dan kirim ke admin bila tetap gagal, atau kurangi efek/transisi dan render batch lebih pendek.';
}
function logLine(ctx, msg) {
  if (!ctx) return;
  const line = `[${new Date().toISOString()}] ${msg}`;
  ctx.entries.push(line);
  if (ctx.logPath) {
    try { fs.mkdirSync(path.dirname(ctx.logPath), { recursive: true }); fs.appendFileSync(ctx.logPath, line + '\n', 'utf8'); } catch { /* log gagal tidak menggagalkan render */ }
  }
}
function preflightPlan(plan, outputPath) {
  const missing = [];
  for (const sg of plan.segments || []) if (sg.path && !fs.existsSync(sg.path)) missing.push(sg.path);
  for (const s of plan.songs || []) if (s.path && !fs.existsSync(s.path)) missing.push(s.path);
  const logo = plan.settings && plan.settings.logo;
  if (logo && logo.path && !fs.existsSync(logo.path)) missing.push(logo.path);
  if (missing.length) return `File bahan tidak ditemukan: ${path.basename(missing[0])}${missing.length > 1 ? ` (dan ${missing.length - 1} file lain)` : ''}. Periksa folder Visual/Audio masih ada, lalu ulangi job ini.`;
  try { fs.mkdirSync(path.dirname(outputPath), { recursive: true }); }
  catch { return 'Folder hasil tidak bisa dibuat/ditulis. Pilih folder hasil lain, lalu ulangi job ini.'; }
  return '';
}

async function startRenderOnce({ jobId, plan, outputPath, onProgress, _ctx }) {
  const ctx = _ctx || { entries: [], logPath: '' };
  const ffmpeg = findFfmpeg();
  const preflightError = preflightPlan(plan, outputPath);
  if (preflightError) {
    logLine(ctx, `PREFLIGHT GAGAL job=${jobId} sebab=${preflightError}`);
    return { ok: false, error: preflightError, detail: ctx.entries.join('\n'), logPath: ctx.logPath || '' };
  }
  if (onProgress) onProgress({ jobId, progress: 0, eta: 0, stage: 'Memeriksa encoder pada ukuran output…' });
  const probe = await probeEncoders(ffmpeg, plan.output,
    onProgress ? (stage) => onProgress({ jobId, progress: 0, eta: 0, stage }) : null);
  logLine(ctx, `PREFLIGHT job=${jobId} output=${plan.output.w}x${plan.output.h}@${plan.output.fps} ${plan.output.bitrateK}k ${plan.output.mode} encoder tercepat lolos=${probe.available.map(e => `${e.id}(${e.speedFps || 0}fps)`).join(',')}`);
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sjrender-'));
  const fdir = fontDir();
  if (fdir) {
    try { fs.copyFileSync(path.join(fdir, 'DejaVuSans-Bold.ttf'), path.join(tmpDir, 'DejaVuSans-Bold.ttf')); } catch { /* abaikan */ }
  }
  // Encoder GPU dicoba dulu; bila gagal di tengah jalan karena GPU,
  // ulangi sekali dengan CPU x264 agar job tidak hilang.
  // Hanya encoder tercepat, lalu CPU. Mencoba GPU yang jauh lebih
  // lambat sesudah CPU macet hanya membuang waktu watchdog lagi
  // (bukti pengguna: x264 139fps macet, AMF 37fps ikut macet).
  const avail = probe.available.length ? probe.available : [probe.chosen];
  const cpuEnc = avail.find(e => e.id === 'libx264') || { id: 'libx264', label: 'CPU x264', gpu: false };
  const candidates = [avail[0]];
  if (avail[0].id !== 'libx264') candidates.push(cpuEnc);
  // Sesudah semua encoder gagal: graph aman ringan, lalu ultra aman,
  // selalu CPU. Satu potongan macet tidak pernah menggagalkan job.
  const attemptSpecs = candidates.map(encoder => ({ encoder, safe: 0 }));
  if (!plan.settings || !plan.settings._safeMode) {
    attemptSpecs.push({ encoder: cpuEnc, safe: 1 }, { encoder: cpuEnc, safe: 2 });
  }
  let lastError = '';
  // Render ke file sebagian dulu, baru pindah ke nama hasil sesudah
  // terbukti utuh: file hasil lama/terkunci tidak menimpa, dan job
  // tidak pernah ditandai selesai tanpa file nyata.
  const partialPath = outputPath + '.partial' + (path.extname(outputPath) || '.mp4');
  for (let attempt = 0; attempt < attemptSpecs.length; attempt++) {
    const encoder = attemptSpecs[attempt].encoder;
    const safeMode = attemptSpecs[attempt].safe;
    const attemptPlan = safeMode ? { ...plan, settings: { ...(plan.settings || {}), _safeMode: safeMode } } : plan;
    try { fs.unlinkSync(partialPath); } catch { /* belum ada */ }
    let args;
    try { ({ args } = buildRenderArgs(attemptPlan, { outputPath: partialPath, encoder, tmpDir, threads: _ctx && _ctx.threads, encodeThreads: _ctx && _ctx.encodeThreads, pcmAudio: !!(_ctx && _ctx.pcmAudio) })); }
    catch (e) {
      lastError = 'Rencana render tidak bisa disiapkan. Kurangi efek/transisi atau susun ulang batch, lalu ulangi job ini.';
      logLine(ctx, `BUILD GAGAL job=${jobId} encoder=${encoder.id} detail=${e.message}`);
      break;
    }
    const started = Date.now();
    if (onProgress) onProgress({ jobId, progress: 0, eta: 0, encoder, stage: `Merender dengan ${encoder.label}…` });
    logLine(ctx, `MULAI job=${jobId} percobaan=${attempt + 1}/${attemptSpecs.length} encoder=${encoder.id} modeAman=${safeMode} durasi=${plan.duration}s segmen=${(plan.segments || []).length}`);
    const result = await runFfmpeg({ jobId, ffmpeg, args, tmpDir, duration: plan.duration, onProgress, encoder, outputPath: partialPath });
    if (result.ok) {
      let size = 0; try { size = fs.statSync(partialPath).size; } catch { size = 0; }
      if (size > 1024) {
        try { try { fs.unlinkSync(outputPath); } catch { /* belum ada */ } fs.renameSync(partialPath, outputPath); }
        catch { fs.copyFileSync(partialPath, outputPath); try { fs.unlinkSync(partialPath); } catch { /* abaikan */ } }
        let finalSize = 0; try { finalSize = fs.statSync(outputPath).size; } catch { finalSize = 0; }
        if (finalSize > 1024) {
          logLine(ctx, `SELESAI job=${jobId} encoder=${encoder.id} ukuran=${finalSize} detik=${((Date.now() - started) / 1000).toFixed(1)} hasil=${outputPath}`);
          cleanupTmp(tmpDir);
          return { ok: true, encoder, seconds: (Date.now() - started) / 1000, outputPath, outputSize: finalSize, logPath: ctx.logPath || '', detail: ctx.entries.join('\n') };
        }
      }
      result.ok = false;
      result.error = 'File hasil render kosong/tidak terbentuk. Periksa ruang disk folder hasil, lalu ulangi job ini.';
      result.stderrTail = result.stderrTail || 'output kosong';
    }
    lastError = result.error;
    logLine(ctx, `GAGAL job=${jobId} encoder=${encoder.id} watchdog=${!!result.watchdog} sebab=${result.error} detail=${String(result.stderrTail || '').slice(-1500).replace(/\s+/g, ' ')}`);
    try { fs.unlinkSync(partialPath); } catch { /* tidak ada */ }
    if (result.cancelled) { cleanupTmp(tmpDir);
      return { ok: false, cancelled: true, error: 'Dibatalkan pengguna', encoder, logPath: ctx.logPath || '', detail: ctx.entries.join('\n') }; }
    // Gagal/macet bukan karena batal: JANGAN gagal total. Ulangi job
    // yang sama otomatis dengan encoder berikutnya sampai CPU x264,
    // tanpa pengguna menekan apa pun.
    const nextSpec = attemptSpecs[attempt + 1];
    if (nextSpec) {
      const next = nextSpec.encoder;
      logLine(ctx, `ULANGI OTOMATIS job=${jobId} ${encoder.id} modeAman=${safeMode} -> ${next.id} modeAman=${nextSpec.safe}`);
      if (onProgress) onProgress({ jobId, progress: 0, eta: 0, encoder: next,
        stage: nextSpec.safe ? `Potongan macet, mengulangi otomatis mode aman ${nextSpec.safe} (graph ringan) dengan CPU` : `Encoder ${encoder.label} gagal, mengulangi otomatis dengan ${next.label}`,
        note: nextSpec.safe ? 'Potongan diulangi otomatis dengan graph aman ringan.' : `Encoder ${encoder.label} gagal, render diulangi otomatis dengan ${next.label}.` });
    }
  }
  cleanupTmp(tmpDir);
  return { ok: false, error: lastError || 'Render gagal', encoder: cpuEnc, logPath: ctx.logPath || '', detail: ctx.entries.join('\n') };
}

/* Irisan lagu untuk satu potongan waktu [start, start+dur): lagu yang
   tumpang tindih dipotong tepat di batas potongan, spectrum potongan
   mendengar audio yang sama dengan hasil akhir. */
function songSlices(songs, start, dur) {
  const end = start + dur, out = [];
  let acc = 0;
  for (const s of songs || []) {
    const s0 = acc, s1 = acc + Math.max(0, num(s.duration));
    acc = s1;
    const o0 = Math.max(start, s0), o1 = Math.min(end, s1);
    if (o1 - o0 > 0.01) out.push({ path: s.path || '', duration: o1 - o0,
      startOffset: o0 - s0, title: s.title || '', globalStart: s0, globalEnd: s1 });
  }
  if (!out.length) out.push({ path: '', duration: dur, startOffset: 0, title: '' });
  return out;
}
function titleSongsOf(songs) {
  let acc = 0;
  return (songs || []).map(s => {
    const start = acc; acc += Math.max(0, num(s.duration));
    return { path: s.path || '', title: s.title || '', duration: num(s.duration),
      globalStart: start, globalEnd: acc };
  });
}
function shiftLyrics(lyrics, start, dur) {
  const end = start + dur;
  return (lyrics || []).filter(l => l && num(l.end) > start && num(l.start) < end).map(l => ({
    ...l, start: Math.max(0, num(l.start) - start), end: Math.min(dur, num(l.end) - start),
    words: Array.isArray(l.words) ? l.words.map(w => ({ ...w,
      start: Math.max(0, num(w.start) - start), end: Math.min(dur, num(w.end) - start) })) : l.words,
  }));
}

/* Render batch panjang dipecah maks 12 segmen/30 detik, TETAPI tiap
   potongan di-encode SEKALI SAJA lengkap dengan spectrum/judul/
   branding/overlay/efek/lirik irisan audionya. Gabung akhir stream
   copy video (tanpa encode ulang seluruh video — tahap akhir encode
   ulang itulah biang render lama), audio PCM potongan di-encode AAC
   sekali saat gabung. */


async function startRender({ jobId, plan, outputPath, onProgress, logPath }) {
  const ctx = { entries: [], logPath: logPath || '' };
  const ai = plan.audioInfo || {};
  logLine(ctx, `JOB job=${jobId} hasil=${outputPath} durasi=${plan.duration}s segmen=${(plan.segments || []).length} lagu=${(plan.songs || []).length}` +
    (ai.filler ? ` audioSegar=${ai.fresh || 0} audioPengisiAcak=${ai.filler} pengisi=${(ai.fillerNames || []).join('|')}` : ''));
  const segs = plan.segments || [];
  if (segs.length <= 24 && plan.duration <= 75) return await startRenderOnce({ jobId, plan, outputPath, onProgress, _ctx: ctx });
  // Potongan di disk folder hasil, bukan tmp sistem yang bisa kecil/
  // penuh di tengah render panjang.
  const tmpBase = path.join(path.dirname(outputPath), '.sjrender-tmp');
  try { fs.mkdirSync(tmpBase, { recursive: true }); } catch { /* pakai tmp sistem */ }
  const tmpDir = fs.mkdtempSync(path.join(fs.existsSync(tmpBase) ? tmpBase : os.tmpdir(), 'sjchunk-'));
  try {
    const chunks = []; let curSegs = [], chunkStart = segs[0].start;
    for (const sg of segs) {
      if (curSegs.length && (curSegs.length >= 8 || sg.end - chunkStart > 20)) { chunks.push({ start: chunkStart, segs: curSegs }); curSegs = []; chunkStart = sg.start; }
      curSegs.push(sg);
    }
    if (curSegs.length) chunks.push({ start: chunkStart, segs: curSegs });
    const chunkFiles = new Array(chunks.length);
    const chunkProgress = new Array(chunks.length).fill(0);
    // Paralel aman: 2 potongan sekaligus hanya bila CPU >= 4 thread
    // dan RAM >= 6 GB (laptop standar/VGA bawaan tetap jalan, thread
    // filter dibagi rata). SJ_RENDER_PARALLEL menimpa untuk uji.
    // CPU 4 / RAM 7GB (perangkat pengguna) = 1 jalur: 2 jalur berebut
    // thread dan memori, potongan merangkak sampai watchdog.
    const parallel = clamp(parseInt(process.env.SJ_RENDER_PARALLEL || '', 10) ||
      ((os.cpus().length >= 12 && os.totalmem() >= 16 * 1024 ** 3) ? 3 :
       (os.cpus().length >= 8 && os.totalmem() >= 12 * 1024 ** 3) ? 2 : 1), 1, 3);
    logLine(ctx, `POTONGAN job=${jobId} jumlah=${chunks.length} paralel=${parallel} cpu=${os.cpus().length} ramGB=${Math.round(os.totalmem() / 1024 ** 3)} satuEncodePerPotongan=ya gabung=stream-copy`);
    const titleSongs = titleSongsOf(plan.songs);
    let nextChunk = 0, chunkError = null, chunkEncoder = null;
    // Satu potongan gagal/macet sesudah mode aman: pecah dua, render
    // separuh-separuh, gabung tetap urut. Job tidak gagal total.
    const renderPiece = async (ci, pieceSegs, pieceStart, depth, suffix) => {
      const chunkDur = pieceSegs[pieceSegs.length - 1].end - pieceStart;
      const st = JSON.parse(JSON.stringify(plan.settings || {}));
      st.lyrics = shiftLyrics(st.lyrics, pieceStart, chunkDur);
      const sub = { duration: chunkDur, title: plan.title, output: { ...plan.output },
        timeOffset: pieceStart, titleSongs,
        segments: pieceSegs.map(sg => ({ ...sg, start: sg.start - pieceStart, end: sg.end - pieceStart })),
        songs: songSlices(plan.songs, pieceStart, chunkDur),
        beats: (plan.beats || []).filter(t => t >= pieceStart && t < pieceStart + chunkDur).map(t => t - pieceStart),
        jedugBeats: (plan.jedugBeats || []).filter(jb => jb.t >= pieceStart && jb.t < pieceStart + chunkDur).map(jb => ({ t: jb.t - pieceStart, s: jb.s })),
        settings: st };
      const chunkPath = path.join(tmpDir, `chunk${ci}${suffix}.mkv`);
      const r = await startRenderOnce({ jobId: `${jobId}-c${ci}${suffix}`, plan: sub, outputPath: chunkPath,
        _ctx: { ...ctx, pcmAudio: true, threads: Math.max(1, Math.floor(os.cpus().length / parallel) - 1), encodeThreads: Math.max(1, Math.min(2, Math.floor(os.cpus().length / parallel / 2))) },
        onProgress: onProgress ? (p) => {
          chunkProgress[ci] = Math.max(chunkProgress[ci], Math.min(0.99, p.progress || 0));
          const done = chunkProgress.reduce((a, b) => a + b, 0) / chunks.length;
          onProgress({ ...p, jobId, stage: p.note ? p.stage : `Merender potongan ${ci + 1}/${chunks.length}${depth ? ' (dipecah lebih kecil)' : ''} — spectrum/teks langsung di potongan`,
            progress: done * 0.97 });
        } : null });
      if (r.ok) { chunkEncoder = r.encoder || chunkEncoder; return [chunkPath]; }
      if (r.cancelled) { chunkError = r; return null; }
      if (pieceSegs.length > 1 && depth < 4) {
        const half = Math.ceil(pieceSegs.length / 2);
        logLine(ctx, `POTONGAN DIPECAH job=${jobId}-c${ci}${suffix} segmen=${pieceSegs.length} -> ${half}+${pieceSegs.length - half} sebab=${r.error}`);
        const a = await renderPiece(ci, pieceSegs.slice(0, half), pieceStart, depth + 1, suffix + 'a');
        if (!a) return null;
        const b = await renderPiece(ci, pieceSegs.slice(half), pieceSegs[half].start, depth + 1, suffix + 'b');
        if (!b) return null;
        return [...a, ...b];
      }
      chunkError = r; return null;
    };
    const runChunk = async () => {
      while (nextChunk < chunks.length && !chunkError) {
        const ci = nextChunk++;
        const files = await renderPiece(ci, chunks[ci].segs, chunks[ci].start, 0, '');
        if (!files) return;
        chunkProgress[ci] = 1;
        chunkFiles[ci] = files;
      }
    };
    const chunkT0 = Date.now();
    await Promise.all(Array.from({ length: Math.min(parallel, chunks.length) }, runChunk));
    if (chunkError) return chunkError;
    logLine(ctx, `POTONGAN SELESAI job=${jobId} detik=${((Date.now() - chunkT0) / 1000).toFixed(1)}`);
    if (onProgress) onProgress({ jobId, progress: 0.97, eta: 0, encoder: chunkEncoder,
      stage: 'Menggabung potongan tanpa encode ulang video…' });
    const listPath = path.join(tmpDir, 'list.txt');
    fs.writeFileSync(listPath, chunkFiles.flat().map(f => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
    const partialPath = outputPath + '.partial.mp4';
    try { fs.unlinkSync(partialPath); } catch { /* belum ada */ }
    const joinT0 = Date.now();
    const cc = await runCapture(findFfmpeg(), ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y',
      '-f', 'concat', '-safe', '0', '-i', listPath,
      '-map', '0:v:0', '-map', '0:a:0', '-c:v', 'copy',
      '-c:a', 'aac', '-b:a', '192k', '-ar', '44100', '-ac', '2',
      '-movflags', '+faststart', ...metadataArgs(plan), partialPath], 300000);
    let size = 0; try { size = fs.statSync(partialPath).size; } catch { size = 0; }
    if (cc.ok && size > 1024) {
      try { try { fs.unlinkSync(outputPath); } catch { /* belum ada */ } fs.renameSync(partialPath, outputPath); }
      catch { fs.copyFileSync(partialPath, outputPath); try { fs.unlinkSync(partialPath); } catch { /* abaikan */ } }
      let finalSize = 0; try { finalSize = fs.statSync(outputPath).size; } catch { finalSize = 0; }
      if (finalSize > 1024) {
        logLine(ctx, `SELESAI job=${jobId} gabungStreamCopy=ya detikGabung=${((Date.now() - joinT0) / 1000).toFixed(1)} ukuran=${finalSize} hasil=${outputPath}`);
        if (onProgress) onProgress({ jobId, progress: 1, eta: 0, encoder: chunkEncoder, stage: 'Selesai' });
        return { ok: true, encoder: chunkEncoder, seconds: (Date.now() - chunkT0) / 1000,
          outputPath, outputSize: finalSize, logPath: ctx.logPath || '', detail: ctx.entries.join('\n') };
      }
    }
    // Gabung stream copy gagal (jarang): jangan gagal total — encode
    // ulang sekali dari gabungan potongan sebagai jalan terakhir.
    logLine(ctx, `GABUNG STREAM COPY GAGAL job=${jobId} detail=${String(cc.stderr || '').slice(-1500).replace(/\s+/g, ' ')} — jalan terakhir encode ulang`);
    const concatPath = path.join(tmpDir, 'gabung.mkv');
    const cc2 = await runCapture(findFfmpeg(), ['-hide_banner', '-loglevel', 'error', '-y',
      '-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', concatPath], 300000);
    if (!cc2.ok) return { ok: false, error: 'Penggabungan potongan render gagal. Periksa ruang disk folder hasil, lalu ulangi job ini.', logPath: ctx.logPath || '', detail: ctx.entries.join('\n') };
    const st2 = JSON.parse(JSON.stringify(plan.settings || {}));
    st2.filter = 'none'; st2.adjust = { cerah: 0, kontras: 0, saturasi: 0, suhu: 0 };
    st2.spectrum = 'none'; st2.sticker = 'none'; st2.particles = 'none';
    st2.overlay = 'none'; st2.effect = 'none'; st2.logo = { path: '' };
    st2.branding = ''; st2.freeText = { text: '' }; st2.lyrics = [];
    st2.title = { enabled: false }; st2.layers = []; st2.transition = 'none'; st2.beatFlash = false;
    const finalPlan = { duration: plan.duration, title: plan.title, output: plan.output, metadata: plan.metadata,
      segments: [{ path: concatPath, kind: 'video', passthrough: true, start: 0, end: plan.duration, srcStart: 0, rate: 1 }],
      songs: plan.songs, beats: [], settings: st2 };
    return startRenderOnce({ jobId, plan: finalPlan, outputPath, _ctx: ctx,
      onProgress: onProgress ? (p) => onProgress({ ...p, stage: p.note ? p.stage : 'Menggabung potongan (jalan terakhir)', progress: 0.97 + (p.progress || 0) * 0.03 }) : null });
  } finally { cleanupTmp(tmpDir); }
}

function cleanupTmp(dir) {
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* abaikan */ }
}
function runFfmpeg({ jobId, ffmpeg, args, tmpDir, duration, onProgress, encoder, outputPath }) {
  return new Promise((resolve) => {
    const child = spawn(ffmpeg, args, { cwd: tmpDir, windowsHide: true });
    const state = { child, cancelled: false, watchdog: false, paused: false, lastProgressAt: Date.now(), progress: 0, lastOutTime: -1, lastFrame: -1 };
    activeJobs.set(jobId, state);
    let stderrTail = '';
    let buf = '';
    const prog = {}; // blok -progress terakhir: frame/fps/bitrate/speed nyata
    const started = Date.now();
    let pausedTotal = 0, pauseStarted = 0;
    state.setPaused = async (pause) => {
      if (pause === state.paused) return;
      state.paused = pause;
      if (pause) pauseStarted = Date.now(); else pausedTotal += Date.now() - pauseStarted;
      state.lastProgressAt = Date.now();
      await suspendProcess(child.pid, !pause);
    };
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString();
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx).trim(); buf = buf.slice(idx + 1);
        const kv = /^([a-z_]+)=(.+)$/.exec(line);
        if (kv) prog[kv[1]] = kv[2];
        if (kv && kv[1] === 'frame') {
          const f = parseInt(kv[2], 10) || 0;
          if (f > state.lastFrame) { state.lastFrame = f; state.lastProgressAt = Date.now(); }
        }
        const m = /^out_time_ms=(\d+)/.exec(line);
        if (m) {
          const t = parseInt(m[1], 10) / 1e6;
          const p = clamp(t / Math.max(0.1, duration), 0, 1);
          const frameNow = parseInt(prog.frame || '0', 10) || 0;
          // Kemajuan sekecil apa pun (frame/waktu) berarti hidup:
          // perangkat lemah tidak dihukum watchdog karena lambat.
          if (t > state.lastOutTime + 0.01 || frameNow > state.lastFrame) {
            state.lastOutTime = t; state.lastFrame = frameNow; state.lastProgressAt = Date.now();
          }
          if (p > state.progress) state.progress = p;
          const elapsed = (Date.now() - started - pausedTotal) / 1000;
          const eta = p > 0.01 ? elapsed / p * (1 - p) : 0;
          // Speed nyata dari FFmpeg (speed=3.0x); cadangan hitungan sendiri.
          const ffSpeed = parseFloat(String(prog.speed || '').replace('x', ''));
          const ffBitrate = parseFloat(String(prog.bitrate || '').replace('kbits/s', ''));
          if (onProgress) onProgress({ jobId, progress: p, eta, encoder, elapsed, outTime: t,
            frame: parseInt(prog.frame || '0', 10) || 0,
            fps: parseFloat(prog.fps || '0') || 0,
            bitrateKbps: isFinite(ffBitrate) ? ffBitrate : 0,
            speed: isFinite(ffSpeed) && ffSpeed > 0 ? ffSpeed : (elapsed > 0 ? t / elapsed : 0) });
        }
      }
    });
    child.stderr.on('data', (chunk) => {
      stderrTail = (stderrTail + chunk.toString()).slice(-4000);
    });
    // Heartbeat keterangan: panel berubah berkala tiap 0,5 detik
    // (elapsed/sisa/speed) walau blok progress FFmpeg belum datang,
    // jadi pengguna tidak menunggu lama tanpa keterangan.
    const heartbeatTimer = setInterval(() => {
      if (!onProgress || state.cancelled) return;
      const elapsed = (Date.now() - started - pausedTotal) / 1000;
      const p = state.progress;
      const eta = p > 0.01 ? elapsed / p * (1 - p) : 0;
      const ffSpeed = parseFloat(String(prog.speed || '').replace('x', ''));
      onProgress({ jobId, progress: p, eta, encoder, elapsed, outTime: Math.max(0, state.lastOutTime),
        frame: state.lastFrame > 0 ? state.lastFrame : 0,
        fps: parseFloat(prog.fps || '0') || 0,
        bitrateKbps: parseFloat(String(prog.bitrate || '').replace('kbits/s', '')) || 0,
        speed: isFinite(ffSpeed) && ffSpeed > 0 ? ffSpeed : (elapsed > 0 ? Math.max(0, state.lastOutTime) / elapsed : 0) });
    }, 500);
    // Watchdog jujur: hidup bila progress frame maju ATAU file output
    // bertumbuh. Parser progress yang tidak membaca tidak boleh
    // membunuh render yang masih bekerja. Batas 150 detik tanpa
    // tanda hidup apa pun (SJ_WATCHDOG_MS untuk uji).
    const watchdogMs = clamp(parseInt(process.env.SJ_WATCHDOG_MS || '', 10) || 150000, 3000, 600000);
    let lastFileSize = -1;
    const watchdogTimer = setInterval(() => {
      if (state.paused || state.cancelled) return;
      if (outputPath) {
        try {
          const sz = fs.statSync(outputPath).size;
          if (sz > lastFileSize && lastFileSize >= 0) state.lastProgressAt = Date.now();
          if (sz !== lastFileSize) lastFileSize = sz;
        } catch { /* file belum terbentuk */ }
      }
      if (Date.now() - state.lastProgressAt > watchdogMs) {
        state.watchdog = true;
        killTree(child.pid);
      }
    }, 2000);
    child.on('error', (e) => {
      clearInterval(watchdogTimer); clearInterval(heartbeatTimer); activeJobs.delete(jobId);
      resolve({ ok: false, stderrTail: e.message,
        error: 'Mesin render FFmpeg tidak bisa dijalankan. Instal ulang Setup terbaru di atas versi lama, lalu ulangi job ini.' });
    });
    child.on('close', (code) => {
      clearInterval(watchdogTimer); clearInterval(heartbeatTimer); activeJobs.delete(jobId);
      if (state.cancelled) return resolve({ ok: false, cancelled: true, error: 'Dibatalkan pengguna' });
      if (state.watchdog) return resolve({ ok: false, watchdog: true, stderrTail,
        error: 'Render macet: tidak ada kemajuan frame dan file hasil tidak bertumbuh pada encoder ini, diulangi otomatis mode aman.' });
      if (code === 0) return resolve({ ok: true, stderrTail });
      resolve({ ok: false, error: classifyError(stderrTail, code), stderrTail, code });
    });
  });
}
function jobStates(jobId) {
  return [...activeJobs.entries()]
    .filter(([id]) => id === jobId || id.startsWith(jobId + '-c'))
    .map(([, st]) => st);
}
async function pauseRender(jobId, pause) {
  const states = jobStates(jobId);
  if (!states.length) return false;
  for (const st of states) await st.setPaused(pause);
  return true;
}
async function cancelRender(jobId) {
  const states = jobStates(jobId);
  if (!states.length) return false;
  for (const st of states) {
    st.cancelled = true;
    if (st.paused) await st.setPaused(false);
    await killTree(st.child.pid);
  }
  return true;
}

module.exports = { findFfmpeg, probeEncoders, probeGpu, buildRenderArgs, startRender, pauseRender, cancelRender, gradeFilters, encoderArgs, classifyError, songSlices, shiftLyrics, metadataArgs };
