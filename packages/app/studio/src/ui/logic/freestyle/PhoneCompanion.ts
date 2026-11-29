import type {RealtimeChannel} from "@supabase/supabase-js"
import {asInstanceOf, UUID} from "@opendaw/lib-std"
import {PPQN, TimeBase} from "@opendaw/lib-dsp"
import {AudioFileBox, AudioRegionBox, TrackBox, ValueEventCollectionBox} from "@opendaw/studio-boxes"
import {
    AudioUnitBoxAdapter,
    ColorCodes,
    InstrumentFactories,
    NoteRegionBoxAdapter,
    Sample,
    TrackType
} from "@opendaw/studio-adapters"
import {AudioUnitBox, Project} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {Bucket, DrippyCloud} from "@/cloud/DrippyCloud"
import {FreestyleSession} from "./FreestyleSession"

// Phone companion: the studio side of the pairing. The phone (same account) uploads a WAV to the
// private `projects` bucket and signals over a Realtime channel; this session downloads it and
// inserts it as a freestyle take (or, for a hummed melody, as notes). No new auth, no new secrets,
// no schema changes — the bucket's existing per-user policies and the existing `room:%` channel
// policies cover it. See docs/drippy-beats/phone-companion.md.
export namespace PhoneCompanion {
    export const CodeAlphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
    export const CodeLength = 6
    export const MelodyUnitLabel = "Phone Melody"

    export const makeCode = (): string => {
        const bytes = new Uint8Array(CodeLength)
        crypto.getRandomValues(bytes)
        return [...bytes].map(byte => CodeAlphabet[byte % CodeAlphabet.length]).join("")
    }

    export const channelName = (code: string): string => `room:companion-${code}`
    export const storagePrefix = (userId: string, code: string): string => `${userId}/companion/${code}`

    export type TakeKind = "take" | "melody"
    export type TakeNote = {readonly pitch: number, readonly start: number, readonly length: number, readonly velocity: number}
    export type TakeReady = {
        readonly id: string
        readonly name: string
        readonly kind: TakeKind
        readonly path: string
        readonly durationSec: number
        readonly sampleRate: number
        readonly notes: ReadonlyArray<TakeNote> | null
    }
    export type TakeMeta = {
        readonly version: 1
        readonly id: string
        readonly name: string
        readonly kind: TakeKind
        readonly durationSec: number
        readonly sampleRate: number
        readonly notes: ReadonlyArray<TakeNote> | null
    }

    const isRecord = (value: unknown): value is Record<string, unknown> =>
        typeof value === "object" && value !== null && !Array.isArray(value)
    const isUuid = (value: unknown): value is string => typeof value === "string"
        && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)

    const validateNotes = (notes: unknown): ReadonlyArray<TakeNote> | null => {
        if (notes === null || notes === undefined) {return null}
        if (!Array.isArray(notes) || notes.length > 256) {return undefined as unknown as null}
        for (const note of notes) {
            if (!isRecord(note)) {return undefined as unknown as null}
            const {pitch, start, length, velocity} = note
            if (!Number.isInteger(pitch) || pitch < 0 || pitch > 127) {return undefined as unknown as null}
            if (typeof start !== "number" || start < 0) {return undefined as unknown as null}
            if (typeof length !== "number" || length < 1) {return undefined as unknown as null}
            if (typeof velocity !== "number" || velocity <= 0 || velocity > 1) {return undefined as unknown as null}
        }
        return notes as ReadonlyArray<TakeNote>
    }

    // strict: the path must be exactly this session's file — no traversal, no other user's folder
    export const validateTakeReady = (payload: unknown, userId: string, code: string): TakeReady | null => {
        if (!isRecord(payload)) {return null}
        const {id, name, kind, path, durationSec, sampleRate, notes} = payload
        if (!isUuid(id) || typeof name !== "string" || name.length === 0 || name.length > 80) {return null}
        if (kind !== "take" && kind !== "melody") {return null}
        if (path !== `${storagePrefix(userId, code)}/${id}.wav`) {return null}
        if (typeof durationSec !== "number" || !(durationSec > 0) || durationSec > 3600) {return null}
        if (typeof sampleRate !== "number" || sampleRate < 8000 || sampleRate > 192000) {return null}
        const validNotes = validateNotes(notes)
        if (validNotes === (undefined as unknown as null)) {return null}
        return {id, name, kind, path, durationSec, sampleRate, notes: validNotes}
    }

    export const validateTakeMeta = (value: unknown): TakeMeta | null => {
        if (!isRecord(value) || value.version !== 1) {return null}
        const {id, name, kind, durationSec, sampleRate, notes} = value
        if (!isUuid(id) || typeof name !== "string" || name.length === 0 || name.length > 80) {return null}
        if (kind !== "take" && kind !== "melody") {return null}
        if (typeof durationSec !== "number" || !(durationSec > 0) || durationSec > 3600) {return null}
        if (typeof sampleRate !== "number" || sampleRate < 8000 || sampleRate > 192000) {return null}
        const validNotes = validateNotes(notes)
        if (validNotes === (undefined as unknown as null)) {return null}
        return {version: 1, id, name, kind, durationSec, sampleRate, notes: validNotes}
    }

    export const nextTakeNumber = (labels: ReadonlyArray<string>): number => {
        let max = 0
        for (const label of labels) {
            const match = /^Take (\d+)$/.exec(label)
            if (match !== null) {max = Math.max(max, parseInt(match[1]))}
        }
        return max + 1
    }

    export type SessionState = {
        readonly status: "waiting" | "connected" | "error"
        readonly device: string | null
        readonly received: ReadonlyArray<string>
        readonly error: string | null
    }

    export class Session {
        readonly code = makeCode()
        get link(): string {
            return `${location.origin}${import.meta.env.BASE_URL}companion.html?c=${this.code}`
        }
        state: SessionState = {status: "waiting", device: null, received: [], error: null}
        readonly #service: StudioService
        readonly #vocalLabel: string
        #userId = ""
        #channel: RealtimeChannel | null = null
        #seen = new Set<string>()
        #sweepTimer = 0
        #stopped = false

        constructor(service: StudioService, vocalLabel: string) {
            this.#service = service
            this.#vocalLabel = vocalLabel
        }

        async start(): Promise<void> {
            const cloud = DrippyCloud.get()
            const client = cloud.client
            const state = cloud.state.getValue()
            if (client === null || state.status !== "signed-in") {
                throw new Error("Sign in to Drippy Cloud first — the companion needs your account.")
            }
            this.#userId = state.userId
            const {data} = await client.auth.getSession()
            await client.realtime.setAuth(data.session?.access_token ?? null)
            const channel = client.channel(channelName(this.code),
                {config: {private: true, broadcast: {self: false}}})
            channel.on("broadcast", {event: "companion-join"}, ({payload}) => {this.#onJoin(payload)})
            channel.on("broadcast", {event: "take-ready"}, ({payload}) => {
                this.#onTakeReady(payload).catch(error => console.warn("[PhoneCompanion] take failed", error))
            })
            const status = await new Promise<string>(resolve => {
                const timer = setTimeout(() => resolve("TIMEOUT"), 15000)
                channel.subscribe((next) => {clearTimeout(timer); resolve(next)})
            })
            if (status !== "SUBSCRIBED") {throw new Error(`Could not open the companion channel (${status}).`)}
            this.#channel = channel
            await this.#sweep()
            this.#sweepTimer = window.setInterval(() => {this.#sweep().catch(() => {})}, 30000)
        }

        stop(): void {
            this.#stopped = true
            window.clearInterval(this.#sweepTimer)
            this.#sweepTimer = 0
            const channel = this.#channel
            this.#channel = null
            channel?.unsubscribe()
        }

        #send(event: string, payload: Record<string, unknown>): void {
            this.#channel?.send({type: "broadcast", event, payload}).catch(() => {})
        }

        #onJoin(payload: unknown): void {
            const device = isRecord(payload) && typeof payload.device === "string" ? payload.device : "phone"
            this.state = {...this.state, status: "connected", device}
            const project = this.#service.project
            const keyTrack = project.timelineBox.keyTrack
            const takes = FreestyleSession.takes(project, FreestyleSession.ensureVocal(project, this.#vocalLabel))
            this.#send("companion-hello", {
                project: this.#service.projectProfileService.getValue().mapOr(profile => profile.meta.name, "Untitled project"),
                bpm: Math.round(project.timelineBox.bpm.getValue() * 100) / 100,
                keyRoot: keyTrack.root.getValue(),
                scaleMask: keyTrack.scale.getValue(),
                loopBars: FreestyleSession.loopBars(project),
                nextTake: nextTakeNumber(takes.map(take => take.label))
            })
        }

        async #onTakeReady(payload: unknown): Promise<void> {
            const take = validateTakeReady(payload, this.#userId, this.code)
            if (take === null) {return}
            if (this.#seen.has(take.id)) {return}
            this.#seen.add(take.id)
            try {
                await this.#receive(take)
                this.state = {...this.state, received: [...this.state.received, take.name]}
                this.#send("take-received", {id: take.id, name: take.name, kind: take.kind})
            } catch (error) {
                this.#send("take-failed", {id: take.id, reason: String(error).slice(0, 120)})
                throw error
            }
        }

        // the sidecar sweep: catches takes whose broadcast never arrived (phone sent, studio was away)
        async #sweep(): Promise<void> {
            if (this.#stopped || this.#channel === null) {return}
            const client = DrippyCloud.get().client
            if (client === null) {return}
            const prefix = storagePrefix(this.#userId, this.code)
            const {data, error} = await client.storage.from(Bucket).list(prefix, {limit: 100})
            if (error !== null || data === null) {return}
            for (const entry of data) {
                if (!entry.name.endsWith(".json")) {continue}
                const id = entry.name.slice(0, -".json".length)
                if (!isUuid(id) || this.#seen.has(id)) {continue}
                const {data: json, error: jsonError} = await client.storage.from(Bucket).download(`${prefix}/${entry.name}`)
                if (jsonError !== null || json === null) {continue}
                const meta = validateTakeMeta(await json.text().then(text => JSON.parse(text)).catch(() => null))
                if (meta === null) {continue}
                this.#seen.add(meta.id)
                const take: TakeReady = {...meta, path: `${prefix}/${meta.id}.wav`}
                try {
                    await this.#receive(take)
                    this.state = {...this.state, received: [...this.state.received, take.name]}
                    this.#send("take-received", {id: take.id, name: take.name, kind: take.kind})
                } catch (error) {
                    console.warn("[PhoneCompanion] swept take failed", error)
                }
            }
        }

        async #receive(take: TakeReady): Promise<void> {
            const client = DrippyCloud.get().client
            if (client === null) {throw new Error("Not signed in.")}
            const {data, error} = await client.storage.from(Bucket).download(take.path)
            if (error !== null || data === null) {throw new Error(`Could not download the take (${error?.message ?? "empty"}).`)}
            const arrayBuffer = await data.arrayBuffer()
            const sample = await this.#service.sampleService.importFile({name: take.name, arrayBuffer, bpm: 0})
            await this.#service.sampleManager.getAudioData(UUID.parse(sample.uuid))
            if (take.kind === "melody" && take.notes !== null && take.notes.length > 0) {
                this.#insertMelody(sample, take)
            } else {
                this.#insertTake(sample, take)
            }
        }

        // a phone take lands on the Freestyle Vocals unit at the loop start, like a recorded take:
        // its own lane, TimeBase.Seconds, "Take N", and the older takes muted so only it plays.
        #insertTake(sample: Sample, take: TakeReady): void {
            const project = this.#service.project
            const unit = FreestyleSession.ensureVocal(project, this.#vocalLabel)
            const takes = FreestyleSession.takes(project, unit)
            const number = nextTakeNumber(takes.map(item => item.label))
            const [from] = FreestyleSession.loopRange(project)
            const fileBox = project.boxGraph.findBox<AudioFileBox>(UUID.parse(sample.uuid)).unwrapOrElse(() =>
                AudioFileBox.create(project.boxGraph, UUID.parse(sample.uuid), box => {
                    box.fileName.setValue(sample.name)
                    box.startInSeconds.setValue(0)
                    box.endInSeconds.setValue(sample.duration)
                }))
            project.editing.modify(() => {
                const track = this.#emptyLane(project, unit)
                const events = ValueEventCollectionBox.create(project.boxGraph, UUID.generate())
                const region = AudioRegionBox.create(project.boxGraph, UUID.generate(), box => {
                    box.file.refer(fileBox)
                    box.events.refer(events.owners)
                    box.regions.refer(track.regions)
                    box.position.setValue(from)
                    box.hue.setValue(ColorCodes.forTrackType(TrackType.Audio))
                    box.timeBase.setValue(TimeBase.Seconds)
                    box.label.setValue(take.kind === "melody" ? `Hum · ${take.name}` : `Take ${number}`)
                    box.waveformOffset.setValue(0)
                    box.duration.setValue(take.durationSec)
                    box.loopDuration.setValue(take.durationSec)
                    if (take.kind === "melody") {box.mute.setValue(true)}
                })
                if (take.kind === "take") {
                    for (const other of takes) {other.region.mute.setValue(true)}
                    project.selection.select(region)
                }
            })
        }

        // a hummed melody lands as notes on a "Phone Melody" Vaporisateur track, after the last region;
        // the hum itself stays as a muted reference take on the vocal track.
        #insertMelody(sample: Sample, take: TakeReady): void {
            const notes = take.notes ?? []
            const project = this.#service.project
            const Step = PPQN.SemiQuaver, Bar = PPQN.Bar
            project.editing.modify(() => {
                const unit = this.#melodyUnit(project)
                const tracks = unit.tracks.values().filter(track => track.type === TrackType.Notes)
                const track = tracks[0]
                if (track === undefined) {return}
                const regions = track.regions.collection.asArray()
                    .filter((region): region is NoteRegionBoxAdapter => region instanceof NoteRegionBoxAdapter)
                const end = regions.reduce((max, region) => Math.max(max, region.complete), 0)
                const position = Math.ceil(end / Bar) * Bar
                const lastEnd = Math.max(0, ...notes.map(note => note.start + note.length))
                const duration = Math.max(Bar, Math.ceil(lastEnd / 16) * Bar)
                const region = project.api.createNoteRegion({trackBox: track.box, position, duration, name: take.name, hue: 150})
                const adapter = project.boxAdapters.adapterFor(region, NoteRegionBoxAdapter)
                const collection = adapter.optCollection.unwrapOrNull()
                if (collection === null) {return}
                for (const note of notes) {
                    collection.createEvent({position: note.start * Step, duration: Math.max(1, note.length * Step),
                        velocity: note.velocity, pitch: note.pitch, cent: 0, chance: 100, playCount: 1})
                }
            })
            this.#insertTake(sample, {...take, kind: "melody"})
        }

        #melodyUnit(project: Project): AudioUnitBoxAdapter {
            const existing = project.rootBoxAdapter.audioUnits.adapters()
                .find(unit => unit.label === PhoneCompanion.MelodyUnitLabel)
            if (existing !== undefined) {return existing}
            project.api.createInstrument(InstrumentFactories.Vaporisateur, {name: PhoneCompanion.MelodyUnitLabel})
            const created = project.rootBoxAdapter.audioUnits.adapters()
                .find(unit => unit.label === PhoneCompanion.MelodyUnitLabel)
            if (created === undefined) {throw new Error("Could not create the melody track.")}
            return created
        }

        // an empty audio lane on the vocal unit, or a fresh one — one lane per take, like recording
        #emptyLane(project: Project, unit: AudioUnitBox): TrackBox {
            const empty = unit.tracks.pointerHub.incoming().map(({box}) => asInstanceOf(box, TrackBox))
                .filter(track => track.type.getValue() === TrackType.Audio && track.regions.pointerHub.isEmpty())
                .at(0)
            return empty ?? project.api.createAudioTrack(unit)
        }
    }
}
