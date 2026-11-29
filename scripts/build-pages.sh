#!/usr/bin/env bash
# Builds the studio for GitHub Pages (https://mrmanifesting.github.io/drippy-beats/) into $1
# (default: ./pages-site). Run `npm run build` at the repo root once first (libraries + WASM engine).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT/pages-site}"
BASE="${DRIPPY_BASE:-/drippy-beats/}"
cd "$ROOT/packages/app/studio"
DRIPPY_BASE="$BASE" npm run build
rm -rf "$OUT" && mkdir -p "$OUT"
# Pages serves files as they are: leave out the brotli copies and source maps
cp -a dist/. "$OUT/" && find "$OUT" \( -name "*.br" -o -name "*.map" \) -delete
cp "$OUT/index.html" "$OUT/404.html"   # deep links (/join/<room>) fall back to the app
touch "$OUT/.nojekyll"
# MP3 export: package.opendaw.studio only serves openDAW's origins, so host the same FFmpeg core
# (@ffmpeg/core 0.12.6 ESM, GPL-2.0-or-later, https://github.com/ffmpegwasm/ffmpeg.wasm) next to the app
FFMPEG_CACHE="${FFMPEG_CACHE:-$ROOT/.ffmpeg-core-0.12.6}"
mkdir -p "$FFMPEG_CACHE" "$OUT/ffmpeg"
for f in ffmpeg-core.js ffmpeg-core.wasm; do
    [ -s "$FFMPEG_CACHE/$f" ] || curl -sSfL "https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm/$f" -o "$FFMPEG_CACHE/$f"
    cp "$FFMPEG_CACHE/$f" "$OUT/ffmpeg/$f"
done
printf 'ffmpeg-core.js / ffmpeg-core.wasm: @ffmpeg/core 0.12.6 (ESM build), GPL-2.0-or-later.\nSource: https://github.com/ffmpegwasm/ffmpeg.wasm and https://ffmpeg.org\n' > "$OUT/ffmpeg/NOTICE.txt"
echo "Pages site in $OUT ($(du -sh "$OUT" | cut -f1))"
