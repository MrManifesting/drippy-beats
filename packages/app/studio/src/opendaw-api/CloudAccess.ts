// openDAW's sample/preset/soundfont servers (assets.opendaw.studio, api.opendaw.studio) only answer CORS
// requests from openDAW's own origins and the local dev server. Elsewhere (e.g. the GitHub Pages build of
// Drippy Beats) every request fails, so the catalogues are skipped there instead of retried forever.
export namespace CloudAccess {
    const AllowedOrigin = /^https:\/\/((dev\.|www\.)?opendaw\.studio|localhost:8080)$/
    let reported = false

    export const available = (): boolean => {
        const allowed = typeof location === "undefined" || AllowedOrigin.test(location.origin)
        if (!allowed && !reported) {
            reported = true
            console.info(`openDAW cloud catalogues (samples, soundfonts, presets, demos) are not available on ${location.origin}. The bundled Drippy content works.`)
        }
        return allowed
    }

    export const EmptyIndex = {version: 1, folders: []} as const
}

export namespace CloudAccess {
    // package.opendaw.studio has the same CORS rule: elsewhere the FFmpeg core (@ffmpeg/core 0.12.6, ESM build,
    // GPL-2.0-or-later) is served next to the app, see scripts/build-pages.sh
    export const ffmpegURLs = (): { coreURL: string, wasmURL: string } | undefined => available() ? undefined : {
        coreURL: new URL(`${import.meta.env.BASE_URL}ffmpeg/ffmpeg-core.js`, location.href).href,
        wasmURL: new URL(`${import.meta.env.BASE_URL}ffmpeg/ffmpeg-core.wasm`, location.href).href
    }
}
