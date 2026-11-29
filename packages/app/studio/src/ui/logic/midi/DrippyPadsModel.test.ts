import {describe, expect, it} from "vitest"
import {DrippyPadsModel as M} from "./DrippyPadsModel"

describe("DrippyPadsModel", () => {
    it("parses note on / off (velocity 0 = off)", () => {
        expect(M.parse([0x90, 36, 127])).toEqual({type: "on", note: 36, velocity: 1})
        expect(M.parse([0x99, 38, 0])).toEqual({type: "off", note: 38})
        expect(M.parse([0x80, 42, 64])).toEqual({type: "off", note: 42})
        expect(M.parse([0xB0, 1, 64])).toBeNull()
        expect(M.parse(null)).toBeNull()
    })
    it("resolves learned, same-pitch, then sequential from 36", () => {
        const rows = [36, 38, 42, 46]
        expect(M.resolve(38, rows, new Map())).toBe(38)
        expect(M.resolve(37, rows, new Map())).toBe(38) // second channel
        expect(M.resolve(39, rows, new Map())).toBe(46)
        expect(M.resolve(40, rows, new Map())).toBeNull()
        expect(M.resolve(60, rows, new Map([[60, 42]]))).toBe(42)
        expect(M.resolve(60, rows, new Map([[60, 99]]))).toBeNull() // learned row no longer exists
    })
    it("learning replaces old mappings of the note and of the row", () => {
        const next = M.learn(new Map([[60, 36], [61, 38]]), 62, 36)
        expect([...next]).toEqual([[61, 38], [62, 36]])
        expect(M.fromJSON(M.toJSON(next))).toEqual(next)
        expect(M.fromJSON("bad").size).toBe(0)
    })
    it("quantizes to the nearest step and wraps", () => {
        expect(M.stepAt(230, 240, 16)).toBe(1)
        expect(M.stepAt(100, 240, 16)).toBe(0)
        expect(M.stepAt(16 * 240 - 10, 240, 16)).toBe(0)
    })
})
