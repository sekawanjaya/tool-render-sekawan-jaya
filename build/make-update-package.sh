#!/usr/bin/env bash
# Buat paket update kecil .csjupdate: hanya file yang berubah dari
# sumber versi lama ke sumber versi baru, di bawah resources/app.
# Pakai: make-update-package.sh <src-lama> <src-baru> <versi-baru> <keluar.csjupdate>
# Contoh: make-update-package.sh ~/workspace/tool-render-v138 ~/workspace/tool-render-v139 1.3.9 update-v1.3.9.csjupdate
# Unggah file .csjupdate ini sebagai asset release GitHub
# sekawanjaya/tool-render-sekawan-jaya dengan tag v<versi-baru>;
# aplikasi versi lama akan memunculkan pop-up Update Sekarang /
# Lanjut Versi Lama, mengunduh paket kecil ini, memasang, restart.
# Full installer tetap untuk pengguna baru / instal di atas versi lama.
set -euo pipefail
OLD="$1"; NEW="$2"; VERSION="$3"; OUT="$4"
python3 - "$OLD" "$NEW" "$VERSION" "$OUT" <<'PY'
import hashlib, json, pathlib, sys, zipfile
old, new, version, out = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3], pathlib.Path(sys.argv[4])
files = []
# package.json ikut agar versi naik jelas di aplikasi.
candidates = [("package.json", new / "package.json")]
for p in sorted((new / "src").rglob("*")):
    if p.is_file():
        candidates.append((str(p.relative_to(new)), p))
for rel, p in candidates:
    o = old / rel
    data = p.read_bytes()
    if o.exists() and o.read_bytes() == data:
        continue
    files.append((f"resources/app/{rel}", p, hashlib.sha256(data).hexdigest()))
if not files:
    raise SystemExit("Tidak ada file berubah, paket update tidak dibuat.")
manifest = {"app": "tool-render-sekawan-jaya", "version": version,
            "files": [{"path": rel, "sha256": h} for rel, _, h in files]}
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
    z.writestr("manifest.json", json.dumps(manifest, indent=2))
    for rel, p, _ in files:
        z.write(p, rel)
print(f"Paket update {out} versi {version}: {len(files)} file berubah, {out.stat().st_size} byte")
for rel, _, _ in files:
    print(" -", rel)
PY
