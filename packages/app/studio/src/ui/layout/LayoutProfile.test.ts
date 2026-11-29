import {describe, expect, it} from "vitest"
import {LayoutProfile} from "./LayoutProfile"

const Header = 70, Footer = 20, Headers = 4 * 18 // header (wrapped worst case), footer, 4 panel title bars

describe("LayoutProfile", () => {
    it("keeps the stock sizes on tall windows", () => {
        expect(LayoutProfile.sizes(1920, 1080)).toEqual({...LayoutProfile.Stock, collapseInspector: false, collapseLibrary: false})
    })
    it("collapses the side panels on narrow windows", () => {
        expect(LayoutProfile.sizes(1024, 640).collapseInspector).toBe(true)
        expect(LayoutProfile.sizes(1280, 720).collapseInspector).toBe(false)
        expect(LayoutProfile.sizes(1440, 900).collapseLibrary).toBe(true)
        expect(LayoutProfile.sizes(1600, 900).collapseLibrary).toBe(false)
    })
    it.each([[1280, 700], [1280, 720], [1366, 768], [1440, 780], [1440, 900], [1024, 640], [1024, 560]])(
        "fits the docked panels' minimums into %ix%i", (w, h) => {
            const s = LayoutProfile.sizes(w, h)
            const needed = Header + Footer + Headers + s.timelineMin + s.editorMin + s.devices // mixer may be collapsed
            expect(needed).toBeLessThanOrEqual(h)
        })
    it("never grows a panel when the window shrinks", () => {
        let last = LayoutProfile.sizes(1440, 2000)
        for (let h = 1999; h >= 400; h -= 7) {
            const s = LayoutProfile.sizes(1440, h)
            expect(s.devices).toBeLessThanOrEqual(last.devices)
            expect(s.editorMin).toBeLessThanOrEqual(last.editorMin)
            last = s
        }
    })
})
