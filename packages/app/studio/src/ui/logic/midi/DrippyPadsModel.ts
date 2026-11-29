import {int} from "@opendaw/lib-std"

// Pure MIDI pad mapping logic (unit-tested): which Channel Rack row an incoming MIDI note plays
export namespace DrippyPadsModel {
    export const Origin = "drippy-beats.midi-pads.v1" // MetaData origin on the drum instrument's AudioUnitBox
    export const FirstPadNote = 36 // GM kick / pad 1 on most controllers
    export type Mapping = ReadonlyMap<int, int> // incoming MIDI note → row pitch

    export type Message = { type: "on", note: int, velocity: number } | { type: "off", note: int } | null

    export const parse = (data: ArrayLike<number> | null): Message => {
        if (data === null || data.length < 3) {return null}
        const status = data[0] & 0xF0
        const note = data[1] & 0x7F
        const velocity = data[2] & 0x7F
        if (status === 0x90 && velocity > 0) {return {type: "on", note, velocity: velocity / 127}}
        if (status === 0x80 || (status === 0x90 && velocity === 0)) {return {type: "off", note}}
        return null
    }

    /**
     * 1. a learned mapping wins, 2. a row with the same pitch (Playfield pads sit on GM notes: 36 kick, 38 snare,
     * 42 closed hat ...), 3. sequential: note 36 plays the first channel, 37 the second, and so on.
     */
    export const resolve = (note: int, rows: ReadonlyArray<int>, learned: Mapping): int | null => {
        const mapped = learned.get(note)
        if (mapped !== undefined && rows.includes(mapped)) {return mapped}
        if (rows.includes(note)) {return note}
        const index = note - FirstPadNote
        return index >= 0 && index < rows.length ? rows[index] : null
    }

    export const learn = (learned: Mapping, note: int, row: int): Map<int, int> => {
        const next = new Map([...learned].filter(([incoming, target]) => incoming !== note && target !== row))
        next.set(note, row)
        return next
    }

    export const toJSON = (mapping: Mapping): Record<string, number> =>
        Object.fromEntries([...mapping].map(([note, row]) => [String(note), row]))

    export const fromJSON = (value: unknown): Map<int, int> => {
        const map = new Map<int, int>()
        if (value === null || typeof value !== "object" || Array.isArray(value)) {return map}
        Object.entries(value as Record<string, unknown>).forEach(([note, row]) => {
            const n = parseInt(note)
            if (Number.isInteger(n) && n >= 0 && n < 128 && typeof row === "number" && Number.isInteger(row)) {map.set(n, row)}
        })
        return map
    }

    export const noteName = (note: int): string =>
        `${["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"][note % 12]}${Math.floor(note / 12) - 2}`

    // quantize a pattern-local position to a step (nearest, wrapping at the pattern end)
    export const stepAt = (local: number, resolution: number, steps: int): int =>
        ((Math.round(local / resolution) % steps) + steps) % steps
}
