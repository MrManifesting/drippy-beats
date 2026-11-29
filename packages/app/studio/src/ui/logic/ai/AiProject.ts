import {asInstanceOf, isDefined, Option, UUID} from "@opendaw/lib-std"
import {Harmony, PPQN} from "@opendaw/lib-dsp"
import {
    AudioUnitBoxAdapter,
    CompressorDeviceBoxAdapter,
    MasteringDeviceBoxAdapter,
    NoteRegionBoxAdapter,
    PlayfieldDeviceBoxAdapter,
    RevampDeviceBoxAdapter,
    TrackBoxAdapter
} from "@opendaw/studio-adapters"
import {CompressorDeviceBox, MasteringDeviceBox, NoteRegionBox, RevampDeviceBox} from "@opendaw/studio-boxes"
import {TrackType} from "@opendaw/studio-adapters"
import {EffectFactories} from "@opendaw/studio-core"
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

    // mixer: every channel including the output, and the devices on each one
    const allUnits = (service: StudioService): ReadonlyArray<AudioUnitBoxAdapter> =>
        service.project.rootBoxAdapter.audioUnits.adapters()
    const outputUnit = (service: StudioService): AudioUnitBoxAdapter | null =>
        allUnits(service).find(unit => unit.isOutput) ?? null
    const channelLabel = (unit: AudioUnitBoxAdapter): string =>
        unit.label !== "" ? unit.label : unit.isOutput ? "Output" : "?"
    const channelFor = (service: StudioService, name: string): AudioUnitBoxAdapter | null => {
        const all = allUnits(service)
        const wanted = name.toLowerCase()
        return all.find(unit => channelLabel(unit).toLowerCase() === wanted)
            ?? all.find(unit => channelLabel(unit).toLowerCase().includes(wanted) || wanted.includes(channelLabel(unit).toLowerCase()))
            ?? null
    }
    const revampOf = (unit: AudioUnitBoxAdapter): RevampDeviceBoxAdapter | null =>
        unit.audioEffects.mapOr(collection => collection.adapters(), [])
            .find((adapter): adapter is RevampDeviceBoxAdapter => adapter instanceof RevampDeviceBoxAdapter) ?? null
    const compressorOf = (unit: AudioUnitBoxAdapter): CompressorDeviceBoxAdapter | null =>
        unit.audioEffects.mapOr(collection => collection.adapters(), [])
            .find((adapter): adapter is CompressorDeviceBoxAdapter => adapter instanceof CompressorDeviceBoxAdapter) ?? null
    const masteringOf = (service: StudioService): MasteringDeviceBoxAdapter | null => {
        const output = outputUnit(service)
        if (output === null) {return null}
        return Option.wrap(output.box.mastering.pointerHub.incoming().at(0))
            .map(pointer => service.project.boxAdapters.adapterFor(asInstanceOf(pointer.box, MasteringDeviceBox), MasteringDeviceBoxAdapter))
            .unwrapOrNull()
    }
    // the device is inserted at the end of the channel's chain when it has none (previewed, one undo step)
    const ensureRevamp = (service: StudioService, unit: AudioUnitBoxAdapter): RevampDeviceBoxAdapter | null => {
        const existing = revampOf(unit)
        if (existing !== null) {return existing}
        const field = unit.audioEffectsField.unwrapOrNull()
        if (field === null) {return null}
        const box = service.project.api.insertEffect(field, EffectFactories.Revamp) as RevampDeviceBox
        return service.project.boxAdapters.adapterFor(box, RevampDeviceBoxAdapter)
    }
    const ensureCompressor = (service: StudioService, unit: AudioUnitBoxAdapter): CompressorDeviceBoxAdapter | null => {
        const existing = compressorOf(unit)
        if (existing !== null) {return existing}
        const field = unit.audioEffectsField.unwrapOrNull()
        if (field === null) {return null}
        const box = service.project.api.insertEffect(field, EffectFactories.Compressor) as CompressorDeviceBox
        return service.project.boxAdapters.adapterFor(box, CompressorDeviceBoxAdapter)
    }
    const ensureMastering = (service: StudioService): MasteringDeviceBoxAdapter | null => {
        const existing = masteringOf(service)
        if (existing !== null) {return existing}
        const output = outputUnit(service)
        if (output === null) {return null}
        const box = MasteringDeviceBox.create(service.project.boxGraph, UUID.generate(),
            box => box.host.refer(output.box.mastering))
        return service.project.boxAdapters.adapterFor(box, MasteringDeviceBoxAdapter)
    }
    const round1 = (value: number): number => Math.round(value * 10) / 10
    const round2 = (value: number): number => Math.round(value * 100) / 100
    // enabled Revamp bands only (a disabled band does nothing): frequency in Hz, gain in dB, Q as-is
    const revampBands = (adapter: RevampDeviceBoxAdapter): Record<string, unknown> => {
        const bands: Record<string, unknown> = {}
        const names = ["highPass", "lowShelf", "lowBell", "midBell", "highBell", "highShelf", "lowPass"] as const
        names.forEach(name => {
            const params = adapter.namedParameter[name]
            if (!params.enabled.getValue()) {return}
            const band: Record<string, unknown> = {f: Math.round(params.frequency.getValue())}
            if ("gain" in params) {band.g = round1(params.gain.getValue())}
            if ("q" in params) {band.q = round2(params.q.getValue())}
            bands[name] = band
        })
        return bands
    }
    const compressorState = (adapter: CompressorDeviceBoxAdapter): Record<string, unknown> => {
        const params = adapter.namedParameter
        return {
            threshold: round1(params.threshold.getValue()), ratio: round1(params.ratio.getValue()),
            attack: round1(params.attack.getValue()), release: Math.round(params.release.getValue()),
            makeup: round1(params.makeup.getValue())
        }
    }
    const masterSummary = (service: StudioService): unknown => {
        const adapter = masteringOf(service)
        if (adapter === null) {return {mastering: false}}
        const params = adapter.namedParameter
        return {
            mastering: true, reference: adapter.box.referenceName.getValue() || null,
            amount: Math.round(params.amount.getValue() * 100), gain: round1(params.gain.getValue()),
            ceiling: round1(params.ceiling.getValue()), width: Math.round(params.width.getValue() * 100),
            limiter: adapter.box.limiter.getValue(), enabled: adapter.box.enabled.getValue()
        }
    }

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
            mixer: allUnits(service).map(unit => {
                const revamp = revampOf(unit)
                const compressor = compressorOf(unit)
                return {
                    channel: channelLabel(unit), volumeDb: round1(unit.namedParameter.volume.getValue()),
                    pan: round2(unit.namedParameter.panning.getValue()),
                    ...(unit.isOutput ? {output: true} : {}),
                    effects: [
                        ...(revamp === null ? [] : [{revamp: revampBands(revamp)}]),
                        ...(compressor === null ? [] : [{compressor: compressorState(compressor)}])
                    ]
                }
            }),
            master: masterSummary(service),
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
    // "name current → target" (or "name already X" when it is already there); null when the action sets nothing here
    const changeNum = (name: string, target: number | undefined, current: number,
                       format: (value: number) => string, before: boolean): string | null => {
        if (target === undefined) {return null}
        return before
            ? current === target ? `${name} already ${format(current)}` : `${name} ${format(current)} → ${format(target)}`
            : `${name} → ${format(target)}`
    }
    const changeFlag = (name: string, target: boolean | undefined, current: boolean, before: boolean): string | null => {
        if (target === undefined) {return null}
        return before
            ? current === target ? `${name} already ${target ? "on" : "off"}` : `${name} ${current ? "on" : "off"} → ${target ? "on" : "off"}`
            : `${name} ${target ? "on" : "off"}`
    }
    const joinParts = (parts: ReadonlyArray<string | null>): string => parts.filter((part): part is string => part !== null).join("; ")
    // before/after parts for one EQ action; adapter null means the device is added by the action (targets only)
    const eqParts = (adapter: RevampDeviceBoxAdapter | null, action: Extract<AiModel.Action, { type: "set_eq" }>): string => {
        const parts: Array<string | null> = []
        const params = adapter?.namedParameter[action.band]
        parts.push(changeNum("freq", action.frequency, params?.frequency.getValue() ?? 0, AiModel.formatHz, adapter !== null))
        if (params !== undefined && "gain" in params) {
            parts.push(changeNum("gain", action.gain, params.gain.getValue(), AiModel.formatDb, true))
        } else if (action.gain !== undefined) {
            parts.push(`gain → ${AiModel.formatDb(action.gain)}`)
        }
        if (params !== undefined && "q" in params) {
            parts.push(changeNum("Q", action.q, params.q.getValue(), value => String(round2(value)), true))
        } else if (action.q !== undefined) {
            parts.push(`Q → ${round2(action.q)}`)
        }
        if (action.enabled !== undefined) {
            parts.push(changeFlag("band", action.enabled, params?.enabled.getValue() ?? false, adapter !== null))
        } else if (action.frequency !== undefined || action.gain !== undefined || action.q !== undefined) {
            // shaping a band turns it on (a fresh Revamp has every band off except the high-pass)
            if (adapter === null) {parts.push("band on")}
            else if (params?.enabled.getValue() === false) {parts.push("band off → on")}
        }
        return joinParts(parts)
    }
    const compParts = (adapter: CompressorDeviceBoxAdapter | null, action: Extract<AiModel.Action, { type: "set_compressor" }>): string => {
        const params = adapter?.namedParameter
        const before = adapter !== null
        return joinParts([
            changeNum("threshold", action.threshold, params?.threshold.getValue() ?? 0, AiModel.formatDb, before),
            changeNum("ratio", action.ratio, params?.ratio.getValue() ?? 1, value => `${round1(value)}:1`, before),
            changeNum("knee", action.knee, params?.knee.getValue() ?? 0, AiModel.formatDb, before),
            changeNum("attack", action.attack, params?.attack.getValue() ?? 0, value => `${Math.round(value)} ms`, before),
            changeNum("release", action.release, params?.release.getValue() ?? 0, value => `${Math.round(value)} ms`, before),
            changeNum("makeup", action.makeup, params?.makeup.getValue() ?? 0, AiModel.formatDb, before),
            changeNum("input", action.inputGain, params?.inputgain.getValue() ?? 0, AiModel.formatDb, before),
            changeNum("mix", action.mix, params?.mix.getValue() ?? 0, AiModel.formatPercent, before)
        ])
    }
    const masterParts = (adapter: MasteringDeviceBoxAdapter | null, action: Extract<AiModel.Action, { type: "set_master" }>): string => {
        const params = adapter?.namedParameter
        const before = adapter !== null
        return joinParts([
            changeNum("amount", action.amount, params?.amount.getValue() ?? 0, AiModel.formatPercent, before),
            changeNum("gain", action.gain, params?.gain.getValue() ?? 0, AiModel.formatDb, before),
            changeNum("ceiling", action.ceiling, params?.ceiling.getValue() ?? 0, value => AiModel.formatDb(value, 2), before),
            changeNum("width", action.width, params?.width.getValue() ?? 0, AiModel.formatPercent, before),
            changeFlag("limiter", action.limiter, adapter?.box.limiter.getValue() ?? true, before),
            changeFlag("mastering", action.enabled, adapter?.box.enabled.getValue() ?? true, before)
        ])
    }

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
            } else if (action.type === "set_channel") {
                const unit = channelFor(service, action.channel)
                if (unit === null) {lines.push({text: `${action.channel}: no such channel, skipped`, warn: true}); return}
                applicable = true
                lines.push({text: `→ ${channelLabel(unit)}: ${joinParts([
                    changeNum("volume", action.volumeDb, unit.namedParameter.volume.getValue(), AiModel.formatDb, true),
                    changeNum("pan", action.pan, unit.namedParameter.panning.getValue(), AiModel.formatPan, true)])}`})
            } else if (action.type === "set_eq") {
                const unit = channelFor(service, action.channel)
                if (unit === null) {lines.push({text: `${action.channel}: no such channel, skipped`, warn: true}); return}
                applicable = true
                const adapter = revampOf(unit)
                lines.push({text: adapter === null
                    ? `→ ${channelLabel(unit)}: + Revamp (new), ${AiModel.EqBandLabels[action.band]} ${eqParts(null, action)}`
                    : `→ ${channelLabel(unit)} · Revamp ${AiModel.EqBandLabels[action.band]}: ${eqParts(adapter, action)}`})
            } else if (action.type === "set_compressor") {
                const unit = channelFor(service, action.channel)
                if (unit === null) {lines.push({text: `${action.channel}: no such channel, skipped`, warn: true}); return}
                applicable = true
                const adapter = compressorOf(unit)
                lines.push({text: adapter === null
                    ? `→ ${channelLabel(unit)}: + Compressor (new), ${compParts(null, action)}`
                    : `→ ${channelLabel(unit)} · Compressor: ${compParts(adapter, action)}`})
            } else if (action.type === "set_master") {
                const adapter = masteringOf(service)
                applicable = true
                lines.push({text: adapter === null
                    ? `Master: + Mastering on output (new), ${masterParts(null, action)}`
                    : `Master: ${masterParts(adapter, action)}`})
                if ((adapter?.box.referenceName.getValue() ?? "") === "") {
                    lines.push({text: "No reference match yet — pick a profile in the Mastering panel and click Analyse to match it."})
                }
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

    export type Result = { applied: number, focus: NoteRegionBox | null, drums: boolean, mixer: boolean }
    // everything inside ONE editing.modify, so one ⌘Z undoes the whole answer
    export const apply = (service: StudioService, actions: ReadonlyArray<AiModel.Action>): Result => {
        const {project} = service
        let applied = 0
        let focus: NoteRegionBox | null = null
        let drums = false
        let mixer = false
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
                } else if (action.type === "set_channel") {
                    const unit = channelFor(service, action.channel)
                    if (unit === null) {continue}
                    if (action.volumeDb !== undefined) {unit.namedParameter.volume.setValue(action.volumeDb)}
                    if (action.pan !== undefined) {unit.namedParameter.panning.setValue(action.pan)}
                    mixer = true
                    applied++
                } else if (action.type === "set_eq") {
                    const unit = channelFor(service, action.channel)
                    if (unit === null) {continue}
                    const adapter = ensureRevamp(service, unit)
                    if (adapter === null) {continue}
                    const params = adapter.namedParameter[action.band]
                    if (action.enabled !== undefined) {params.enabled.setValue(action.enabled)}
                    else if (action.frequency !== undefined || action.gain !== undefined || action.q !== undefined) {
                        params.enabled.setValue(true)
                    }
                    if (action.frequency !== undefined) {params.frequency.setValue(action.frequency)}
                    if (action.gain !== undefined && "gain" in params) {params.gain.setValue(action.gain)}
                    if (action.q !== undefined && "q" in params) {params.q.setValue(action.q)}
                    mixer = true
                    applied++
                } else if (action.type === "set_compressor") {
                    const unit = channelFor(service, action.channel)
                    if (unit === null) {continue}
                    const adapter = ensureCompressor(service, unit)
                    if (adapter === null) {continue}
                    const params = adapter.namedParameter
                    if (action.threshold !== undefined) {params.threshold.setValue(action.threshold)}
                    if (action.ratio !== undefined) {params.ratio.setValue(action.ratio)}
                    if (action.knee !== undefined) {params.knee.setValue(action.knee)}
                    if (action.attack !== undefined) {params.attack.setValue(action.attack)}
                    if (action.release !== undefined) {params.release.setValue(action.release)}
                    if (action.makeup !== undefined) {params.makeup.setValue(action.makeup)}
                    if (action.inputGain !== undefined) {params.inputgain.setValue(action.inputGain)}
                    if (action.mix !== undefined) {params.mix.setValue(action.mix)}
                    mixer = true
                    applied++
                } else if (action.type === "set_master") {
                    const adapter = ensureMastering(service)
                    if (adapter === null) {continue}
                    const params = adapter.namedParameter
                    if (action.amount !== undefined) {params.amount.setValue(action.amount)}
                    if (action.gain !== undefined) {params.gain.setValue(action.gain)}
                    if (action.ceiling !== undefined) {params.ceiling.setValue(action.ceiling)}
                    if (action.width !== undefined) {params.width.setValue(action.width)}
                    if (action.limiter !== undefined) {adapter.box.limiter.setValue(action.limiter)}
                    if (action.enabled !== undefined) {adapter.box.enabled.setValue(action.enabled)}
                    mixer = true
                    applied++
                }
            }
        })
        return {applied, focus, drums, mixer}
    }

    export const reveal = (service: StudioService, result: Result): void => {
        if (result.mixer && result.focus === null) {LogicViews.openMixerScreen(service); return}
        if (result.focus === null || !result.focus.isAttached()) {return}
        LogicViews.openChannelRack(service, result.focus, result.drums ? "step-sequencer" : "piano-roll")
    }
}
