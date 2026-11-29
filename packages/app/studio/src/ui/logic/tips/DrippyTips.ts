import {DefaultObservableValue} from "@opendaw/lib-std"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {TipCatalog, TipEntry} from "./TipCatalog"

// Drippy Beats tooltips: one styled card (name, a one-line description, Logic and FL keys) for every control.
// Controls that already own a tooltip (TextTooltip) get the richer card through `renderInto`; everything else
// (native titles, untitled buttons, panel headers, Channel Rack controls) is picked up by `install`.
export namespace DrippyTips {
    const StorageKey = "drippy-beats.tooltips"

    export type Tip = { name: string, desc?: string, logic?: string, fl?: string }

    const readEnabled = (): boolean => {
        try {return localStorage.getItem(StorageKey) !== "off"} catch {return true}
    }

    export const enabled = new DefaultObservableValue<boolean>(readEnabled())
    enabled.subscribe(owner => {
        try {localStorage.setItem(StorageKey, owner.getValue() ? "on" : "off")} catch {/* private mode */}
    })

    const logicKeyOf = (entry: TipEntry): string | undefined => {
        if (entry.shortcut !== undefined) {
            const shortcut = GlobalShortcuts[entry.shortcut]?.shortcut
            if (shortcut !== undefined) {return shortcut.format().join("")}
        }
        return entry.logic
    }

    export const lookup = (name: string): TipEntry | undefined => TipCatalog[name.trim().toLowerCase()]

    // "Label (⌘U)" → name + key, plus the catalog's description and FL key
    export const parse = (text: string): Tip => {
        const [first, ...rest] = text.split("\n")
        const match = first.match(/^(.*?)\s*\(([^()]{1,14})\)\s*$/)
        const name = (match === null ? first : match[1]).trim()
        const keyInText = match === null ? undefined : match[2].trim()
        const entry = lookup(name) ?? lookup(first)
        const looksLikeKey = keyInText !== undefined && !/\s{1}\w{4,}/.test(keyInText)
        return {
            name,
            desc: rest.length > 0 ? rest.join(" ") : entry?.desc ?? (looksLikeKey ? undefined : keyInText),
            logic: (looksLikeKey ? keyInText : undefined) ?? (entry === undefined ? undefined : logicKeyOf(entry)),
            fl: entry?.fl
        }
    }

    const span = (className: string, text: string): HTMLSpanElement => {
        const element = document.createElement("span")
        element.className = className
        element.textContent = text
        return element
    }

    export const renderInto = (element: HTMLElement, text: string): void => {
        const tip = parse(text)
        element.replaceChildren()
        element.classList.add("drippy-tip")
        element.appendChild(span("tip-name", tip.name))
        if (tip.desc !== undefined && tip.desc.length > 0 && tip.desc.toLowerCase() !== tip.name.toLowerCase()) {
            element.appendChild(span("tip-desc", tip.desc))
        }
        if (tip.logic !== undefined || tip.fl !== undefined) {
            const keys = span("tip-keys", "")
            if (tip.logic !== undefined) {keys.appendChild(span("tip-key", `Logic ${tip.logic}`))}
            if (tip.fl !== undefined && tip.fl !== "–") {keys.appendChild(span("tip-key fl", `FL ${tip.fl}`))}
            if (keys.childElementCount > 0) {element.appendChild(keys)}
        }
    }

    const humanize = (name: string): string => name
        .replace(/([a-z])([A-Z0-9])/g, "$1 $2")
        .replace(/[-_]/g, " ")
        .replace(/^\w/, c => c.toUpperCase())

    const DataLogicNames: Record<string, string> = {
        "step-pattern": "Pattern", "step-length": "Length", "step-resolution": "Resolution",
        "step-mode-note": "Note", "step-mode-velocity": "Velocity", "drippy-new-beat": "New Drippy Beat",
        "editor-tabs": "Editor"
    }

    // the name a control is known by: data-tip, title, aria-label, a data-logic id, its text, or its icon
    export const nameOf = (element: Element): string | undefined => {
        const explicit = element.getAttribute("data-tip") ?? element.getAttribute("title") ?? element.getAttribute("aria-label")
        if (explicit !== null && explicit.trim().length > 0) {return explicit}
        const logic = element.getAttribute("data-logic")
        if (logic !== null && DataLogicNames[logic] !== undefined) {return DataLogicNames[logic]}
        if (element.matches("[class*=ButtonCheckboxRadio].mute")) {return "Mute"}
        if (element.matches("[class*=ButtonCheckboxRadio].solo")) {return "Solo"}
        if (element.matches("[class*=PanelPlaceholder] > header")) {
            const text = element.textContent?.trim()
            return text === undefined || text.length === 0 ? undefined : text
        }
        if (element instanceof HTMLSelectElement) {return element.getAttribute("name") ?? undefined}
        const text = (element.textContent ?? "").trim()
        if (text.length >= 2 && text.length <= 28 && !/^\d/.test(text)) {return text}
        const use = element.querySelector("svg use")
        const href = use?.getAttribute("href") ?? use?.getAttribute("xlink:href")
        if (href !== null && href !== undefined && href.startsWith("#")) {return humanize(href.slice(1))}
        return undefined
    }

    const Interactive = "button, select, [role=button], [data-logic], [data-editor-tab], [title], [data-tip], " +
        "[class*=ButtonCheckboxRadio], [class*=PanelPlaceholder] > header, a.manuals"

    const findTarget = (start: Element | null): Element | null => {
        let element: Element | null = start
        for (let depth = 0; element !== null && depth < 6; depth++, element = element.parentElement) {
            if (element.hasAttribute("data-has-tip")) {return null} // it shows its own tooltip
            if (element.matches(Interactive)) {
                const box = element.getBoundingClientRect()
                if (box.width > 600 || box.height > 300) {return null} // a container, not a control
                return element
            }
        }
        return null
    }

    type Show = (element: Element, text: () => string) => void
    type Hide = (element: Element) => void

    const providers = new WeakMap<Element, () => string>()

    // hover handling for every control without its own tooltip; show/hide go through the studio's tooltip layer
    export const install = (root: Document, show: Show, hide: Hide): void => {
        root.addEventListener("pointerover", event => {
            if (!enabled.getValue()) {return}
            const target = findTarget(event.target instanceof Element ? event.target : null)
            if (target === null) {return}
            if (target.hasAttribute("title")) { // move the native title over, so the browser shows only ours
                target.setAttribute("data-tip", target.getAttribute("title") ?? "")
                target.removeAttribute("title")
            }
            if (nameOf(target) === undefined) {return}
            let provider = providers.get(target)
            if (provider === undefined) {
                provider = () => nameOf(target) ?? ""
                providers.set(target, provider)
            }
            show(target, provider)
            target.addEventListener("pointerleave", () => hide(target), {once: true})
        }, {capture: true})
    }

    // knobs and faders: the parameter's name, read from the label next to it
    export const valueLabelOf = (element: Element): string | undefined => {
        const own = element.getAttribute("data-tip") ?? element.getAttribute("title") ?? element.getAttribute("aria-label")
        if (own !== null && own.length > 0) {return own.replace(/\s*\(.*\)$/, "")}
        const has = (selector: string) => element.matches(selector) || element.querySelector(selector) !== null
        if (has("[class*=vertical-slider]")) {return "Volume fader"}
        if (element.closest("[class*=ChannelStrip]") !== null && has("[class*=knob]")) {return "Pan"}
        let node: Element | null = element
        for (let depth = 0; node !== null && depth < 3; depth++, node = node.parentElement) {
            const label = node.querySelector(":scope > .label, :scope > label, :scope > span.name, :scope > h1, :scope > h2, :scope > h3")
            const text = label?.textContent?.trim()
            if (text !== undefined && text.length > 0 && text.length < 28) {return text}
            const tip = node.getAttribute("data-tip") ?? node.getAttribute("title")
            if (tip !== null && tip.length > 0 && tip.length < 40) {return tip}
        }
        return undefined
    }
}
