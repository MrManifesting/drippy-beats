// Pure sizing rules for small screens (unit-tested): how tall the docked panels may be for the window's height,
// whether the side panels start collapsed for its width, and how far the header must compact.
export namespace LayoutProfile {
    export type Sizes = {
        readonly devices: number        // fixed height of the Devices panel's content (it scrolls when the device is taller)
        readonly editorMin: number
        readonly mixerMin: number
        readonly timelineMin: number
        readonly collapseInspector: boolean
        readonly collapseLibrary: boolean
    }

    // the stock sizes (Default.ts) are made for 900+ px tall windows
    export const Stock: Sizes = {devices: 248, editorMin: 248, mixerMin: 340, timelineMin: 94, collapseInspector: false, collapseLibrary: false}

    export const InspectorBelow = 1180
    export const LibraryBelow = 1500

    export const sizes = (width: number, height: number): Sizes => {
        const collapseInspector = width < InspectorBelow
        const collapseLibrary = width < LibraryBelow
        if (height >= 900) {return {...Stock, collapseInspector, collapseLibrary}}
        if (height >= 800) {return {devices: 210, editorMin: 200, mixerMin: 280, timelineMin: 150, collapseInspector, collapseLibrary}}
        if (height >= 700) {return {devices: 172, editorMin: 150, mixerMin: 230, timelineMin: 140, collapseInspector, collapseLibrary}}
        if (height >= 620) {return {devices: 150, editorMin: 132, mixerMin: 200, timelineMin: 120, collapseInspector, collapseLibrary}}
        return {devices: 128, editorMin: 112, mixerMin: 170, timelineMin: 96, collapseInspector, collapseLibrary}
    }

    // header compaction steps, applied one by one until the controls fit in one row; the last one wraps
    export const HeaderLevels = 5
}
