import css from "./SampleImportWatcher.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Subscription} from "@opendaw/lib-std"
import {AudioRegionBox} from "@opendaw/studio-boxes"
import {StudioService} from "@/service/StudioService"
import {SampleAnalysis} from "./SampleAnalysis"
import {ChopPlanner} from "./ChopPlanner"
import {SampleTools} from "./SampleTools"

const className = Html.adoptStyleSheet(css, "DrippySampleCard")
const OffKey = "drippy-sample-card-off"

// On every sample import (drag and drop, browser, Import menu): a small card with the tempo openDAW measured,
// the key we hear, and one-click Stretch to the project tempo / Chop. Imports made by the Sample Lab itself are quiet.
export namespace SampleImportWatcher {
    let suppressed = 0
    let card: HTMLElement | null = null
    let hideTimer: ReturnType<typeof setTimeout> | null = null
    export const suppress = (on: boolean): void => {suppressed = Math.max(0, suppressed + (on ? 1 : -1))}
    export const enabled = (): boolean => {
        try {return localStorage.getItem(OffKey) === null} catch {return true}
    }
    export const setEnabled = (on: boolean): void => {
        try {on ? localStorage.removeItem(OffKey) : localStorage.setItem(OffKey, "1")} catch {/* private mode */}
    }
    let last: {name: string, bpm: number, key: string, region: boolean} | null = null
    export const lastCard = () => last

    export const install = (service: StudioService, openLab: (region: AudioRegionBox, tab: "chop") => void): Subscription =>
        service.sampleService.subscribe(([sample, audio]) => {
            if (suppressed > 0 || sample.origin !== "import" || !enabled() || !service.hasProfile) {return}
            // the drop creates the region right after the import: give it a moment
            setTimeout(() => {
                const mono = SampleAnalysis.toMono(audio.frames, audio.numberOfFrames)
                const key = SampleAnalysis.detectKey(mono, audio.sampleRate)
                const bpm = sample.bpm > 0 ? sample.bpm : SampleAnalysis.estimateTempo(mono, audio.sampleRate).bpm
                const region = SampleTools.regionsFor(service.project, sample.uuid).at(-1) ?? null
                show(service, sample.name, bpm, key, region, openLab)
            }, 400)
        })

    const show = (service: StudioService, name: string, bpm: number, key: SampleAnalysis.Key,
                  region: AudioRegionBox | null, openLab: (region: AudioRegionBox, tab: "chop") => void): void => {
        card?.remove()
        if (hideTimer !== null) {clearTimeout(hideTimer)}
        const project = service.project
        const projectBpm = project.timelineBox.bpm.getValue()
        const match = ChopPlanner.tempoMatch(bpm, projectBpm)
        const keySure = key.confidence >= 0.35
        last = {name, bpm: Math.round(match.bpm * 10) / 10, key: SampleAnalysis.keyName(key), region: region !== null}
        const element = document.createElement("div")
        element.className = className
        element.setAttribute("data-logic", "sample-card")
        const title = document.createElement("div")
        title.className = "title"
        title.textContent = `🎵 ${name}`
        const facts = document.createElement("div")
        facts.className = "facts"
        facts.setAttribute("data-logic", "sample-card-facts")
        facts.textContent = `${bpm > 0 ? `${Math.round(match.bpm * 10) / 10} BPM` : "no steady tempo"} · ${SampleAnalysis.keyName(key)}${keySure ? "" : "?"}`
        const actions = document.createElement("div")
        actions.className = "actions"
        const button = (label: string, logic: string, tip: string, onclick: () => void) => {
            const b = document.createElement("button")
            b.textContent = label
            b.setAttribute("data-logic", logic)
            b.setAttribute("data-tip", tip)
            b.onclick = onclick
            actions.appendChild(b)
            return b
        }
        if (region !== null && bpm > 0 && Math.abs(match.bpm - projectBpm) > 0.05) {
            button(`⏩ Stretch to ${Math.round(projectBpm * 10) / 10}`, "sample-card-stretch", "Stretch to project tempo", async () => {
                await SampleTools.stretchToProject(service, region, match.bpm)
                facts.textContent = `✅ Follows ${Math.round(projectBpm * 10) / 10} BPM now (Ctrl+Z undoes it)`
                dismissLater(4000)
            })
        }
        if (region !== null) {
            button("🔪 Chop…", "sample-card-chop", "Chop & stretch", () => {
                openLab(region, "chop")
                hide()
            })
        }
        const off = document.createElement("button")
        off.className = "link"
        off.textContent = "Don't show"
        off.title = "Stop showing this card on import (turn it back on in the Sample Lab)"
        off.onclick = () => {
            setEnabled(false)
            hide()
        }
        const closeButton = document.createElement("button")
        closeButton.className = "close"
        closeButton.textContent = "✕"
        closeButton.onclick = () => hide()
        element.append(closeButton, title, facts, actions, off)
        document.body.appendChild(element)
        card = element
        dismissLater(20000)
        element.onmouseenter = () => {if (hideTimer !== null) {clearTimeout(hideTimer)}}
        element.onmouseleave = () => dismissLater(6000)
    }

    const dismissLater = (ms: number) => {
        if (hideTimer !== null) {clearTimeout(hideTimer)}
        hideTimer = setTimeout(() => hide(), ms)
    }

    export const hide = (): void => {
        card?.remove()
        card = null
    }
}
