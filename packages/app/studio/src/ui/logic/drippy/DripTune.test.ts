import {describe, expect, it} from "vitest"
import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"

const code = readFileSync(fileURLToPath(new URL("./drip-tune.js", import.meta.url)), "utf8")
const load = (sampleRate: number) => new Function("sampleRate", `${code}\nreturn Processor`)(sampleRate)

const SR = 48000
// estimated frequency from rising zero crossings (on a steady stretch)
const frequency = (signal: Float32Array, from: number, to: number): number => {
    const crossings: Array<number> = []
    for (let i = from + 1; i < to; i++) {
        if (signal[i - 1] < 0 && signal[i] >= 0) {crossings.push(i - 1 + signal[i - 1] / (signal[i - 1] - signal[i]))}
    }
    return SR * (crossings.length - 1) / (crossings.at(-1)! - crossings[0])
}

const run = (hz: number, params: Record<string, number>, seconds = 1.5) => {
    const Processor = load(SR)
    const processor = new Processor()
    for (const [label, value] of Object.entries(params)) {processor.paramChanged(label, value)}
    const total = Math.floor(SR * seconds)
    const input = new Float32Array(total).map((_, i) => 0.4 * Math.sin(2 * Math.PI * hz * i / SR))
    const outL = new Float32Array(total), outR = new Float32Array(total)
    for (let s0 = 0; s0 < total; s0 += 128) {
        const s1 = Math.min(total, s0 + 128)
        processor.process({src: [input, input], out: [outL, outR]}, {s0, s1})
    }
    return {input, outL, outR, total}
}

describe("Drip Tune (JS pitch correction)", () => {
    it("pulls a sharp note onto the scale (450 Hz → A 440 in A minor)", () => {
        const {outL, total} = run(450, {key: 9, scale: 2, amount: 1, speed: 1, mix: 1})
        expect(frequency(outL, Math.floor(total * 0.5), total)).toBeCloseTo(440, -0.5) // within ~±3 Hz
    })
    it("snaps an off-key note to the nearest scale note (C# 277 Hz → D 293.7 or C 261.6 in C major)", () => {
        const {outL, total} = run(285, {key: 0, scale: 1, amount: 1, speed: 1, mix: 1})
        const result = frequency(outL, Math.floor(total * 0.5), total)
        expect(Math.abs(result - 293.66)).toBeLessThan(4)
    })
    it("leaves an in-key note alone and passes the dry signal at mix 0", () => {
        const tuned = run(440, {key: 9, scale: 2, speed: 1, mix: 1})
        expect(frequency(tuned.outL, Math.floor(tuned.total * 0.5), tuned.total)).toBeCloseTo(440, -0.5)
        const dry = run(450, {key: 9, scale: 2, mix: 0}, 0.3)
        expect(Array.from(dry.outL.slice(1000, 1100))).toEqual(Array.from(dry.input.slice(1000, 1100)))
    })
    it("amount 0 means no correction", () => {
        const {outL, total} = run(450, {key: 9, scale: 2, amount: 0, speed: 1, mix: 1})
        expect(frequency(outL, Math.floor(total * 0.5), total)).toBeCloseTo(450, -0.5)
    })
})
