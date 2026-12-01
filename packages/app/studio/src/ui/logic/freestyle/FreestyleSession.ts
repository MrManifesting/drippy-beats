import {BarStats} from "./AutoComp"
import {asInstanceOf, isInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {PPQN, ppqn, TimeBase} from "@opendaw/lib-dsp"
import {
    AudioFileBox,
    AudioRegionBox,
    AudioUnitBox,
    NoteRegionBox,
    TrackBox,
    ValueEventCollectionBox
} from "@opendaw/studio-boxes"
import {AudioUnitType} from "@opendaw/studio-enums"
import {InstrumentFactories, TrackType} from "@opendaw/studio-adapters"
import {CaptureAudio, Project} from "@opendaw/studio-core"

// Freestyle mode, the model: a vocal track that records over the looped beat, one take per loop pass or per press,
// and a comp built from slices of the takes. Everything is ordinary project data (regions on tracks of one audio
// unit), so undo, saving, the arrangement and live rooms all keep working. The recording itself is openDAW's.
export namespace FreestyleSession {
    export const VocalLabel = "Freestyle Vocals"
    export const CompPrefix = "Comp · "
    export const VocalAuxLabels = ["Vocal Reverb", "Vocal Delay"]

    export type Take = {
        readonly region: AudioRegionBox
        readonly track: TrackBox
        readonly label: string
        readonly muted: boolean
        readonly start: ppqn
        readonly end: ppqn
    }

    // ---- labels and units

    export const unitLabel = (unit: AudioUnitBox): string => {
        const input = unit.input.pointerHub.incoming().at(0)?.box as unknown as { label?: { getValue(): string } }
        return input?.label?.getValue() ?? ""
    }

    export const isVocalUnit = (unit: AudioUnitBox): boolean => unitLabel(unit).startsWith(VocalLabel)
    export const isVocalSide = (unit: AudioUnitBox): boolean =>
        isVocalUnit(unit) || VocalAuxLabels.includes(unitLabel(unit))

    export const audioUnits = (project: Project): ReadonlyArray<AudioUnitBox> =>
        project.rootBox.audioUnits.pointerHub.incoming().map(({box}) => asInstanceOf(box, AudioUnitBox))

    // in a live room every singer gets a track of their own: arming is per browser, the tracks are shared
    export const vocalLabelFor = (userName: string | null): string =>
        userName === null || userName.trim() === "" ? VocalLabel : `${VocalLabel} (${userName.trim()})`

    export const findVocal = (project: Project, label: string = VocalLabel): AudioUnitBox | undefined =>
        audioUnits(project).find(unit => unitLabel(unit) === label)

    export const ensureVocal = (project: Project, label: string = VocalLabel): AudioUnitBox => {
        const existing = findVocal(project, label)
        if (existing !== undefined) {return existing}
        return project.editing.modify(() => {
            const {audioUnitBox} = project.api.createInstrument(InstrumentFactories.Tape, {name: label})
            return audioUnitBox
        }).unwrap("Could not create the vocal track")
    }

    export const captureOf = (project: Project, unit: AudioUnitBox): Option<CaptureAudio> =>
        project.captureDevices.audio(unit.address.uuid)

    // arms the vocal track only, a mono mic by default
    export const arm = (project: Project, unit: AudioUnitBox): Option<CaptureAudio> => {
        const capture = captureOf(project, unit)
        capture.ifSome(capture => {
            if (capture.requestChannels.isEmpty()) {
                project.editing.modify(() => capture.requestChannels = 1, false)
            }
            project.captureDevices.allCaptures()
                .filter(other => other !== capture && other.armed.getValue())
                .forEach(other => other.armed.setValue(false))
            capture.armed.setValue(true)
        })
        return capture
    }

    // ---- loop and beat

    export type Beat = { readonly key: string, readonly label: string, readonly position: ppqn }

    // the patterns on the beat's tracks (Channel Rack patterns, the 808 line...), each a place to loop
    export const beats = (project: Project): ReadonlyArray<Beat> => {
        const result: Array<Beat> = [{key: "current", label: "Current loop", position: -1}]
        const seen = new Set<string>()
        for (const unit of audioUnits(project)) {
            if (isVocalSide(unit) || unit.type.getValue() !== AudioUnitType.Instrument) {continue}
            for (const {box: track} of unit.tracks.pointerHub.incoming()) {
                for (const {box} of asInstanceOf(track, TrackBox).regions.pointerHub.incoming()) {
                    if (!isInstanceOf(box, NoteRegionBox) && !isInstanceOf(box, AudioRegionBox)) {continue}
                    const position = box.position.getValue()
                    const name = box.label.getValue() || unitLabel(unit)
                    const key = `${name}@${position}`
                    if (seen.has(key)) {continue}
                    seen.add(key)
                    const bar = Math.floor(position / PPQN.Bar) + 1
                    result.push({key, label: `${name} · ${unitLabel(unit)} (bar ${bar})`, position})
                }
            }
        }
        return result
    }

    export const loopBars = (project: Project): number => {
        const {from, to} = project.timelineBox.loopArea
        return Math.max(1, Math.round((to.getValue() - from.getValue()) / PPQN.Bar))
    }

    export const setLoop = (project: Project, start: ppqn, bars: number): void => {
        const from = Math.max(0, Math.floor(start / PPQN.Bar) * PPQN.Bar)
        const {loopArea} = project.timelineBox
        project.editing.modify(() => {
            loopArea.from.setValue(from)
            loopArea.to.setValue(from + bars * PPQN.Bar)
            loopArea.enabled.setValue(true)
        })
    }

    export const loopRange = (project: Project): [ppqn, ppqn] => {
        const {from, to} = project.timelineBox.loopArea
        return [from.getValue(), to.getValue()]
    }

    // ---- takes

    const audioRegionsOf = (unit: AudioUnitBox): Array<{ region: AudioRegionBox, track: TrackBox }> => {
        const result: Array<{ region: AudioRegionBox, track: TrackBox }> = []
        for (const {box: trackBox} of unit.tracks.pointerHub.incoming()) {
            const track = asInstanceOf(trackBox, TrackBox)
            for (const {box} of track.regions.pointerHub.incoming()) {
                if (isInstanceOf(box, AudioRegionBox)) {result.push({region: box, track})}
            }
        }
        return result
    }

    const coverage = (project: Project, region: AudioRegionBox): [ppqn, ppqn] => {
        const start = region.position.getValue()
        if (region.timeBase.getValue() !== TimeBase.Seconds) {return [start, start + region.duration.getValue()]}
        const seconds = project.tempoMap.ppqnToSeconds(start)
        return [start, project.tempoMap.secondsToPPQN(seconds + region.duration.getValue())]
    }

    export const isComp = (region: AudioRegionBox): boolean => region.label.getValue().startsWith(CompPrefix)

    export const takes = (project: Project, unit: AudioUnitBox): ReadonlyArray<Take> =>
        audioRegionsOf(unit)
            .filter(({region}) => !isComp(region))
            .map(({region, track}) => {
                const [start, end] = coverage(project, region)
                return {region, track, label: region.label.getValue(), muted: region.mute.getValue(), start, end}
            })
            .sort((a, b) => takeNumber(a.label) - takeNumber(b.label) || a.start - b.start)

    export const compRegions = (unit: AudioUnitBox): ReadonlyArray<AudioRegionBox> =>
        audioRegionsOf(unit).filter(({region}) => isComp(region)).map(({region}) => region)

    const takeNumber = (label: string): number => {
        const match = /^Take (\d+)/.exec(label)
        return match === null ? 1e9 : parseInt(match[1])
    }

    export const rename = (project: Project, take: Take, name: string): void => {
        const label = name.trim()
        if (label.length === 0 || label.startsWith(CompPrefix)) {return}
        project.editing.modify(() => take.region.label.setValue(label))
    }

    export const setMuted = (project: Project, region: AudioRegionBox, muted: boolean): void => {
        project.editing.modify(() => region.mute.setValue(muted))
    }

    export const remove = (project: Project, take: Take): void => {
        project.editing.modify(() => take.region.delete())
    }

    // hear one take alone over the beat
    export const solo = (project: Project, unit: AudioUnitBox, take: Take): void => {
        project.editing.modify(() => {
            for (const other of takes(project, unit)) {other.region.mute.setValue(other.region !== take.region)}
            for (const comp of compRegions(unit)) {comp.mute.setValue(true)}
        })
    }

    // hear the comp: every take muted, the comp audible
    export const listenComp = (project: Project, unit: AudioUnitBox): void => {
        project.editing.modify(() => {
            for (const take of takes(project, unit)) {take.region.mute.setValue(true)}
            for (const comp of compRegions(unit)) {comp.mute.setValue(false)}
        })
    }

    // before a new take: silence the comp, so the singer hears only the beat
    export const muteComp = (project: Project, unit: AudioUnitBox): void => {
        const comps = compRegions(unit).filter(comp => !comp.mute.getValue())
        if (comps.length === 0) {return}
        project.editing.modify(() => comps.forEach(comp => comp.mute.setValue(true)))
    }

    // ---- comping

    export const cellLength = (bars: number): ppqn =>
        bars <= 2 ? PPQN.Quarter / 2 : bars <= 8 ? PPQN.Quarter : PPQN.Quarter * 2

    export type Cells = Array<AudioRegionBox | null>

    // reads the comp back from the comp regions: a slice belongs to the take it was cut from (same file, same offset)
    export const readCells = (project: Project, unit: AudioUnitBox): Cells => {
        const [from, to] = loopRange(project)
        const cell = cellLength(Math.round((to - from) / PPQN.Bar))
        const count = Math.max(1, Math.round((to - from) / cell))
        const cells: Cells = new Array(count).fill(null)
        const all = takes(project, unit)
        for (const comp of compRegions(unit)) {
            const file = comp.file.targetVertex.unwrapOrNull()?.box
            const position = comp.position.getValue()
            const owner = all.find(take => take.region.file.targetVertex.unwrapOrNull()?.box === file
                && position >= take.start - 1 && position < take.end
                && Math.abs(take.region.waveformOffset.getValue()
                    + project.tempoMap.intervalToSeconds(take.start, position)
                    - comp.waveformOffset.getValue()) < 0.002)
            if (owner === undefined) {continue}
            const [start, end] = coverage(project, comp)
            for (let index = 0; index < count; index++) {
                const middle = from + (index + 0.5) * cell
                if (middle >= start && middle < end) {cells[index] = owner.region}
            }
        }
        return cells
    }

    const FadePpqn = 24 // about 10 ms at 140 bpm: no clicks at the cuts

    // rebuilds the comp regions from the cell choices: one region per run of cells from the same take
    export const writeCells = (project: Project, unit: AudioUnitBox, cells: Cells): void => {
        const [from, to] = loopRange(project)
        const cell = Math.max(1, Math.round((to - from) / cells.length))
        const all = takes(project, unit)
        project.editing.modify(() => {
            for (const comp of compRegions(unit)) {comp.delete()}
            if (cells.every(choice => choice === null)) {return}
            const track = compTrack(project, unit)
            let index = 0
            while (index < cells.length) {
                const choice = cells[index]
                let end = index + 1
                while (end < cells.length && cells[end] === choice) {end++}
                const take = all.find(take => take.region === choice)
                if (take !== undefined) {
                    const start = Math.max(take.start, from + index * cell)
                    const stop = Math.min(take.end, from + end * cell)
                    if (stop - start > 1) {slice(project, track, take, Math.ceil(start), Math.floor(stop))}
                }
                index = end
            }
            for (const other of all) {other.region.mute.setValue(true)}
        })
    }

    const slice = (project: Project, track: TrackBox, take: Take, start: ppqn, stop: ppqn): void => {
        const {tempoMap, boxGraph} = project
        const file = take.region.file.targetVertex.unwrap("take has no file").box
        const seconds = tempoMap.intervalToSeconds(start, stop)
        const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
        AudioRegionBox.create(boxGraph, UUID.generate(), box => {
            box.file.refer(asInstanceOf(file, AudioFileBox))
            box.events.refer(events.owners)
            box.regions.refer(track.regions)
            box.timeBase.setValue(TimeBase.Seconds)
            box.position.setValue(start)
            box.duration.setValue(seconds)
            box.loopDuration.setValue(seconds)
            box.waveformOffset.setValue(take.region.waveformOffset.getValue() + tempoMap.intervalToSeconds(take.start, start))
            box.label.setValue(`${CompPrefix}${take.label}`)
            box.hue.setValue(150)
            box.gain.setValue(take.region.gain.getValue())
            box.fading.in.setValue(Math.min(FadePpqn, (stop - start) / 4))
            box.fading.out.setValue(Math.min(FadePpqn, (stop - start) / 4))
        })
    }

    // the comp lives on its own track below the takes
    const compTrack = (project: Project, unit: AudioUnitBox): TrackBox => {
        const tracks = unit.tracks.pointerHub.incoming().map(({box}) => asInstanceOf(box, TrackBox))
        const empty = tracks
            .filter(track => track.type.getValue() === TrackType.Audio && track.regions.pointerHub.isEmpty())
            .sort((a, b) => b.index.getValue() - a.index.getValue())
            .at(0)
        return empty ?? project.api.createAudioTrack(unit)
    }

    // the take a cell would use when the comp is empty: the newest take that covers it
    export const defaultCells = (project: Project, unit: AudioUnitBox, count: number): Cells => {
        const [from, to] = loopRange(project)
        const cell = (to - from) / count
        const all = takes(project, unit)
        return new Array(count).fill(null).map((_, index) => {
            const middle = from + (index + 0.5) * cell
            const covering = all.filter(take => middle >= take.start && middle < take.end)
            return covering.at(-1)?.region ?? null
        })
    }

    // ---- loudness per cell, to see where the words are

    export const cellLevels = (project: Project, take: Take, count: number): ReadonlyArray<number> => {
        const [from, to] = loopRange(project)
        const cell = (to - from) / count
        const file = take.region.file.targetVertex.unwrapOrNull()?.box
        if (file === undefined) {return new Array(count).fill(0)}
        const data = project.env.sampleManager.getOrCreate(file.address.uuid).data
        if (data.isEmpty()) {return new Array(count).fill(0)}
        const audio = data.unwrap()
        const {sampleRate, frames, numberOfFrames} = audio
        const levels: Array<number> = []
        for (let index = 0; index < count; index++) {
            const a = from + index * cell, b = a + cell
            if (b <= take.start || a >= take.end) {levels.push(0); continue}
            const s0 = take.region.waveformOffset.getValue() + project.tempoMap.intervalToSeconds(take.start, Math.max(a, take.start))
            const s1 = s0 + project.tempoMap.intervalToSeconds(Math.max(a, take.start), Math.min(b, take.end))
            const f0 = Math.max(0, Math.floor(s0 * sampleRate)), f1 = Math.min(numberOfFrames, Math.floor(s1 * sampleRate))
            let sum = 0
            const channel = frames[0]
            const stride = Math.max(1, Math.floor((f1 - f0) / 512))
            let n = 0
            for (let f = f0; f < f1; f += stride) {sum += channel[f] * channel[f]; n++}
            levels.push(n === 0 ? 0 : Math.sqrt(sum / n))
        }
        return levels
    }

    // ---- per-bar measurements for the auto-comp (see AutoComp.ts)

    export const barStats = (project: Project, take: Take, bars: number): ReadonlyArray<BarStats> => {
        const [from, to] = loopRange(project)
        const bar = (to - from) / Math.max(1, bars)
        const file = take.region.file.targetVertex.unwrapOrNull()?.box
        const empty = (covered: boolean): BarStats => ({rms: 0, peak: 0, clipped: 0, active: 0, covered})
        const data = file === undefined ? null : project.env.sampleManager.getOrCreate(file.address.uuid).data
        const stats: Array<BarStats> = []
        for (let index = 0; index < bars; index++) {
            const a = from + index * bar, b = a + bar
            // a take counts for a bar when it recorded at least half of it
            const overlap = Math.min(b, take.end) - Math.max(a, take.start)
            const covered = overlap >= bar * 0.5
            if (!covered || data === null || data.isEmpty()) {
                stats.push(empty(covered))
                continue
            }
            const audio = data.unwrap()
            const {sampleRate, frames, numberOfFrames} = audio
            const s0 = take.region.waveformOffset.getValue() + project.tempoMap.intervalToSeconds(take.start, Math.max(a, take.start))
            const s1 = s0 + project.tempoMap.intervalToSeconds(Math.max(a, take.start), Math.min(b, take.end))
            const f0 = Math.max(0, Math.floor(s0 * sampleRate)), f1 = Math.min(numberOfFrames, Math.floor(s1 * sampleRate))
            const gain = Math.pow(10, take.region.gain.getValue() / 20)
            const channel = frames[0]
            const blocks = 16, blockSize = Math.max(1, Math.floor((f1 - f0) / blocks))
            let sum = 0, n = 0, peak = 0, clipped = 0, active = 0
            for (let block = 0; block < blocks; block++) {
                let blockSum = 0, blockN = 0
                const end = Math.min(f1, f0 + (block + 1) * blockSize)
                for (let f = f0 + block * blockSize; f < end; f += 2) {
                    const raw = Math.abs(channel[f])
                    if (raw >= 0.98) {clipped++}
                    const value = raw * gain
                    if (value > peak) {peak = value}
                    blockSum += value * value
                    blockN++
                }
                if (blockN > 0) {
                    sum += blockSum
                    n += blockN
                    if (Math.sqrt(blockSum / blockN) > 0.01) {active++} // about -40 dBFS
                }
            }
            stats.push({rms: n === 0 ? 0 : Math.sqrt(sum / n), peak, clipped: n === 0 ? 0 : clipped / n, active: active / blocks, covered})
        }
        return stats
    }
}
