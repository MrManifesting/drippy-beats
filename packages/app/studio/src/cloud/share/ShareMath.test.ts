import {describe, expect, it} from "vitest"
import {ShareMath} from "./ShareMath"

describe("ShareMath", () => {
    it("finds the loudest sample per slice", () => {
        const left = new Float32Array(400), right = new Float32Array(400)
        left[0] = 0.5; right[100] = -0.9; left[396] = 2
        const peaks = ShareMath.peaks([left, right], 400, 4)
        expect(peaks).toEqual([0.5, 0.8999999761581421, 0, 1])
        expect(ShareMath.peaks([], 0, 3)).toEqual([0, 0, 0])
    })
    it("writes a valid 16-bit WAV header and clipped samples", () => {
        const wav = ShareMath.toWav16([new Float32Array([0, 1, -1, 2])], 4, 22050)
        const view = new DataView(wav)
        const text = (o: number) => String.fromCharCode(...new Uint8Array(wav, o, 4))
        expect(text(0)).toBe("RIFF"); expect(text(8)).toBe("WAVE"); expect(text(36)).toBe("data")
        expect(view.getUint16(22, true)).toBe(1)
        expect(view.getUint32(24, true)).toBe(22050)
        expect(view.getUint32(40, true)).toBe(8)
        expect([0, 1, 2, 3].map(i => view.getInt16(44 + i * 2, true))).toEqual([0, 32767, -32768, 32767])
    })
    it("downmixes to mono at half the rate", () => {
        const out = ShareMath.downmixHalf([new Float32Array([1, 1, 0, 0]), new Float32Array([0, 0, 1, 1])], 4)
        expect(Array.from(out)).toEqual([0.5, 0.5])
    })
    it("formats and parses times", () => {
        expect(ShareMath.format(0)).toBe("0:00")
        expect(ShareMath.format(65.9)).toBe("1:05")
        expect(ShareMath.format(-3)).toBe("0:00")
        expect(ShareMath.parseTime("1:05")).toBe(65)
        expect(ShareMath.parseTime(" 83 ")).toBe(83)
        expect(ShareMath.parseTime("1:23.5")).toBe(83.5)
        expect(ShareMath.parseTime("1:75")).toBeNull()
        expect(ShareMath.parseTime("abc")).toBeNull()
    })
    it("clusters close pins", () => {
        const groups = ShareMath.cluster([{x: 50}, {x: 0}, {x: 5}, {x: 100}, {x: 108}], 10)
        expect(groups.map(g => g.map(i => i.x))).toEqual([[0, 5], [50], [100, 108]])
    })
})
