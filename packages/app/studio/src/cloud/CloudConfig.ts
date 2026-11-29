// Drippy Cloud settings. Without a Supabase URL and anon (publishable) key the app runs in guest mode:
// everything local works, accounts, cloud projects and Drippy rooms are hidden.
//
// Sources, later ones win:
//   1. build time: VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY, VITE_ICE_SERVERS (packages/app/studio/.env.local)
//   2. run time: <app>/drippy-config.json {"supabaseUrl", "supabaseAnonKey", "iceServers"}, so a static
//      deployment can be configured without a rebuild (scripts/deploy-pages.sh writes it)
// The anon key is public by design: what it can reach is limited by row-level security (supabase/migrations).

export type CloudSettings = {
    readonly supabaseUrl: string
    readonly supabaseAnonKey: string
    readonly iceServers: ReadonlyArray<RTCIceServer>
}

export namespace CloudConfig {
    // public STUN only: enough on most home networks. Strict NATs need a TURN relay, see docs/drippy-beats/cloud-setup.md
    export const DefaultIceServers: ReadonlyArray<RTCIceServer> = [
        {urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"]},
        {urls: "stun:stun.cloudflare.com:3478"}
    ]

    export const parseIceServers = (value: unknown): ReadonlyArray<RTCIceServer> | null => {
        const list = typeof value === "string" ? tryParse(value) : value
        if (!Array.isArray(list)) {return null}
        const valid = list.filter((entry): entry is RTCIceServer => typeof entry === "object" && entry !== null
            && (typeof entry.urls === "string" || (Array.isArray(entry.urls) && entry.urls.every((url: unknown) => typeof url === "string")))
            && [entry.urls].flat().every((url: string) => /^(stuns?|turns?):/.test(url)))
        return valid.length > 0 ? valid : null
    }

    export const resolve = (build: Partial<Record<string, unknown>>, runtime: unknown): CloudSettings | null => {
        const fromRuntime = typeof runtime === "object" && runtime !== null ? runtime as Record<string, unknown> : {}
        const text = (key: string, envKey: string): string => {
            const value = fromRuntime[key] ?? build[envKey]
            return typeof value === "string" ? value.trim() : ""
        }
        const supabaseUrl = text("supabaseUrl", "VITE_SUPABASE_URL").replace(/\/+$/, "")
        const supabaseAnonKey = text("supabaseAnonKey", "VITE_SUPABASE_ANON_KEY")
        const iceServers = parseIceServers(fromRuntime.iceServers) ?? parseIceServers(build.VITE_ICE_SERVERS) ?? DefaultIceServers
        if (!/^https?:\/\/[^/]+/.test(supabaseUrl) || supabaseAnonKey.length < 20) {return null}
        return {supabaseUrl, supabaseAnonKey, iceServers}
    }

    let loading: Promise<CloudSettings | null> | null = null

    export const load = (): Promise<CloudSettings | null> => loading ??= (async () => {
        let runtime: unknown = null
        try {
            const response = await fetch(`${import.meta.env.BASE_URL}drippy-config.json`, {cache: "no-cache"})
            if (response.ok && (response.headers.get("content-type") ?? "").includes("json")) {runtime = await response.json()}
        } catch {
            // no runtime config: build settings or guest mode
        }
        const settings = resolve(import.meta.env as Partial<Record<string, unknown>>, runtime)
        console.info(settings === null ? "Drippy Cloud: guest mode (no Supabase configured)" : `Drippy Cloud: ${settings.supabaseUrl}`)
        return settings
    })()

    const tryParse = (text: string): unknown => {
        try {return JSON.parse(text)} catch {return null}
    }
}
