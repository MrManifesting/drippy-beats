import {describe, expect, it} from "vitest"
import {PPQN} from "@opendaw/lib-dsp"
import {StepSequencerModel as Model} from "./StepSequencerModel"

const res = PPQN.SemiQuaver

describe("polymeter", () => {
    it("repeats a short row until the pattern ends", () => {
        const source = [{position: 0}, {position: 2 * res}]
        const repeats = Model.repeatsOf(source, 3, 16, res).map(({position}) => position / res)
        expect(repeats).toEqual([3, 5, 6, 8, 9, 11, 12, 14, 15])
    })
    it("ignores notes outside the row and full-length rows", () => {
        expect(Model.repeatsOf([{position: 5 * res}], 4, 16, res)).toEqual([])
        expect(Model.repeatsOf([{position: 0}], 16, 16, res)).toEqual([])
    })
    it("maps echo cells to their source step", () => {
        expect(Model.sourceStepOf(7, 3, 16)).toBe(1)
        expect(Model.sourceStepOf(7, 16, 16)).toBe(7)
    })
})

describe("graph lanes", () => {
    const note = {velocity: 0.5, cent: 0, duration: res, chance: 100, playCount: 1}
    it("round-trips every lane", () => {
        for (const lane of Object.keys(Model.Lanes) as Array<Model.Lane>) {
            const info = Model.Lanes[lane]
            for (const value of [0, 0.25, 0.5, 1]) {
                const written = {...note, ...info.write(value, res)}
                expect(info.read(written, res)).toBeCloseTo(value, lane === "ratchet" ? 0 : 1)
            }
        }
    })
    it("maps to the note ranges", () => {
        expect(Model.Lanes.fine.write(0, res)).toEqual({cent: -50})
        expect(Model.Lanes.fine.write(1, res)).toEqual({cent: 50})
        expect(Model.Lanes.release.write(1, res)).toEqual({duration: res * Model.MaxRelease})
        expect(Model.Lanes.ratchet.write(1, res)).toEqual({playCount: Model.MaxRatchet})
        expect(Model.Lanes.chance.write(0, res)).toEqual({chance: 0})
        expect(Model.Lanes.velocity.write(0, res).velocity).toBeGreaterThan(0)
    })
})
