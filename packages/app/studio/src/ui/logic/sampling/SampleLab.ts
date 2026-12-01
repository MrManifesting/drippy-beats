import css from "./SampleLab.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Errors, Subscription, UUID} from "@opendaw/lib-std"
import {AudioData} from "@opendaw/lib-dsp"
import {Sample} from "@opendaw/studio-adapters"
import {AudioRegionBox, AudioSignalsmithBox, AudioUnitBox, NoteRegionBox, PlayfieldSampleBox} from "@opendaw/studio-boxes"
import {Files} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"
import {LogicViews} from "@/ui/logic/LogicViews"
import {SampleAnalysis} from "./SampleAnalysis"
import {ChopPlanner} from "./ChopPlanner"
import {StemPlanner} from "./StemPlanner"
import {StemSplitter} from "./StemSplitter"
import {SampleTools} from "./SampleTools"
import {SampleImportWatcher} from "./SampleImportWatcher"

const className = Html.adoptStyleSheet(css, "DrippySampleLab")

type Tab = "stems" | "chop"

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attributes: Record<string, string> = {},
                                                 ...children: Array<Node | string>): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag)
    for (const [key, value] of Object.entries(attributes)) {
        if (key === "className") {element.className = value} else {element.setAttribute(key, value)}
    }
    element.append(...children)
    return element
}

const AudioAccept: FilePickerAcceptType = {description: "audio", accept: {"audio/*": [".wav", ".mp3", ".flac", ".m4a", ".ogg", ".aac", ".aif", ".aiff"]}}

// The Sample Lab: ✂️ Split stems (Neural Demux, made friendly) and 🔪 Chop & stretch (onsets, grid, key, tempo)
export namespace SampleLab {
    let active: Panel | null = null
    export const isOpen = (): boolean => active !== null
    export const open = (service: StudioService, tab: Tab = "stems", region?: AudioRegionBox): void => {
        if (!service.hasProfile) {return}
        if (active === null) {active = new Panel(service)}
        active.show(tab, region)
    }
    export const close = (): void => {
        active?.dispose()
        active = null
        document.querySelector("[data-logic=sample-lab-button]")?.classList.remove("active")
    }
    export const toggle = (service: StudioService): void => {isOpen() ? close() : open(service)}
    // the panel's own file picker flows, for menu entries
    export const splitFile = (service: StudioService): void => {
        open(service, "stems")
        active?.chooseStemFile()
    }

    // read-only project summary for the headless tests
    export const facts = (service: StudioService) => {
        if (!service.hasProfile) {return null}
        const project = service.project
        const boxes = project.boxGraph.boxes()
        const audio = boxes.filter((box): box is AudioRegionBox => box instanceof AudioRegionBox).map(region => {
            const mode = region.playMode.targetVertex.map(vertex => vertex.box).unwrapOrNull()
            return {
                label: region.label.getValue(), mute: region.mute.getValue(), timeBase: region.timeBase.getValue(),
                mode: mode === null ? "none" : mode.name, transpose: mode instanceof AudioSignalsmithBox ? mode.transpose.getValue() : 0,
                position: region.position.getValue(), duration: region.duration.getValue(), loopDuration: region.loopDuration.getValue()
            }
        })
        const pads = boxes.filter((box): box is PlayfieldSampleBox => box instanceof PlayfieldSampleBox)
        const chopPads = pads.filter(pad => pad.sampleStart.getValue() > 0 || pad.sampleEnd.getValue() < 1)
        const chopRegion = boxes.find((box): box is NoteRegionBox => box instanceof NoteRegionBox && box.label.getValue() === "Chops")
        return {
            bpm: project.timelineBox.bpm.getValue(), key: SampleTools.projectKey(project), audio,
            chopPads: chopPads.map(pad => ({index: pad.index.getValue(), start: pad.sampleStart.getValue(), end: pad.sampleEnd.getValue(), pitch: pad.pitch.getValue()})),
            chopNotes: chopRegion?.events.targetVertex.mapOr(vertex => vertex.box.pointerHub.incoming().length, 0) ?? 0,
            chopBars: chopRegion === undefined ? 0 : chopRegion.loopDuration.getValue() / 3840,
            tracks: boxes.filter((box): box is AudioUnitBox => box instanceof AudioUnitBox).length
        }
    }

    interface SourceOption {readonly region: AudioRegionBox, readonly label: string, readonly uuid: string}

    class Panel {
        readonly #service: StudioService
        readonly #root: HTMLElement
        readonly #tabs: Record<Tab, HTMLButtonElement>
        readonly #pages: Record<Tab, HTMLElement>
        readonly #subscriptions: Array<Subscription> = []
        #tab: Tab = "stems"

        // stems
        readonly #stemSource: HTMLSelectElement
        readonly #stemInfo: HTMLElement
        readonly #stemChecks: Record<StemPlanner.StemName, HTMLInputElement>
        readonly #engine: HTMLSelectElement
        readonly #model: HTMLSelectElement
        readonly #estimate: HTMLElement
        readonly #muteOriginal: HTMLInputElement
        readonly #splitButton: HTMLButtonElement
        readonly #progress: HTMLElement
        readonly #progressBar: HTMLElement
        readonly #progressText: HTMLElement
        readonly #cancelButton: HTMLButtonElement
        readonly #stemResult: HTMLElement
        #stemFile: File | null = null
        #webgpu = false
        #stemSeconds = 0
        #stemChannels: 1 | 2 = 2
        #abort: AbortController | null = null
        #modelState: {bytes: number, cached: boolean} | null = null
        #lastSplit: {engine: string, fellBack: boolean, seconds: number, stems: number} | null = null

        // chop & stretch
        readonly #chopSource: HTMLSelectElement
        readonly #canvas: HTMLCanvasElement
        readonly #bpm: HTMLInputElement
        readonly #key: HTMLSelectElement
        readonly #analysisText: HTMLElement
        readonly #matchText: HTMLElement
        readonly #stretchMode: HTMLSelectElement
        readonly #stretchKey: HTMLInputElement
        readonly #stretchButton: HTMLButtonElement
        readonly #chopMode: HTMLSelectElement
        readonly #grid: HTMLSelectElement
        readonly #count: HTMLInputElement
        readonly #sensitivity: HTMLInputElement
        readonly #chopKey: HTMLInputElement
        readonly #chopCount: HTMLElement
        readonly #chopButton: HTMLButtonElement
        readonly #chopStatus: HTMLElement
        #current: {option: SourceOption, audio: AudioData, info: SampleTools.Info, analysis: SampleTools.Analysis} | null = null
        #slices: Array<ChopPlanner.Slice> = []
        #lastAction = ""

        constructor(service: StudioService) {
            this.#service = service
            const tab = (id: Tab, label: string, tip: string) => {
                const button = h("button", {"data-logic": `sample-tab-${id}`, "data-tip": tip}, label)
                button.onclick = () => this.show(id)
                return button
            }
            this.#tabs = {stems: tab("stems", "✂️ Split stems", "Split stems"), chop: tab("chop", "🔪 Chop & stretch", "Chop & stretch")}
            const closeButton = h("button", {className: "icon", title: "Close"}, "✕")
            closeButton.onclick = () => close()

            // ---- split stems page
            this.#stemSource = h("select", {"data-logic": "stem-source", "data-tip": "Stem source"})
            this.#stemSource.onchange = () => this.#stemSourceChanged()
            const chooseFile = h("button", {"data-logic": "stem-file", "data-tip": "Choose a song file"}, "📂 Choose a song…")
            chooseFile.onclick = () => this.chooseStemFile()
            this.#stemInfo = h("p", {className: "info", "data-logic": "stem-info"})
            this.#stemChecks = Object.fromEntries(StemPlanner.StemNames.map(name =>
                [name, h("input", {type: "checkbox", "data-logic": `stem-${name}`})])) as Record<StemPlanner.StemName, HTMLInputElement>
            Object.values(this.#stemChecks).forEach(check => {
                check.checked = true
                check.onchange = () => this.#refreshStems()
            })
            const autoOption = h("option", {value: "auto"}, "Auto (checking for a graphics card…)")
            const gpuOption = h("option", {value: "webgpu"}, "Graphics card (WebGPU)")
            this.#engine = h("select", {"data-logic": "stem-engine", "data-tip": "Stem engine"},
                autoOption, gpuOption, h("option", {value: "wasm"}, "Processor (CPU, works everywhere)"))
            StemSplitter.webgpuUsable().then(ok => {
                this.#webgpu = ok
                autoOption.textContent = `Auto (${ok ? "graphics card, CPU if it fails" : "processor: no usable WebGPU here"})`
                gpuOption.textContent = `Graphics card (WebGPU)${ok ? "" : " – not available"}`
                gpuOption.disabled = !ok
                if (!ok && this.#engine.value === "webgpu") {this.#engine.value = "auto"}
                this.#refreshStems()
            })
            this.#engine.onchange = () => this.#refreshStems()
            this.#model = h("select", {"data-logic": "stem-model", "data-tip": "Stem model"},
                ...StemSplitter.Models.map(model => h("option", {value: model.key}, model.label)))
            this.#model.onchange = () => {
                this.#modelState = null
                this.#refreshStems()
            }
            this.#estimate = h("ul", {className: "estimate", "data-logic": "stem-estimate"})
            this.#muteOriginal = h("input", {type: "checkbox", "data-logic": "stem-mute-original"})
            this.#muteOriginal.checked = true
            this.#splitButton = h("button", {className: "primary", "data-logic": "stem-split", "data-tip": "Split stems now"}, "✂️ Split stems")
            this.#splitButton.onclick = () => this.#split()
            this.#progressBar = h("div", {className: "bar"})
            this.#progressText = h("span", {"data-logic": "stem-progress-text"})
            this.#cancelButton = h("button", {"data-logic": "stem-cancel", "data-tip": "Cancel stem split"}, "Cancel")
            this.#cancelButton.onclick = () => this.#abort?.abort(Errors.AbortError)
            this.#progress = h("div", {className: "progress hidden", "data-logic": "stem-progress"},
                h("div", {className: "track"}, this.#progressBar), h("div", {className: "row"}, this.#progressText, this.#cancelButton))
            this.#stemResult = h("p", {className: "result", "data-logic": "stem-result"})
            const stemsPage = h("section", {"data-page": "stems"},
                h("p", {className: "lead"}, "Pull a song apart into drums, bass, vocals and other. It runs in this browser: nothing is uploaded."),
                h("label", {}, "Source"), h("div", {className: "row"}, this.#stemSource, chooseFile), this.#stemInfo,
                h("label", {}, "Stems"),
                h("div", {className: "stems"}, ...StemPlanner.StemNames.map(name =>
                    h("label", {className: "check", "data-tip": `Stem ${name}`}, this.#stemChecks[name], StemPlanner.StemLabels[name]))),
                h("div", {className: "grid2"},
                    h("label", {}, "Engine", this.#engine),
                    h("label", {}, "Model", this.#model)),
                h("label", {className: "check", "data-tip": "Mute the original"}, this.#muteOriginal, "Mute the original region"),
                this.#estimate,
                this.#splitButton, this.#progress, this.#stemResult)

            // ---- chop & stretch page
            this.#chopSource = h("select", {"data-logic": "chop-source", "data-tip": "Sample to chop"})
            this.#chopSource.onchange = () => this.#loadChopSource()
            const importButton = h("button", {"data-logic": "chop-import", "data-tip": "Import a sample"}, "📂 Import a sample…")
            importButton.onclick = () => this.#importSample()
            this.#canvas = h("canvas", {"data-logic": "chop-wave", width: "720", height: "120", "data-tip": "Slice preview"})
            this.#bpm = h("input", {type: "number", min: "40", max: "250", step: "0.1", "data-logic": "sample-bpm", "data-tip": "Sample tempo"})
            this.#bpm.onchange = () => this.#refreshChop()
            const half = h("button", {className: "small", "data-logic": "bpm-half", title: "Half tempo"}, "½")
            half.onclick = () => this.#scaleBpm(0.5)
            const double = h("button", {className: "small", "data-logic": "bpm-double", title: "Double tempo"}, "×2")
            double.onclick = () => this.#scaleBpm(2)
            this.#key = h("select", {"data-logic": "sample-key", "data-tip": "Sample key"})
            for (const minor of [false, true]) {
                SampleAnalysis.PitchNames.forEach((_, root) =>
                    this.#key.appendChild(h("option", {value: `${root}:${minor ? 1 : 0}`}, SampleAnalysis.keyName({root, minor}))))
            }
            this.#key.onchange = () => this.#refreshChop()
            this.#analysisText = h("p", {className: "info", "data-logic": "sample-analysis"})
            this.#matchText = h("p", {className: "match", "data-logic": "sample-match"})
            this.#stretchMode = h("select", {"data-logic": "stretch-mode", "data-tip": "Stretch mode"},
                h("option", {value: "auto"}, "Auto"), h("option", {value: "drums"}, "Drums & loops (keeps hits sharp)"),
                h("option", {value: "melodic"}, "Melodic (smooth, can transpose)"))
            this.#stretchKey = h("input", {type: "checkbox", "data-logic": "stretch-key"})
            this.#stretchKey.onchange = () => this.#refreshChop()
            this.#stretchButton = h("button", {className: "primary", "data-logic": "stretch", "data-tip": "Stretch to project tempo"}, "⏩ Stretch to project tempo")
            this.#stretchButton.onclick = () => this.#stretch()
            this.#chopMode = h("select", {"data-logic": "chop-mode", "data-tip": "Chop mode"},
                h("option", {value: "transients"}, "On hits (transients)"), h("option", {value: "grid"}, "On the beat grid"),
                h("option", {value: "equal"}, "Equal slices"))
            this.#chopMode.onchange = () => this.#refreshChop()
            this.#grid = h("select", {"data-logic": "chop-grid", "data-tip": "Chop grid"},
                ...ChopPlanner.GridChoices.map(choice => h("option", {value: String(choice.beats)}, choice.label)))
            this.#grid.value = "1"
            this.#grid.onchange = () => this.#refreshChop()
            this.#count = h("input", {type: "number", min: "2", max: String(ChopPlanner.MaxSlices), value: "8", "data-logic": "chop-equal"})
            this.#count.onchange = () => this.#refreshChop()
            this.#sensitivity = h("input", {type: "range", min: "0", max: "1", step: "0.05", value: "0.5", "data-logic": "chop-sensitivity", "data-tip": "Chop sensitivity"})
            this.#sensitivity.oninput = () => this.#redetect()
            this.#chopKey = h("input", {type: "checkbox", "data-logic": "chop-key"})
            this.#chopCount = h("span", {className: "count", "data-logic": "chop-count"})
            this.#chopButton = h("button", {className: "primary", "data-logic": "chop", "data-tip": "Chop into pads"}, "🔪 Chop into pads")
            this.#chopButton.onclick = () => this.#chop()
            this.#chopStatus = h("p", {className: "result", "data-logic": "chop-status"})
            const chopPage = h("section", {"data-page": "chop"},
                h("p", {className: "lead"}, "Find a sample's tempo and key, stretch it to your beat, or chop it into drum pads you can replay in the Channel Rack."),
                h("label", {}, "Sample"), h("div", {className: "row"}, this.#chopSource, importButton),
                this.#canvas,
                h("div", {className: "grid2"},
                    h("label", {}, "Tempo (BPM)", h("div", {className: "row"}, this.#bpm, half, double)),
                    h("label", {}, "Key", this.#key)),
                this.#analysisText, this.#matchText,
                h("h4", {}, "Stretch"),
                h("div", {className: "row"}, this.#stretchMode,
                    h("label", {className: "check", "data-tip": "Match project key"}, this.#stretchKey, "Also move to the project key")),
                this.#stretchButton,
                h("h4", {}, "Chop"),
                h("div", {className: "grid2"},
                    h("label", {}, "Cut", this.#chopMode),
                    h("label", {className: "grid-only"}, "Grid", this.#grid),
                    h("label", {className: "equal-only"}, "Slices", this.#count),
                    h("label", {className: "hits-only"}, "Sensitivity", this.#sensitivity)),
                h("div", {className: "row"},
                    h("label", {className: "check", "data-tip": "Match project key"}, this.#chopKey, "Tune pads to the project key"), this.#chopCount),
                this.#chopButton, this.#chopStatus)

            this.#pages = {stems: stemsPage, chop: chopPage}
            this.#root = h("div", {className, "data-logic": "sample-lab"},
                h("header", {}, h("span", {className: "title"}, "🎛 Sample Lab"), this.#tabs.stems, this.#tabs.chop, closeButton),
                stemsPage, chopPage)
            this.#root.addEventListener("keydown", event => {
                event.stopPropagation()
                if (event.key === "Escape") {close()}
            })
            this.#root.addEventListener("keyup", event => event.stopPropagation())
            document.body.appendChild(this.#root)
            document.querySelector("[data-logic=sample-lab-button]")?.classList.add("active")
            this.#subscriptions.push(service.projectProfileService.subscribe(() => close()))
            let pending: ReturnType<typeof setTimeout> | null = null
            this.#subscriptions.push(service.project.editing.subscribe(() => {
                if (pending !== null) {clearTimeout(pending)}
                pending = setTimeout(() => {
                    pending = null
                    this.#refreshSources()
                }, 250)
            }))
            ;(window as any).drippySampling = {
                state: () => this.state(), facts: () => SampleLab.facts(service), card: () => SampleImportWatcher.lastCard(),
                // RMS of each audio region's file in time windows (seconds), to check what landed in each stem
                levels: async (windows: ReadonlyArray<[number, number]>) => Promise.all(this.#options().map(async option => {
                    const audio = await SampleTools.loadAudio(service, option.uuid)
                    const mono = SampleAnalysis.toMono(audio.frames, audio.numberOfFrames)
                    return {label: option.region.label.getValue(), rms: windows.map(([from, to]) => {
                        let sum = 0, n = 0
                        for (let i = Math.floor(from * audio.sampleRate); i < Math.min(mono.length, to * audio.sampleRate); i++) {sum += mono[i] * mono[i]; n++}
                        return n > 0 ? Math.sqrt(sum / n) : 0
                    })}
                }))
            }
        }

        state() {
            const c = this.#current
            return {
                tab: this.#tab,
                stemSource: this.#stemSource.value, stemSeconds: this.#stemSeconds, stems: this.#chosenStems(),
                estimate: Array.from(this.#estimate.querySelectorAll("li")).map(li => li.className + ":" + li.textContent),
                busy: this.#abort !== null, progress: this.#progressText.textContent, result: this.#stemResult.textContent,
                lastSplit: this.#lastSplit, webgpu: this.#webgpu, engine: this.#chosenEngine(),
                chop: c === null ? null : {
                    name: c.info.name, duration: c.info.duration, importBpm: c.info.importBpm,
                    detectedBpm: c.analysis.tempo.bpm, bpm: Number(this.#bpm.value), key: this.#key.value,
                    keyName: this.#key.selectedOptions[0]?.textContent, onsets: c.analysis.onsets.length,
                    slices: this.#slices.length, match: this.#matchText.textContent
                },
                lastAction: this.#lastAction, chopStatus: this.#chopStatus.textContent
            }
        }

        dispose(): void {
            this.#abort?.abort(Errors.AbortError)
            this.#subscriptions.forEach(subscription => subscription.terminate())
            this.#root.remove()
        }

        show(tab: Tab, region?: AudioRegionBox): void {
            this.#tab = tab
            for (const id of ["stems", "chop"] as const) {
                this.#tabs[id].classList.toggle("active", id === tab)
                this.#pages[id].classList.toggle("hidden", id !== tab)
            }
            this.#refreshSources()
            if (region !== undefined) {
                const id = UUID.toString(region.address.uuid)
                if (tab === "stems") {
                    this.#stemSource.value = id
                    this.#stemSourceChanged()
                } else {
                    this.#chopSource.value = id
                    this.#loadChopSource()
                }
            } else if (tab === "chop" && this.#current === null && this.#chopSource.options.length > 1) {
                this.#chopSource.selectedIndex = 1
                this.#loadChopSource()
            } else if (tab === "stems") {
                this.#stemSourceChanged()
            }
        }

        // ---------------------------------------------------------------- sources
        #options(): Array<SourceOption> {
            const project = this.#service.project
            return project.boxGraph.boxes()
                .filter((box): box is AudioRegionBox => box instanceof AudioRegionBox)
                .flatMap(region => region.file.targetVertex.match({
                    none: () => [],
                    some: vertex => [{region, uuid: UUID.toString(vertex.box.address.uuid),
                        label: `${region.label.getValue() || "Audio"} (bar ${Math.floor(region.position.getValue() / 3840) + 1})${region.mute.getValue() ? " · muted" : ""}`}]
                }))
        }

        #selectedAudioRegion(): AudioRegionBox | null {
            const selected = this.#service.project.regionSelection.selected().map(adapter => adapter.box)
            return selected.find((box): box is AudioRegionBox => box instanceof AudioRegionBox) ?? null
        }

        #refreshSources(): void {
            const options = this.#options()
            const fill = (select: HTMLSelectElement, placeholder: string, extra?: HTMLOptionElement) => {
                const previous = select.value
                select.replaceChildren(h("option", {value: ""}, placeholder))
                if (extra !== undefined) {select.appendChild(extra)}
                options.forEach(option => select.appendChild(h("option", {value: UUID.toString(option.region.address.uuid)}, option.label)))
                if (Array.from(select.options).some(option => option.value === previous)) {select.value = previous}
            }
            fill(this.#stemSource, options.length === 0 ? "No audio in this project: choose a song" : "Pick audio from the project…",
                this.#stemFile !== null ? h("option", {value: "file"}, `📂 ${this.#stemFile.name}`) : undefined)
            if (this.#stemFile !== null && this.#stemSource.value === "") {this.#stemSource.value = "file"}
            if (this.#stemSource.value === "") {
                const selected = this.#selectedAudioRegion()
                if (selected !== null) {this.#stemSource.value = UUID.toString(selected.address.uuid)}
            }
            fill(this.#chopSource, options.length === 0 ? "No audio yet: import a sample" : "Pick audio from the project…")
            if (this.#current !== null) {this.#chopSource.value = UUID.toString(this.#current.option.region.address.uuid)}
        }

        #regionById(id: string): AudioRegionBox | null {
            return this.#options().find(option => UUID.toString(option.region.address.uuid) === id)?.region ?? null
        }

        // ---------------------------------------------------------------- split stems
        async chooseStemFile(): Promise<void> {
            const result = await Files.open({types: [AudioAccept]}).catch(() => [])
            const file = result.at(0)
            if (file === undefined) {return}
            this.#stemFile = file
            this.#refreshSources()
            this.#stemSource.value = "file"
            this.#stemSourceChanged()
        }

        async #stemSourceChanged(): Promise<void> {
            const value = this.#stemSource.value
            this.#stemResult.textContent = ""
            this.#muteOriginal.parentElement!.classList.toggle("hidden", value === "file" || value === "")
            if (value === "") {
                this.#stemSeconds = 0
                this.#stemInfo.textContent = "Pick a region from your project, or choose a song file (wav, mp3, flac, m4a)."
            } else if (value === "file" && this.#stemFile !== null) {
                const file = this.#stemFile
                this.#stemInfo.textContent = `${file.name} · ${StemPlanner.formatBytes(file.size)} · reading…`
                const seconds = await this.#fileSeconds(file)
                this.#stemSeconds = seconds
                this.#stemInfo.textContent = `${file.name} · ${StemPlanner.formatBytes(file.size)} · ${StemPlanner.formatDuration(seconds)}`
            } else {
                const region = this.#regionById(value)
                const uuid = region?.file.targetVertex.mapOr(vertex => UUID.toString(vertex.box.address.uuid), "")
                if (region === null || !uuid) {return}
                const {info} = await SampleTools.info(this.#service, uuid, region.label.getValue())
                this.#stemSeconds = info.duration
                this.#stemChannels = info.channels >= 2 ? 2 : 1
                this.#stemInfo.textContent = `${info.name} · ${StemPlanner.formatDuration(info.duration)} · ${info.channels >= 2 ? "stereo" : "mono"}. Stems line up with this region.`
            }
            await this.#refreshStems()
        }

        async #fileSeconds(file: File): Promise<number> {
            const url = URL.createObjectURL(file)
            try {
                const audio = new Audio()
                audio.preload = "metadata"
                audio.src = url
                return await new Promise<number>(resolve => {
                    audio.onloadedmetadata = () => resolve(Number.isFinite(audio.duration) ? audio.duration : 0)
                    audio.onerror = () => resolve(file.size / (320_000 / 8)) // unknown codec: guess from a 320 kbps mp3
                    setTimeout(() => resolve(file.size / (320_000 / 8)), 4000)
                })
            } finally {
                URL.revokeObjectURL(url)
            }
        }

        #chosenStems(): Array<StemPlanner.StemName> {
            return StemPlanner.StemNames.filter(name => this.#stemChecks[name].checked)
        }

        #chosenEngine(): "webgpu" | "wasm" {
            return StemPlanner.pickEngine(this.#engine.value as StemPlanner.Engine, this.#webgpu)
        }

        async #refreshStems(): Promise<void> {
            const model = this.#model.value as StemSplitter.ModelKey
            this.#modelState ??= await StemSplitter.modelInfo(model).catch(() => ({bytes: 250_000_000, cached: false}))
            const estimate = StemPlanner.estimate({
                seconds: this.#stemSeconds || 180, channels: this.#stemChannels, modelBytes: this.#modelState.bytes,
                cached: this.#modelState.cached, engine: this.#chosenEngine(), deviceMemoryGB: StemSplitter.deviceMemoryGB()
            })
            this.#estimate.replaceChildren(...estimate.notes.map(note => h("li", {className: note.level}, note.text)))
            if (this.#stemSeconds === 0) {this.#estimate.prepend(h("li", {className: "ok"}, "Estimates below assume a 3 minute song."))}
            const busy = this.#abort !== null
            this.#splitButton.disabled = busy || this.#stemSource.value === "" || this.#chosenStems().length === 0
            this.#splitButton.textContent = estimate.level === "danger" ? "✂️ Split anyway" : "✂️ Split stems"
        }

        async #split(): Promise<void> {
            if (this.#abort !== null) {return}
            const value = this.#stemSource.value
            const stems = this.#chosenStems()
            if (value === "" || stems.length === 0) {return}
            const abort = new AbortController()
            this.#abort = abort
            this.#splitButton.disabled = true
            this.#progress.classList.remove("hidden")
            this.#stemResult.textContent = ""
            this.#stemResult.className = "result"
            const onState = (state: StemSplitter.State) => {
                const names: Record<StemSplitter.Stage, string> = {
                    decode: "Reading audio", download: "Downloading model", load: "Loading model", separate: "Splitting",
                    import: "Adding tracks", done: "Done", cancelled: "Cancelled", error: "Failed"
                }
                const share: Partial<Record<StemSplitter.Stage, [number, number]>> = {
                    decode: [0, 0.03], download: [0.03, 0.3], load: [0.03, 0.08], separate: [0.08, 0.95], import: [0.95, 1], done: [1, 1]
                }
                const [from, to] = share[state.stage] ?? [0, 1]
                this.#progressBar.style.width = `${Math.round((from + (to - from) * state.progress) * 100)}%`
                const engine = state.engine === undefined ? "" : state.engine === "webgpu" ? " · graphics card (CPU if it can't)" : " · CPU"
                const eta = state.eta !== undefined && state.eta !== null ? ` · about ${StemPlanner.formatDuration(state.eta)} left` : ""
                const percent = state.stage === "separate" || state.stage === "download" ? ` ${Math.round(state.progress * 100)}%` : ""
                this.#progressText.textContent = `${names[state.stage]}${percent}${engine}${eta}`
                this.#progress.setAttribute("data-stage", state.stage)
            }
            try {
                onState({stage: "decode", progress: 0, message: ""})
                let source: StemSplitter.Source
                if (value === "file" && this.#stemFile !== null) {
                    const decoded = await StemSplitter.decodeFile(this.#stemFile)
                    source = {name: this.#stemFile.name.replace(/\.[^.]+$/, "").slice(0, 32), ...decoded}
                } else {
                    const region = this.#regionById(value)
                    const uuid = region?.file.targetVertex.mapOr(vertex => UUID.toString(vertex.box.address.uuid), "")
                    if (region === null || !uuid) {throw new Error("The region is gone.")}
                    const data = await SampleTools.loadAudio(this.#service, uuid)
                    const decoded = await StemSplitter.toPlanar(data)
                    // the stems line up with the region either way; it is unmuted again below if asked
                    source = {name: (region.label.getValue() || "Audio").slice(0, 32), ...decoded, region}
                }
                if (abort.signal.aborted) {throw Errors.AbortError}
                const muteRegion = this.#muteOriginal.checked
                SampleImportWatcher.suppress(true)
                const result = await StemSplitter.run(this.#service, source, {
                    model: this.#model.value as StemSplitter.ModelKey, engine: this.#chosenEngine(), stems, onState, signal: abort.signal
                }).finally(() => SampleImportWatcher.suppress(false))
                if (!muteRegion && source.region !== undefined) {
                    const region = source.region
                    this.#service.project.editing.modify(() => region.mute.setValue(false), false)
                }
                this.#lastSplit = {engine: result.engine, fellBack: result.fellBack, seconds: result.seconds, stems: result.regions.length}
                this.#stemResult.textContent = `✅ ${result.regions.length} stem track${result.regions.length === 1 ? "" : "s"} added (${result.engine === "webgpu" ? "graphics card" : "CPU"}, ${StemPlanner.formatDuration(result.seconds)}).`
                    + (result.fellBack ? " The graphics card failed, so it finished on the processor." : "")
                    + " Ctrl+Z removes them."
                this.#stemResult.className = "result ok"
                this.#modelState = null
            } catch (error) {
                if (Errors.isAbort(error) || abort.signal.aborted) {
                    onState({stage: "cancelled", progress: 0, message: ""})
                    this.#stemResult.textContent = "Cancelled. Nothing was added to your project."
                } else {
                    console.warn(error)
                    onState({stage: "error", progress: 0, message: ""})
                    this.#stemResult.textContent = `Could not split: ${error instanceof Error ? error.message : String(error)}. `
                        + "Try the processor (CPU) engine, a shorter file, or close other tabs."
                    this.#stemResult.className = "result error"
                }
            } finally {
                this.#abort = null
                this.#progress.classList.add("hidden")
                await this.#refreshStems()
            }
        }

        // ---------------------------------------------------------------- chop & stretch
        async #importSample(): Promise<void> {
            const result = await Files.open({types: [AudioAccept]}).catch(() => [])
            const file = result.at(0)
            if (file === undefined) {return}
            this.#chopStatus.textContent = `Importing ${file.name}…`
            SampleImportWatcher.suppress(true)
            let sample: Sample
            try {
                sample = await this.#service.sampleService.importFile({name: file.name.replace(/\.[^.]+$/, ""), arrayBuffer: await file.arrayBuffer()})
            } catch (error) {
                this.#chopStatus.textContent = `Could not import ${file.name}.`
                return
            } finally {
                SampleImportWatcher.suppress(false)
            }
            await this.#service.sampleManager.getAudioData(UUID.parse(sample.uuid))
            const position = 0
            const region = SampleTools.addToTimeline(this.#service, sample, sample.name, position)
            this.#refreshSources()
            this.#chopSource.value = UUID.toString(region.address.uuid)
            await this.#loadChopSource()
        }

        async #loadChopSource(): Promise<void> {
            const region = this.#regionById(this.#chopSource.value)
            if (region === null) {
                this.#current = null
                this.#draw()
                this.#analysisText.textContent = "Pick a sample from your project or import one."
                this.#matchText.textContent = ""
                this.#updateButtons()
                return
            }
            const uuid = region.file.targetVertex.mapOr(vertex => UUID.toString(vertex.box.address.uuid), "")
            this.#chopStatus.textContent = ""
            this.#chopStatus.className = "result"
            this.#analysisText.textContent = "Listening for tempo, key and hits…"
            await new Promise(resolve => setTimeout(resolve, 20))
            const {info, audio} = await SampleTools.info(this.#service, uuid, region.label.getValue())
            const analysis = SampleTools.analyse(audio, Number(this.#sensitivity.value))
            const option = this.#options().find(entry => entry.region === region)!
            this.#current = {option, audio, info, analysis}
            // prefer openDAW's import measurement when it has one (it saw the file first), else ours
            const bpm = info.importBpm > 0 ? info.importBpm : analysis.tempo.bpm
            const match = ChopPlanner.tempoMatch(bpm, this.#service.project.timelineBox.bpm.getValue())
            this.#bpm.value = bpm > 0 ? String(Math.round(match.bpm * 10) / 10) : ""
            this.#key.value = `${analysis.key.root}:${analysis.key.minor ? 1 : 0}`
            const keySure = analysis.key.confidence >= 0.35
            this.#stretchKey.checked = false
            this.#chopKey.checked = false
            this.#analysisText.textContent = `${info.name}: ${StemPlanner.formatDuration(info.duration)}`
                + ` · ${bpm > 0 ? `${Math.round(bpm * 10) / 10} BPM${info.importBpm > 0 ? "" : " (estimated)"}` : "no steady tempo found, type it in"}`
                + `${match.octave !== 1 && bpm > 0 ? ` (read as ${Math.round(match.bpm * 10) / 10} to fit your beat)` : ""}`
                + ` · ${SampleAnalysis.keyName(analysis.key)}${keySure ? "" : " (not sure: drums or noise have no clear key)"}`
                + ` · ${analysis.onsets.length} hits`
            this.#refreshChop()
        }

        #scaleBpm(factor: number): void {
            const value = Number(this.#bpm.value)
            if (value > 0) {this.#bpm.value = String(Math.round(value * factor * 10) / 10)}
            this.#refreshChop()
        }

        #redetect(): void {
            if (this.#current === null) {return}
            const onsets = SampleTools.onsets(this.#current.audio, Number(this.#sensitivity.value))
            this.#current = {...this.#current, analysis: {...this.#current.analysis, onsets}}
            this.#refreshChop()
        }

        #sampleKey(): {root: number, minor: boolean} {
            const [root, minor] = this.#key.value.split(":").map(Number)
            return {root, minor: minor === 1}
        }

        #refreshChop(): void {
            const mode = this.#chopMode.value as ChopPlanner.Mode
            this.#pages.chop.setAttribute("data-chop-mode", mode)
            const c = this.#current
            if (c === null) {
                this.#slices = []
                this.#updateButtons()
                this.#draw()
                return
            }
            const bpm = Number(this.#bpm.value)
            const firstHit = c.analysis.onsets[0]?.time ?? 0
            this.#slices = ChopPlanner.plan({
                mode, duration: c.info.duration, onsets: c.analysis.onsets, bpm,
                beatsPerSlice: Number(this.#grid.value), count: Number(this.#count.value),
                offset: firstHit < 0.25 ? firstHit : 0
            })
            const project = this.#service.project
            const projectBpm = project.timelineBox.bpm.getValue()
            const projectKey = SampleTools.projectKey(project)
            const shift = ChopPlanner.keyShift(this.#sampleKey(), projectKey)
            const ratio = bpm > 0 ? projectBpm / bpm : 0
            this.#matchText.textContent = bpm > 0
                ? `Your beat: ${Math.round(projectBpm * 10) / 10} BPM, ${SampleAnalysis.keyName(projectKey)}. `
                + `Stretch ×${ratio.toFixed(2)}${Math.abs(ratio - 1) < 0.005 ? " (already in time)" : ratio > 1.35 || ratio < 0.75 ? " (a big stretch: it sounds most natural within ±15%)" : ""}`
                + `, key ${shift === 0 ? "already fits" : `${shift > 0 ? "+" : ""}${shift} semitones to fit`}.`
                : `Your beat: ${Math.round(projectBpm * 10) / 10} BPM. Type the sample's tempo to stretch it.`
            this.#matchText.setAttribute("data-shift", String(shift))
            this.#chopCount.textContent = `${this.#slices.length} slice${this.#slices.length === 1 ? "" : "s"} → pads C1 and up`
            this.#updateButtons()
            this.#draw()
        }

        #updateButtons(): void {
            const c = this.#current
            const bpm = Number(this.#bpm.value)
            this.#stretchButton.disabled = c === null || !(bpm > 0)
            this.#stretchButton.textContent = `⏩ Stretch to ${Math.round(this.#service.project.timelineBox.bpm.getValue() * 10) / 10} BPM`
            this.#chopButton.disabled = c === null || this.#slices.length === 0
        }

        #draw(): void {
            const canvas = this.#canvas
            const width = canvas.clientWidth > 0 ? Math.round(canvas.clientWidth * devicePixelRatio) : canvas.width
            const height = canvas.clientHeight > 0 ? Math.round(canvas.clientHeight * devicePixelRatio) : canvas.height
            canvas.width = width
            canvas.height = height
            const context = canvas.getContext("2d")
            if (context === null) {return}
            context.fillStyle = "#121416"
            context.fillRect(0, 0, width, height)
            const c = this.#current
            if (c === null) {
                context.fillStyle = "rgba(255,255,255,0.35)"
                context.font = `${12 * devicePixelRatio}px sans-serif`
                context.fillText("No sample yet", 12 * devicePixelRatio, height / 2)
                return
            }
            const {audio, info} = c
            const frames = audio.numberOfFrames
            const channel = audio.frames[0]
            const mid = height / 2
            const sliceColors = ["#ffb454", "#5ad1ff"]
            this.#slices.forEach((slice, i) => {
                context.fillStyle = i % 2 === 0 ? "rgba(255,180,84,0.08)" : "rgba(90,209,255,0.08)"
                const x0 = slice.start / info.duration * width, x1 = slice.end / info.duration * width
                context.fillRect(x0, 0, x1 - x0, height)
            })
            context.fillStyle = "#7fd1a8"
            const step = frames / width
            for (let x = 0; x < width; x++) {
                let min = 0, max = 0
                const from = Math.floor(x * step), to = Math.min(frames, Math.floor((x + 1) * step))
                for (let i = from; i < to; i += Math.max(1, Math.floor((to - from) / 64))) {
                    const v = channel[i]
                    if (v < min) {min = v}
                    if (v > max) {max = v}
                }
                context.fillRect(x, mid - max * mid * 0.95, 1, Math.max(1, (max - min) * mid * 0.95))
            }
            this.#slices.forEach((slice, i) => {
                const x = Math.round(slice.start / info.duration * width)
                context.fillStyle = sliceColors[i % 2]
                context.fillRect(x, 0, Math.max(1, devicePixelRatio), height)
                context.font = `${10 * devicePixelRatio}px sans-serif`
                context.fillText(String(i + 1), x + 3 * devicePixelRatio, 12 * devicePixelRatio)
            })
        }

        async #stretch(): Promise<void> {
            const c = this.#current
            const bpm = Number(this.#bpm.value)
            if (c === null || !(bpm > 0)) {return}
            const shift = this.#stretchKey.checked ? ChopPlanner.keyShift(this.#sampleKey(), SampleTools.projectKey(this.#service.project)) : 0
            try {
                await SampleTools.stretchToProject(this.#service, c.option.region, bpm, shift, this.#stretchMode.value as SampleTools.StretchMode)
                const projectBpm = this.#service.project.timelineBox.bpm.getValue()
                this.#lastAction = `stretch:${bpm}->${projectBpm}:${shift}`
                this.#chopStatus.textContent = `✅ "${c.info.name}" now follows the project tempo (${Math.round(projectBpm * 10) / 10} BPM)`
                    + `${shift !== 0 ? ` and is shifted ${shift > 0 ? "+" : ""}${shift} semitones` : ""}. Change the tempo and it keeps up. Ctrl+Z undoes it.`
                this.#chopStatus.className = "result ok"
            } catch (error) {
                console.warn(error)
                this.#chopStatus.textContent = "Could not stretch this region."
                this.#chopStatus.className = "result error"
            }
        }

        #chop(): void {
            const c = this.#current
            if (c === null || this.#slices.length === 0) {return}
            const bpm = Number(this.#bpm.value) > 0 ? Number(this.#bpm.value) : this.#service.project.timelineBox.bpm.getValue()
            const shift = this.#chopKey.checked ? ChopPlanner.keyShift(this.#sampleKey(), SampleTools.projectKey(this.#service.project)) : 0
            const sample: Sample = {
                uuid: c.info.uuid as Sample["uuid"], name: c.info.name, bpm: c.info.importBpm, duration: c.info.duration,
                sample_rate: c.info.sampleRate, origin: "import"
            }
            const result = SampleTools.chopToPads(this.#service, sample, this.#slices, bpm, shift)
            this.#lastAction = `chop:${result.pads}:${result.bars}`
            this.#chopStatus.textContent = `✅ ${result.pads} pads on a new "Chops" track, with a ${result.bars}-bar pattern that replays the sample in time. `
                + "Rearrange the hits in the Channel Rack. Ctrl+Z undoes it."
            this.#chopStatus.className = "result ok"
            LogicViews.openChannelRack(this.#service, result.region)
        }
    }
}
