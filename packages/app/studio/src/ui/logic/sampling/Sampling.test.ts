import {describe, expect, it} from "vitest"
import {SampleAnalysis} from "./SampleAnalysis"
import {ChopPlanner} from "./ChopPlanner"
import {StemPlanner} from "./StemPlanner"

const SR = 44100

// decaying noise bursts ("hits") at the given times
const hits = (times: ReadonlyArray<number>, seconds: number, gains?: ReadonlyArray<number>): Float32Array => {
    const out = new Float32Array(Math.ceil(seconds * SR))
    let seed = 1
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1
    times.forEach((time, n) => {
        const start = Math.round(time * SR)
        for (let i = 0; i < SR * 0.12 && start + i < out.length; i++) {
            out[start + i] += (gains?.[n] ?? 0.8) * random() * Math.exp(-i / (SR * 0.025))
        }
    })
    return out
}

const tones = (midis: ReadonlyArray<number>, seconds: number): Float32Array => {
    const out = new Float32Array(Math.ceil(seconds * SR))
    for (const midi of midis) {
        const f = 440 * Math.pow(2, (midi - 69) / 12)
        for (let i = 0; i < out.length; i++) {
            const t = i / SR
            out[i] += 0.2 * (Math.sin(2 * Math.PI * f * t) + 0.4 * Math.sin(4 * Math.PI * f * t))
        }
    }
    return out
}

const concat = (...parts: Array<Float32Array>): Float32Array => {
    const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0))
    let o = 0
    for (const p of parts) {
        out.set(p, o)
        o += p.length
    }
    return out
}

describe("SampleAnalysis", () => {
    it("finds hits within a few milliseconds", () => {
        const times = [0.1, 0.6, 1.1, 1.35, 1.6, 2.2, 2.7]
        const onsets = SampleAnalysis.detectOnsets(hits(times, 3.2), SR, 0.5)
        expect(onsets.length).toBe(times.length)
        onsets.forEach((onset, i) => expect(Math.abs(onset.time - times[i])).toBeLessThan(0.012))
    })
    it("sensitivity decides whether quiet hits count", () => {
        const times = [0.2, 0.7, 1.2, 1.7]
        const audio = hits(times, 2.2, [0.9, 0.06, 0.9, 0.06])
        expect(SampleAnalysis.detectOnsets(audio, SR, 0.05).length).toBe(2)
        expect(SampleAnalysis.detectOnsets(audio, SR, 1).length).toBe(4)
    })
    it("estimates tempo of a steady pattern and folds octaves", () => {
        for (const bpm of [90, 120, 140, 160]) {
            const beat = 60 / bpm
            const times = Array.from({length: Math.floor(12 / beat)}, (_, i) => 0.05 + i * beat)
            const {bpm: found} = SampleAnalysis.estimateTempo(hits(times, 12), SR)
            expect(Math.abs(found - bpm)).toBeLessThan(1.5)
        }
    })
    it("detects major and minor keys from chords", () => {
        // C major: C E G, F A C, G B D
        const cMajor = concat(tones([60, 64, 67], 1.5), tones([65, 69, 72], 1.5), tones([67, 71, 74], 1.5), tones([60, 64, 67], 1.5))
        const key = SampleAnalysis.detectKey(cMajor, SR)
        expect(SampleAnalysis.keyName(key)).toBe("C major")
        // A minor: A C E, D F A, E G B, A C E
        const aMinor = concat(tones([57, 60, 64], 1.5), tones([62, 65, 69], 1.5), tones([64, 67, 71], 1.5), tones([57, 60, 64], 2))
        expect(SampleAnalysis.keyName(SampleAnalysis.detectKey(aMinor, SR))).toBe("A minor")
    })
    it("mixes channels to mono", () => {
        const mono = SampleAnalysis.toMono([new Float32Array([1, 0]), new Float32Array([0, 1])])
        expect(Array.from(mono)).toEqual([0.5, 0.5])
    })
})

describe("ChopPlanner", () => {
    it("slices on transients and keeps the strongest when capped", () => {
        const onsets = Array.from({length: 20}, (_, i) => ({time: i * 0.25, strength: i % 2 === 0 ? 1 : 0.2}))
        const slices = ChopPlanner.plan({mode: "transients", duration: 5, onsets, maxSlices: 10})
        expect(slices.length).toBe(10)
        expect(slices.map(s => s.start)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5])
        expect(slices[9].end).toBe(5)
    })
    it("slices on a beat grid and equal parts", () => {
        const grid = ChopPlanner.plan({mode: "grid", duration: 4, bpm: 120, beatsPerSlice: 1})
        expect(grid.map(s => s.start)).toEqual([0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5])
        const equal = ChopPlanner.plan({mode: "equal", duration: 3, count: 6})
        expect(equal.length).toBe(6)
        expect(equal[5].end).toBe(3)
        expect(ChopPlanner.plan({mode: "grid", duration: 4, bpm: 0})).toEqual([])
        expect(ChopPlanner.plan({mode: "grid", duration: 60, bpm: 120, beatsPerSlice: 0.25}).length).toBe(16)
    })
    it("turns slices into a replay pattern in pads order", () => {
        const slices = [{start: 1, end: 1.5}, {start: 1.5, end: 2}, {start: 2, end: 3}]
        const hits = ChopPlanner.pattern(slices, 120)
        expect(hits).toEqual([
            {position: 0, duration: 960, pitch: 36},
            {position: 960, duration: 960, pitch: 37},
            {position: 1920, duration: 1920, pitch: 38}
        ])
        expect(ChopPlanner.barsFor(hits)).toBe(1)
    })
    it("matches tempo octaves and keys", () => {
        expect(ChopPlanner.tempoMatch(70, 140)).toEqual({bpm: 140, ratio: 1, octave: 2})
        expect(ChopPlanner.tempoMatch(92, 140).octave).toBe(1)
        expect(ChopPlanner.tempoMatch(150, 75).octave).toBe(0.5)
        expect(ChopPlanner.keyShift({root: 9, minor: true}, {root: 0, minor: true})).toBe(3)
        expect(ChopPlanner.keyShift({root: 0, minor: false}, {root: 9, minor: true})).toBe(0) // relative minor
        expect(ChopPlanner.keyShift({root: 7, minor: false}, {root: 0, minor: false})).toBe(5)
        expect(ChopPlanner.keyShift({root: 5, minor: false}, {root: 0, minor: false})).toBe(-5)
        expect(ChopPlanner.isMinorMask(ChopPlanner.MinorMask)).toBe(true)
        expect(ChopPlanner.isMinorMask(ChopPlanner.MajorMask)).toBe(false)
    })
})

describe("StemPlanner", () => {
    it("warns about download, memory and length", () => {
        const short = StemPlanner.estimate({seconds: 180, channels: 2, modelBytes: 250e6, cached: true, engine: "webgpu", deviceMemoryGB: 8})
        expect(short.level).toBe("ok")
        expect(short.downloadBytes).toBe(0)
        const first = StemPlanner.estimate({seconds: 180, channels: 2, modelBytes: 250e6, cached: false, engine: "wasm"})
        expect(first.downloadBytes).toBe(250e6)
        expect(first.notes.some(n => n.text.includes("download"))).toBe(true)
        const long = StemPlanner.estimate({seconds: 15 * 60, channels: 2, modelBytes: 250e6, cached: true, engine: "wasm", deviceMemoryGB: 2})
        expect(long.level).toBe("danger")
        expect(long.notes.filter(n => n.level === "danger").length).toBe(2)
    })
    it("picks an engine and reports time left", () => {
        expect(StemPlanner.pickEngine("auto", true)).toBe("webgpu")
        expect(StemPlanner.pickEngine("auto", false)).toBe("wasm")
        expect(StemPlanner.pickEngine("webgpu", false)).toBe("wasm")
        expect(StemPlanner.eta(0, 10_000, 0.5)).toBe(10)
        expect(StemPlanner.eta(0, 10_000, 0.01)).toBe(null)
        expect(StemPlanner.formatDuration(125)).toBe("2 min 05 s")
    })
})
