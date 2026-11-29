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

    // live.opendaw.studio (the room server) closes WebSockets from other origins in the same way
    export const roomsAvailable = (): boolean => typeof location === "undefined" || AllowedOrigin.test(location.origin)
    export const RoomsUnavailableMessage = "Live rooms run on openDAW's room server (live.opendaw.studio), which only accepts " +
        "connections from openDAW's own site and from Drippy Beats running locally (https://localhost:8080). " +
        "To record with a friend remotely, run Drippy Beats locally and use the room there, " +
        "or host your own room server (packages/server/yjs-server). Everything else, including recording here, works."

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
