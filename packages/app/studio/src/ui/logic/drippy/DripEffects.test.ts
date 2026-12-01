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

describe("Drip Chorus", () => {
    it("passes the dry signal through at mix 0", () => {
        const {input, outL} = run("drip-chorus.js", {mix: 0})
        expect(Array.from(outL.slice(1000, 1100))).toEqual(Array.from(input.slice(1000, 1100)))
    })
    it("widens the signal at mix 0.5 without blowing up", () => {
        const {input, outL} = run("drip-chorus.js", {rate: 0.8, depth: 4, feedback: 0.2, mix: 0.5})
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(maxAbs(outL)).toBeGreaterThan(0)
        expect(outL.some((value, index) => value !== input[index])).toBe(true)
    })
    it("stays finite and bounded at deep depth and high feedback", () => {
        const {outL} = run("drip-chorus.js", {rate: 3, depth: 12, feedback: 0.6, mix: 1}, 440, 1)
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(maxAbs(outL)).toBeLessThan(3)
    })
})

describe("Drip Saturator", () => {
    it("passes the dry signal through at mix 0", () => {
        const {input, outL} = run("drip-saturator.js", {mix: 0, level: 1})
        expect(Array.from(outL.slice(1000, 1100))).toEqual(Array.from(input.slice(1000, 1100)))
    })
    it("adds harmonics at mild drive", () => {
        const {input, outL} = run("drip-saturator.js", {drive: 4, tone: 9000, mix: 1, level: 0.8})
        expect(outL.some((value, index) => Math.abs(value - input[index]) > 1e-6)).toBe(true)
    })
    it("stays finite and bounded at maximum drive", () => {
        const {outL} = run("drip-saturator.js", {drive: 24, tone: 9000, mix: 1, level: 0.8})
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(maxAbs(outL)).toBeLessThanOrEqual(0.81)
    })
})

describe("Drip Bitcrusher", () => {
    it("passes the signal through at 16 bits and down 1", () => {
        const {input, outL} = run("drip-bitcrusher.js", {bits: 16, down: 1, mix: 1, level: 1})
        const diff = Math.max(...Array.from(outL.slice(1000, 2000))
            .map((value, index) => Math.abs(value - input[1000 + index])))
        expect(diff).toBeLessThan(0.0001)
    })
    it("quantizes to few levels at 2 bits", () => {
        const {outL} = run("drip-bitcrusher.js", {bits: 2, down: 1, mix: 1, level: 1})
        expect(new Set(Array.from(outL.slice(1000, 2000)).map(value => value.toFixed(6))).size)
            .toBeLessThanOrEqual(5)
    })
    it("holds each sample for `down` samples", () => {
        const {outL} = run("drip-bitcrusher.js", {bits: 16, down: 4, mix: 1, level: 1})
        for (let i = 1000; i < 2000; i += 4) {
            expect(outL[i]).toBe(outL[i + 1])
            expect(outL[i]).toBe(outL[i + 2])
            expect(outL[i]).toBe(outL[i + 3])
        }
    })
})
