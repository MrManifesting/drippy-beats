// Drippy AI producer: providers, the JSON action protocol and its validation (pure, unit-tested).
// The user's own API key is kept in this browser's localStorage only (see AiKeys); nothing here stores it.
export namespace AiModel {
    export type ProviderId = "openai" | "anthropic" | "xai" | "openrouter" | "gemini"
    export type Provider = {
        id: ProviderId, label: string, defaultModel: string, keyHint: string, keyUrl: string, note: string
        url: string, style: "openai" | "anthropic", jsonMode: boolean
    }
    // all five answer browser CORS preflights (checked Nov 2026); Anthropic needs its explicit browser-access header
    export const Providers: ReadonlyArray<Provider> = [
        {id: "openai", label: "OpenAI", defaultModel: "gpt-4.1-mini", keyHint: "sk-…", keyUrl: "https://platform.openai.com/api-keys",
            note: "Works from the browser.", url: "https://api.openai.com/v1/chat/completions", style: "openai", jsonMode: true},
        {id: "anthropic", label: "Anthropic (Claude)", defaultModel: "claude-sonnet-4-5", keyHint: "sk-ant-…", keyUrl: "https://console.anthropic.com/settings/keys",
            note: "Works from the browser (direct browser access header).", url: "https://api.anthropic.com/v1/messages", style: "anthropic", jsonMode: false},
        {id: "xai", label: "xAI (Grok)", defaultModel: "grok-4-fast-non-reasoning", keyHint: "xai-…", keyUrl: "https://console.x.ai",
            note: "Works from the browser.", url: "https://api.x.ai/v1/chat/completions", style: "openai", jsonMode: true},
        {id: "openrouter", label: "OpenRouter", defaultModel: "openai/gpt-4.1-mini", keyHint: "sk-or-…", keyUrl: "https://openrouter.ai/keys",
            note: "Works from the browser; one key for many models.", url: "https://openrouter.ai/api/v1/chat/completions", style: "openai", jsonMode: true},
        {id: "gemini", label: "Google Gemini", defaultModel: "gemini-2.5-flash", keyHint: "AIza…", keyUrl: "https://aistudio.google.com/apikey",
            note: "Works from the browser (OpenAI-compatible endpoint).", url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", style: "openai", jsonMode: true}
    ]
    export const provider = (id: string): Provider => Providers.find(entry => entry.id === id) ?? Providers[0]

    // ---------- actions ----------
    export type DrumRow = { channel: string | number, steps: ReadonlyArray<number>, velocity?: number | ReadonlyArray<number>, ratchet?: Record<string, number> }
    export type Note = { pitch: number, start: number, length: number, velocity: number }
    // Revamp EQ bands (see RevampDeviceBoxAdapter): shelves and bells have gain, bells and passes have Q
    export type EqBand = "highPass" | "lowShelf" | "lowBell" | "midBell" | "highBell" | "highShelf" | "lowPass"
    export type Action =
        | { type: "set_tempo", bpm: number }
        | { type: "drum_pattern", target: "selected" | "new", name?: string, steps: number, rows: ReadonlyArray<DrumRow> }
        | { type: "notes", target: "selected" | "new", track?: string, name?: string, bars: number, replace: boolean, notes: ReadonlyArray<Note> }
        | { type: "set_channel", channel: string, volumeDb?: number, pan?: number }
        | { type: "set_eq", channel: string, band: EqBand, frequency?: number, gain?: number, q?: number, enabled?: boolean }
        | { type: "set_compressor", channel: string, threshold?: number, ratio?: number, knee?: number, attack?: number, release?: number, makeup?: number, inputGain?: number, mix?: number }
        | { type: "set_master", amount?: number, gain?: number, ceiling?: number, width?: number, limiter?: boolean, enabled?: boolean }
        | { type: "mix_tip", text: string }
    export type Answer = { reply: string, actions: ReadonlyArray<Action>, dropped: number }

    export const SystemPrompt = `You are the producer assistant inside Drippy Beats, a browser DAW with an FL Studio-style Channel Rack.
Answer with ONE JSON object only, no prose around it:
{"reply": "<short friendly answer, max 3 sentences>", "actions": [ ...zero or more actions... ]}
Actions (steps are 16th notes, step 0 = the downbeat; the project summary lists the channels, tracks, mixer levels and master state you can use):
- {"type":"set_tempo","bpm":140}
- {"type":"drum_pattern","target":"selected"|"new","name":"Trap 1","steps":16|32|64,"rows":[{"channel":"Kick","steps":[0,7,10],"velocity":0.9,"ratchet":{"14":3}}]}
  channel = a Channel Rack channel name from the summary (or its pitch number). Listed rows replace that channel's steps; unlisted channels stay.
  velocity = 0..1 for all steps or an array per listed step. ratchet = {"step": repeats 2..8} for hi-hat rolls.
- {"type":"notes","target":"selected"|"new","track":"808","name":"Chords","bars":2,"replace":true,"notes":[{"pitch":"C3","start":0,"length":8,"velocity":0.8}]}
  pitch = MIDI number or name with octave (C3 = 60, C2 = 48, 808s usually C1..C2). start/length in steps. Use for chords, melodies and 808 lines.
  target "selected" writes into the pattern open in the editor (if it is on that track); "new" adds a new pattern after the last one on the track.
- {"type":"set_channel","channel":"Drums","volumeDb":-6,"pan":-0.2}
  channel = a mixer channel name from the summary (mixer list). volumeDb in dB (-60..+6, 0 = unity), pan -1 (left) .. +1 (right), 0 = centre. Give at least one of volumeDb/pan.
- {"type":"set_eq","channel":"Drums","band":"lowShelf","frequency":120,"gain":4,"q":1.2,"enabled":true}
  band = highPass, lowShelf, lowBell, midBell, highBell, highShelf or lowPass (the Revamp EQ on that channel; one is added if the channel has none). frequency 20..20000 Hz, gain -24..+24 dB (shelves and bells only), q 0.01..10 (bells and passes only). Setting frequency, gain or Q turns the band on unless enabled:false is given. Give at least one of frequency/gain/q/enabled.
- {"type":"set_compressor","channel":"Bass","threshold":-18,"ratio":4,"attack":10,"release":120,"knee":2,"makeup":3,"mix":100}
  threshold -60..0 dB, ratio 1..24, attack 0..100 ms, release 5..1500 ms, knee 0..24 dB, makeup -40..+40 dB, mix 0..100% (100 = fully compressed). (The Compressor on that channel; one is added if the channel has none.)
- {"type":"set_master","amount":80,"gain":1.5,"ceiling":-1,"width":120,"limiter":true}
  amount 0..100% (how much of the stored reference match to apply), gain -12..+12 dB, ceiling -6..0 dB, width 0..200% (100 = as mixed). These change the mastering controls only; matching to a reference profile still needs Analyse in the Mastering panel — suggest it in "reply" instead of pretending to match.
- {"type":"mix_tip","text":"..."} for mixing advice (text only, nothing is changed).
Keep it musical and in the project key when one is given. Only use channels/tracks from the summary. If the request is unclear, ask in "reply" with no actions.`

    const NoteNames: Record<string, number> = {c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11}
    // "C3" = 60 (the app's convention), "F#1", "Bb2"; numbers pass through
    export const parsePitch = (value: unknown): number | null => {
        if (typeof value === "number" && Number.isFinite(value)) {return clampInt(value, 0, 127)}
        if (typeof value !== "string") {return null}
        const match = /^\s*([a-gA-G])([#b♯♭]?)(-?\d+)\s*$/.exec(value)
        if (match === null) {return /^\s*\d+\s*$/.test(value) ? clampInt(parseInt(value), 0, 127) : null}
        const base = NoteNames[match[1].toLowerCase()]
        const accidental = match[2] === "#" || match[2] === "♯" ? 1 : match[2] === "b" || match[2] === "♭" ? -1 : 0
        const pitch = (parseInt(match[3]) + 2) * 12 + base + accidental
        return pitch >= 0 && pitch <= 127 ? pitch : null
    }
    const clampInt = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, Math.round(value)))
    const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(max, value))
    const num = (value: unknown, fallback: number): number => typeof value === "number" && Number.isFinite(value) ? value : fallback
    // a finite number clamped into range, or undefined when the model did not send one
    const clampNum = (value: unknown, min: number, max: number): number | undefined =>
        typeof value === "number" && Number.isFinite(value) ? clamp(value, min, max) : undefined

    // value formatting shared with the proposal card (AiProject preview)
    export const formatDb = (value: number, fractionDigits: number = 1): string =>
        `${value > 0 ? "+" : ""}${value.toFixed(fractionDigits)} dB`
    export const formatHz = (value: number): string => `${Math.round(value)} Hz`
    export const formatPercent = (value: number): string => `${Math.round(value * 100)}%`
    export const formatPan = (value: number): string => value.toFixed(2)

    export const EqBandLabels: Record<EqBand, string> = {
        highPass: "High-Pass", lowShelf: "Low-Shelf", lowBell: "Low-Bell", midBell: "Mid-Bell",
        highBell: "High-Bell", highShelf: "High-Shelf", lowPass: "Low-Pass"
    }
    // shelves and bells have gain, bells and passes have Q (Revamp)
    export const eqBandHasGain = (band: EqBand): boolean => band !== "highPass" && band !== "lowPass"
    export const eqBandHasQ = (band: EqBand): boolean => band !== "lowShelf" && band !== "highShelf"
    // "low-shelf", "Low Shelf", "lowshelf" all mean lowShelf; anything else is not a band
    export const normalizeBand = (value: unknown): EqBand | null => {
        if (typeof value !== "string") {return null}
        const bands: Record<string, EqBand> = {
            highpass: "highPass", lowshelf: "lowShelf", lowbell: "lowBell", midbell: "midBell",
            highbell: "highBell", highshelf: "highShelf", lowpass: "lowPass"
        }
        return bands[value.toLowerCase().replace(/[^a-z]/g, "")] ?? null
    }

    // the first {...} block of the text (models sometimes wrap JSON in ``` fences or add a sentence)
    export const extractJSON = (text: string): unknown => {
        const trimmed = text.trim()
        try {return JSON.parse(trimmed)} catch {/* look for a block */}
        const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(trimmed)
        if (fenced !== null) {try {return JSON.parse(fenced[1])} catch {/* fall through */}}
        const start = trimmed.indexOf("{")
        const end = trimmed.lastIndexOf("}")
        if (start >= 0 && end > start) {try {return JSON.parse(trimmed.slice(start, end + 1))} catch {/* invalid */}}
        return null
    }

    const normalizeAction = (raw: any): Action | null => {
        if (raw === null || typeof raw !== "object") {return null}
        const target = raw.target === "new" ? "new" : "selected"
        switch (raw.type) {
            case "set_tempo": {
                const bpm = num(raw.bpm, NaN)
                return Number.isFinite(bpm) ? {type: "set_tempo", bpm: clamp(bpm, 30, 300)} : null
            }
            case "drum_pattern": {
                const steps = [16, 32, 64].includes(raw.steps) ? raw.steps : 16
                if (!Array.isArray(raw.rows)) {return null}
                const rows: Array<DrumRow> = raw.rows.flatMap((row: any): Array<DrumRow> => {
                    if (row === null || typeof row !== "object" || !(typeof row.channel === "string" || typeof row.channel === "number")) {return []}
                    const list: Array<number> = Array.isArray(row.steps) ? row.steps : typeof row.steps === "string"
                        ? [...String(row.steps)].flatMap((char, index) => /[xX1o●]/.test(char) ? [index] : []) : []
                    const valid = [...new Set(list.filter(step => Number.isInteger(step) && step >= 0 && step < steps))].sort((a, b) => a - b)
                    const velocity = Array.isArray(row.velocity)
                        ? row.velocity.map((value: unknown) => clamp(num(value, 0.8), 0.05, 1))
                        : row.velocity === undefined ? undefined : clamp(num(row.velocity, 0.8), 0.05, 1)
                    const ratchet: Record<string, number> = {}
                    if (row.ratchet !== null && typeof row.ratchet === "object") {
                        Object.entries(row.ratchet).forEach(([step, count]) => {
                            const s = parseInt(step)
                            if (valid.includes(s)) {ratchet[String(s)] = clampInt(num(count, 1), 1, 8)}
                        })
                    }
                    return [{channel: row.channel, steps: valid, velocity, ratchet}]
                })
                return rows.length === 0 ? null : {type: "drum_pattern", target, name: str(raw.name), steps, rows}
            }
            case "notes": {
                if (!Array.isArray(raw.notes)) {return null}
                const notes: Array<Note> = raw.notes.flatMap((note: any): Array<Note> => {
                    const pitch = parsePitch(note?.pitch)
                    const start = num(note?.start, NaN)
                    if (pitch === null || !Number.isFinite(start) || start < 0) {return []}
                    return [{pitch, start: Math.round(start * 4) / 4, length: clamp(num(note.length, 1), 0.25, 256),
                        velocity: clamp(num(note.velocity, 0.8), 0.05, 1)}]
                }).slice(0, 512)
                if (notes.length === 0) {return null}
                const bars = clampInt(num(raw.bars, Math.ceil(Math.max(...notes.map(n => n.start + n.length)) / 16)), 1, 16)
                return {type: "notes", target, track: str(raw.track), name: str(raw.name), bars, replace: raw.replace !== false, notes}
            }
            case "set_channel": {
                const channel = str(raw.channel)
                if (channel === undefined) {return null}
                const volumeDb = clampNum(raw.volumeDb, -96, 6)
                const pan = clampNum(raw.pan, -1, 1)
                return volumeDb === undefined && pan === undefined ? null : {type: "set_channel", channel, volumeDb, pan}
            }
            case "set_eq": {
                const channel = str(raw.channel)
                const band = normalizeBand(raw.band)
                if (channel === undefined || band === null) {return null}
                const frequency = clampNum(raw.frequency, 20, 20000)
                // gain only exists on shelves and bells, Q only on bells and passes — the rest is dropped
                const gain = eqBandHasGain(band) ? clampNum(raw.gain, -24, 24) : undefined
                const q = eqBandHasQ(band) ? clampNum(raw.q, 0.01, 10) : undefined
                const enabled = typeof raw.enabled === "boolean" ? raw.enabled : undefined
                return frequency === undefined && gain === undefined && q === undefined && enabled === undefined
                    ? null : {type: "set_eq", channel, band, frequency, gain, q, enabled}
            }
            case "set_compressor": {
                const channel = str(raw.channel)
                if (channel === undefined) {return null}
                const threshold = clampNum(raw.threshold, -60, 0)
                const ratio = clampNum(raw.ratio, 1, 24)
                const knee = clampNum(raw.knee, 0, 24)
                const attack = clampNum(raw.attack, 0, 100)
                const release = clampNum(raw.release, 5, 1500)
                const makeup = clampNum(raw.makeup, -40, 40)
                const inputGain = clampNum(raw.inputGain, -30, 30)
                const mix = clampNum(raw.mix, 0, 100)
                return threshold === undefined && ratio === undefined && knee === undefined && attack === undefined
                    && release === undefined && makeup === undefined && inputGain === undefined && mix === undefined
                    ? null : {type: "set_compressor", channel, threshold, ratio, knee, attack, release, makeup, inputGain,
                        mix: mix === undefined ? undefined : mix / 100}
            }
            case "set_master": {
                const amount = clampNum(raw.amount, 0, 100)
                const gain = clampNum(raw.gain, -12, 12)
                const ceiling = clampNum(raw.ceiling, -6, 0)
                const width = clampNum(raw.width, 0, 200)
                const limiter = typeof raw.limiter === "boolean" ? raw.limiter : undefined
                const enabled = typeof raw.enabled === "boolean" ? raw.enabled : undefined
                return amount === undefined && gain === undefined && ceiling === undefined && width === undefined
                    && limiter === undefined && enabled === undefined
                    ? null : {type: "set_master", amount: amount === undefined ? undefined : amount / 100, gain, ceiling,
                        width: width === undefined ? undefined : width / 100, limiter, enabled}
            }
            case "mix_tip":
                return typeof raw.text === "string" && raw.text.trim() !== "" ? {type: "mix_tip", text: raw.text.trim().slice(0, 1200)} : null
            default:
                return null
        }
    }
    const str = (value: unknown): string | undefined => typeof value === "string" && value.trim() !== "" ? value.trim().slice(0, 60) : undefined

    export const parseAnswer = (text: string): Answer => {
        const json = extractJSON(text) as any
        if (json === null || typeof json !== "object") {return {reply: text.trim().slice(0, 1500), actions: [], dropped: 0}}
        const rawActions: Array<unknown> = Array.isArray(json.actions) ? json.actions.slice(0, 12) : []
        const actions = rawActions.map(normalizeAction).filter((action): action is Action => action !== null)
        return {reply: typeof json.reply === "string" ? json.reply.slice(0, 1500) : "", actions, dropped: rawActions.length - actions.length}
    }

    // channel names from the model → Channel Rack rows ("hat" finds "909 Closed Hat", "open hat" prefers the open one)
    export const matchChannel = (wanted: string | number, rows: ReadonlyArray<{ pitch: number, label: string }>): number | null => {
        if (typeof wanted === "number") {return rows.some(row => row.pitch === wanted) ? wanted : null}
        const asNumber = parseInt(wanted)
        if (String(asNumber) === wanted.trim() && rows.some(row => row.pitch === asNumber)) {return asNumber}
        const words = wanted.toLowerCase().replace(/hi-?hats?|hh/g, "hat").replace(/claps?/g, "clap").split(/[^a-z0-9]+/).filter(Boolean)
        if (words.length === 0) {return null}
        const scored = rows.map(row => {
            const label = row.label.toLowerCase().replace(/hi-?hats?|hh/g, "hat")
            let score = 0
            words.forEach(word => {if (label.includes(word)) {score += word.length}})
            if (label === wanted.toLowerCase()) {score += 100}
            if (words.includes("hat") && !words.includes("open") && label.includes("open")) {score -= 2}
            return {row, score}
        }).filter(entry => entry.score > 0).sort((a, b) => b.score - a.score)
        return scored.length > 0 ? scored[0].row.pitch : null
    }

    export const stepString = (steps: ReadonlyArray<number>, length: number, ratchet?: Record<string, number>): string =>
        Array.from({length}, (_, step) => steps.includes(step) ? ((ratchet?.[String(step)] ?? 1) > 1 ? "r" : "x") : (step % 4 === 0 ? "|" : "·")).join("")

    export const describe = (action: Action): string => {
        switch (action.type) {
            case "set_tempo": return `Set tempo to ${Math.round(action.bpm * 10) / 10} BPM`
            case "drum_pattern": return `${action.target === "new" ? "New drum pattern" : "Drum pattern"}${action.name ? ` "${action.name}"` : ""}: ${action.rows.length} channel${action.rows.length === 1 ? "" : "s"}, ${action.steps} steps`
            case "notes": return `${action.target === "new" ? "New pattern" : "Notes"}${action.track ? ` on ${action.track}` : ""}${action.name ? ` "${action.name}"` : ""}: ${action.notes.length} notes, ${action.bars} bar${action.bars === 1 ? "" : "s"}${action.replace ? " (replaces)" : ""}`
            case "set_channel": {
                const parts: Array<string> = []
                if (action.volumeDb !== undefined) {parts.push(`volume → ${formatDb(action.volumeDb)}`)}
                if (action.pan !== undefined) {parts.push(`pan → ${formatPan(action.pan)}`)}
                return `${action.channel}: ${parts.join(", ")}`
            }
            case "set_eq": {
                const parts: Array<string> = []
                if (action.frequency !== undefined) {parts.push(`freq → ${formatHz(action.frequency)}`)}
                if (action.gain !== undefined) {parts.push(`gain → ${formatDb(action.gain)}`)}
                if (action.q !== undefined) {parts.push(`Q → ${Math.round(action.q * 100) / 100}`)}
                if (action.enabled !== undefined) {parts.push(action.enabled ? "on" : "off")}
                return `${action.channel} · Revamp ${EqBandLabels[action.band]}: ${parts.join(", ")}`
            }
            case "set_compressor": {
                const parts: Array<string> = []
                if (action.threshold !== undefined) {parts.push(`threshold → ${formatDb(action.threshold)}`)}
                if (action.ratio !== undefined) {parts.push(`ratio → ${Math.round(action.ratio * 10) / 10}:1`)}
                if (action.knee !== undefined) {parts.push(`knee → ${formatDb(action.knee)}`)}
                if (action.attack !== undefined) {parts.push(`attack → ${Math.round(action.attack)} ms`)}
                if (action.release !== undefined) {parts.push(`release → ${Math.round(action.release)} ms`)}
                if (action.makeup !== undefined) {parts.push(`makeup → ${formatDb(action.makeup)}`)}
                if (action.inputGain !== undefined) {parts.push(`input → ${formatDb(action.inputGain)}`)}
                if (action.mix !== undefined) {parts.push(`mix → ${formatPercent(action.mix)}`)}
                return `${action.channel} · Compressor: ${parts.join(", ")}`
            }
            case "set_master": {
                const parts: Array<string> = []
                if (action.amount !== undefined) {parts.push(`amount → ${formatPercent(action.amount)}`)}
                if (action.gain !== undefined) {parts.push(`gain → ${formatDb(action.gain)}`)}
                if (action.ceiling !== undefined) {parts.push(`ceiling → ${formatDb(action.ceiling, 2)}`)}
                if (action.width !== undefined) {parts.push(`width → ${formatPercent(action.width)}`)}
                if (action.limiter !== undefined) {parts.push(action.limiter ? "limiter on" : "limiter off")}
                if (action.enabled !== undefined) {parts.push(action.enabled ? "mastering on" : "mastering off")}
                return `Master: ${parts.join(", ")}`
            }
            case "mix_tip": return `Mix tip: ${action.text}`
        }
    }

    // ---------- provider errors ----------
    export const errorMessage = (status: number, body: string): string => {
        if (status === 401 || status === 403) {return "The provider rejected the API key (check it in AI settings, or pick the right provider)."}
        if (status === 429) {return "Rate limit or quota reached at the provider. Wait a moment, or check your plan/credits."}
        if (status === 404) {return "The model was not found. Change the model name in AI settings."}
        if (status === 400) {return `The provider refused the request: ${shortBody(body)}`}
        if (status >= 500) {return "The provider is having trouble right now. Try again in a minute."}
        return `Request failed (${status}): ${shortBody(body)}`
    }
    const shortBody = (body: string): string => {
        try {
            const json = JSON.parse(body)
            const message = json?.error?.message ?? json?.message ?? json?.[0]?.error?.message
            if (typeof message === "string") {return message.slice(0, 200)}
        } catch {/* plain text */}
        return body.slice(0, 200)
    }
}
