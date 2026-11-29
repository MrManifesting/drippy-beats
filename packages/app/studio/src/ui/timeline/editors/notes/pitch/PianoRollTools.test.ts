import {describe, expect, it} from "vitest"
import {ScaleConfig} from "./ScaleConfig"
import {
    arpeggiateNotes,
    chopNote,
    humanizeVelocities,
    rampVelocities,
    snapPitchToScale,
    strumPositions
} from "./PianoRollTools"

// C natural minor: C D Eb F G Ab Bb (pitch classes 0, 2, 3, 5, 7, 8, 10)
const MinorBits = 0b010110101101

const minorScale = (): ScaleConfig => {
    const scale = new ScaleConfig()
    scale.key = 0
    scale.setBits(MinorBits)
    scale.snap = true
    return scale
}

describe("snapPitchToScale", () => {
    it("snaps to the nearest in-scale pitch, ties prefer the lower note", () => {
        const scale = minorScale()
        expect(snapPitchToScale(60, scale)).toBe(60) // C, in scale
        expect(snapPitchToScale(63, scale)).toBe(63) // Eb, in scale
        expect(snapPitchToScale(61, scale)).toBe(60) // C# between C and D -> C
        expect(snapPitchToScale(64, scale)).toBe(63) // E between Eb and F -> Eb
        expect(snapPitchToScale(66, scale)).toBe(65) // F# between F and G -> F
    })
    it("is a no-op when snap is off", () => {
        const scale = minorScale()
        scale.snap = false
        expect(snapPitchToScale(61, scale)).toBe(61)
    })
    it("is a no-op for a chromatic scale", () => {
        const scale = new ScaleConfig() // fresh scale is all 12 notes
        scale.snap = true
        expect(snapPitchToScale(61, scale)).toBe(61)
    })
})

describe("chopNote", () => {
    it("splits a note into equal grid pieces", () => {
        expect(chopNote({position: 0, duration: 480}, 120)).toEqual([
            {position: 0, duration: 120},
            {position: 120, duration: 120},
            {position: 240, duration: 120},
            {position: 360, duration: 120}
        ])
    })
    it("keeps the remainder on the last piece", () => {
        expect(chopNote({position: 100, duration: 300}, 120)).toEqual([
            {position: 100, duration: 120},
            {position: 220, duration: 120},
            {position: 340, duration: 60}
        ])
    })
    it("leaves short notes and a zero grid alone", () => {
        expect(chopNote({position: 0, duration: 120}, 120)).toEqual([{position: 0, duration: 120}])
        expect(chopNote({position: 0, duration: 480}, 0)).toEqual([{position: 0, duration: 480}])
    })
})

describe("strumPositions", () => {
    it("staggers chord tones low to high by one step", () => {
        expect(strumPositions([
            {position: 0, pitch: 60},
            {position: 0, pitch: 64},
            {position: 0, pitch: 67}
        ], 60)).toEqual([0, 60, 120])
    })
    it("orders by pitch, not by input order", () => {
        expect(strumPositions([
            {position: 0, pitch: 67},
            {position: 0, pitch: 60}
        ], 60)).toEqual([60, 0])
    })
    it("strums each chord separately and leaves single notes alone", () => {
        expect(strumPositions([
            {position: 0, pitch: 60},
            {position: 0, pitch: 64},
            {position: 480, pitch: 60},
            {position: 480, pitch: 67},
            {position: 960, pitch: 62}
        ], 60)).toEqual([0, 60, 480, 540, 960])
    })
})

describe("arpeggiateNotes", () => {
    it("turns a chord into a run in pitch order", () => {
        expect(arpeggiateNotes([
            {position: 0, pitch: 67, duration: 240, velocity: 0.8},
            {position: 0, pitch: 60, duration: 240, velocity: 0.8},
            {position: 0, pitch: 64, duration: 240, velocity: 0.8}
        ], 120)).toEqual([
            {position: 0, pitch: 60, duration: 120, velocity: 0.8},
            {position: 120, pitch: 64, duration: 120, velocity: 0.8},
            {position: 240, pitch: 67, duration: 120, velocity: 0.8}
        ])
    })
    it("keeps short notes short and starts at the earliest note", () => {
        expect(arpeggiateNotes([
            {position: 480, pitch: 62, duration: 60, velocity: 0.8},
            {position: 0, pitch: 60, duration: 120, velocity: 0.8}
        ], 120)).toEqual([
            {position: 0, pitch: 60, duration: 120, velocity: 0.8},
            {position: 120, pitch: 62, duration: 60, velocity: 0.8}
        ])
    })
})

describe("rampVelocities", () => {
    it("ramps linearly from the first to the last note", () => {
        const ramp = rampVelocities(5, 0.3, 1.0)
        expect(ramp).toHaveLength(5)
        expect(ramp[0]).toBeCloseTo(0.3)
        expect(ramp[1]).toBeCloseTo(0.475)
        expect(ramp[2]).toBeCloseTo(0.65)
        expect(ramp[3]).toBeCloseTo(0.825)
        expect(ramp[4]).toBeCloseTo(1.0)
    })
    it("handles one note and no notes", () => {
        expect(rampVelocities(1, 0.3, 1.0)).toEqual([1.0])
        expect(rampVelocities(0, 0.3, 1.0)).toEqual([])
    })
})

describe("humanizeVelocities", () => {
    it("is deterministic for the same seed and stays in range", () => {
        const first = humanizeVelocities([0.8, 0.8, 0.8, 0.8], 0.12, 42)
        const second = humanizeVelocities([0.8, 0.8, 0.8, 0.8], 0.12, 42)
        expect(first).toEqual(second)
        for (const velocity of first) {
            expect(velocity).toBeGreaterThanOrEqual(0.68)
            expect(velocity).toBeLessThanOrEqual(0.92)
        }
        expect(new Set(first).size).toBeGreaterThan(1) // actually varied
    })
    it("clamps to 0..1", () => {
        for (const velocity of humanizeVelocities([0.99, 0.01], 0.5, 7)) {
            expect(velocity).toBeGreaterThanOrEqual(0)
            expect(velocity).toBeLessThanOrEqual(1)
        }
    })
})