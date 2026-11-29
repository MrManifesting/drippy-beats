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
}
