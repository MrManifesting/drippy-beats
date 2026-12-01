import {SampleAnalysis} from "./SampleAnalysis"

// Drippy Beats (AGPL-3.0-or-later): turns onsets or a beat grid into slices, and slices into a replay pattern
export namespace ChopPlanner {
    export type Mode = "transients" | "grid" | "equal"
    export const MaxSlices = 16
    export const FirstNote = 36 // C1, the first pad
    export const Quarter = 960   // openDAW PPQN per quarter note

    export interface Slice {readonly start: number, readonly end: number}
    export interface Options {
        readonly mode: Mode
        readonly duration: number
        readonly onsets?: ReadonlyArray<SampleAnalysis.Onset>
        readonly bpm?: number           // sample tempo, needed for "grid"
        readonly beatsPerSlice?: number // grid: 0.25 = 1/16, 0.5 = 1/8, 1 = 1/4, 4 = 1 bar
        readonly count?: number         // equal
        readonly offset?: number        // grid: where beat 1 is (seconds)
        readonly maxSlices?: number
        readonly minLength?: number
    }

    export const GridChoices: ReadonlyArray<{label: string, beats: number}> = [
        {label: "1/16", beats: 0.25}, {label: "1/8", beats: 0.5}, {label: "1/4 (beat)", beats: 1},
        {label: "1/2 bar", beats: 2}, {label: "1 bar", beats: 4}
    ]

    export const plan = (options: Options): Array<Slice> => {
        const {mode, duration} = options
        const max = Math.max(1, Math.min(MaxSlices, options.maxSlices ?? MaxSlices))
        const minLength = options.minLength ?? 0.05
        if (!(duration > 0)) {return []}
        let starts: Array<number>
        if (mode === "transients") {
            const onsets = (options.onsets ?? []).filter(onset => onset.time < duration - minLength)
            // keep the strongest hits when there are too many, then restore time order
            const kept = onsets.length > max
                ? [...onsets].sort((a, b) => b.strength - a.strength).slice(0, max)
                : [...onsets]
            starts = kept.map(onset => onset.time).sort((a, b) => a - b)
            if (starts.length === 0) {starts = [0]}
        } else if (mode === "grid") {
            const bpm = options.bpm ?? 0
            if (!(bpm > 0)) {return []}
            const step = (options.beatsPerSlice ?? 1) * 60 / bpm
            const offset = Math.max(0, options.offset ?? 0)
            starts = []
            for (let t = offset; t < duration - minLength && starts.length < max; t += step) {starts.push(t)}
        } else {
            const count = Math.max(1, Math.min(max, Math.round(options.count ?? 8)))
            starts = Array.from({length: count}, (_, i) => i * duration / count)
        }
        // merge starts closer than minLength
        const merged: Array<number> = []
        for (const start of starts) {
            if (merged.length === 0 || start - merged[merged.length - 1] >= minLength) {merged.push(start)}
        }
        return merged.slice(0, max).map((start, i) => ({start, end: merged[i + 1] ?? duration}))
    }

    // a note per slice that replays the sample in its original rhythm at the sample tempo
    export interface Hit {readonly position: number, readonly duration: number, readonly pitch: number}
    export const pattern = (slices: ReadonlyArray<Slice>, bpm: number): Array<Hit> => {
        if (slices.length === 0) {return []}
        const pulsesPerSecond = (bpm > 0 ? bpm : 120) / 60 * Quarter
        const origin = slices[0].start
        return slices.map((slice, i) => {
            const position = Math.round((slice.start - origin) * pulsesPerSecond)
            const end = Math.round((slice.end - origin) * pulsesPerSecond)
            return {position, duration: Math.max(Quarter / 16, end - position), pitch: FirstNote + i}
        })
    }

    // the pattern length rounded up to whole bars (4/4)
    export const barsFor = (hits: ReadonlyArray<Hit>): number => {
        const last = hits.reduce((end, hit) => Math.max(end, hit.position + hit.duration), 0)
        return Math.max(1, Math.ceil(last / (Quarter * 4) - 1e-6))
    }

    // Sample tempo vs project tempo: read the sample at double or half speed only when that lands within 15%
    // of the project tempo and the plain reading does not (a 70 BPM loop in a 140 beat, not a 92 one)
    export const tempoMatch = (sampleBpm: number, projectBpm: number): {bpm: number, ratio: number, octave: number} => {
        if (!(sampleBpm > 0) || !(projectBpm > 0)) {return {bpm: sampleBpm, ratio: 1, octave: 1}}
        const close = (ratio: number) => Math.abs(Math.log(ratio)) <= Math.log(1.15)
        const plain = {bpm: sampleBpm, ratio: projectBpm / sampleBpm, octave: 1}
        if (close(plain.ratio)) {return plain}
        for (const octave of [2, 0.5]) {
            const bpm = sampleBpm * octave
            if (close(projectBpm / bpm)) {return {bpm, ratio: projectBpm / bpm, octave}}
        }
        return plain
    }

    // semitones to move a sample in key `from` into the project key `to` (relative major/minor counts as a match)
    export const keyShift = (from: {root: number, minor: boolean}, to: {root: number, minor: boolean}): number => {
        let target = to.root
        if (from.minor !== to.minor) {target = to.minor ? to.root + 3 : to.root + 9}
        const shift = (((target - from.root) % 12) + 12) % 12
        return shift > 6 ? shift - 12 : shift
    }

    // openDAW key track: scale bitmask -> minor?
    export const MajorMask = 2741
    export const MinorMask = 1453
    export const isMinorMask = (mask: number): boolean => mask === MinorMask || ((mask & 8) !== 0 && (mask & 16) === 0)
}
