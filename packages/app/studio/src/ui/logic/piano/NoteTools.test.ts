import {describe, expect, it} from "vitest"
import {NoteTools as T} from "./NoteTools"

const note = (position: number, duration: number, pitch: number): T.Note => ({position, duration, pitch})

describe("NoteTools", () => {
    describe("strum", () => {
        it("staggers a chord lowest pitch first, leaves single notes alone", () => {
            const chord = [note(0, 240, 60), note(0, 240, 64), note(0, 240, 67)]
            const alone = note(480, 240, 72)
            const moved = T.strum([...chord, alone], 24)
            expect(moved.map(({note: movedNote, position}) => [movedNote.pitch, position]))
                .toEqual([[64, 24], [67, 48]])
        })
        it("strums each chord group independently", () => {
            const notes = [note(0, 240, 67), note(0, 240, 60), note(480, 240, 79), note(480, 240, 72), note(480, 240, 76)]
            const moved = T.strum(notes, 24)
            expect(moved.map(({note: movedNote, position}) => [movedNote.pitch, position]))
                .toEqual([[67, 24], [76, 504], [79, 528]])
        })
        it("does nothing for a zero step or fewer than two notes", () => {
            expect(T.strum([note(0, 240, 60), note(0, 240, 64)], 0)).toEqual([])
            expect(T.strum([note(0, 240, 60)], 24)).toEqual([])
            expect(T.strum([], 24)).toEqual([])
        })
    })
    describe("chop", () => {
        it("splits a note into equal slices, remainder on the last", () => {
            expect(T.chop(note(100, 241, 60), 2)).toEqual([
                {position: 100, duration: 120}, {position: 220, duration: 121}])
            expect(T.chop(note(0, 240, 60), 4)).toEqual([
                {position: 0, duration: 60}, {position: 60, duration: 60},
                {position: 120, duration: 60}, {position: 180, duration: 60}])
        })
        it("refuses notes too short to split", () => {
            expect(T.chop(note(0, 1, 60), 2)).toEqual([{position: 0, duration: 1}])
            expect(T.chop(note(0, 240, 60), 1)).toEqual([{position: 0, duration: 240}])
        })
    })
    describe("slide", () => {
        it("finds the latest-ending note before the target", () => {
            const notes = [note(0, 200, 60), note(240, 200, 64), note(480, 200, 67)]
            expect(T.slideSource(notes, note(720, 240, 72))).toBe(notes[2])
            expect(T.slideSource(notes, note(100, 240, 72))).toBeNull()
        })
        it("ignores notes that already overlap the target", () => {
            const notes = [note(0, 200, 60), note(600, 240, 69), note(480, 200, 67)]
            expect(T.slideSource(notes, note(720, 240, 72))).toBe(notes[2])
        })
        it("extends the source just into the target", () => {
            expect(T.slideDuration(note(480, 200, 67), note(720, 240, 72))).toBe(252)
            expect(T.slideDuration(note(480, 500, 67), note(720, 240, 72))).toBe(500)
        })
        it("detects slide pairs, not chords", () => {
            expect(T.isSlidePair(note(0, 240, 60), note(120, 240, 64))).toBe(true)
            expect(T.isSlidePair(note(0, 240, 60), note(0, 240, 64))).toBe(false)
            expect(T.isSlidePair(note(0, 200, 60), note(240, 240, 64))).toBe(false)
        })
    })
})
