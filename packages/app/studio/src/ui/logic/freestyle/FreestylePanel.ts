import css from "./FreestylePanel.sass?inline"
import {AccountPanel} from "@/cloud/AccountPanel"
import {DrippyCloud} from "@/cloud/DrippyCloud"
import {CloudAccess} from "@/opendaw-api/CloudAccess"
import {Dialogs} from "@/ui/components/dialogs"
import {Html} from "@opendaw/lib-dom"
import {RouteLocation} from "@opendaw/lib-jsx"
import {Option, Subscription} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {AudioRegionBox, AudioUnitBox} from "@opendaw/studio-boxes"
import {CaptureAudio, InputLatency, Project} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {connectRoom} from "@/service/StudioLiveRoomConnect"
import {FreestyleSession} from "./FreestyleSession"
import {FreestyleTools} from "./FreestyleTools"
import {autoComp, choicesToCells} from "./AutoComp"
import {VocalPresets, vocalPreset} from "./VocalPresets"
import {describePlan, SongArranger} from "./SongArranger"
import {MetaData} from "@opendaw/studio-adapters"
import {DrippyCollab} from "@/cloud/collab/DrippyCollab"

const PresetOrigin = "drippy-beats.vocal-preset.v1"
type MetaTarget = Parameters<typeof MetaData.read>[0]

const className = Html.adoptStyleSheet(css, "DrippyFreestyle")

type Attrs = Record<string, string | number | boolean | undefined | ((event: any) => void)>

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {},
                                                    ...children: Array<Node | string | null | undefined>): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs)) {
        if (value === undefined || value === false) {continue}
        if (typeof value === "function") {(element as any)[key] = value}
        else if (key === "className") {element.className = String(value)}
        else if (key === "value") {(element as any).value = value}
        else {element.setAttribute(key, value === true ? "" : String(value))}
    }
    for (const child of children) {if (child !== null && child !== undefined) {element.append(child)}}
    return element
}

const LatencyPresets: ReadonlyArray<{ key: string, label: string, seconds: number }> = [
    {key: "wired", label: "Wired headphones (10 ms)", seconds: 0.010},
    {key: "interface", label: "Audio interface (5 ms)", seconds: 0.005},
    {key: "bluetooth", label: "Bluetooth headphones (180 ms)", seconds: 0.180},
    {key: "measured", label: "Measured round trip", seconds: InputLatency.Inherit},
    {key: "custom", label: "Custom", seconds: -1}
]
export const DefaultLatencySeconds = 0.010

// Freestyle mode, the screen: pick the beat and the loop, set up the mic, hit the big record button, then pick the
// best lines from the takes, add the vocal chain and bounce the song.
export namespace FreestylePanel {
    let active: Panel | null = null

    export const isOpen = (): boolean => active !== null
    export const open = (service: StudioService): void => {
        if (active !== null) {return}
        if (!service.hasProfile) {return}
        active = new Panel(service)
    }
    export const close = (): void => {
        active?.close()
        active = null
    }
    export const toggle = (service: StudioService): void => {isOpen() ? close() : open(service)}

    class Panel {
        readonly #service: StudioService
        readonly #root: HTMLElement
        readonly #subscriptions: Array<Subscription> = []
        readonly #els: Record<string, HTMLElement> = {}
        #presetTouched = false
        #timer: number = 0
        #frame: number = 0
        #analyser: AnalyserNode | null = null
        #analysedNode: AudioNode | null = null
        #clipUntil: number = 0
        #peakHold: number = 0
        #takesSignature: string = ""
        #cells: FreestyleSession.Cells = []
        #dragTake: AudioRegionBox | null = null
        #dragChanged: boolean = false
        #countIn: number = 1
        #messageUntil: number = 0
        #project: Project
        #vocalLabel: string

        constructor(service: StudioService) {
            this.#service = service
            this.#project = service.project
            const room = service.roomAwareness.getValue()
            this.#vocalLabel = FreestyleSession.vocalLabelFor(room === null ? null : room.name.getValue())
            const {recording} = this.#project.engine.preferences.settings
            this.#countIn = Math.min(2, recording.countInBars)
            recording.allowTakes = true
            this.#root = this.#build()
            document.body.appendChild(this.#root)
            this.#setupVocal()
            this.#refreshDevices().finally()
            this.#timer = window.setInterval(() => this.#refresh(), 250)
            const tick = () => {
                this.#tick()
                this.#frame = requestAnimationFrame(tick)
            }
            this.#frame = requestAnimationFrame(tick)
            this.#subscriptions.push(service.projectProfileService.subscribe(() => close()))
            this.#refresh()
            // read-only state for the headless tests
            ;(window as any).drippyFreestyle = {
                state: () => {
                    const project = this.#project
                    const unit = FreestyleSession.findVocal(project, this.#vocalLabel)
                    return {
                        playing: project.engine.isPlaying.getValue(),
                        recording: project.engine.isRecording.getValue(),
                        countingIn: project.engine.isCountingIn.getValue(),
                        sessionRecording: project.isRecording(),
                        sameProject: this.#service.hasProfile && this.#service.project === project,
                        takes: unit === undefined ? [] : FreestyleSession.takes(project, unit).map(take => take.label),
                        comps: unit === undefined ? 0 : FreestyleSession.compRegions(unit).length,
                        compLabels: unit === undefined ? [] : FreestyleSession.compRegions(unit).map(region => region.label.getValue()),
                        effects: FreestyleTools.effectLabels(project, this.#vocalLabel),
                        markers: project.timelineBoxAdapter.markerTrack.events.asArray().map(marker => marker.label),
                        regions: project.boxGraph.boxes().filter(box => box.name === "NoteRegionBox" || box.name === "AudioRegionBox").length,
                        vocalLabel: this.#vocalLabel,
                        vocals: FreestyleSession.audioUnits(project).filter(FreestyleSession.isVocalUnit).map(vocal => ({
                            label: FreestyleSession.unitLabel(vocal),
                            takes: FreestyleSession.takes(project, vocal).map(take => {
                                const file = take.region.file.targetVertex.unwrapOrNull()?.box
                                const data = file === undefined ? null
                                    : project.env.sampleManager.getOrCreate(file.address.uuid).data.unwrapOrNull()
                                let peak = 0
                                if (data !== null) {for (const value of data.frames[0]) {peak = Math.max(peak, Math.abs(value))}}
                                return {label: take.label, seconds: take.region.duration.getValue(), offset: take.region.waveformOffset.getValue(), start: take.start, loaded: data !== null, peak}
                            })
                        }))
                    }
                }
            }
        }

        close(): void {
            window.clearInterval(this.#timer)
            cancelAnimationFrame(this.#frame)
            this.#subscriptions.forEach(subscription => subscription.terminate())
            this.#disconnectMeter()
            this.#root.remove()
        }

        get #unit(): AudioUnitBox {return FreestyleSession.ensureVocal(this.#project, this.#vocalLabel)}
        get #capture(): Option<CaptureAudio> {return FreestyleSession.captureOf(this.#project, this.#unit)}

        #setupVocal(): void {
            const project = this.#project
            const unit = this.#unit
            if (!project.timelineBox.loopArea.enabled.getValue()
                || FreestyleSession.loopBars(project) > 16) {
                FreestyleSession.setLoop(project, project.timelineBox.loopArea.from.getValue(), 4)
            }
            // the capture appears a moment after the track
            const tryArm = (attempt: number) => {
                const capture = FreestyleSession.arm(project, unit)
                if (capture.isEmpty()) {
                    if (attempt < 40) {setTimeout(() => tryArm(attempt + 1), 50)}
                    return
                }
                capture.ifSome(capture => {
                    if (capture.captureBox.inputLatency.getValue() <= InputLatency.Inherit && capture.roundTrip.isEmpty()) {
                        project.editing.modify(() => capture.captureBox.inputLatency.setValue(DefaultLatencySeconds), false)
                    }
                    this.#syncSettings()
                })
            }
            tryArm(0)
        }

        // ---- building

        #build(): HTMLElement {
            const els = this.#els
            const tip = (name: string) => ({"data-tip": name})
            const seg = (key: string, name: string, values: ReadonlyArray<[string, string]>, onPick: (value: string) => void) => {
                const group = h("div", {className: "seg", "data-freestyle": key, ...tip(name)})
                for (const [value, label] of values) {
                    group.append(h("button", {"data-value": value, "data-tip": name, onclick: () => onPick(value)}, label))
                }
                els[key] = group
                return group
            }
            els.beat = h("select", {"data-freestyle": "beat", ...tip("Beat"), onchange: () => this.#pickBeat()})
            const bars = seg("bars", "Loop length", [["1", "1"], ["2", "2"], ["4", "4"], ["8", "8"], ["16", "16"]],
                value => FreestyleSession.setLoop(this.#project, this.#loopStart(), parseInt(value)))
            const countIn = seg("countin", "Count-in", [["0", "Off"], ["1", "1 bar"], ["2", "2 bars"]], value => {
                this.#countIn = parseInt(value)
                if (this.#countIn > 0) {this.#project.engine.preferences.settings.recording.countInBars = this.#countIn as 1 | 2}
            })
            els.info = h("div", {className: "info", "data-freestyle": "info"})
            els.mic = h("select", {"data-freestyle": "mic", ...tip("Microphone"), onchange: () => this.#pickMic()})
            els.meterFill = h("div", {className: "fill"})
            els.meterPeak = h("div", {className: "peak"})
            els.meter = h("div", {className: "meter", "data-freestyle": "meter", ...tip("Input level")}, els.meterFill, els.meterPeak)
            els.clip = h("div", {className: "clip", "data-freestyle": "clip"}, "CLIP")
            els.db = h("span", {className: "db", "data-freestyle": "db"}, "-∞ dB")
            els.gain = h("input", {
                type: "range", min: -24, max: 24, step: 0.5, value: 0, "data-freestyle": "gain", ...tip("Mic gain"),
                oninput: (event: Event) => this.#capture.ifSome(capture => this.#project.editing.modify(() =>
                    capture.captureBox.gainDb.setValue(parseFloat((event.target as HTMLInputElement).value)), false))
            })
            const monitor = seg("monitor", "Monitoring", [["off", "Off"], ["direct", "Dry"], ["effects", "With FX"]],
                value => this.#capture.ifSome(capture => {
                    capture.monitoringMode = value as "off" | "direct" | "effects"
                    this.#syncSettings()
                }))
            els.latency = h("select", {"data-freestyle": "latency", ...tip("Headphone latency"), onchange: () => this.#pickLatency()},
                ...LatencyPresets.map(preset => h("option", {value: preset.key}, preset.label)))
            els.latencyMs = h("input", {
                type: "number", min: 0, max: 600, step: 1, "data-freestyle": "latency-ms", ...tip("Headphone latency"),
                onchange: () => this.#setLatency(parseFloat((els.latencyMs as HTMLInputElement).value) / 1000)
            })
            els.measure = h("button", {className: "small", "data-freestyle": "measure", ...tip("Measure latency"),
                onclick: () => this.#measure()}, "Measure")
            els.countdown = h("div", {className: "countdown", "data-freestyle": "countdown"})
            els.record = h("button", {className: "record", "data-freestyle": "record", ...tip("Record take"),
                onclick: () => this.#toggleRecord()}, h("span", {className: "dot"}), els.countdown)
            els.play = h("button", {className: "small play", "data-freestyle": "play", ...tip("Play beat"),
                onclick: () => this.#togglePlay()}, "▶ Play beat")
            els.status = h("div", {className: "status", "data-freestyle": "status"}, "Ready")
            els.takes = h("div", {className: "takes", "data-freestyle": "takes"})
            els.comp = h("div", {className: "comp-grid", "data-freestyle": "comp", ...tip("Comp")})
            els.listen = h("button", {className: "small", "data-freestyle": "listen-comp", ...tip("Listen to comp"),
                onclick: () => this.#listenComp()}, "Listen to comp")
            els.auto = h("button", {className: "small", "data-freestyle": "auto-comp", ...tip("Auto comp"),
                onclick: () => this.#autoComp()}, "Auto comp")
            els.clear = h("button", {className: "small", "data-freestyle": "clear-comp", ...tip("Clear comp"),
                onclick: () => this.#writeCells(this.#cells.map(() => null))}, "Clear")
            els.preset = h("select", {"data-freestyle": "vocal-preset", ...tip("Vocal preset"),
                onchange: () => {this.#presetTouched = true}},
                ...VocalPresets.map(preset => h("option", {value: preset.id, title: preset.description}, `${preset.emoji} ${preset.name}`)))
            els.chain = h("button", {className: "action", "data-freestyle": "vocal-chain", ...tip("Drippy Vocal"),
                onclick: () => this.#vocalChain()}, "✨ Apply vocal chain")
            els.arrange = h("button", {className: "action", "data-freestyle": "arrange", ...tip("Make it a song"),
                onclick: () => this.#arrange()}, "🎼 Make it a song")
            els.plan = h("p", {className: "hint", "data-freestyle": "song-plan"})
            els.range = h("select", {"data-freestyle": "bounce-range", ...tip("Bounce range")},
                h("option", {value: "song"}, "Whole song"), h("option", {value: "loop"}, "Loop only"))
            els.bounce = h("button", {className: "action", "data-freestyle": "bounce", ...tip("Bounce song"),
                onclick: () => this.#bounce()}, "⤓ Bounce song")
            els.invite = h("button", {className: "action", "data-freestyle": "invite", ...tip("Invite a friend"),
                onclick: () => this.#invite()}, "👥 Invite a friend")
            els.room = h("div", {className: "room", "data-freestyle": "room"})
            const section = (title: string, ...children: Array<Node>) =>
                h("section", {}, h("h4", {}, title), ...children)
            const row = (label: string, ...children: Array<Node>) =>
                h("div", {className: "row"}, h("label", {}, label), ...children)
            return h("div", {className, "data-logic": "freestyle"},
                h("header", {},
                    h("div", {className: "title"}, h("h2", {}, "🎤 Freestyle"), h("span", {}, "Record over the beat, keep the best lines.")),
                    h("button", {className: "close", "data-freestyle": "close", "data-tip": "Close Freestyle\nThe takes stay in the project.",
                        onclick: () => close()}, "✕")),
                h("div", {className: "scroll"},
                    section("1 · Beat", row("Beat", els.beat), row("Loop", bars, h("span", {className: "unit"}, "bars")),
                        row("Count-in", countIn), els.info),
                    section("2 · Mic",
                        row("Input", els.mic),
                        row("Level", els.meter, els.db, els.clip),
                        row("Gain", els.gain),
                        row("Monitor", monitor),
                        row("Latency", els.latency, els.latencyMs, h("span", {className: "unit"}, "ms"), els.measure)),
                    h("section", {className: "recorder"}, els.record, h("div", {className: "side"}, els.status, els.play)),
                    section("3 · Takes", els.takes),
                    section("4 · Comp", h("p", {className: "hint"},
                        "Click or swipe across a take's row to use those beats. The comp plays instead of the takes."),
                        els.comp, h("div", {className: "buttons"}, els.listen, els.auto, els.clear)),
                    section("5 · Finish", h("div", {className: "buttons"}, els.preset, els.chain),
                        h("div", {className: "buttons"}, els.arrange), els.plan,
                        h("div", {className: "buttons"}, els.range, els.bounce),
                        h("div", {className: "buttons"}, els.invite), els.room)))
        }

        // ---- beat and loop

        #loopStart(): number {return this.#project.timelineBox.loopArea.from.getValue()}

        #pickBeat(): void {
            const key = (this.#els.beat as HTMLSelectElement).value
            const beat = FreestyleSession.beats(this.#project).find(beat => beat.key === key)
            if (beat === undefined || beat.position < 0) {return}
            FreestyleSession.setLoop(this.#project, beat.position, FreestyleSession.loopBars(this.#project))
        }

        // ---- mic

        async #refreshDevices(): Promise<void> {
            const select = this.#els.mic as HTMLSelectElement
            const devices = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) ?? []
            const inputs = devices.filter(device => device.kind === "audioinput" && device.deviceId !== "default")
            const current = this.#capture.mapOr(capture => capture.captureBox.deviceId.getValue(), "")
            select.replaceChildren(h("option", {value: ""}, "Default microphone"),
                ...inputs.map((device, index) => h("option", {value: device.deviceId}, device.label || `Microphone ${index + 1}`)))
            select.value = inputs.some(device => device.deviceId === current) ? current : ""
        }

        #pickMic(): void {
            const id = (this.#els.mic as HTMLSelectElement).value
            this.#capture.ifSome(capture => this.#project.editing.modify(() => capture.captureBox.deviceId.setValue(id), false))
            this.#disconnectMeter()
        }

        #disconnectMeter(): void {
            if (this.#analysedNode !== null && this.#analyser !== null) {
                try {this.#analysedNode.disconnect(this.#analyser)} catch (_) {/* already gone */}
            }
            this.#analysedNode = null
        }

        #meter(): void {
            const node = this.#capture.flatMap(capture => capture.outputNode).unwrapOrNull()
            if (node !== this.#analysedNode) {
                this.#disconnectMeter()
                if (node !== null) {
                    this.#analyser ??= this.#service.audioContext.createAnalyser()
                    this.#analyser.fftSize = 1024
                    node.connect(this.#analyser)
                    this.#analysedNode = node
                    this.#refreshDevices().finally() // labels become readable once the mic is open
                }
            }
            let peak = 0
            if (this.#analyser !== null && this.#analysedNode !== null) {
                const data = new Float32Array(this.#analyser.fftSize)
                this.#analyser.getFloatTimeDomainData(data)
                for (const value of data) {peak = Math.max(peak, Math.abs(value))}
            }
            const now = performance.now()
            const db = peak > 0 ? 20 * Math.log10(peak) : -Infinity
            const position = Math.max(0, Math.min(1, (db + 60) / 60))
            this.#peakHold = Math.max(position, this.#peakHold - 0.004)
            if (peak >= 0.98) {this.#clipUntil = now + 2000}
            this.#els.meterFill.style.width = `${(position * 100).toFixed(1)}%`
            this.#els.meterPeak.style.left = `${(this.#peakHold * 100).toFixed(1)}%`
            this.#els.meter.classList.toggle("hot", db > -6)
            this.#els.db.textContent = Number.isFinite(db) ? `${db.toFixed(0)} dB` : "-∞ dB"
            const clipping = now < this.#clipUntil
            this.#els.clip.classList.toggle("on", clipping)
            this.#els.clip.textContent = clipping ? "CLIP · turn the gain down" : "CLIP"
            this.#root.setAttribute("data-mic", this.#analysedNode === null ? "off" : "on")
        }

        // ---- latency

        #pickLatency(): void {
            const key = (this.#els.latency as HTMLSelectElement).value
            const preset = LatencyPresets.find(preset => preset.key === key)
            if (preset === undefined || preset.key === "custom") {return}
            this.#setLatency(preset.seconds)
        }

        #setLatency(seconds: number): void {
            if (!Number.isFinite(seconds)) {return}
            this.#capture.ifSome(capture => this.#project.editing.modify(() =>
                capture.captureBox.inputLatency.setValue(seconds <= InputLatency.Inherit ? InputLatency.Inherit : Math.max(0, seconds)), false))
            this.#syncSettings()
        }

        async #measure(): Promise<void> {
            const capture = this.#capture.unwrapOrNull()
            if (capture === null) {return}
            this.#flash("Measuring latency… stay quiet", 15000)
            try {
                const result = await capture.measureRoundTrip({store: true})
                this.#setLatency(InputLatency.Inherit)
                this.#flash(`Round trip ${(result.seconds * 1000).toFixed(0)} ms (${result.verdict})`, 8000)
            } catch (error) {
                this.#flash(`Could not measure: ${String(error).slice(0, 80)}`, 8000)
            }
        }

        #syncSettings(): void {
            const capture = this.#capture.unwrapOrNull()
            const els = this.#els
            const mark = (key: string, value: string) => els[key]?.querySelectorAll("button").forEach(button =>
                button.classList.toggle("active", button.getAttribute("data-value") === value))
            mark("bars", String(FreestyleSession.loopBars(this.#project)))
            mark("countin", String(this.#countIn))
            if (capture === null) {return}
            mark("monitor", capture.monitoringMode)
            const seconds = capture.captureBox.inputLatency.getValue()
            const preset = seconds <= InputLatency.Inherit
                ? "measured"
                : LatencyPresets.find(preset => preset.seconds >= 0 && Math.abs(preset.seconds - seconds) < 0.0005)?.key ?? "custom"
            const select = els.latency as HTMLSelectElement
            if (document.activeElement !== select) {select.value = preset}
            const ms = seconds <= InputLatency.Inherit
                ? capture.roundTrip.mapOr(entry => entry.seconds * 1000, 0)
                : seconds * 1000
            const input = els.latencyMs as HTMLInputElement
            if (document.activeElement !== input) {input.value = ms.toFixed(0)}
            const gain = els.gain as HTMLInputElement
            if (document.activeElement !== gain) {gain.value = String(capture.captureBox.gainDb.getValue())}
        }

        #flash(message: string, millis: number = 5000): void {
            this.#els.status.textContent = message
            this.#messageUntil = performance.now() + millis
        }

        // ---- transport

        #toggleRecord(): void {
            const project = this.#project
            const {engine} = project
            if (project.isRecording() || engine.isRecording.getValue() || engine.isCountingIn.getValue()) {
                project.stopRecording()
                engine.stop(true)
                return
            }
            const unit = this.#unit
            FreestyleSession.arm(project, unit)
            FreestyleSession.muteComp(project, unit)
            if (!project.timelineBox.loopArea.enabled.getValue()) {
                FreestyleSession.setLoop(project, this.#loopStart(), FreestyleSession.loopBars(project))
            }
            const {recording} = engine.preferences.settings
            recording.allowTakes = true
            if (this.#countIn > 0) {recording.countInBars = this.#countIn as 1 | 2}
            if (engine.isPlaying.getValue()) {engine.stop(true)}
            engine.setPosition(this.#loopStart())
            project.startRecording(this.#countIn > 0)
        }

        #togglePlay(): void {
            const {engine} = this.#project
            if (engine.isPlaying.getValue()) {
                if (this.#project.isRecording()) {this.#project.stopRecording()}
                engine.stop(true)
            } else {
                engine.setPosition(this.#loopStart())
                engine.play()
            }
        }

        #tick(): void {
            const {engine} = this.#project
            this.#meter()
            const recording = engine.isRecording.getValue()
            const countingIn = engine.isCountingIn.getValue()
            const playing = engine.isPlaying.getValue()
            this.#root.setAttribute("data-state", countingIn ? "count-in" : recording ? "recording" : playing ? "playing" : "idle")
            this.#els.countdown.textContent = countingIn ? String(Math.max(1, Math.ceil(engine.countInBeatsRemaining.getValue()))) : ""
            this.#els.play.textContent = playing ? "■ Stop" : "▶ Play beat"
            if (countingIn) {
                this.#els.status.textContent = "Count-in…"
            } else if (recording) {
                const [from, to] = FreestyleSession.loopRange(this.#project)
                const position = engine.position.getValue()
                const bar = Math.floor(Math.max(0, position - from) / PPQN.Bar) + 1
                const bars = Math.round((to - from) / PPQN.Bar)
                const count = FreestyleSession.takes(this.#project, this.#unit).length
                this.#els.status.textContent = `● Recording take ${count} · bar ${Math.min(bar, bars)}/${bars}`
            } else if (performance.now() > this.#messageUntil) {
                this.#els.status.textContent = playing ? "Playing the loop" : "Ready: hit record"
            }
        }

        // ---- takes and comp

        #refresh(): void {
            if (!this.#service.hasProfile || this.#service.project !== this.#project) {return}
            const project = this.#project
            const unit = FreestyleSession.findVocal(project, this.#vocalLabel)
            const takes = unit === undefined ? [] : FreestyleSession.takes(project, unit)
            const [from, to] = FreestyleSession.loopRange(project)
            const comps = unit === undefined ? [] : FreestyleSession.compRegions(unit)
            const recording = project.engine.isRecording.getValue()
            const signature = [from, to, recording, comps.map(comp => `${comp.position.getValue()}:${comp.mute.getValue()}`).join(","),
                ...takes.map(take => `${take.label}|${take.muted}|${take.start}|${Math.round(take.end)}`)].join(";")
            this.#syncSettings()
            this.#updateBeats()
            this.#updateInfo()
            this.#updateRoom()
            const presetId = unit === undefined ? null : MetaData.read(unit as unknown as MetaTarget, PresetOrigin)
            const applied = typeof presetId === "string" ? vocalPreset(presetId) : null
            const chain = applied !== null ? FreestyleTools.hasChain(project, this.#vocalLabel, applied)
                : FreestyleTools.hasChain(project, this.#vocalLabel)
            this.#els.chain.classList.toggle("done", chain)
            this.#els.chain.textContent = chain ? `✓ ${(applied ?? VocalPresets[0]).name} on` : "✨ Apply vocal chain"
            this.#els.chain.setAttribute("data-applied", chain ? (applied ?? VocalPresets[0]).id : "")
            if (applied !== null && document.activeElement !== this.#els.preset && !this.#presetTouched) {
                (this.#els.preset as HTMLSelectElement).value = applied.id
            }
            this.#updatePlan()
            if (signature === this.#takesSignature || this.#dragTake !== null) {return}
            this.#takesSignature = signature
            this.#renderTakes(takes)
            if (unit !== undefined && !recording) {
                this.#cells = FreestyleSession.readCells(project, unit)
            } else {
                this.#cells = new Array(Math.max(1, Math.round((to - from) / FreestyleSession.cellLength(Math.round((to - from) / PPQN.Bar))))).fill(null)
            }
            this.#renderComp(takes)
        }

        #updateBeats(): void {
            const select = this.#els.beat as HTMLSelectElement
            if (document.activeElement === select) {return}
            const beats = FreestyleSession.beats(this.#project)
            const signature = beats.map(beat => beat.key).join("|")
            if (select.getAttribute("data-signature") !== signature) {
                select.replaceChildren(...beats.map(beat => h("option", {value: beat.key}, beat.label)))
                select.setAttribute("data-signature", signature)
            }
        }

        #updateInfo(): void {
            const {timelineBox} = this.#project
            const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
            const scales: Record<number, string> = {2741: "major", 1453: "minor"}
            const root = timelineBox.keyTrack.root.getValue()
            const scale = scales[timelineBox.keyTrack.scale.getValue()] ?? "scale"
            const [from, to] = FreestyleSession.loopRange(this.#project)
            this.#els.info.textContent = `${Math.round(timelineBox.bpm.getValue())} bpm · ${names[root]} ${scale} · `
                + `loop bars ${Math.floor(from / PPQN.Bar) + 1}–${Math.round(to / PPQN.Bar)}`
        }

        #updateRoom(): void {
            const room = this.#service.roomAwareness.getValue()
            const project = this.#project
            // the other singers' tracks, and whether their audio has arrived in this browser yet
            const others = FreestyleSession.audioUnits(project)
                .filter(unit => FreestyleSession.isVocalUnit(unit) && FreestyleSession.unitLabel(unit) !== this.#vocalLabel)
                .map(unit => {
                    const takes = FreestyleSession.takes(project, unit)
                    const loaded = takes.filter(take => {
                        const file = take.region.file.targetVertex.unwrapOrNull()?.box
                        return file !== undefined && project.env.sampleManager.getOrCreate(file.address.uuid).data.nonEmpty()
                    }).length
                    return takes.length === 0 ? null
                        : `${FreestyleSession.unitLabel(unit)}: ${takes.length} take${takes.length === 1 ? "" : "s"}`
                        + (loaded < takes.length ? ` (audio ${loaded}/${takes.length} arrived)` : "")
                })
                .filter((line): line is string => line !== null)
            const text = (room === null
                ? (CloudAccess.roomsAvailable()
                    ? "Not in a live room. Invite opens one; the link lets a friend join from their browser."
                    : DrippyCloud.get().state.getValue().status !== "off"
                        ? "Invite opens a Drippy room: video, voice and chat with friends. Everyone records on their own computer."
                        : "Live rooms need openDAW's room server, which only accepts openDAW's own site and local installs (see the Freestyle guide).")
                : `Live room "${room.roomName}" · friends join at ${RouteLocation.toUrl(`/join/${room.roomName}`)}`)
                + (others.length > 0 ? ` · ${others.join(" · ")}` : "")
            if (this.#els.room.textContent !== text) {this.#els.room.textContent = text}
            this.#els.invite.textContent = room === null ? "👥 Invite a friend" : "📋 Copy room link"
        }

        #renderTakes(takes: ReadonlyArray<FreestyleSession.Take>): void {
            const project = this.#project
            const list = this.#els.takes
            if (takes.length === 0) {
                list.replaceChildren(h("p", {className: "hint"}, "No takes yet. Hit the big red button and spit."))
                return
            }
            list.replaceChildren(...takes.map(take => {
                const name = h("input", {
                    className: "name", value: take.label, "data-tip": "Take name",
                    onchange: (event: Event) => FreestyleSession.rename(project, take, (event.target as HTMLInputElement).value),
                    onkeydown: (event: KeyboardEvent) => {
                        event.stopPropagation()
                        if (event.key === "Enter") {(event.target as HTMLInputElement).blur()}
                    }
                })
                const seconds = project.tempoMap.intervalToSeconds(take.start, take.end)
                return h("div", {className: `take${take.muted ? " muted" : ""}`, "data-take": take.label},
                    h("button", {className: "icon", "data-act": "solo", "data-tip": "Audition take", onclick: () => {
                        FreestyleSession.solo(project, this.#unit, take)
                        this.#playLoop()
                    }}, "▶"),
                    name,
                    h("span", {className: "len"}, `${seconds.toFixed(1)} s`),
                    h("button", {className: `icon${take.muted ? " on" : ""}`, "data-act": "mute", "data-tip": "Mute take",
                        onclick: () => FreestyleSession.setMuted(project, take.region, !take.muted)}, "M"),
                    h("button", {className: "icon danger", "data-act": "delete", "data-tip": "Delete take", onclick: () => {
                        FreestyleSession.remove(project, take)
                        this.#writeCells(this.#cells.map(cell => cell === take.region ? null : cell))
                    }}, "🗑"))
            }))
        }

        #playLoop(): void {
            const {engine} = this.#project
            if (engine.isPlaying.getValue()) {return}
            engine.setPosition(this.#loopStart())
            engine.play()
        }

        #renderComp(takes: ReadonlyArray<FreestyleSession.Take>): void {
            const grid = this.#els.comp
            const count = this.#cells.length
            if (takes.length === 0) {
                grid.replaceChildren(h("p", {className: "hint"}, "Record two or more takes, then comp the best lines here."))
                return
            }
            const bars = Math.max(1, FreestyleSession.loopBars(this.#project))
            const perBar = Math.max(1, Math.round(count / bars))
            const header = h("div", {className: "comp-row ruler"}, h("span", {className: "who"}, ""),
                ...new Array(count).fill(0).map((_, index) =>
                    h("span", {className: `cell${index % perBar === 0 ? " bar" : ""}`}, index % perBar === 0 ? String(index / perBar + 1) : "")))
            const rows = takes.map(take => {
                const levels = FreestyleSession.cellLevels(this.#project, take, count)
                const max = Math.max(0.02, ...levels)
                return h("div", {className: "comp-row", "data-comp-take": take.label},
                    h("span", {className: "who"}, take.label),
                    ...levels.map((level, index) => {
                        const cell = h("span", {
                            className: `cell${index % perBar === 0 ? " bar" : ""}${level <= 0 ? " empty" : ""}`,
                            "data-cell": index
                        })
                        cell.style.setProperty("--level", (level / max).toFixed(3))
                        ;(cell as any).__take = take.region
                        return cell
                    }))
            })
            grid.replaceChildren(header, ...rows)
            grid.onpointerdown = (event: PointerEvent) => {
                const cell = (event.target as HTMLElement).closest<HTMLElement>("[data-cell]")
                if (cell === null) {return}
                event.preventDefault()
                this.#dragTake = (cell as any).__take as AudioRegionBox
                this.#dragChanged = false
                this.#paint(cell)
                const move = (moveEvent: PointerEvent) => {
                    const under = document.elementFromPoint(moveEvent.clientX, moveEvent.clientY)
                    const target = under instanceof HTMLElement ? under.closest<HTMLElement>("[data-cell]") : null
                    if (target !== null) {this.#paint(target)}
                }
                const up = () => {
                    window.removeEventListener("pointermove", move)
                    window.removeEventListener("pointerup", up)
                    const changed = this.#dragChanged
                    this.#dragTake = null
                    if (changed) {this.#writeCells(this.#cells)}
                }
                window.addEventListener("pointermove", move)
                window.addEventListener("pointerup", up)
            }
            this.#showCells()
        }

        // a swipe paints the dragged take's beats, whichever row the pointer crosses
        #paint(cell: HTMLElement): void {
            if (this.#dragTake === null) {return}
            const index = parseInt(cell.getAttribute("data-cell") ?? "-1")
            if (index < 0 || index >= this.#cells.length) {return}
            if (this.#cells[index] !== this.#dragTake) {
                this.#cells[index] = this.#dragTake
                this.#dragChanged = true
                this.#showCells()
            }
        }

        #showCells(): void {
            this.#els.comp.querySelectorAll<HTMLElement>("[data-cell]").forEach(cell => {
                const index = parseInt(cell.getAttribute("data-cell") ?? "-1")
                cell.classList.toggle("picked", this.#cells[index] === (cell as any).__take)
            })
            const picked = this.#cells.filter(cell => cell !== null).length
            this.#els.comp.setAttribute("data-picked", String(picked))
        }

        #writeCells(cells: FreestyleSession.Cells): void {
            const unit = FreestyleSession.findVocal(this.#project, this.#vocalLabel)
            if (unit === undefined) {return}
            FreestyleSession.writeCells(this.#project, unit, cells)
            this.#takesSignature = ""
            this.#refresh()
        }

        // per bar: the take with the most words, no clipping and a healthy level, with as few cuts as possible
        #autoComp(): void {
            const unit = FreestyleSession.findVocal(this.#project, this.#vocalLabel)
            if (unit === undefined) {return}
            const takes = FreestyleSession.takes(this.#project, unit)
            if (takes.length === 0) {
                this.#flash("Record a take first")
                return
            }
            const bars = Math.max(1, FreestyleSession.loopBars(this.#project))
            const stats = takes.map(take => FreestyleSession.barStats(this.#project, take, bars))
            const choices = autoComp(stats)
            this.#writeCells(choicesToCells(choices, takes.map(take => take.region), this.#cells.length))
            const summary = choices.map(choice => `${choice.bar + 1}:${choice.take === null ? "-" : takes[choice.take].label}`)
            this.#root.setAttribute("data-auto-comp", summary.join("|"))
            const cuts = choices.filter((choice, index) => index > 0 && choice.take !== choices[index - 1].take).length
            const first = choices.find(choice => choice.take !== null)
            this.#flash(`Auto comp: ${bars} bars, ${cuts} cut${cuts === 1 ? "" : "s"}` +
                (first === undefined ? " (no singing found)" : ` · bar ${first.bar + 1}: ${takes[first.take!].label} (${first.reason})`), 9000)
            this.#els.comp.title = choices.map(choice =>
                `Bar ${choice.bar + 1}: ${choice.take === null ? "empty" : `${takes[choice.take].label}, ${choice.reason}`}`).join("\n")
        }

        #updatePlan(): void {
            const {sections, fromMarkers} = SongArranger.plan(this.#project)
            const text = `${fromMarkers ? "From your markers" : "Plan"}: ${describePlan(sections)} bars. ` +
                "Hooks get the comp, verses stay open for new verses."
            if (this.#els.plan.textContent !== text) {this.#els.plan.textContent = text}
        }

        #arrange(): void {
            if (this.#project.engine.isRecording.getValue()) {return}
            const sources = SongArranger.sources(this.#project)
            if (sources.length === 0) {
                this.#flash("Nothing in the loop to arrange yet")
                return
            }
            const result = SongArranger.arrange(this.#project)
            this.#root.setAttribute("data-arranged", `${result.sections.length}:${result.copies}`)
            this.#flash(`Song made: ${result.sections.map(section => section.label).join(" → ")} (${result.copies} clips). ` +
                "Ctrl+Z undoes it in one step.", 9000)
            this.#project.engine.setPosition(result.start)
            // show the whole song in the timeline
            this.#service.timeline.range.showUnitInterval(0, result.end + PPQN.Bar)
            this.#refresh()
        }

        #listenComp(): void {
            const unit = FreestyleSession.findVocal(this.#project, this.#vocalLabel)
            if (unit === undefined) {return}
            FreestyleSession.listenComp(this.#project, unit)
            this.#playLoop()
        }

        // ---- finish

        async #vocalChain(): Promise<void> {
            const preset = vocalPreset((this.#els.preset as HTMLSelectElement).value)
            this.#els.chain.textContent = "Adding…"
            this.#unit // make sure the track exists
            const ok = await FreestyleTools.applyVocalChain(this.#service, this.#vocalLabel, preset)
            this.#flash(ok ? `${preset.emoji} ${preset.name} chain added` : "Vocal chain failed")
            // the script swaps the project's boxes in place: rebind to the current project
            if (this.#service.hasProfile) {this.#project = this.#service.project}
            const unit = FreestyleSession.findVocal(this.#project, this.#vocalLabel)
            if (ok && unit !== undefined) {
                this.#project.editing.modify(() => MetaData.store(unit as unknown as MetaTarget, preset.id, PresetOrigin))
            }
            this.#presetTouched = false
            this.#refresh()
        }

        async #bounce(): Promise<void> {
            const range = (this.#els.range as HTMLSelectElement).value as FreestyleTools.BounceRange
            const name = this.#service.projectProfileService.getValue().mapOr(profile => profile.meta.name, "Freestyle")
            const project = this.#project
            if (project.engine.isPlaying.getValue()) {project.engine.stop(true)}
            const result = await FreestyleTools.bounce(project, name, range)
            result.ifSome(result => {
                this.#root.setAttribute("data-bounced", result.files.map(file => file.name).join("|"))
                this.#flash(`Bounced ${result.files.length} files${result.mp3 === "ok" ? "" : " (no MP3)"}`, 10000)
                FreestyleTools.save(result).finally()
            })
        }

        async #invite(): Promise<void> {
            const collab = DrippyCollab.current.getValue()
            if (collab !== null) {
                await navigator.clipboard?.writeText(collab.link).catch(() => {})
                this.#flash("Co-producing invite link copied")
                return
            }
            const room = this.#service.roomAwareness.getValue()
            if (room !== null) {
                const link = RouteLocation.toUrl(`/join/${room.roomName}`)
                await navigator.clipboard?.writeText(link).catch(() => {})
                this.#flash("Room link copied")
                return
            }
            if (!CloudAccess.roomsAvailable() && DrippyCloud.get().state.getValue().status !== "off") {
                // no openDAW room server here: co-produce through Drippy Cloud (project sync, chat and video)
                AccountPanel.open(this.#service, "collab")
                return
            }
            if (!CloudAccess.roomsAvailable()) {
                Dialogs.info({headline: "Live rooms aren't available here", message: CloudAccess.RoomsUnavailableMessage}).finally()
                return
            }
            await connectRoom(this.#service)
        }
    }
}
