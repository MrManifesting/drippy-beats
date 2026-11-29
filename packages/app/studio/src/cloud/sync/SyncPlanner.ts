// Pure rules behind cloud sync (autosave timing, error kinds, the offline queue, status text), kept free of the
// browser and Supabase so they can be unit-tested.
export namespace SyncPlanner {
    // autosave waits for a pause in editing, but never longer than MaxWait after the first unsaved edit,
    // and never more often than MinGap
    export const Quiet = 30_000
    export const MaxWait = 4 * 60_000
    export const MinGap = 2 * 60_000
    // bundles above this are not autosaved (the free plan's file limit is 50 MB)
    export const MaxAutosaveBytes = 45 * 1024 * 1024

    export type SaveKind = "auto" | "manual" | "restore"

    export const autosaveDelay = (now: number, firstEditAt: number, lastEditAt: number, lastSaveAt: number): number => {
        const quietAt = lastEditAt + Quiet
        const latestAt = firstEditAt + MaxWait
        const gapAt = lastSaveAt + MinGap
        return Math.max(0, Math.max(Math.min(quietAt, latestAt), gapAt) - now)
    }

    export type ErrorKind = "network" | "schema" | "auth" | "too-big" | "quota" | "other"

    export const classify = (error: unknown, online: boolean = true): ErrorKind => {
        if (!online) {return "network"}
        const record = (typeof error === "object" && error !== null ? error : {}) as Record<string, unknown>
        const code = String(record.code ?? record.statusCode ?? record.status ?? "")
        const message = String(record.message ?? error ?? "").toLowerCase()
        // a missing function/table: the database has not had the share/versions migration yet
        if (code === "PGRST202" || code === "PGRST205" || code === "42883" || code === "42P01"
            || /could not find the function|does not exist|schema cache/.test(message)) {return "schema"}
        if (code === "413" || /payload too large|maximum allowed size|exceeded the maximum/.test(message)) {return "too-big"}
        if (code === "54000" || /quota|limit reached|share links/.test(message)) {return "quota"}
        if (code === "401" || code === "403" || code === "28000" || /jwt|sign in first|not authorized|row-level security/.test(message)) {return "auth"}
        if (error instanceof TypeError || /failed to fetch|networkerror|network request failed|load failed|fetch failed|timeout|offline/
            .test(message) || code === "0" || /^5\d\d$/.test(code)) {return "network"}
        return "other"
    }

    export type QueueEntry = {
        readonly id: string                 // new for every save attempt, so an upload removes only its own entry
        readonly projectUuid: string
        readonly name: string
        readonly bpm: number | null
        readonly kind: SaveKind
        readonly label: string | null
        readonly baseRevision: number | null
        readonly queuedAt: number
        readonly bytes: ArrayBuffer
        readonly attempts: number
    }

    // one entry per project: a newer save replaces the waiting one (it has all of its changes), a named save
    // keeps its name and a manual save beats an autosave
    export const enqueue = (queue: ReadonlyArray<QueueEntry>, entry: QueueEntry): ReadonlyArray<QueueEntry> => {
        const previous = queue.find(item => item.projectUuid === entry.projectUuid)
        const merged: QueueEntry = previous === undefined ? entry : {
            ...entry,
            kind: entry.kind === "auto" && previous.kind !== "auto" ? previous.kind : entry.kind,
            label: entry.label ?? previous.label,
            // the revision the edits started from: the oldest waiting one, so a conflict is still noticed
            baseRevision: previous.baseRevision,
            queuedAt: previous.queuedAt,
            attempts: 0
        }
        return [...queue.filter(item => item.projectUuid !== entry.projectUuid), merged]
    }

    // retry an offline queue after 5 s, 15 s, 45 s… capped at 5 minutes
    export const retryDelay = (attempts: number): number => Math.min(5 * 60_000, 5_000 * Math.pow(3, Math.max(0, attempts)))

    export type Status =
        | { readonly kind: "off" }
        | { readonly kind: "local" }                                   // signed in, this project is not in the cloud
        | { readonly kind: "saved", readonly at: number, readonly revision: number }
        | { readonly kind: "dirty", readonly since: number, readonly autosave: boolean }
        | { readonly kind: "saving", readonly progress: number }
        | { readonly kind: "queued", readonly count: number, readonly retryAt: number }
        | { readonly kind: "conflict", readonly device: string | null, readonly at: string | null }
        | { readonly kind: "remote-newer", readonly device: string | null, readonly revision: number }
        | { readonly kind: "error", readonly message: string }

    export const ago = (ms: number): string => {
        const seconds = Math.max(0, Math.round(ms / 1000))
        if (seconds < 10) {return "just now"}
        if (seconds < 60) {return `${seconds} s ago`}
        const minutes = Math.round(seconds / 60)
        if (minutes < 60) {return `${minutes} min ago`}
        const hours = Math.round(minutes / 60)
        return hours < 24 ? `${hours} h ago` : `${Math.round(hours / 24)} d ago`
    }

    export const label = (status: Status, now: number): { text: string, tone: "ok" | "busy" | "warn" | "bad" | "idle" } => {
        switch (status.kind) {
            case "off":
                return {text: "", tone: "idle"}
            case "local":
                return {text: "☁ Not in cloud", tone: "idle"}
            case "saved":
                return {text: `☁ Saved ${ago(now - status.at)}`, tone: "ok"}
            case "dirty":
                return {text: status.autosave ? "☁ Unsaved · autosave on" : "☁ Unsaved changes", tone: "idle"}
            case "saving":
                return {text: `☁ Saving… ${Math.round(status.progress * 100)}%`, tone: "busy"}
            case "queued":
                return {text: `☁ Offline · ${status.count} waiting`, tone: "warn"}
            case "conflict":
                return {text: "☁ Conflict: choose a version", tone: "bad"}
            case "remote-newer":
                return {text: "☁ Newer copy in cloud", tone: "warn"}
            case "error":
                return {text: "☁ Sync problem", tone: "bad"}
        }
    }

    export const deviceName = (userAgent: string): string => {
        const browser = /Edg\//.test(userAgent) ? "Edge" : /Firefox\//.test(userAgent) ? "Firefox"
            : /Chrome\//.test(userAgent) ? "Chrome" : /Safari\//.test(userAgent) ? "Safari" : "Browser"
        const system = /iPhone|iPad/.test(userAgent) ? "iOS" : /Android/.test(userAgent) ? "Android"
            : /Mac OS X/.test(userAgent) ? "Mac" : /Windows/.test(userAgent) ? "Windows" : /Linux/.test(userAgent) ? "Linux" : "device"
        return `${browser} on ${system}`
    }

    // version file names sort by revision and time: <owner>/<project>/v/<revision>-<stamp>.odb
    export const versionPath = (owner: string, projectUuid: string, nextRevision: number, now: number): string =>
        `${owner}/${projectUuid}/v/${String(nextRevision).padStart(5, "0")}-${now.toString(36)}.odb`
}
