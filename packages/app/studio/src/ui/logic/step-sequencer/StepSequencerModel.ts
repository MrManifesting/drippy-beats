import {DefaultObservableValue, int, isDefined} from "@opendaw/lib-std"
import {MidiKeys, ppqn, PPQN} from "@opendaw/lib-dsp"

/**
 * Pure helpers for the step sequencer. The sequencer has no data of its own: every step is a note event in the
 * region's (or clip's) note collection, exactly what the piano roll edits, so both views always stay in sync.
 */
export namespace StepSequencerModel {
    export type EditorMode = "piano-roll" | "step-sequencer"
    // which view the editor area shows for note regions (Ctrl/⌘+U or the editor tab bar switch it)
    export const editorMode = new DefaultObservableValue<EditorMode>("piano-roll")

    export type Resolution = { readonly label: string, readonly pulses: ppqn }
    export const Resolutions: ReadonlyArray<Resolution> = [
        {label: "1/4", pulses: PPQN.Quarter},
        {label: "1/8", pulses: PPQN.Quarter / 2},
        {label: "1/8T", pulses: PPQN.Quarter / 3},
        {label: "1/16", pulses: PPQN.SemiQuaver},
        {label: "1/16T", pulses: PPQN.Quarter / 6},
        {label: "1/32", pulses: PPQN.SemiQuaver / 2}
    ]
    export const DefaultResolution: ppqn = PPQN.SemiQuaver
    export const DefaultSteps: int = 16
    export const StepCounts: ReadonlyArray<int> = [4, 6, 8, 12, 16, 24, 32, 48, 64]
    export const DefaultVelocity = 0.8

    export type StepNote = {
        readonly position: ppqn
        readonly pitch: int
        readonly velocity: number
        readonly chance: int
    }

    export const stepOf = (position: ppqn, resolution: ppqn): int => Math.floor(position / resolution)

    // the pattern length that best matches an existing loop: whole steps at the given resolution
    export const stepsFor = (loopDuration: ppqn, resolution: ppqn): int => {
        const steps = Math.round(loopDuration / resolution)
        return steps >= 1 && steps <= 128 ? steps : DefaultSteps
    }

    // the resolution an existing pattern most likely uses (the coarsest grid every note sits on)
    export const guessResolution = (positions: ReadonlyArray<ppqn>): ppqn => {
        const candidates = [...Resolutions].sort((a, b) => b.pulses - a.pulses)
        const fit = candidates.find(({pulses}) => pulses <= DefaultResolution * 2
            && positions.every(position => Math.abs(position / pulses - Math.round(position / pulses)) < 1e-6))
        return isDefined(fit) && positions.length > 0 ? Math.min(fit.pulses, DefaultResolution) : DefaultResolution
    }

    export const pitchName = (pitch: int): string => MidiKeys.toFullString(pitch)

    // cell lookup: "pitch:step" → strongest velocity in that cell
    export const cellsOf = (notes: Iterable<StepNote>, resolution: ppqn, steps: int): Map<string, StepNote> => {
        const cells = new Map<string, StepNote>()
        for (const note of notes) {
            const step = stepOf(note.position, resolution)
            if (step < 0 || step >= steps) {continue}
            const key = `${note.pitch}:${step}`
            const existing = cells.get(key)
            if (!isDefined(existing) || existing.velocity < note.velocity) {cells.set(key, note)}
        }
        return cells
    }

    // A row is muted when it has notes and all of them have chance 0 (they never play)
    export const isRowMuted = (notes: ReadonlyArray<StepNote>, pitch: int): boolean => {
        const row = notes.filter(note => note.pitch === pitch)
        return row.length > 0 && row.every(note => note.chance === 0)
    }

    export const clampVelocity = (value: number): number => Math.max(0.01, Math.min(1.0, value))

    // ---------- graph lanes (FL Studio's Channel Rack graph editor) ----------
    // Each lane edits one property of the notes on the selected row, per step. Values are shown as 0…1 bars.
    export type Lane = "velocity" | "fine" | "release" | "chance" | "ratchet"
    export type LaneNote = {
        readonly velocity: number, readonly cent: number, readonly duration: ppqn, readonly chance: int, readonly playCount: int
    }
    export type LaneInfo = {
        readonly label: string, readonly tip: string, readonly bipolar: boolean
        readonly read: (note: LaneNote, resolution: ppqn) => number // → 0…1
        readonly write: (value: number, resolution: ppqn) => Partial<{ velocity: number, cent: number, duration: ppqn, chance: int, playCount: int }>
        readonly reset: number // the value a right-click restores (0…1)
        readonly format: (note: LaneNote, resolution: ppqn) => string
    }
    const clamp01 = (value: number): number => Math.max(0.0, Math.min(1.0, value))
    export const MinRelease = 0.1 // gate length in steps
    export const MaxRelease = 4.0
    export const MaxRatchet = 8
    export const Lanes: Readonly<Record<Lane, LaneInfo>> = {
        velocity: {
            label: "Velocity", tip: "Step velocity", bipolar: false, reset: DefaultVelocity,
            read: note => note.velocity, write: value => ({velocity: clampVelocity(value)}),
            format: note => `${Math.round(note.velocity * 100)}%`
        },
        fine: {
            label: "Fine pitch", tip: "Step fine pitch", bipolar: true, reset: 0.5,
            read: note => clamp01((note.cent + 50.0) / 100.0),
            write: value => ({cent: Math.round((clamp01(value) - 0.5) * 100.0)}),
            format: note => `${note.cent > 0 ? "+" : ""}${Math.round(note.cent)} ct`
        },
        release: {
            label: "Release (length)", tip: "Step release", bipolar: false,
            reset: (1.0 - MinRelease) / (MaxRelease - MinRelease),
            read: (note, resolution) => clamp01((note.duration / resolution - MinRelease) / (MaxRelease - MinRelease)),
            write: (value, resolution) => ({
                duration: Math.max(1, Math.round(resolution * (MinRelease + clamp01(value) * (MaxRelease - MinRelease))))
            }),
            format: (note, resolution) => `${(note.duration / resolution).toFixed(2)} steps`
        },
        chance: {
            label: "Chance", tip: "Step chance", bipolar: false, reset: 1.0,
            read: note => note.chance / 100.0, write: value => ({chance: Math.round(clamp01(value) * 100)}),
            format: note => `${note.chance}%`
        },
        ratchet: {
            label: "Ratchet (rolls)", tip: "Step ratchet", bipolar: false, reset: 0.0,
            read: note => (note.playCount - 1) / (MaxRatchet - 1),
            write: value => ({playCount: 1 + Math.round(clamp01(value) * (MaxRatchet - 1))}),
            format: note => `×${note.playCount}`
        }
    }

    // ---------- polymeter ----------
    // A row shorter than the pattern repeats its first `rowSteps` steps until the pattern ends (FL/Elektron-style
    // polymeter). The repeats are written as real notes, so playback, export and the piano roll all hear them.
    export type SourceNote = { readonly position: ppqn }
    export const repeatsOf = <N extends SourceNote>(source: ReadonlyArray<N>, rowSteps: int, steps: int, resolution: ppqn)
        : ReadonlyArray<{ note: N, position: ppqn }> => {
        if (rowSteps <= 0 || rowSteps >= steps) {return []}
        const span = rowSteps * resolution
        const end = steps * resolution
        const result: Array<{ note: N, position: ppqn }> = []
        for (let offset = span; offset < end; offset += span) {
            for (const note of source) {
                if (note.position < 0 || note.position >= span) {continue}
                const position = note.position + offset
                if (position < end) {result.push({note, position})}
            }
        }
        return result
    }
    // the step a click on a repeated (echo) cell edits
    export const sourceStepOf = (step: int, rowSteps: int, steps: int): int =>
        rowSteps > 0 && rowSteps < steps ? step % rowSteps : step
}
