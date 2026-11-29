import {describe, expect, it} from "vitest"
import {PhoneCompanion} from "./PhoneCompanion"

const {makeCode, channelName, storagePrefix, validateTakeReady, validateTakeMeta, nextTakeNumber, CodeAlphabet, CodeLength} = PhoneCompanion

const uid = "11111111-1111-1111-1111-111111111111"
const code = "A2B3C4"
const id = "123e4567-e89b-12d3-a456-426614174000"
const validReady = {
    id,
    name: "Freestyle hook",
    kind: "take",
    path: `${uid}/companion/${code}/${id}.wav`,
    durationSec: 12.5,
    sampleRate: 48000,
    notes: null
}

describe("PhoneCompanion.makeCode", () => {
    it("is 6 chars from the unambiguous alphabet", () => {
        for (let i = 0; i < 100; i++) {
            const value = makeCode()
            expect(value.length).toBe(CodeLength)
            for (const char of value) {expect(CodeAlphabet).toContain(char)}
        }
    })
    it("never uses 0, O, 1, I or L", () => {
        for (let i = 0; i < 100; i++) {
            expect(makeCode()).not.toMatch(/[0O1IL]/)
        }
    })
    it("generates distinct codes", () => {
        const codes = new Set(Array.from({length: 100}, () => makeCode()))
        expect(codes.size).toBeGreaterThan(90)
    })
})

describe("PhoneCompanion.channelName / storagePrefix", () => {
    it("names the channel room:companion-<code>", () => {
        expect(channelName(code)).toBe("room:companion-A2B3C4")
    })
    it("scopes storage to the user and the code", () => {
        expect(storagePrefix(uid, code)).toBe(`${uid}/companion/${code}`)
    })
})

describe("PhoneCompanion.validateTakeReady", () => {
    it("accepts a well-formed take", () => {
        const take = validateTakeReady(validReady, uid, code)
        expect(take).not.toBeNull()
        expect(take?.id).toBe(id)
        expect(take?.kind).toBe("take")
    })
    it("accepts a melody with notes", () => {
        const take = validateTakeReady({...validReady, kind: "melody",
            notes: [{pitch: 60, start: 0, length: 4, velocity: 0.8}]}, uid, code)
        expect(take).not.toBeNull()
        expect(take?.notes?.length).toBe(1)
    })
    it("rejects a path outside this user's session folder", () => {
        expect(validateTakeReady({...validReady, path: `other-user/companion/${code}/${id}.wav`}, uid, code)).toBeNull()
    })
    it("rejects path traversal", () => {
        expect(validateTakeReady({...validReady, path: `${uid}/companion/${code}/../${id}.wav`}, uid, code)).toBeNull()
    })
    it("rejects a non-UUID id", () => {
        expect(validateTakeReady({...validReady, id: "not-a-uuid"}, uid, code)).toBeNull()
    })
    it("rejects an unknown kind", () => {
        expect(validateTakeReady({...validReady, kind: "loop"}, uid, code)).toBeNull()
    })
    it("rejects a zero or absurd duration", () => {
        expect(validateTakeReady({...validReady, durationSec: 0}, uid, code)).toBeNull()
        expect(validateTakeReady({...validReady, durationSec: 3601}, uid, code)).toBeNull()
    })
    it("rejects out-of-range notes", () => {
        expect(validateTakeReady({...validReady, kind: "melody",
            notes: [{pitch: 200, start: 0, length: 4, velocity: 0.8}]}, uid, code)).toBeNull()
        expect(validateTakeReady({...validReady, kind: "melody",
            notes: Array.from({length: 257}, () => ({pitch: 60, start: 0, length: 4, velocity: 0.8}))}, uid, code)).toBeNull()
    })
    it("rejects non-object payloads", () => {
        expect(validateTakeReady(null, uid, code)).toBeNull()
        expect(validateTakeReady("take", uid, code)).toBeNull()
    })
})

describe("PhoneCompanion.validateTakeMeta", () => {
    it("accepts a version-1 sidecar", () => {
        const meta = validateTakeMeta({version: 1, id, name: "Hook", kind: "take",
            durationSec: 8, sampleRate: 44100, notes: null})
        expect(meta).not.toBeNull()
        expect(meta?.version).toBe(1)
    })
    it("rejects other versions and missing ids", () => {
        expect(validateTakeMeta({version: 2, id, name: "Hook", kind: "take",
            durationSec: 8, sampleRate: 44100, notes: null})).toBeNull()
        expect(validateTakeMeta({version: 1, name: "Hook", kind: "take",
            durationSec: 8, sampleRate: 44100, notes: null})).toBeNull()
    })
})

describe("PhoneCompanion.nextTakeNumber", () => {
    it("starts at 1 with no takes", () => {
        expect(nextTakeNumber([])).toBe(1)
    })
    it("continues from the highest Take N", () => {
        expect(nextTakeNumber(["Take 1", "Take 2"])).toBe(3)
        expect(nextTakeNumber(["Take 3", "Take 1"])).toBe(4)
        expect(nextTakeNumber(["Take 10"])).toBe(11)
    })
    it("ignores labels that are not Take N", () => {
        expect(nextTakeNumber(["Hook", "Take 2", "Hum · Verse"])).toBe(3)
    })
})
