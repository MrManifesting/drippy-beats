import {describe, expect, it} from "vitest"
import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"

const code = readFileSync(fileURLToPath(new URL("./drip-keys.js", import.meta.url)), "utf8")
const load = (sampleRate: number) => new Function("sampleRate", `${code}\nreturn Processor`)(sampleRate)

const SR = 48000
const rms = (signal: Float32Array): number =>
    Math.sqrt(signal.reduce((sum, value) => sum + value * value, 0) / signal.length)
const maxAbs = (signal: Float32Array): number =>
    signal.reduce((max, value) => Math.max(max, Math.abs(value)), 0)

// plays `pitches` (MIDI) at sample 0, optionally releases the first note at `releaseAt` seconds
const run = (pitches: Array<number>, seconds = 1, releaseAt?: number) => {
    const Processor = load(SR)
    const processor = new Processor()
    const total = Math.floor(SR * seconds)
    const outL = new Float32Array(total), outR = new Float32Array(total)
    pitches.forEach((pitch, index) => processor.noteOn(pitch, 0.9, 0, index + 1))
    const releaseSample = releaseAt === undefined ? -1 : Math.floor(releaseAt * SR)
    for (let s0 = 0; s0 < total; s0 += 128) {
        const s1 = Math.min(total, s0 + 128)
        if (releaseSample >= s0 && releaseSample < s1) {processor.noteOff(1)}
        processor.process([outL, outR], {s0, s1})
    }
    return {outL, outR, total}
}

describe("Drip Keys (Rhodes-style electric piano)", () => {
    it("rings after a note and decays on its own", () => {
        const {outL, total} = run([69])
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(maxAbs(outL)).toBeGreaterThan(0.05)
        expect(rms(outL.slice(0, SR / 4))).toBeGreaterThan(rms(outL.slice(SR / 2, total)) * 2)
    })
    it("plays polyphonically without throwing", () => {
        const {outL} = run([69, 72, 76])
        expect(outL.every(value => Number.isFinite(value))).toBe(true)
        expect(maxAbs(outL)).toBeGreaterThan(0.05)
    })
    it("letting go of a note shortens the ring", () => {
        const held = run([69], 1)
        const released = run([69], 1, 0.1)
        expect(rms(released.outL.slice(SR / 2, released.total)))
            .toBeLessThan(rms(held.outL.slice(SR / 2, held.total)))
    })
    it("clears its voices once the ring dies away", () => {
        const {outL, total} = run([69], 9)
        expect(rms(outL.slice(total - SR / 2))).toBeLessThan(0.001)
    })
    it("a harder bell setting adds more of the tine partial", () => {
        const Processor = load(SR)
        const runBell = (bell: number) => {
            const processor = new Processor()
            processor.paramChanged("bell", bell)
            const total = Math.floor(SR * 0.25)
            const outL = new Float32Array(total), outR = new Float32Array(total)
            processor.noteOn(69, 0.9, 0, 1)
            for (let s0 = 0; s0 < total; s0 += 128) {
                processor.process([outL, outR], {s0, s1: Math.min(total, s0 + 128)})
            }
            return outL
        }
        const soft = runBell(0)
        const hard = runBell(1)
        expect(maxAbs(hard)).toBeGreaterThan(maxAbs(soft))
    })
})
