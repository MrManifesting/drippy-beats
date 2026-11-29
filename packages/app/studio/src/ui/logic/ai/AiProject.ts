import {isDefined} from "@opendaw/lib-std"
import {Harmony, PPQN} from "@opendaw/lib-dsp"
import {
    AudioUnitBoxAdapter,
    NoteRegionBoxAdapter,
    PlayfieldDeviceBoxAdapter,
    TrackBoxAdapter
} from "@opendaw/studio-adapters"
import {NoteRegionBox} from "@opendaw/studio-boxes"
import {TrackType} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {LogicViews} from "@/ui/logic/LogicViews"
import {AiModel} from "./AiModel"

// Project ↔ assistant: a compact JSON summary for the prompt, and applying validated actions (one undo step)
export namespace AiProject {
    const Step = PPQN.SemiQuaver // 240, one 16th
    const Bar = PPQN.Bar // 3840 (4/4)

    type Channel = { pitch: number, label: string }

    const units = (service: StudioService): ReadonlyArray<AudioUnitBoxAdapter> =>
        service.project.rootBoxAdapter.audioUnits.adapters().filter(unit => !unit.isOutput)
    const playfieldOf = (unit: AudioUnitBoxAdapter): PlayfieldDeviceBoxAdapter | null => {
        const input = unit.input.adapter().unwrapOrNull()
        return input instanceof PlayfieldDeviceBoxAdapter ? input : null
    }
    const channelsOf = (unit: AudioUnitBoxAdapter): ReadonlyArray<Channel> => {
        const playfield = playfieldOf(unit)
        if (playfield === null) {return []}
        return playfield.samples.adapters()
            .map(sample => ({pitch: sample.indexField.getValue(), label: sample.fileLabel.replace(/\.(wav|aif|aiff|mp3|flac|ogg)$/i, "")}))
            .sort((a, b) => a.pitch - b.pitch)
    }
    const noteTracks = (unit: AudioUnitBoxAdapter): ReadonlyArray<TrackBoxAdapter> =>
        unit.tracks.values().filter(track => track.type === TrackType.Notes)
    const noteRegions = (track: TrackBoxAdapter): ReadonlyArray<NoteRegionBoxAdapter> =>
        track.regions.collection.asArray().filter((region): region is NoteRegionBoxAdapter => region instanceof NoteRegionBoxAdapter)
    const instrumentName = (unit: AudioUnitBoxAdapter): string =>
        unit.input.adapter().mapOr(input => input.box.name.replace(/DeviceBox$|Box$/, ""), "?")
    const kitUnit = (service: StudioService): AudioUnitBoxAdapter | null => units(service).find(unit => playfieldOf(unit) !== null) ?? null

    const selectedRegion = (service: StudioService): NoteRegionBoxAdapter | null => {
        const {project} = service
        const vertex = project.userEditingManager.timeline.get().unwrapOrNull()
        if (vertex === null || !(vertex.box instanceof NoteRegionBox)) {return null}
        return project.boxAdapters.adapterFor(vertex.box, NoteRegionBoxAdapter)
    }
    const unitOfRegion = (service: StudioService, region: NoteRegionBoxAdapter): AudioUnitBoxAdapter | null => {
        const box = region.trackBoxAdapter.map(track => track.audioUnit).unwrapOrNull()
        return box === null ? null : units(service).find(unit => unit.box === box) ?? null
    }

    export const summary = (service: StudioService): unknown => {
        if (!service.hasProfile) {return {project: "none"}}
        const {project} = service
        const key = project.timelineBoxAdapter.keyTrack.keyAt(0)
        const selected = selectedRegion(service)
        const kit = kitUnit(service)
        return {
            bpm: Math.round(project.timelineBox.bpm.getValue() * 100) / 100,
            key: Harmony.keyName(key),
            tracks: units(service).map(unit => ({
                name: unit.label, instrument: instrumentName(unit), drums: playfieldOf(unit) !== null,
                patterns: noteTracks(unit).flatMap(track => noteRegions(track)).slice(0, 24).map(region => ({
                    name: region.label || "(unnamed)", startBar: Math.round(region.position / Bar * 100) / 100 + 1,
                    bars: Math.round(region.loopDuration / Bar * 100) / 100
                }))
            })),
            channelRack: kit === null ? [] : channelsOf(kit).map(({pitch, label}) => ({channel: label, pitch})),
            selected: selected === null ? null : {
                track: unitOfRegion(service, selected)?.label ?? "?", name: selected.label, steps: Math.round(selected.loopDuration / Step),
                drums: unitOfRegion(service, selected) !== null && playfieldOf(unitOfRegion(service, selected)!) !== null,
                // [step, pitch, lengthInSteps, velocity]
                notes: selected.optCollection.mapOr(collection => collection.events.asArray().slice(0, 256).map(note => [
                    Math.round(note.position / Step * 100) / 100, note.pitch, Math.round(note.duration / Step * 100) / 100,
                    Math.round(note.velocity * 100) / 100]), [])
            }
        }
    }

    // ---------- preview ----------
    export type Preview = { lines: ReadonlyArray<{ text: string, grid?: string, warn?: boolean }>, applicable: boolean }
    export const preview = (service: StudioService, actions: ReadonlyArray<AiModel.Action>): Preview => {
        const kit = kitUnit(service)
        const channels = kit === null ? [] : channelsOf(kit)
        const lines: Array<{ text: string, grid?: string, warn?: boolean }> = []
        let applicable = false
        actions.forEach(action => {
            lines.push({text: AiModel.describe(action)})
            if (action.type === "drum_pattern") {
                if (kit === null) {lines.push({text: "No drum (Playfield) track in this project: skipped.", warn: true}); return}
                action.rows.forEach(row => {
                    const pitch = AiModel.matchChannel(row.channel, channels)
                    const label = channels.find(channel => channel.pitch === pitch)?.label
                    if (pitch === null) {lines.push({text: `${row.channel}: no such channel, skipped`, warn: true}); return}
                    applicable = true
                    lines.push({text: label ?? String(pitch), grid: AiModel.stepString(row.steps, action.steps, row.ratchet)})
                })
            } else if (action.type === "notes") {
                const unit = trackFor(service, action)
                if (unit === null) {lines.push({text: `${action.track ?? "track"}: not found, skipped`, warn: true}); return}
                applicable = true
                const pitches = action.notes.map(note => note.pitch)
                lines.push({text: `→ ${unit.label}, pitches ${Math.min(...pitches)}–${Math.max(...pitches)}`})
            } else if (action.type === "set_tempo") {applicable = true}
        })
        return {lines, applicable}
    }

    const trackFor = (service: StudioService, action: Extract<AiModel.Action, { type: "notes" }>): AudioUnitBoxAdapter | null => {
        const all = units(service).filter(unit => noteTracks(unit).length > 0)
        const selected = selectedRegion(service)
        const selectedUnit = selected === null ? null : unitOfRegion(service, selected)
        if (!isDefined(action.track)) {return selectedUnit ?? all.find(unit => playfieldOf(unit) === null) ?? null}
        const wanted = action.track.toLowerCase()
        return all.find(unit => unit.label.toLowerCase() === wanted)
            ?? all.find(unit => unit.label.toLowerCase().includes(wanted) || wanted.includes(unit.label.toLowerCase()))
            ?? all.find(unit => instrumentName(unit).toLowerCase().includes(wanted))
            ?? null
    }

    // a new region after the last one on the unit's first note track
    const newRegion = (service: StudioService, unit: AudioUnitBoxAdapter, duration: number, name?: string): NoteRegionBox | null => {
        const track = noteTracks(unit)[0]
        if (!isDefined(track)) {return null}
        const regions = noteRegions(track)
        const end = regions.reduce((max, region) => Math.max(max, region.complete), 0)
        const position = Math.ceil(end / Bar) * Bar
        const hue = regions.at(-1)?.hue
        return service.project.api.createNoteRegion({trackBox: track.box, position, duration, name: name ?? "AI", hue})
    }
    const regionOn = (service: StudioService, unit: AudioUnitBoxAdapter, target: "selected" | "new",
                      duration: number, name?: string): NoteRegionBox | null => {
        const selected = selectedRegion(service)
        if (target === "selected" && selected !== null && unitOfRegion(service, selected) === unit) {return selected.box}
        if (target === "selected") {
            const first = noteTracks(unit).flatMap(track => noteRegions(track))[0]
            if (isDefined(first)) {return first.box}
        }
        return newRegion(service, unit, duration, name)
    }

    export type Result = { applied: number, focus: NoteRegionBox | null, drums: boolean }
    // everything inside ONE editing.modify, so one ⌘Z undoes the whole answer
    export const apply = (service: StudioService, actions: ReadonlyArray<AiModel.Action>): Result => {
        const {project} = service
        let applied = 0
        let focus: NoteRegionBox | null = null
        let drums = false
        project.editing.modify(() => {
            for (const action of actions) {
                if (action.type === "set_tempo") {
                    project.api.setBpm(action.bpm)
                    applied++
                } else if (action.type === "drum_pattern") {
                    const kit = kitUnit(service)
                    if (kit === null) {continue}
                    const channels = channelsOf(kit)
                    const region = regionOn(service, kit, action.target, action.steps * Step, action.name)
                    if (region === null) {continue}
                    const adapter = project.boxAdapters.adapterFor(region, NoteRegionBoxAdapter)
                    const loop = action.target === "new" ? action.steps * Step : adapter.loopDuration
                    const collection = adapter.optCollection.unwrapOrNull()
                    if (collection === null) {continue}
                    action.rows.forEach(row => {
                        const pitch = AiModel.matchChannel(row.channel, channels)
                        if (pitch === null) {return}
                        collection.events.asArray()
                            .filter(note => note.pitch === pitch && note.position < action.steps * Step)
                            .forEach(note => note.box.delete())
                        row.steps.forEach((step, index) => {
                            const position = step * Step
                            if (position >= loop) {return}
                            const velocity = Array.isArray(row.velocity) ? (row.velocity[index] ?? 0.8) : (row.velocity as number | undefined) ?? 0.8
                            collection.createEvent({position, duration: Step, velocity, pitch, cent: 0, chance: 100,
                                playCount: row.ratchet?.[String(step)] ?? 1})
                        })
                    })
                    focus = region
                    drums = true
                    applied++
                } else if (action.type === "notes") {
                    const unit = trackFor(service, action)
                    if (unit === null) {continue}
                    const region = regionOn(service, unit, action.target, action.bars * Bar, action.name)
                    if (region === null) {continue}
                    const adapter = project.boxAdapters.adapterFor(region, NoteRegionBoxAdapter)
                    const collection = adapter.optCollection.unwrapOrNull()
                    if (collection === null) {continue}
                    const loop = action.target === "new" ? action.bars * Bar : adapter.loopDuration
                    if (action.replace) {collection.events.asArray().forEach(note => note.box.delete())}
                    action.notes.forEach(note => {
                        const position = Math.round(note.start * Step)
                        if (position >= loop) {return}
                        collection.createEvent({position, duration: Math.max(1, Math.min(Math.round(note.length * Step), loop - position)),
                            velocity: note.velocity, pitch: note.pitch, cent: 0, chance: 100, playCount: 1})
                    })
                    focus = region
                    drums = playfieldOf(unit) !== null
                    applied++
                }
            }
        })
        return {applied, focus, drums}
    }

    export const reveal = (service: StudioService, result: Result): void => {
        if (result.focus === null || !result.focus.isAttached()) {return}
        LogicViews.openChannelRack(service, result.focus, result.drums ? "step-sequencer" : "piano-roll")
    }
}
