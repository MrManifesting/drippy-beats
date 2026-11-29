import {describe, expect, it, vi} from "vitest"
import {Option, Terminable, UUID} from "@opendaw/lib-std"
import {AudioUnitBoxAdapter, InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import type {Project} from "@opendaw/studio-core"
import type {StudioService} from "@/service/StudioService"
import {AiProject} from "./AiProject"

vi.mock("@/ui/timeline/NewInstrumentRegion", () => ({NewInstrumentRegion: {create: vi.fn()}}))

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

const sampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
        get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
    }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})

// a headless project with one instrument channel ("Drums") and the output, no audio engine
const setup = async () => {
    const {Project} = await import("@opendaw/studio-core")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const project: Project = Project.fromSkeleton({
        audioContext: undefined, audioWorklets: undefined, sampleManager: sampleManager(),
        soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
    } as never, skeleton)
    const {audioUnitBox} = project.editing.modify(() =>
        project.api.createInstrument(InstrumentFactories.Vaporisateur)).unwrap()
    const adapter = project.boxAdapters.adapterFor(audioUnitBox, AudioUnitBoxAdapter)
    project.editing.modify(() => {adapter.input.label = "Drums"})
    const service = {hasProfile: true, project} as unknown as StudioService
    const effectNames = (): ReadonlyArray<string> =>
        adapter.audioEffects.mapOr(collection => collection.adapters().map(effect => effect.box.name), [])
    return {project, audioUnitBox, adapter, service, effectNames}
}

describe("AiProject mix and master", () => {
    it("summarises mixer levels and master state", async () => {
        const {service} = await setup()
        const summary = AiProject.summary(service) as any
        expect(summary.mixer).toEqual(expect.arrayContaining([
            expect.objectContaining({channel: "Drums", volumeDb: 0, pan: 0, effects: []})
        ]))
        expect(summary.mixer.some((entry: any) => entry.output === true)).toBe(true)
        expect(summary.master).toEqual({mastering: false})
    })
    it("sets channel volume and pan, and skips unknown channels", async () => {
        const {audioUnitBox, service} = await setup()
        const preview = AiProject.preview(service, [
            {type: "set_channel", channel: "Drums", volumeDb: -6, pan: -0.2},
            {type: "set_channel", channel: "Cowbell", volumeDb: -6}
        ])
        expect(preview.applicable).toBe(true)
        expect(preview.lines.some(line => line.warn === true && line.text.includes("Cowbell"))).toBe(true)
        expect(preview.lines.some(line => line.text.includes("volume") && line.text.includes("→ -6.0 dB"))).toBe(true)
        const result = AiProject.apply(service, [
            {type: "set_channel", channel: "Drums", volumeDb: -6, pan: -0.2},
            {type: "set_channel", channel: "Cowbell", volumeDb: -6}
        ])
        expect(result.applied).toBe(1)
        expect(result.mixer).toBe(true)
        expect(audioUnitBox.volume.getValue()).toBeCloseTo(-6, 5)
        expect(audioUnitBox.panning.getValue()).toBeCloseTo(-0.2, 5)
    })
    it("adds a Revamp for EQ and a Compressor for compression, and reuses them", async () => {
        const {service, effectNames} = await setup()
        expect(effectNames()).toEqual([])
        const result = AiProject.apply(service, [
            {type: "set_eq", channel: "Drums", band: "lowShelf", frequency: 120, gain: 4},
            {type: "set_compressor", channel: "Drums", threshold: -18, ratio: 4}
        ])
        expect(result.applied).toBe(2)
        expect(effectNames()).toEqual(["RevampDeviceBox", "CompressorDeviceBox"])
        // a second EQ change reuses the Revamp instead of adding another one
        AiProject.apply(service, [{type: "set_eq", channel: "Drums", band: "midBell", frequency: 640, gain: -3}])
        expect(effectNames()).toEqual(["RevampDeviceBox", "CompressorDeviceBox"])
        const summary = AiProject.summary(service) as any
        const drums = summary.mixer.find((entry: any) => entry.channel === "Drums")
        // bands carry their default Q in the summary, so match the shaped values only
        expect(drums.effects[0]).toEqual({revamp: expect.objectContaining({
            lowShelf: expect.objectContaining({f: 120, g: 4}),
            midBell: expect.objectContaining({f: 640, g: -3})
        })})
        expect(drums.effects[1]).toEqual({compressor: expect.objectContaining({threshold: -18, ratio: 4})})
    })
    it("sets master controls, creates the mastering device, and one undo takes it all back", async () => {
        const {project, audioUnitBox, service, effectNames} = await setup()
        const result = AiProject.apply(service, [
            {type: "set_channel", channel: "Drums", volumeDb: -3},
            {type: "set_eq", channel: "Drums", band: "lowShelf", frequency: 120, gain: 4},
            {type: "set_compressor", channel: "Drums", threshold: -18, ratio: 4},
            {type: "set_master", amount: 0.8, gain: 1.5, ceiling: -1, width: 1.2}
        ])
        expect(result.applied).toBe(4)
        const summary = AiProject.summary(service) as any
        expect(summary.master).toEqual(expect.objectContaining({
            mastering: true, amount: 80, gain: 1.5, ceiling: -1, width: 120, limiter: true, enabled: true
        }))
        expect(effectNames()).toEqual(["RevampDeviceBox", "CompressorDeviceBox"])
        project.editing.undo()
        expect(audioUnitBox.volume.getValue()).toBeCloseTo(0, 5)
        expect(effectNames()).toEqual([])
        expect((AiProject.summary(service) as any).master).toEqual({mastering: false})
    })
})
