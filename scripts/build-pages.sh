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
# Drippy Cloud (optional): the public Supabase URL and anon/publishable key, plus ICE servers, as runtime config.
# Without them the site runs in guest mode. Never put a service-role or secret key here.
if [ -n "${DRIPPY_SUPABASE_URL:-}" ] && [ -n "${DRIPPY_SUPABASE_ANON_KEY:-}" ]; then
    case "$DRIPPY_SUPABASE_ANON_KEY" in sb_secret_*) echo "Refusing to publish a Supabase secret key" >&2; exit 1;; esac
    node -e '
        const config = {supabaseUrl: process.env.DRIPPY_SUPABASE_URL, supabaseAnonKey: process.env.DRIPPY_SUPABASE_ANON_KEY}
        if (process.env.DRIPPY_ICE_SERVERS) config.iceServers = JSON.parse(process.env.DRIPPY_ICE_SERVERS)
        const payload = JSON.parse(Buffer.from(config.supabaseAnonKey.split(".")[1] ?? "", "base64url").toString() || "{}")
        if (payload.role === "service_role") {console.error("Refusing to publish a service_role key"); process.exit(1)}
        require("fs").writeFileSync(process.argv[1], JSON.stringify(config, null, 2))
    ' "$OUT/drippy-config.json"
    echo "Drippy Cloud config written ($DRIPPY_SUPABASE_URL)"
fi
echo "Pages site in $OUT ($(du -sh "$OUT" | cut -f1))"
