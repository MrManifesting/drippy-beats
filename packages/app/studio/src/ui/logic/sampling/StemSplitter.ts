import {Errors, isDefined, UUID} from "@opendaw/lib-std"
import {BoxEditing} from "@opendaw/lib-box"
import {AudioData, TimeBase, WavFile} from "@opendaw/lib-dsp"
import {AudioContentFactory, Project} from "@opendaw/studio-core"
import {InstrumentFactories, Sample} from "@opendaw/studio-adapters"
import {AudioFileBox, AudioRegionBox, AudioSignalsmithBox, AudioTimeStretchBox, WarpMarkerBox} from "@opendaw/studio-boxes"
import type {ExecutionProvider} from "@opendaw/lib-inference"
import {StudioService} from "@/service/StudioService"
import {ensureInference} from "@/service/InferenceLoader"
import {StemPlanner} from "./StemPlanner"

// Drippy Beats (AGPL-3.0-or-later): the "Split stems" flow on top of openDAW's Neural Demux (htdemucs v4 in ONNX).
// Adds stem choice, a progress model with time left, cancel at every stage, an automatic WebGPU -> CPU fallback,
// and lines the stems up with the region they came from (one undo step, original muted).
export namespace StemSplitter {
    export type ModelKey = "stem-separation" | "stem-separation-alt"
    export const Models: ReadonlyArray<{key: ModelKey, label: string}> = [
        {key: "stem-separation", label: "Standard (htdemucs v4, MIT)"},
        {key: "stem-separation-alt", label: "Alternative export (htdemucs v4, Apache-2.0)"}
    ]
    export const SampleRate = 44100

    export type Stage = "decode" | "download" | "load" | "separate" | "import" | "done" | "cancelled" | "error"
    export interface State {
        readonly stage: Stage
        readonly progress: number    // 0..1 within the stage
        readonly message: string
        readonly engine?: "webgpu" | "wasm"
        readonly eta?: number | null // seconds left in the separate stage
    }

    export interface Source {
        readonly name: string
        readonly audio: Float32Array // planar, 44.1 kHz
        readonly channels: 1 | 2
        readonly frames: number
        readonly region?: AudioRegionBox // when splitting a region: line the stems up with it and mute it
    }

    export interface Options {
        readonly model: ModelKey
        readonly engine: "webgpu" | "wasm"
        readonly stems: ReadonlyArray<StemPlanner.StemName>
        readonly onState: (state: State) => void
        readonly signal: AbortSignal
    }

    export interface Result {
        readonly regions: ReadonlyArray<AudioRegionBox>
        readonly engine: "webgpu" | "wasm"
        readonly fellBack: boolean
        readonly seconds: number
    }

    export const webgpuAvailable = (): boolean => isDefined((navigator as Navigator & {gpu?: unknown}).gpu)
    // navigator.gpu can exist without a usable adapter (headless, blocklisted drivers): ask for one, once
    let usable: Promise<boolean> | null = null
    export const webgpuUsable = (): Promise<boolean> => usable ??= (async () => {
        const gpu = (navigator as Navigator & {gpu?: {requestAdapter(): Promise<unknown>}}).gpu
        if (!isDefined(gpu)) {return false}
        try {return isDefined(await Promise.race([gpu.requestAdapter(), new Promise(resolve => setTimeout(() => resolve(null), 3000))]))}
        catch {return false}
    })()
    export const deviceMemoryGB = (): number | undefined => (navigator as Navigator & {deviceMemory?: number}).deviceMemory

    export const modelInfo = async (key: ModelKey): Promise<{bytes: number, cached: boolean}> => {
        const Inference = await ensureInference()
        return {bytes: Inference.modelDescriptor(key).bytes, cached: await Inference.isCached(key)}
    }

    // resample anything to the planar 44.1 kHz layout htdemucs expects (stereo kept, more channels folded to 2)
    export const toPlanar = async (data: AudioData): Promise<{audio: Float32Array, channels: 1 | 2, frames: number}> => {
        const channels: 1 | 2 = data.numberOfChannels >= 2 ? 2 : 1
        let sources: ReadonlyArray<Float32Array> = data.frames.slice(0, channels)
        let frames = data.numberOfFrames
        if (data.sampleRate !== SampleRate) {
            frames = Math.ceil(data.numberOfFrames * SampleRate / data.sampleRate)
            const context = new OfflineAudioContext(channels, frames, SampleRate)
            const buffer = context.createBuffer(channels, data.numberOfFrames, data.sampleRate)
            for (let c = 0; c < channels; c++) {buffer.getChannelData(c).set(data.frames[c])}
            const node = context.createBufferSource()
            node.buffer = buffer
            node.connect(context.destination)
            node.start()
            const rendered = await context.startRendering()
            sources = Array.from({length: channels}, (_, c) => rendered.getChannelData(c))
        }
        const audio = new Float32Array(channels * frames)
        sources.forEach((source, c) => audio.set(source.subarray(0, frames), c * frames))
        return {audio, channels, frames}
    }

    export const decodeFile = async (file: File): Promise<{audio: Float32Array, channels: 1 | 2, frames: number}> => {
        const context = new AudioContext({sampleRate: SampleRate})
        try {
            const decoded = await context.decodeAudioData(await file.arrayBuffer())
            const channels: 1 | 2 = decoded.numberOfChannels >= 2 ? 2 : 1
            const frames = decoded.length
            const audio = new Float32Array(channels * frames)
            for (let c = 0; c < channels; c++) {audio.set(decoded.getChannelData(c), c * frames)}
            return {audio, channels, frames}
        } finally {
            await context.close()
        }
    }

    const lastEngine = new Map<ModelKey, ExecutionProvider>()

    export const run = async (service: StudioService, source: Source, options: Options): Promise<Result> => {
        const {model, stems, onState, signal} = options
        const Inference = await ensureInference()
        const started = performance.now()
        const throwIfAborted = () => {if (signal.aborted) {throw Errors.AbortError}}
        const prepare = async (engine: ExecutionProvider) => {
            const previous = lastEngine.get(model)
            if (isDefined(previous) && previous !== engine) {await Inference.releaseTask(model)}
            const cached = await Inference.isCached(model)
            onState({stage: cached ? "load" : "download", progress: 0, engine,
                message: cached ? "Loading the stem model…" : "Downloading the stem model (one time)…"})
            await Promise.race([
                Inference.preload(model, {
                    signal, executionProvider: engine,
                    progress: value => onState({stage: cached ? "load" : "download", progress: value, engine,
                        message: cached ? "Loading the stem model…" : `Downloading the stem model: ${Math.round(value * 100)}%`})
                }),
                new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(Errors.AbortError), {once: true}))
            ])
            lastEngine.set(model, engine)
        }
        const separate = async (engine: ExecutionProvider) => {
            const t0 = performance.now()
            onState({stage: "separate", progress: 0, engine, eta: null, message: "Splitting…"})
            return Inference.run(model, {audio: source.audio, channels: source.channels, sampleRate: SampleRate}, {
                signal, downloadShare: 0, executionProvider: engine,
                progress: value => onState({stage: "separate", progress: value, engine,
                    eta: StemPlanner.eta(t0, performance.now(), value), message: "Splitting…"})
            })
        }
        let engine: ExecutionProvider = options.engine
        let fellBack = false
        // CPU inference competes with the audio thread: pause playback while it runs (as Neural Demux does)
        const wasRunning = service.audioContext.state === "running"
        if (wasRunning) {await service.audioContext.suspend()}
        // the wallpaper video would compete with the model for the CPU/GPU; pause it while splitting
        const wallpaper = typeof document === "undefined" ? null
            : document.querySelector<HTMLVideoElement>(".drippy-wallpaper video")
        const wallpaperWasPlaying = wallpaper !== null && !wallpaper.paused
        if (wallpaperWasPlaying) {wallpaper.pause()}
        let output
        try {
            try {
                await prepare(engine)
                throwIfAborted()
                output = await separate(engine)
            } catch (error) {
                if (Errors.isAbort(error) || signal.aborted || engine !== "webgpu") {throw error}
                // WebGPU can fail on some drivers or run out of GPU memory: retry on the CPU once
                console.warn("Stem split on WebGPU failed, falling back to CPU", error)
                fellBack = true
                engine = "wasm"
                onState({stage: "load", progress: 0, engine, message: "Graphics card failed, switching to the processor (CPU)…"})
                await Inference.releaseTask(model)
                lastEngine.delete(model)
                await prepare(engine)
                throwIfAborted()
                output = await separate(engine)
            }
        } finally {
            if (wasRunning) {await service.audioContext.resume()}
            if (wallpaperWasPlaying) {wallpaper?.play().catch(() => {})}
        }
        throwIfAborted()
        onState({stage: "import", progress: 0, engine, message: "Adding the stems to your project…"})
        const imported: Array<{name: StemPlanner.StemName, sample: Sample}> = []
        const {channels, frames} = source
        for (const [index, stem] of stems.entries()) {
            throwIfAborted()
            const planar = output[stem].subarray(0, channels * frames)
            const arrayBuffer = WavFile.encodeInts16({
                sampleRate: SampleRate, length: frames, numberOfChannels: channels,
                getChannelData: (c: number) => planar.subarray(c * frames, (c + 1) * frames)
            })
            const sample = await service.sampleService.importFile({
                name: `${source.name} - ${StemPlanner.StemLabels[stem]}`, arrayBuffer, bpm: 0
            })
            await service.sampleManager.getAudioData(UUID.parse(sample.uuid))
            imported.push({name: stem, sample})
            onState({stage: "import", progress: (index + 1) / stems.length, engine, message: "Adding the stems to your project…"})
        }
        const regions = placeStems(service.project, source, imported)
        const seconds = (performance.now() - started) / 1000
        onState({stage: "done", progress: 1, engine, message: `Split into ${regions.length} stems in ${StemPlanner.formatDuration(seconds)}.`})
        return {regions, engine, fellBack, seconds}
    }

    // new audio tracks, one per stem; when the source was a region, copy its placement, trim and warp, and mute it.
    // Each track is its own transaction (creating several instruments in one transaction trips the mixer's
    // channel-strip bookkeeping), and an editing checkpoint folds them into ONE undo step.
    export const placeStems = (project: Project, source: Source,
                               stems: ReadonlyArray<{name: StemPlanner.StemName, sample: Sample}>): Array<AudioRegionBox> => {
        const {boxGraph, editing, api} = project
        const regions: Array<AudioRegionBox> = []
        // (a custom Editing without checkpoints, e.g. a host's, simply gets one undo step per stem)
        const checkpoint = editing instanceof BoxEditing ? editing.checkpoint() : {commit: () => {}, rollback: () => {}}
        try {
            for (const {name, sample} of stems) {
                editing.modify(() => {
                    const label = `${source.name} · ${StemPlanner.StemLabels[name]}`.slice(0, 48)
                    const {trackBox, instrumentBox} = api.createInstrument(InstrumentFactories.Tape, {name: label})
                    instrumentBox.label.setValue(label)
                    const uuid = UUID.parse(sample.uuid)
                    const audioFileBox = boxGraph.findBox<AudioFileBox>(uuid).unwrapOrElse(() => AudioFileBox.create(boxGraph, uuid, box => {
                        box.fileName.setValue(sample.name)
                        box.startInSeconds.setValue(0)
                        box.endInSeconds.setValue(sample.duration)
                    }))
                    const from = source.region
                    const mode = from?.playMode.targetVertex.map(vertex => vertex.box).unwrapOrNull()
                    const markers = isDefined(mode) && (mode instanceof AudioTimeStretchBox || mode instanceof AudioSignalsmithBox)
                        ? mode.warpMarkers.pointerHub.incoming().map(({box}) => box)
                            .filter((box): box is WarpMarkerBox => box instanceof WarpMarkerBox)
                            .map(box => ({position: box.position.getValue(), seconds: box.seconds.getValue()}))
                        : []
                    const props = {boxGraph, sample, audioFileBox, targetTrack: trackBox, position: from?.position.getValue() ?? 0, name: label}
                    const region = mode instanceof AudioSignalsmithBox && markers.length > 1
                        ? AudioContentFactory.createSignalsmithRegion({...props, warpMarkers: markers, transpose: mode.transpose.getValue()})
                        : mode instanceof AudioTimeStretchBox && markers.length > 1
                            ? AudioContentFactory.createTimeStretchedRegion({...props, warpMarkers: markers})
                            : AudioContentFactory.createNotStretchedRegion(props)
                    if (isDefined(from)) {
                        const sameBase = from.timeBase.getValue() === region.timeBase.getValue()
                            || (from.timeBase.getValue() === TimeBase.Seconds && markers.length === 0)
                        if (sameBase) {
                            region.duration.setValue(from.duration.getValue())
                            region.loopOffset.setValue(from.loopOffset.getValue())
                            region.loopDuration.setValue(from.loopDuration.getValue())
                        }
                        region.waveformOffset.setValue(from.waveformOffset.getValue())
                        region.gain.setValue(from.gain.getValue())
                    }
                    region.hue.setValue(StemPlanner.StemHues[name])
                    regions.push(region)
                })
            }
            const original = source.region
            if (isDefined(original)) {editing.modify(() => original.mute.setValue(true))}
            checkpoint.commit()
        } catch (error) {
            checkpoint.rollback()
            throw error
        }
        return regions
    }
}
