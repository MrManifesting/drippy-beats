// Drippy Beats (AGPL-3.0-or-later): what a stem split will cost before it starts (download, memory, time)
export namespace StemPlanner {
    export type Engine = "auto" | "webgpu" | "wasm"
    export const StemNames = ["drums", "bass", "vocals", "other"] as const
    export type StemName = typeof StemNames[number]
    export const StemLabels: Record<StemName, string> = {drums: "Drums", bass: "Bass", vocals: "Vocals", other: "Other"}
    export const StemHues: Record<StemName, number> = {drums: 200, bass: 20, vocals: 330, other: 140}

    export interface Input {
        readonly seconds: number
        readonly channels: 1 | 2
        readonly modelBytes: number
        readonly cached: boolean
        readonly engine: "webgpu" | "wasm"
        readonly deviceMemoryGB?: number // navigator.deviceMemory (Chrome caps it at 8)
        readonly fileBytes?: number
    }

    export type Level = "ok" | "warn" | "danger"
    export interface Estimate {
        readonly downloadBytes: number
        readonly ramBytes: number
        readonly seconds: number    // rough processing time
        readonly level: Level
        readonly notes: ReadonlyArray<{level: Level, text: string}>
    }

    // measured on the box (8 vCPU, no GPU): WASM runs at about 1.2x the audio length, WebGPU about 0.25x
    export const SecondsPerAudioSecond = {wasm: 1.2, webgpu: 0.25} as const
    export const LongSeconds = 6 * 60
    export const TooLongSeconds = 12 * 60
    const GB = 1024 ** 3

    export const pickEngine = (choice: Engine, webgpuAvailable: boolean): "webgpu" | "wasm" =>
        choice === "wasm" ? "wasm" : choice === "webgpu" ? (webgpuAvailable ? "webgpu" : "wasm") : webgpuAvailable ? "webgpu" : "wasm"

    export const formatBytes = (bytes: number): string =>
        bytes >= GB ? `${(bytes / GB).toFixed(1)} GB` : `${Math.round(bytes / 1024 ** 2)} MB`

    export const formatDuration = (seconds: number): string => {
        const s = Math.max(0, Math.round(seconds))
        return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, "0")} s`
    }

    export const estimate = (input: Input): Estimate => {
        const {seconds, channels, modelBytes, cached, engine, deviceMemoryGB} = input
        const frames = Math.ceil(seconds * 44100)
        // decoded input + four float stems + the 16-bit WAVs written for import, all live at the end
        const audioBytes = frames * channels * 4 * (1 + 4) + frames * channels * 2 * 4
        // model weights held twice while the session is created, plus the network's working buffers
        const ramBytes = modelBytes * 2 + 0.9 * GB + audioBytes
        const notes: Array<{level: Level, text: string}> = []
        if (!cached) {
            notes.push({level: "warn", text: `One-time download of ${formatBytes(modelBytes)} (kept in this browser for next time). Use Wi-Fi.`})
        } else {
            notes.push({level: "ok", text: "Model already downloaded."})
        }
        const ramLevel: Level = deviceMemoryGB !== undefined && ramBytes > deviceMemoryGB * GB * 0.6 ? "danger"
            : ramBytes > 2.5 * GB ? "warn" : "ok"
        notes.push({
            level: ramLevel,
            text: `Needs about ${formatBytes(ramBytes)} of memory${deviceMemoryGB !== undefined
                ? ` (this device reports ${deviceMemoryGB >= 8 ? "8 GB or more" : `${deviceMemoryGB} GB`})` : ""}.`
                + (ramLevel === "ok" ? "" : " Close other tabs first; the tab can crash if memory runs out.")
        })
        if (seconds > TooLongSeconds) {
            notes.push({level: "danger", text: `This is ${formatDuration(seconds)} long. Over 12 min is likely to run out of memory; trim it first.`})
        } else if (seconds > LongSeconds) {
            notes.push({level: "warn", text: `This is ${formatDuration(seconds)} long, so it takes a while.`})
        }
        const time = seconds * SecondsPerAudioSecond[engine]
        notes.push({
            level: engine === "wasm" && time > 300 ? "warn" : "ok",
            text: `${engine === "webgpu" ? "Graphics card (WebGPU)" : "Processor (CPU)"}: about ${formatDuration(time)}.`
                + (engine === "wasm" ? " Playback pauses while it runs." : "")
        })
        const level: Level = notes.some(note => note.level === "danger") ? "danger"
            : notes.some(note => note.level === "warn") ? "warn" : "ok"
        return {downloadBytes: cached ? 0 : modelBytes, ramBytes, seconds: time, level, notes}
    }

    // remaining time from progress so far
    export const eta = (startedAt: number, now: number, progress: number): number | null =>
        progress > 0.03 && progress < 1 ? (now - startedAt) / 1000 * (1 - progress) / progress : null
}
