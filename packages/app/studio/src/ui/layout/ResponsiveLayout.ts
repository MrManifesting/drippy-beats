import css from "./ResponsiveLayout.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"
import {PanelType} from "@/ui/workspace/PanelType"
import {Workspace} from "@/ui/workspace/Workspace"
import {PanelState} from "@/ui/workspace/PanelState"
import {LayoutProfile} from "./LayoutProfile"

Html.adoptStyleSheet(css, "drippy-responsive")

// Makes the studio fit the browser window: smaller docked panels on short screens (Devices scrolls), the Inspector
// collapses on narrow ones, and the header compacts step by step (tighter gaps, icon-only buttons, a smaller LCD,
// then two rows) so no control is cut off. "Fit to Window" re-applies all of it.
export namespace ResponsiveLayout {
    let service: StudioService | null = null
    let autoCollapsed = false
    let applied: LayoutProfile.Sizes | null = null
    let frame = 0

    const panels = (): Map<string, PanelState> => {
        const result = new Map<string, PanelState>()
        const walk = (content: Workspace.Content) => {
            if (content.type === "panel") {
                if (!result.has(content.name)) {result.set(content.name, content)}
            } else {content.contents.forEach(walk)}
        }
        walk(Workspace.Default.default.content)
        return result
    }

    export const install = (studio: StudioService): void => {
        service = studio
        addEventListener("resize", schedule)
        // labels change (account name, sync status): re-check the header now and then, cheaply
        setInterval(() => {
            const element = header()
            if (element !== null && (!fits(element) || element.dataset.width !== String(innerWidth))) {schedule()}
        }, 1500)
        studio.layout.screen.subscribe(() => schedule())
        studio.projectProfileService.subscribe(() => setTimeout(schedule, 50))
        schedule()
        Object.defineProperty(window, "drippyLayout", {configurable: true, get: () => ({
            sizes: applied, headerLevel: Number(header()?.dataset.compact ?? 0), autoCollapsed
        })})
    }

    const schedule = (): void => {
        cancelAnimationFrame(frame)
        frame = requestAnimationFrame(() => apply(false))
    }

    const header = (): HTMLElement | null => document.querySelector<HTMLElement>("header[class^='Header']")

    // the stock constraint objects are shared by the panels; resizing them here is read by their next layout pass
    const applyPanels = (sizes: LayoutProfile.Sizes): void => {
        const map = panels()
        const set = (name: string, change: (constrains: Workspace.LayoutConstrains) => void) => {
            const state = map.get(name)
            if (state !== undefined) {change(state.constrains)}
        }
        set("Devices", c => {if (c.type === "fixed") {c.fixedSize = sizes.devices}})
        set("Editor", c => {if (c.type === "flex") {c.minSize = sizes.editorMin}})
        set("Mixer", c => {if (c.type === "flex") {c.minSize = sizes.mixerMin}})
        set("Timeline", c => {if (c.type === "flex") {c.minSize = sizes.timelineMin}})
        // patch the open panels now (closed ones pick it up when they open)
        const HeaderSize = 18
        const style = (name: string, min: number, max?: number) => {
            const element = document.querySelector<HTMLElement>(`[data-panel-type='${name}'].vertical:not(.closed)`)
            if (element === null) {return}
            element.style.minHeight = `${min}px`
            if (max !== undefined) {element.style.maxHeight = `${max}px`}
        }
        style("Devices", sizes.devices + HeaderSize, sizes.devices + HeaderSize)
        style("Editor", sizes.editorMin)
        style("Mixer", sizes.mixerMin)
        style("Timeline", sizes.timelineMin)
    }

    const applySides = (sizes: LayoutProfile.Sizes, force: boolean): void => {
        if (service === null || !service.hasProfile) {return}
        const inspector = service.panelLayout.getByType(PanelType.Inspector)
        if (sizes.collapseInspector && (inspector.isVisible || force) && (!autoCollapsed || force)) {
            if (inspector.isVisible) {inspector.toggleMinimize()}
            autoCollapsed = true
        } else if (!sizes.collapseInspector && autoCollapsed) {
            if (!inspector.isVisible) {inspector.toggleMinimize()}
            autoCollapsed = false
        }
        if (force && sizes.collapseLibrary) {
            const library = service.panelLayout.getByType(PanelType.BrowserPanel)
            if (library.isVisible) {library.toggleMinimize()}
        }
    }

    const shorten = (element: HTMLElement, on: boolean): void => {
        if (on) {
            if (element.dataset.full === undefined) {element.dataset.full = element.textContent ?? ""}
            const full = element.dataset.full
            const emoji = full.match(/^\s*(\p{Extended_Pictographic}\uFE0F?|☁)/u)?.[0]?.trim()
            if (emoji !== undefined && element.textContent !== emoji) {element.textContent = emoji}
        } else if (element.dataset.full !== undefined) {
            // the app may have changed the label meanwhile (account name, sync status): only restore our own short form
            if (element.textContent !== null && element.textContent.length <= 2) {element.textContent = element.dataset.full}
            delete element.dataset.full
        }
    }

    const fits = (element: HTMLElement): boolean => {
        if (element.scrollWidth > element.clientWidth + 1) {return false}
        const right = Math.min(element.getBoundingClientRect().right, innerWidth)
        for (const child of Array.from(element.children) as Array<HTMLElement>) {
            const rect = child.getBoundingClientRect()
            if (rect.width > 0 && rect.right > right + 1) {return false}
        }
        return true
    }

    const applyHeader = (): void => {
        const element = header()
        if (element === null) {return}
        const buttons = Array.from(element.querySelectorAll<HTMLElement>(
            ":scope > .drippy-freestyle-button, :scope > .drippy-ai-button, :scope > .drippy-samples-button, :scope > .drippy-share-button, :scope > .drippy-account-button"))
        const setLevel = (level: number) => {
            element.dataset.compact = String(level)
            buttons.forEach(button => shorten(button, level >= 2))
        }
        element.dataset.width = String(innerWidth)
        setLevel(0)
        for (let level = 1; level <= LayoutProfile.HeaderLevels && !fits(element); level++) {setLevel(level)}
    }

    export const apply = (force: boolean): void => {
        const sizes = LayoutProfile.sizes(innerWidth, innerHeight)
        applyPanels(sizes)
        applySides(sizes, force)
        applyHeader()
        applied = sizes
    }

    // View > Fit to Window: re-apply the sizes for this window, collapse the side panels if it is narrow
    export const fit = (): void => {
        autoCollapsed = false
        apply(true)
        requestAnimationFrame(() => dispatchEvent(new Event("resize")))
    }
}
