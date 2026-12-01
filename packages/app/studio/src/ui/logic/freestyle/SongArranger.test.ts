import {describe, expect, it} from "vitest"
import {PPQN} from "@opendaw/lib-dsp"
import {defaultPlan, describePlan, kindOf, planFromMarkers, plays, sectionLength} from "./SongArranger"

const Bar = PPQN.Bar

describe("SongArranger plan", () => {
    it("reads section names from markers", () => {
        expect(kindOf("Intro")).toBe("intro")
        expect(kindOf("HOOK 2")).toBe("hook")
        expect(kindOf("Chorus")).toBe("hook")
        expect(kindOf("verse 1")).toBe("verse")
        expect(kindOf("Break")).toBe("bridge")
        expect(kindOf("A")).toBe(null)
    })
    it("rounds sections to whole loops", () => {
        expect(sectionLength("verse", 4 * Bar)).toBe(8 * Bar)
        expect(sectionLength("intro", 8 * Bar)).toBe(8 * Bar)  // never shorter than a loop
        expect(sectionLength("hook", 3 * Bar)).toBe(9 * Bar)
    })
    it("builds the default song after the given start", () => {
        const plan = defaultPlan(16 * Bar, 4 * Bar)
        expect(plan.map(section => section.label)).toEqual(["Intro", "Verse 1", "Hook", "Verse 2", "Hook", "Outro"])
        expect(plan[0].start).toBe(16 * Bar)
        expect(plan[1].start).toBe(20 * Bar)
        expect(plan.at(-1)!.start + plan.at(-1)!.length).toBe(56 * Bar)
        expect(describePlan(plan)).toBe("Intro 4 · Verse 1 8 · Hook 8 · Verse 2 8 · Hook 8 · Outro 4")
    })
    it("follows the user's markers and ignores other markers", () => {
        const plan = planFromMarkers([
            {position: 8 * Bar, label: "Hook"}, {position: 0, label: "Intro"}, {position: 4 * Bar, label: "Verse"},
            {position: 16 * Bar, label: "A"}, {position: 20 * Bar, label: "Outro"}], 4 * Bar)
        expect(plan.map(section => [section.kind, section.start / Bar, section.length / Bar]))
            .toEqual([["intro", 0, 4], ["verse", 4, 4], ["hook", 8, 8], ["outro", 20, 4]])
    })
    it("decides who plays where", () => {
        expect(plays("intro", "drums")).toBe(false)
        expect(plays("intro", "music")).toBe(true)
        expect(plays("verse", "vocal")).toBe(false)
        expect(plays("verse", "bass")).toBe(true)
        expect(plays("hook", "vocal")).toBe(true)
        expect(plays("outro", "bass")).toBe(false)
    })
})
