import {clamp, int, unitValue} from "@opendaw/lib-std"
import {Harmony, PPQN, ppqn} from "@opendaw/lib-dsp"
import {ScaleConfig} from "./ScaleConfig.ts"

// FL-style piano roll tools: pure note transforms. They only compute new
// positions, durations and velocities; the menu applies them to real notes
// in one editing.modify, so the engine, saving, export and collaboration are
// untouched and every tool is a single undo step.

// A 64th note at 960 PPQN: the stagger between chord tones for Strum.
export const StrumStep: ppqn = PPQN.fromSignature(1, 64)

export type ToolNote = Readonly<{
    position: ppqn
    pitch: int
    duration: ppqn
    velocity: unitValue
}>

// Snap to Scale: the nearest pitch in the editor scale (ties prefer the lower
// note, like Harmony.quantise). A no-op when snap is off or the scale is
// chromatic ("No Scale"), so existing behaviour is unchanged by default.
export const snapPitchToScale = (pitch: int, scale: ScaleConfig): int => {
    if (!scale.snap || scale.isEmpty()) {return pitch}
    return Harmony.quantise(pitch, {root: scale.key, bits: scale.bits})
}

// Chop: split one note into equal pieces at the snap grid. Returns the pieces
// as {position, duration} pairs; the last piece keeps the remainder.
export const chopNote = (note: Pick<ToolNote, "position" | "duration">, grid: ppqn): ReadonlyArray<{position: ppqn, duration: ppqn}> => {
    if (grid <= 0 || note.duration <= grid) {return [{position: note.position, duration: note.duration}]}
    const count = Math.ceil(note.duration / grid)
    const pieces: Array<{position: ppqn, duration: ppqn}> = []
    for (let index = 0; index < count; index++) {
        const position = note.position + index * grid
        pieces.push({position, duration: Math.min(grid, note.position + note.duration - position)})
    }
    return pieces
}

// Strum: stagger notes that start together. Within each same-position group
// the tones are ordered low to high and each starts one step after the
// previous. Returns the new positions in the input order.
export const strumPositions = (notes: ReadonlyArray<Pick<ToolNote, "position" | "pitch">>, step: ppqn = StrumStep): ReadonlyArray<ppqn> => {
    const positions: Array<ppqn> = notes.map(note => note.position)
    const groups = new Map<ppqn, Array<int>>()
    notes.forEach((note, index) => {
        const group = groups.get(note.position)
        if (group === undefined) {groups.set(note.position, [index])} else {group.push(index)}
    })
    for (const indices of groups.values()) {
        if (indices.length < 2) {continue}
        indices.sort((a, b) => notes[a].pitch - notes[b].pitch)
        indices.forEach((index, order) => {positions[index] = notes[index].position + order * step})
    }
    return positions
}

// Arpeggiate: turn the notes into a run. Ordered by start, then pitch, each
// note starts one step after the previous and is shortened to the step so the
// run stays clean. Returns the notes in the run order.
export const arpeggiateNotes = (notes: ReadonlyArray<ToolNote>, step: ppqn): ReadonlyArray<ToolNote> => {
    if (notes.length === 0 || step <= 0) {return [...notes]}
    const origin = notes.reduce((min, note) => Math.min(min, note.position), Number.MAX_SAFE_INTEGER)
    return [...notes]
        .sort((a, b) => a.position - b.position || a.pitch - b.pitch)
        .map((note, index) => ({
            ...note,
            position: origin + index * step,
            duration: Math.max(1, Math.min(note.duration, step))
        }))
}

// Velocity ramp: a linear ramp across the notes in the given order, the first
// note gets `from`, the last gets `to`. A single note gets `to`.
export const rampVelocities = (count: int, from: unitValue, to: unitValue): ReadonlyArray<unitValue> => {
    if (count <= 0) {return []}
    if (count === 1) {return [to]}
    return Array.from({length: count}, (_, index) => from + (to - from) * (index / (count - 1)))
}

const mulberry32 = (seed: int): (() => number) => {
    let state = seed >>> 0
    return () => {
        state = (state + 0x6D2B79F5) >>> 0
        let value = state
        value = Math.imul(value ^ (value >>> 15), value | 1)
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61)
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296
    }
}

// Humanize: nudge each velocity by a seeded random amount in [-amount,
// +amount], so the same seed always gives the same result. Clamped to 0..1.
export const humanizeVelocities = (velocities: ReadonlyArray<unitValue>, amount: number, seed: int): ReadonlyArray<unitValue> => {
    const random = mulberry32(seed)
    return velocities.map(velocity => clamp(velocity + (random() * 2 - 1) * amount, 0, 1))
}
