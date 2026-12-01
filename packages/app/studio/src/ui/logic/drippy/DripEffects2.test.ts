import {describe, expect, it} from "vitest"
import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"

const load = (file: string, sampleRate: number) => {
    const code = readFileSync(fileURLToPath(new URL(`./${file}`, import.meta.url)), "utf8")
    return new Function("sampleRate", `${code}\nreturn Processor`)(sampleRate)
}

const SR = 48000
const maxAbs = (signal: Float32Array): number =>
    signal.reduce((max, value) => Math.max(max, Math.abs(value)), 0)

const run = (file: string, params: Record<string, number>, hz = 440, seconds = 0.5) => {
    const Processor = load(file, SR)
    const processor = new Processor()
    for (const [label, value] of Object.entries(params)) {processor.paramChanged(label, value)}
    const total = Math.floor(SR * seconds)
    const input = new Float32Array(total).map((_, i) => 0.4 * Math.sin(2 * Math.PI * hz * i / SR))
    const outL = new Float32Array(total), outR = new Float32Array(total)
    for (let s0 = 0; s0 < total; s0 += 128) {
        processor.process({src: [input, input], out: [outL, outR]}, {s0, s1: Math.min(total, s0 + 128)})
    }
    return {input, outL, outR, total}
}

// stereo-different input (left 440 Hz, right 660 Hz) for the widener, where identical
// channels carry no side signal at all
const runStereo = (file: string, params: Record<string, number>, seconds = 0.5) => {
    const Processor = load(file, SR)
    const processor = new Processor()
    for (const [label, value] of Object.entries(params)) {processor.paramChanged(label, value)}
    const total = Math.floor(SR * seconds)
    const inputL = new Float32Array(total).map((_, i) => 0.4 * Math.sin(2 * Math.PI * 440 * i / SR))
    const inputR = new Float32Array(total).map((_, i) => 0.4 * Math.sin(2 * Math.PI * 660 * i / SR))
    const outL = new Float32Array(total), outR = new Float32Array(total)
    for (let s0 = 0; s0 < total; s0 += 128) {
        processor.process({src: [inputL, inputR], out: [outL, outR]}, {s0, s1: Math.min(total, s0 + 128)})
    }
    return {inputL, inputR, outL, outR, total}
}

describe("Drip Phaser", () => {
    it("passes the dry signal through at mix 0", () => {
        const {input, outL} = run("drip-phaser.js", {mix: 0})
        expect(Array.from(outL.slice(1000, 1100))).toEqual(Array.from(input.slice(1000, 1100)))
    })
    it("sweeps the signal at mix 0.5 without blowing up", () => {
        const {input, outL} = run("drip-phaser.js", {rate: 0.4, depth: 0.6, feedback: 0.3, mix: 0.5})
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(maxAbs(outL)).toBeGreaterThan(0)
        expect(outL.some((value, index) => value !== input[index])).toBe(true)
    })
    it("stays finite and bounded at fast rate, full depth and high feedback", () => {
        const {outL} = run("drip-phaser.js", {rate: 8, depth: 1, feedback: 0.7, mix: 1}, 440, 1)
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(maxAbs(outL)).toBeLessThan(3)
    })
})

describe("Drip Tremolo", () => {
    it("passes the dry signal through at mix 0", () => {
        const {input, outL} = run("drip-tremolo.js", {mix: 0, level: 1})
        expect(Array.from(outL.slice(1000, 1100))).toEqual(Array.from(input.slice(1000, 1100)))
    })
    it("pulses the level at full depth", () => {
        const {input, outL} = run("drip-tremolo.js", {rate: 4, depth: 1, shape: 0, mix: 1, level: 1})
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(maxAbs(outL)).toBeLessThanOrEqual(maxAbs(input) + 1e-6)
        expect(outL.some((value, index) => Math.abs(value) < Math.abs(input[index]) * 0.5)).toBe(true)
    })
    it("chops harder with shape at 1 than at 0", () => {
        const smooth = run("drip-tremolo.js", {rate: 4, depth: 1, shape: 0, mix: 1, level: 1})
        const choppy = run("drip-tremolo.js", {rate: 4, depth: 1, shape: 1, mix: 1, level: 1})
        const quiet = (out: Float32Array) =>
            Array.from(out.slice(1000, 2000)).filter(value => Math.abs(value) < 0.01).length
        expect(quiet(choppy.outL)).toBeGreaterThan(quiet(smooth.outL))
    })
})

describe("Drip Auto-Wah", () => {
    it("passes the dry signal through at mix 0", () => {
        const {input, outL} = run("drip-autowah.js", {mix: 0, level: 1})
        expect(Array.from(outL.slice(1000, 1100))).toEqual(Array.from(input.slice(1000, 1100)))
    })
    it("colours the signal when the envelope pushes the filter", () => {
        const {input, outL} = run("drip-autowah.js", {sensitivity: 3, base: 400, resonance: 6, mix: 1, level: 1})
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(outL.some((value, index) => Math.abs(value - input[index]) > 1e-6)).toBe(true)
    })
    it("stays finite and bounded at maximum sensitivity and resonance", () => {
        const {outL} = run("drip-autowah.js", {sensitivity: 10, base: 400, resonance: 12, mix: 1, level: 0.8}, 440, 1)
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(maxAbs(outL)).toBeLessThan(3)
    })
})

describe("Drip Stereo Widener", () => {
    it("passes the dry signal through at mix 0", () => {
        const {inputL, outL} = runStereo("drip-widener.js", {mix: 0, level: 1})
        expect(Array.from(outL.slice(1000, 1100))).toEqual(Array.from(inputL.slice(1000, 1100)))
    })
    it("widens a stereo signal at width 2", () => {
        const {inputL, inputR, outL, outR} = runStereo("drip-widener.js", {width: 2, mix: 1, level: 1})
        const inSide = Math.max(...Array.from(inputL.slice(1000, 2000))
            .map((value, index) => Math.abs(value - inputR[1000 + index])))
        const outSide = Math.max(...Array.from(outL.slice(1000, 2000))
            .map((value, index) => Math.abs(value - outR[1000 + index])))
        expect(outSide).toBeGreaterThan(inSide)
    })
    it("collapses a stereo signal to mono at width 0", () => {
        const {outL, outR} = runStereo("drip-widener.js", {width: 0, mix: 1, level: 1})
        const diff = Math.max(...Array.from(outL.slice(1000, 2000))
            .map((value, index) => Math.abs(value - outR[1000 + index])))
        expect(diff).toBeLessThan(1e-6)
    })
})
