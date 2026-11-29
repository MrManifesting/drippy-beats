import {describe, expect, it, vi} from "vitest"

// the inference library is mocked: WebGPU fails at run time, the CPU succeeds
const calls: Array<string> = []
let failWebgpu = true
vi.mock("@/service/InferenceLoader", () => ({
    ensureInference: async () => ({
        isCached: async () => true,
        modelDescriptor: () => ({bytes: 250_000_000}),
        releaseTask: async (key: string) => {calls.push(`release:${key}`)},
        preload: async (_key: string, options: {executionProvider: string}) => {calls.push(`preload:${options.executionProvider}`)},
        run: async (_key: string, input: {audio: Float32Array}, options: {executionProvider: string, signal: AbortSignal, progress: (v: number) => void}) => {
            calls.push(`run:${options.executionProvider}`)
            if (options.signal.aborted) {throw new DOMException("aborted", "AbortError")}
            if (options.executionProvider === "webgpu" && failWebgpu) {throw new Error("GPU device lost")}
            options.progress(0.5)
            options.progress(1)
            const stem = new Float32Array(input.audio.length)
            return {drums: stem, bass: stem, other: stem, vocals: stem, sampleRate: 44100, channels: 1}
        }
    })
}))

vi.mock("@opendaw/studio-core", () => ({AudioContentFactory: {}}))
vi.mock("@opendaw/studio-adapters", () => ({InstrumentFactories: {}}))

const {StemSplitter} = await import("./StemSplitter")

const service = () => {
    const states: Array<string> = []
    return {
        states,
        service: {
            audioContext: {state: "running", suspend: async () => {states.push("suspend")}, resume: async () => {states.push("resume")}},
            project: {editing: {modify: (fn: () => void) => fn()}, boxGraph: {}, api: {}}
        } as any
    }
}

const source = {name: "song", audio: new Float32Array(441), channels: 1 as const, frames: 441}

describe("StemSplitter", () => {
    it("falls back from WebGPU to the CPU and pauses playback meanwhile", async () => {
        calls.length = 0
        const {service: s, states} = service()
        const seen: Array<string> = []
        const result = await StemSplitter.run(s, source, {
            model: "stem-separation", engine: "webgpu", stems: [], signal: new AbortController().signal,
            onState: state => seen.push(`${state.stage}:${state.engine}`)
        })
        expect(result.fellBack).toBe(true)
        expect(result.engine).toBe("wasm")
        expect(calls).toEqual(["preload:webgpu", "run:webgpu", "release:stem-separation", "preload:wasm", "run:wasm"])
        expect(seen).toContain("separate:wasm")
        expect(seen.at(-1)).toBe("done:wasm")
        expect(states).toEqual(["suspend", "resume"])
    })
    it("does not fall back when cancelled, and resumes playback", async () => {
        calls.length = 0
        const {service: s, states} = service()
        const abort = new AbortController()
        abort.abort()
        await expect(StemSplitter.run(s, source, {
            model: "stem-separation-alt", engine: "webgpu", stems: [], signal: abort.signal, onState: () => {}
        })).rejects.toBeTruthy()
        expect(calls.filter(call => call.startsWith("run")).length).toBeLessThanOrEqual(1)
        expect(calls).not.toContain("preload:wasm")
        expect(states).toEqual(["suspend", "resume"])
    })
    it("uses the CPU directly when asked", async () => {
        calls.length = 0
        failWebgpu = false
        const {service: s} = service()
        const result = await StemSplitter.run(s, source, {
            model: "stem-separation-alt", engine: "wasm", stems: [], signal: new AbortController().signal, onState: () => {}
        })
        expect(result.fellBack).toBe(false)
        expect(calls).toEqual(["release:stem-separation-alt", "preload:wasm", "run:wasm"])
    })
})
