import {describe, expect, it} from "vitest"
import {AiModel as M} from "./AiModel"

describe("AiModel", () => {
    it("parses pitch names with C3 = 60", () => {
        expect(M.parsePitch("C3")).toBe(60)
        expect(M.parsePitch("C1")).toBe(36)
        expect(M.parsePitch("F#2")).toBe(54)
        expect(M.parsePitch("Bb1")).toBe(46)
        expect(M.parsePitch(64)).toBe(64)
        expect(M.parsePitch("H9")).toBeNull()
    })
    it("extracts JSON from fences and prose", () => {
        expect(M.extractJSON('{"a":1}')).toEqual({a: 1})
        expect(M.extractJSON('Sure!\n```json\n{"a":2}\n```')).toEqual({a: 2})
        expect(M.extractJSON('here {"a":3} ok')).toEqual({a: 3})
        expect(M.extractJSON("nope")).toBeNull()
    })
    it("validates actions and drops bad ones", () => {
        const answer = M.parseAnswer(JSON.stringify({
            reply: "Here you go", actions: [
                {type: "set_tempo", bpm: 999},
                {type: "drum_pattern", steps: 16, rows: [{channel: "Kick", steps: [0, 7, 99, 7], ratchet: {"7": 12, "3": 2}}, {channel: "Hat", steps: "x.x.x.x."}]},
                {type: "notes", target: "new", track: "808", notes: [{pitch: "C1", start: 0, length: 6}, {pitch: "??", start: 1}]},
                {type: "rm_rf"}, {type: "mix_tip", text: "  Cut 300 Hz on the pad  "}
            ]
        }))
        expect(answer.reply).toBe("Here you go")
        expect(answer.dropped).toBe(1)
        expect(answer.actions[0]).toEqual({type: "set_tempo", bpm: 300})
        const drums = answer.actions[1] as any
        expect(drums.rows[0].steps).toEqual([0, 7])
        expect(drums.rows[0].ratchet).toEqual({"7": 8})
        expect(drums.rows[1].steps).toEqual([0, 2, 4, 6])
        const notes = answer.actions[2] as any
        expect(notes.notes).toEqual([{pitch: 36, start: 0, length: 6, velocity: 0.8}])
        expect(notes.bars).toBe(1)
        expect(answer.actions[3]).toEqual({type: "mix_tip", text: "Cut 300 Hz on the pad"})
    })
    it("validates mix and master actions and drops bad ones", () => {
        const answer = M.parseAnswer(JSON.stringify({
            reply: "Mixed", actions: [
                {type: "set_channel", channel: "Drums", volumeDb: -100, pan: 2},
                {type: "set_channel", channel: "Bass"},
                {type: "set_channel", volumeDb: -6},
                {type: "set_eq", channel: "Drums", band: "low-shelf", frequency: 5, gain: 30, q: 99},
                {type: "set_eq", channel: "Drums", band: "highPass", gain: 6, frequency: 40},
                {type: "set_eq", channel: "Drums", band: "cowbell"},
                {type: "set_eq", channel: "Pad", band: "MIDBELL", frequency: 640, gain: -3},
                {type: "set_compressor", channel: "Bass", threshold: -99, ratio: 99, release: 1, mix: 50},
                {type: "set_compressor", channel: "Bass"},
                {type: "set_master", amount: 150, gain: 99, ceiling: -99, width: 250, limiter: "yes"},
                {type: "set_master"}
            ]
        }))
        expect(answer.dropped).toBe(5)
        expect(answer.actions[0]).toEqual({type: "set_channel", channel: "Drums", volumeDb: -96, pan: 1})
        // a shelf has no Q, so q is dropped; frequency and gain are clamped to the Revamp ranges
        expect(answer.actions[1]).toEqual({type: "set_eq", channel: "Drums", band: "lowShelf", frequency: 20, gain: 24})
        // a pass has no gain, so gain is dropped
        expect(answer.actions[2]).toEqual({type: "set_eq", channel: "Drums", band: "highPass", frequency: 40})
        expect(answer.actions[3]).toEqual({type: "set_eq", channel: "Pad", band: "midBell", frequency: 640, gain: -3})
        expect(answer.actions[4]).toEqual({type: "set_compressor", channel: "Bass", threshold: -60, ratio: 24, release: 5, mix: 0.5})
        expect(answer.actions[5]).toEqual({type: "set_master", amount: 1, gain: 12, ceiling: -6, width: 2})
        expect(M.describe(answer.actions[0])).toBe("Drums: volume → -96.0 dB, pan → 1.00")
        expect(M.describe(answer.actions[5])).toBe("Master: amount → 100%, gain → +12.0 dB, ceiling → -6.00 dB, width → 200%")
    })
    it("plain text answers become a reply", () => {
        expect(M.parseAnswer("Try a half-time feel.")).toEqual({reply: "Try a half-time feel.", actions: [], dropped: 0})
    })
    it("matches channel names", () => {
        const rows = [{pitch: 36, label: "909 Kick"}, {pitch: 38, label: "909 Snare"}, {pitch: 42, label: "909 Closed Hat"},
            {pitch: 46, label: "909 Open Hat"}, {pitch: 39, label: "909 Clap"}]
        expect(M.matchChannel("kick", rows)).toBe(36)
        expect(M.matchChannel("Hi-Hat", rows)).toBe(42)
        expect(M.matchChannel("open hat", rows)).toBe(46)
        expect(M.matchChannel("claps", rows)).toBe(39)
        expect(M.matchChannel(38, rows)).toBe(38)
        expect(M.matchChannel("cowbell", rows)).toBeNull()
    })
    it("maps provider errors to friendly text", () => {
        expect(M.errorMessage(401, "")).toMatch(/rejected the API key/)
        expect(M.errorMessage(429, "")).toMatch(/Rate limit/)
        expect(M.errorMessage(400, '{"error":{"message":"bad model"}}')).toMatch(/bad model/)
    })
})
