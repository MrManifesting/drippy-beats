import {isInstanceOf, UUID} from "@opendaw/lib-std"
import {AudioData} from "@opendaw/lib-dsp"
import {AudioContentFactory, AudioContentModifier, Project} from "@opendaw/studio-core"
import {AudioRegionBoxAdapter, InstrumentFactories, Sample} from "@opendaw/studio-adapters"
import {
    AudioFileBox,
    AudioRegionBox,
    AudioSignalsmithBox,
    AudioTimeStretchBox,
    NoteRegionBox,
    PlayfieldDeviceBox,
    PlayfieldSampleBox,
    WarpMarkerBox
} from "@opendaw/studio-boxes"
import {StudioService} from "@/service/StudioService"
import {ChopPlanner} from "./ChopPlanner"
import {SampleAnalysis} from "./SampleAnalysis"

// Drippy Beats (AGPL-3.0-or-later): project edits for the Sample Lab (all go through editing.modify = one undo step)
export namespace SampleTools {
    export interface Info {
        readonly uuid: string
        readonly name: string
        readonly duration: number
        readonly sampleRate: number
        readonly channels: number
        readonly importBpm: number // what openDAW's importer measured (0 = unknown)
    }

    export interface Analysis {
        readonly tempo: SampleAnalysis.Tempo
        readonly key: SampleAnalysis.Key
        readonly onsets: ReadonlyArray<SampleAnalysis.Onset>
    }

    export const loadAudio = async (service: StudioService, uuid: string): Promise<AudioData> =>
        service.sampleManager.getAudioData(UUID.parse(uuid))

    export const info = async (service: StudioService, uuid: string, fallbackName = "Sample"): Promise<{info: Info, audio: AudioData}> => {
        const audio = await loadAudio(service, uuid)
        const meta = service.sampleManager.getOrCreate(UUID.parse(uuid)).meta.unwrapOrNull()
        return {
            audio,
            info: {
                uuid, name: meta?.name ?? fallbackName,
                duration: audio.numberOfFrames / audio.sampleRate,
                sampleRate: audio.sampleRate,
                channels: audio.numberOfChannels,
                importBpm: meta?.bpm ?? 0
            }
        }
    }

    export const analyse = (audio: AudioData, sensitivity = 0.5): Analysis => {
        const mono = SampleAnalysis.toMono(audio.frames, audio.numberOfFrames)
        return {
            tempo: SampleAnalysis.estimateTempo(mono, audio.sampleRate),
            key: SampleAnalysis.detectKey(mono, audio.sampleRate),
            onsets: SampleAnalysis.detectOnsets(mono, audio.sampleRate, sensitivity)
        }
    }

    export const onsets = (audio: AudioData, sensitivity: number): Array<SampleAnalysis.Onset> =>
        SampleAnalysis.detectOnsets(SampleAnalysis.toMono(audio.frames, audio.numberOfFrames), audio.sampleRate, sensitivity)

    export const projectKey = (project: Project): {root: number, minor: boolean} => {
        const {root, scale} = project.timelineBox.keyTrack
        return {root: root.getValue(), minor: ChopPlanner.isMinorMask(scale.getValue())}
    }

    export const regionsFor = (project: Project, uuid: string): Array<AudioRegionBox> =>
        project.boxGraph.boxes().filter((box): box is AudioRegionBox => box instanceof AudioRegionBox
            && box.file.targetVertex.mapOr(vertex => UUID.toString(vertex.box.address.uuid) === uuid, false))

    const fileBoxFor = (project: Project, sample: Sample): AudioFileBox => {
        const uuid = UUID.parse(sample.uuid)
        return project.boxGraph.findBox<AudioFileBox>(uuid).unwrapOrElse(() => AudioFileBox.create(project.boxGraph, uuid, box => {
            box.fileName.setValue(sample.name)
            box.startInSeconds.setValue(0)
            box.endInSeconds.setValue(sample.duration)
        }))
    }

    // a new audio track with the sample at `position`, not stretched
    export const addToTimeline = (service: StudioService, sample: Sample, name: string, position = 0, hue?: number): AudioRegionBox => {
        const project = service.project
        let region: AudioRegionBox | null = null
        project.editing.modify(() => {
            region = createAudioTrack(project, sample, name, position, hue)
        })
        return region!
    }

    export const createAudioTrack = (project: Project, sample: Sample, name: string, position = 0, hue?: number): AudioRegionBox => {
        const {trackBox, instrumentBox} = project.api.createInstrument(InstrumentFactories.Tape, {name})
        instrumentBox.label.setValue(name)
        const region = AudioContentFactory.createNotStretchedRegion({
            boxGraph: project.boxGraph, sample, audioFileBox: fileBoxFor(project, sample), position, targetTrack: trackBox, name
        })
        if (hue !== undefined) {region.hue.setValue(hue)}
        return region
    }

    const warpMarkersOf = (region: AudioRegionBox): Array<WarpMarkerBox> => {
        const mode = region.playMode.targetVertex.map(vertex => vertex.box).unwrapOrNull()
        if (!isInstanceOf(mode, AudioTimeStretchBox) && !isInstanceOf(mode, AudioSignalsmithBox)) {return []}
        return mode.warpMarkers.pointerHub.incoming().map(({box}) => box)
            .filter((box): box is WarpMarkerBox => box instanceof WarpMarkerBox)
    }

    export type StretchMode = "auto" | "drums" | "melodic"

    // One click: the region follows the project tempo from now on (and optionally moves into the project key).
    // sampleBpm is the tempo the audio really has; the warp map is set so one sample beat = one project beat.
    export const stretchToProject = async (service: StudioService, region: AudioRegionBox,
                                           sampleBpm: number, transpose = 0, mode: StretchMode = "auto"): Promise<void> => {
        const project = service.project
        const adapter = project.boxAdapters.adapterFor(region, AudioRegionBoxAdapter)
        const melodic = mode === "melodic" || (mode === "auto" && transpose !== 0)
        const modifier = melodic
            ? await AudioContentModifier.toSignalsmith([adapter])
            : await AudioContentModifier.toTimeStretch([adapter])
        project.editing.modify(() => {
            modifier()
            const markers = warpMarkersOf(region)
            const mode = region.playMode.targetVertex.map(vertex => vertex.box).unwrapOrNull()
            if (isInstanceOf(mode, AudioSignalsmithBox)) {mode.transpose.setValue(transpose)}
            if (!(sampleBpm > 0) || markers.length < 2) {return}
            // scale every marker so that seconds map to musical time at sampleBpm (keeps hand-placed markers' spacing)
            const pulsesPerSecond = sampleBpm / 60 * ChopPlanner.Quarter
            const first = markers.reduce((a, b) => a.seconds.getValue() <= b.seconds.getValue() ? a : b)
            const base = first.position.getValue() - first.seconds.getValue() * pulsesPerSecond
            const positions = markers.map(marker => base + marker.seconds.getValue() * pulsesPerSecond)
            // a loop that is within 1% of whole beats lands exactly on them (the tempo reading is never perfect)
            const end = Math.max(...positions) - Math.max(0, base)
            const beats = Math.round(end / ChopPlanner.Quarter)
            const snap = beats > 0 && Math.abs(beats * ChopPlanner.Quarter - end) / end < 0.01 ? beats * ChopPlanner.Quarter / end : 1
            markers.forEach((marker, i) => marker.position.setValue(Math.round(Math.max(0, base) + (positions[i] - Math.max(0, base)) * snap)))
            const last = markers.reduce((a, b) => a.position.getValue() >= b.position.getValue() ? a : b)
            const span = last.position.getValue() - Math.max(0, base)
            if (span > 0) {
                const loops = region.loopDuration.getValue() > 0 ? region.duration.getValue() / region.loopDuration.getValue() : 1
                region.loopOffset.setValue(0)
                region.loopDuration.setValue(span)
                region.duration.setValue(Math.round(span * Math.max(1, Math.round(loops))))
            }
        })
    }

    export interface ChopResult {readonly region: NoteRegionBox, readonly pads: number, readonly bars: number}

    // Chops into a new drum-machine (Playfield) track: one pad per slice (C1 up), all reading the same file,
    // plus a pattern that replays the slices in their original rhythm so it plays back in time at the project tempo.
    export const chopToPads = (service: StudioService, sample: Sample, slices: ReadonlyArray<ChopPlanner.Slice>,
                               sampleBpm: number, transpose = 0, choke = true): ChopResult => {
        const project = service.project
        const {boxGraph, editing, api} = project
        const duration = sample.duration
        const hits = ChopPlanner.pattern(slices, sampleBpm)
        const bars = ChopPlanner.barsFor(hits)
        let region: NoteRegionBox | null = null
        editing.modify(() => {
            const name = `Chops · ${sample.name}`.slice(0, 40)
            const {trackBox, instrumentBox} = api.createInstrument(InstrumentFactories.Playfield, {name})
            const device = instrumentBox as PlayfieldDeviceBox
            const fileBox = fileBoxFor(project, sample)
            slices.forEach((slice, i) => PlayfieldSampleBox.create(boxGraph, UUID.generate(), box => {
                box.device.refer(device.samples)
                box.file.refer(fileBox)
                box.index.setValue(ChopPlanner.FirstNote + i)
                box.sampleStart.setValue(Math.max(0, Math.min(1, slice.start / duration)))
                box.sampleEnd.setValue(Math.max(0, Math.min(1, slice.end / duration)))
                box.pitch.setValue(transpose * 100)
                box.exclude.setValue(choke)
                box.release.setValue(0.01)
            }))
            const length = bars * ChopPlanner.Quarter * 4
            region = api.createNoteRegion({trackBox, position: 0, duration: length, loopDuration: length, name: "Chops", hue: 40})
            for (const hit of hits) {
                api.createNoteEvent({owner: region, position: hit.position, duration: hit.duration, pitch: hit.pitch, velocity: 0.9})
            }
        })
        return {region: region!, pads: slices.length, bars}
    }
}
