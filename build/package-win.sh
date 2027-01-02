#!/usr/bin/env bash
# Paket Windows v1.4.1: Electron + sumber bersih + FFmpeg terbundel.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DIST="$ROOT/dist/win-unpacked"
ELECTRON_ZIP="$HOME/.cache/electron/electron-v33.4.11-win32-x64.zip"
FFMPEG_EXE="$HOME/workspace/.tools/ffdl/ffmpeg.exe"
FFMPEG_LICENSE="$HOME/workspace/.tools/ffdl/LICENSE"

rm -rf "$DIST"
mkdir -p "$DIST"
unzip -qo "$ELECTRON_ZIP" -d "$DIST"
mv "$DIST/electron.exe" "$DIST/Tool Render Sekawan Jaya.exe"

mkdir -p "$DIST/resources/app"
cp "$ROOT/package.json" "$DIST/resources/app/package.json"
cp -r "$ROOT/src" "$DIST/resources/app/src"

mkdir -p "$DIST/resources/ffmpeg" "$DIST/resources/fonts"
cp "$FFMPEG_EXE" "$DIST/resources/ffmpeg/ffmpeg.exe"
cp "$FFMPEG_LICENSE" "$DIST/resources/ffmpeg/LICENSE-FFmpeg.txt"
cp "$ROOT/src/fonts/DejaVuSans-Bold.ttf" "$DIST/resources/fonts/"
cp "$ROOT/src/fonts/LICENSE-DejaVu.txt" "$DIST/resources/fonts/"

echo "Payload siap: $DIST"
du -sh "$DIST"
ls "$DIST/resources/ffmpeg"
