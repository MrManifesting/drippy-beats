import {describe, expect, it} from "vitest"
import {autoComp, BarStats, choicesToCells, scoreBar} from "./AutoComp"

const sung = (rms = 0.2, active = 0.9, clipped = 0): BarStats => ({rms, peak: rms * 3, clipped, active, covered: true})
const silent: BarStats = {rms: 0.0005, peak: 0.002, clipped: 0, active: 0, covered: true}
const absent: BarStats = {rms: 0, peak: 0, clipped: 0, active: 0, covered: false}

describe("AutoComp", () => {
    it("picks the take that sang the bar and skips the one that dropped words", () => {
        const takes = [[sung(), sung(0.2, 0.3), sung()], [sung(), sung(), sung()]]
        const choices = autoComp(takes)
        expect(choices[1].take).toBe(1)
        expect(choices[1].reason).toContain("most words")
    })

    it("never picks a clipped bar when a clean one exists", () => {
        const takes = [[sung(), sung(0.3, 0.9, 0.01), sung()], [sung(0.18), sung(0.18), sung(0.18)]]
        const choices = autoComp(takes, 0)
        expect(choices[1].take).toBe(1)
        expect(choices[1].reason).toContain("no clipping")
    })

    it("prefers staying on one take over tiny gains (fewer cuts)", () => {
        const takes = [[sung(0.2, 0.9), sung(0.2, 0.9), sung(0.2, 0.9), sung(0.2, 0.9)],
            [sung(0.2, 0.9), sung(0.2, 0.93), sung(0.2, 0.9), sung(0.2, 0.93)]]
        const picks = autoComp(takes).map(choice => choice.take)
        expect(new Set(picks).size).toBe(1)
    })

    it("leaves bars empty where nobody sang and ignores bars a take did not record", () => {
        const takes = [[sung(), silent, absent], [absent, silent, sung()]]
        const picks = autoComp(takes).map(choice => choice.take)
        expect(picks).toEqual([0, null, 1])
    })

    it("silence scores below any sung bar; quiet off-mic takes lose", () => {
        expect(scoreBar(silent, -14, 0, 2)).toBe(-1)
        expect(scoreBar(sung(0.02), -14, 0, 2)).toBeLessThan(scoreBar(sung(0.2), -14, 0, 2))
    })

    it("spreads bar choices over the cells", () => {
        const cells = choicesToCells([{bar: 0, take: 1, score: 1, reason: ""}, {bar: 1, take: null, score: 0, reason: ""}],
            ["a", "b"], 8)
        expect(cells).toEqual(["b", "b", "b", "b", null, null, null, null])
    })
})
