import css from "./StepSequencer.sass?inline"
import {int, isDefined, Lifecycle, Option, UUID} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import {ppqn} from "@opendaw/lib-dsp"
import {
    AudioUnitBoxAdapter,
    NoteEventBoxAdapter,
    NoteRegionBoxAdapter,
    PlayfieldDeviceBoxAdapter,
    PlayfieldSampleBoxAdapter
} from "@opendaw/studio-adapters"
import {Terminator} from "@opendaw/lib-std"
import {Runtime} from "@opendaw/lib-runtime"
import {PPQN} from "@opendaw/lib-dsp"
import {Knob} from "@/ui/components/Knob"
import {RelativeUnitValueDragging} from "@/ui/wrapper/RelativeUnitValueDragging"
import {StudioService} from "@/service/StudioService"
import {NoteEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader"
import {StepSequencerModel as Model} from "./StepSequencerModel"

const className = Html.adoptStyleSheet(css, "StepSequencer")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    reader: NoteEventOwnerReader
}

type Row = { readonly pitch: int, readonly label: string, readonly pad: boolean, readonly sample?: PlayfieldSampleBoxAdapter }

// UI-only settings per note collection (the notes themselves live in the project)
type PatternState = { resolution: ppqn, steps: int, extraRows: Set<int>, solo: Set<int>, soloMuted: Set<int> }
const patternStates = new Map<string, PatternState>()

/**
 * Logic Pro-style Step Sequencer for note regions and clips.
 *
 * Rows are drum pads (Playfield slots, named after their samples) or pitches. Each cell is a note event in the
 * same collection the piano roll edits: toggling a step creates or deletes a note, velocity edits the note's
 * velocity, and row mute writes the notes' chance (0 = never plays). Every gesture is one undo step.
 */
export const StepSequencer = ({lifecycle, service, reader}: Construct) => {
    const {project} = service
    const {editing, engine, boxAdapters} = project
    const collection = reader.content
    const key = UUID.toString(collection.uuid)
    const notes = (): ReadonlyArray<NoteEventBoxAdapter> => collection.events.asArray()
    const state: PatternState = patternStates.get(key) ?? (() => {
        const positions = notes().map(note => note.position)
        const resolution = Model.guessResolution(positions)
        const created: PatternState = {
            resolution, steps: Model.stepsFor(reader.loopDuration, resolution),
            extraRows: new Set(), solo: new Set(), soloMuted: new Set()
        }
        patternStates.set(key, created)
        return created
    })()
    let mode: "note" | "velocity" = "note"

    // ---------- instrument / rows ----------
    const playfield = (): Option<PlayfieldDeviceBoxAdapter> => reader.trackBoxAdapter
        .map(track => boxAdapters.adapterFor(track.audioUnit, AudioUnitBoxAdapter))
        .flatMap(unit => unit.input.adapter())
        .flatMap(input => input instanceof PlayfieldDeviceBoxAdapter ? Option.wrap(input) : Option.None)

    const rowsOf = (): ReadonlyArray<Row> => {
        const used = new Set(notes().map(note => note.pitch))
        const pads = playfield().unwrapOrNull()
        if (isDefined(pads)) {
            const named = new Map<int, PlayfieldSampleBoxAdapter>()
            pads.samples.adapters().forEach(sample => named.set(sample.indexField.getValue(), sample))
            const pitches = new Set<int>([...named.keys(), ...used, ...state.extraRows])
            return [...pitches].sort((a, b) => a - b).map(pitch => ({
                pitch, pad: named.has(pitch), sample: named.get(pitch),
                label: named.get(pitch)?.fileLabel.replace(/\.(wav|aif|aiff|mp3|flac|ogg)$/i, "")
                    ?? `Pad ${pitch} (${Model.pitchName(pitch)})`
            }))
        }
        const pitches = new Set<int>([...used, ...state.extraRows])
        if (pitches.size === 0) {for (let pitch = 60; pitch <= 72; pitch++) {pitches.add(pitch)}}
        return [...pitches].sort((a, b) => b - a).map(pitch => ({pitch, pad: false, label: Model.pitchName(pitch)}))
    }

    // ---------- note editing ----------
    const notesIn = (pitch: int, step: int): ReadonlyArray<NoteEventBoxAdapter> => {
        const from = step * state.resolution
        const to = from + state.resolution
        return notes().filter(note => note.pitch === pitch && note.position >= from && note.position < to)
    }
    const rowMuted = (pitch: int): boolean => Model.isRowMuted(notes(), pitch)
    let lastVelocity = Model.DefaultVelocity

    // the first change of a gesture opens an undo step, later ones join it
    let gestureOpen = false
    const change = (procedure: () => void): void => {
        if (gestureOpen) {editing.append(procedure)} else {
            editing.modify(procedure)
            gestureOpen = true
        }
    }
    const setStep = (pitch: int, step: int, on: boolean): void => {
        const existing = notesIn(pitch, step)
        if (on && existing.length === 0) {
            const chance = rowMuted(pitch) || state.soloMuted.has(pitch) ? 0 : 100
            change(() => {collection.createEvent({
                position: step * state.resolution, duration: state.resolution, velocity: lastVelocity,
                pitch, cent: 0.0, chance, playCount: 1
            })})
        } else if (!on && existing.length > 0) {
            change(() => existing.forEach(note => note.box.delete()))
        }
    }
    const setVelocity = (pitch: int, step: int, velocity: number): void => {
        const existing = notesIn(pitch, step)
        if (existing.length === 0) {return}
        lastVelocity = Model.clampVelocity(velocity)
        change(() => existing.forEach(note => note.box.velocity.setValue(lastVelocity)))
    }
    const setRowChance = (pitch: int, chance: int): void => {
        const row = notes().filter(note => note.pitch === pitch)
        if (row.length === 0) {return}
        change(() => row.forEach(note => note.box.chance.setValue(chance)))
    }
    const rowSample = (pitch: int): Option<PlayfieldSampleBoxAdapter> =>
        Option.wrap(rowsOf().find(row => row.pitch === pitch)?.sample)
    const isMuted = (pitch: int): boolean => rowSample(pitch)
        .mapOr(sample => sample.box.mute.getValue(), rowMuted(pitch) && !state.soloMuted.has(pitch))
    const isSoloed = (pitch: int): boolean => rowSample(pitch)
        .mapOr(sample => sample.box.solo.getValue(), state.solo.has(pitch))
    const toggleMute = (pitch: int): void => {
        const sample = rowSample(pitch).unwrapOrNull()
        if (isDefined(sample)) {
            // FL-style channel mute light: the pad itself is muted, so every pattern respects it
            editing.modify(() => sample.box.mute.setValue(!sample.box.mute.getValue()))
            update()
            return
        }
        gestureOpen = false
        setRowChance(pitch, rowMuted(pitch) ? 100 : 0)
        gestureOpen = false
    }
    const toggleSolo = (pitch: int): void => {
        const sample = rowSample(pitch).unwrapOrNull()
        if (isDefined(sample)) {
            editing.modify(() => sample.box.solo.setValue(!sample.box.solo.getValue()))
            update()
            return
        }
        gestureOpen = false
        if (state.solo.has(pitch)) {state.solo.delete(pitch)} else {state.solo.add(pitch)}
        const rows = rowsOf().map(row => row.pitch)
        // restore rows muted by an earlier solo, then mute every row outside the solo set
        state.soloMuted.forEach(muted => setRowChance(muted, 100))
        state.soloMuted.clear()
        if (state.solo.size > 0) {
            rows.filter(row => !state.solo.has(row) && !rowMuted(row)).forEach(row => {
                setRowChance(row, 0)
                state.soloMuted.add(row)
            })
        }
        gestureOpen = false
        render()
    }

    // ---------- DOM ----------
    const header: HTMLElement = <div className="pattern"/>
    const grid: HTMLElement = <div className="grid"/>
    const cells = new Map<string, HTMLElement>()
    const columnCells: Array<Array<HTMLElement>> = []

    const select = (label: string, options: ReadonlyArray<[string, string]>, value: string,
                    onChange: (value: string) => void, logic: string): HTMLElement => {
        const element: HTMLSelectElement = <select data-logic={logic}/>
        options.forEach(([optionValue, text]) => element.appendChild(<option value={optionValue}>{text}</option>))
        element.value = value
        element.onchange = () => onChange(element.value)
        return <label>{label}{element}</label>
    }
    // FL-style pattern selector: the note regions of this track are its patterns; "New pattern" adds an empty one
    const patternSelector = (): HTMLElement => {
        const track = reader.trackBoxAdapter.unwrapOrNull()
        const regions: ReadonlyArray<NoteRegionBoxAdapter> = isDefined(track)
            ? track.regions.collection.asArray()
                .filter((region): region is NoteRegionBoxAdapter => region instanceof NoteRegionBoxAdapter)
                .toSorted((a, b) => a.position - b.position)
            : []
        const current = regions.findIndex(region => region.optCollection.mapOr(content => content === collection, false))
        const options: Array<[string, string]> = regions.map((region, index) => {
            const bar = Math.floor(region.position / PPQN.Bar) + 1
            return [String(index), `Pattern ${index + 1}${region.label.length > 0 && !region.label.startsWith("Pattern ") ? ` · ${region.label}` : ""} (bar ${bar})`]
        })
        if (isDefined(track)) {options.push(["new", "+ New pattern"])}
        return select("Pattern", options.length > 0 ? options : [["", "—"]], String(Math.max(0, current)), value => {
            if (!isDefined(track)) {return}
            const {timeline} = project.userEditingManager
            if (value === "new") {
                const last = regions.at(-1)
                const duration = state.steps * state.resolution
                const position = isDefined(last) ? Math.ceil(last.complete / PPQN.Bar) * PPQN.Bar : 0
                editing.modify(() => {
                    const box = project.api.createNoteRegion({
                        trackBox: track.box, position, duration,
                        name: `Pattern ${regions.length + 1}`, hue: reader.hue
                    })
                    timeline.edit(box)
                })
                return
            }
            const region = regions[parseInt(value)]
            if (isDefined(region)) {editing.modify(() => timeline.edit(region.box))}
        }, "step-pattern")
    }
    const applyLength = (steps: int, resolution: ppqn): void => {
        state.steps = steps
        state.resolution = resolution
        // the pattern length is the region's loop: the region repeats it, the engine plays it as is
        editing.modify(() => {reader.contentDuration = steps * resolution})
        render()
    }
    const renderHeader = (): void => {
        const modeButton = (value: "note" | "velocity", text: string) => {
            const button: HTMLButtonElement = <button className={mode === value ? "active" : ""}
                                                      data-logic={`step-mode-${value}`}>{text}</button>
            button.onclick = () => {
                mode = value
                render()
            }
            return button
        }
        const addRow = select("Add row", [["", "—"], ...Array.from({length: 85}, (_, index) => {
            const pitch = 108 - index
            return [String(pitch), Model.pitchName(pitch)] as [string, string]
        })], "", value => {
            if (value === "") {return}
            state.extraRows.add(parseInt(value))
            render()
        }, "step-add-row")
        const bars = (state.steps * state.resolution) / (960 * 4)
        header.replaceChildren(
            <span className="title">Channel Rack</span>,
            patternSelector(),
            select("Length", Model.StepCounts.includes(state.steps)
                    ? Model.StepCounts.map(count => [String(count), `${count} steps`])
                    : [[String(state.steps), `${state.steps} steps`], ...Model.StepCounts.map(count => [String(count), `${count} steps`] as [string, string])],
                String(state.steps), value => applyLength(parseInt(value), state.resolution), "step-length"),
            select("Resolution", Model.Resolutions.map(({label, pulses}) => [String(pulses), label]),
                String(state.resolution), value => applyLength(state.steps, parseFloat(value)), "step-resolution"),
            <span className="info">{`Loop ${Number.isInteger(bars) ? bars : bars.toFixed(2)} bar${bars === 1 ? "" : "s"}`}</span>,
            <div className="modes">{modeButton("note", "Note")}{modeButton("velocity", "Velocity")}</div>,
            addRow
        )
    }

    const rowLifecycle = lifecycle.own(new Terminator())
    const renderGrid = (): void => {
        rowLifecycle.terminate()
        cells.clear()
        columnCells.length = 0
        for (let step = 0; step < state.steps; step++) {columnCells.push([])}
        const rows = rowsOf()
        grid.style.setProperty("--steps", String(state.steps))
        const beat = Math.max(1, Math.round(960 / state.resolution))
        grid.replaceChildren(...rows.map(row => {
            const mute: HTMLButtonElement = <button className="mute" title="Mute (FL: channel light)"/>
            const solo: HTMLButtonElement = <button className="solo" title="Solo">S</button>
            mute.onclick = () => toggleMute(row.pitch)
            solo.onclick = () => toggleSolo(row.pitch)
            const knob = (parameter: PlayfieldSampleBoxAdapter["namedParameter"]["volume"], anchor: number, title: string) => (
                <div className="knob" title={title}>
                    <RelativeUnitValueDragging lifecycle={rowLifecycle} editing={editing} parameter={parameter}>
                        <Knob lifecycle={rowLifecycle} value={parameter} anchor={anchor}/>
                    </RelativeUnitValueDragging>
                </div>
            )
            const knobs: HTMLElement = isDefined(row.sample)
                ? <div className="knobs">
                    {knob(row.sample.namedParameter.panning, 0.5, "Pan")}
                    {knob(row.sample.namedParameter.volume, 0.0, "Volume")}
                </div>
                : <div className="knobs"/>
            const steps = Array.from({length: state.steps}, (_, step) => {
                const cell: HTMLElement = <div className="step" data-pitch={String(row.pitch)} data-step={String(step)}/>
                if (Math.floor(step / beat) % 2 === 1) {cell.classList.add("odd-beat")}
                cells.set(`${row.pitch}:${step}`, cell)
                columnCells[step].push(cell)
                return cell
            })
            return (
                <div className="row" data-pitch={String(row.pitch)}>
                    <div className={Html.buildClassList("row-header", row.pad && "pad")}>
                        {mute}
                        {knobs}
                        <span className="name" title={row.label}>{row.label}</span>
                        {solo}
                    </div>
                    <div className="steps">{steps}</div>
                </div>
            )
        }))
        update()
    }

    // reflect the note collection in the cells (called on every content change)
    const update = (): void => {
        const all = notes()
        const map = Model.cellsOf(all, state.resolution, state.steps)
        cells.forEach((cell, cellKey) => {
            const note = map.get(cellKey)
            cell.classList.toggle("on", isDefined(note))
            cell.classList.toggle("muted", isDefined(note) && note.chance === 0)
            cell.style.setProperty("--velocity", isDefined(note) ? note.velocity.toFixed(3) : "0")
        })
        grid.querySelectorAll<HTMLElement>(".row").forEach(row => {
            const pitch = parseInt(row.dataset.pitch ?? "0")
            row.querySelector(".mute")?.classList.toggle("active", isMuted(pitch))
            row.querySelector(".solo")?.classList.toggle("active", isSoloed(pitch))
        })
    }
    const render = (): void => {
        renderHeader()
        renderGrid()
    }

    // ---------- gestures ----------
    const cellAt = (event: PointerEvent): Option<{ pitch: int, step: int, element: HTMLElement }> => {
        const target = document.elementFromPoint(event.clientX, event.clientY)
        const element = target instanceof HTMLElement ? target.closest<HTMLElement>(".step") : null
        if (!isDefined(element) || !grid.contains(element)) {return Option.None}
        return Option.wrap({pitch: parseInt(element.dataset.pitch!), step: parseInt(element.dataset.step!), element})
    }
    const velocityAt = (event: PointerEvent, element: HTMLElement): number => {
        const {top, height} = element.getBoundingClientRect()
        return Model.clampVelocity(1.0 - (event.clientY - top) / height)
    }
    lifecycle.ownAll(
        Events.subscribe(grid, "contextmenu", (event: Event) => event.preventDefault()),
        // FL Studio Channel Rack clicks: left-click (or drag) adds steps, right-click (or drag) removes them.
        // In velocity mode (or with Alt) dragging sets the velocity from the pointer height.
        Events.subscribe(grid, "pointerdown", (event: PointerEvent) => {
            if (event.button !== 0 && event.button !== 2) {return}
            const hit = cellAt(event).unwrapOrNull()
            if (!isDefined(hit)) {return}
            event.preventDefault()
            event.stopPropagation()
            gestureOpen = false
            const velocityMode = event.button === 0 && (mode === "velocity" || event.altKey)
            const paint = event.button === 0
            if (velocityMode) {setVelocity(hit.pitch, hit.step, velocityAt(event, hit.element))}
            else {setStep(hit.pitch, hit.step, paint)}
            const visited = new Set([`${hit.pitch}:${hit.step}`])
            const move = (moveEvent: PointerEvent) => {
                const over = cellAt(moveEvent).unwrapOrNull()
                if (!isDefined(over)) {return}
                if (velocityMode) {
                    setVelocity(over.pitch, over.step, velocityAt(moveEvent, over.element))
                } else {
                    const cellKey = `${over.pitch}:${over.step}`
                    if (visited.has(cellKey)) {return}
                    visited.add(cellKey)
                    setStep(over.pitch, over.step, paint)
                }
            }
            const up = () => {
                gestureOpen = false
                window.removeEventListener("pointermove", move)
                window.removeEventListener("pointerup", up)
            }
            window.addEventListener("pointermove", move)
            window.addEventListener("pointerup", up)
        }),
        // mouse wheel over a step changes its velocity, like dragging a step's velocity bar in Logic
        Events.subscribe(grid, "wheel", (event: WheelEvent) => {
            const element = event.target instanceof HTMLElement ? event.target.closest<HTMLElement>(".step.on") : null
            if (!isDefined(element)) {return}
            event.preventDefault()
            const pitch = parseInt(element.dataset.pitch!)
            const step = parseInt(element.dataset.step!)
            const current = parseFloat(element.style.getPropertyValue("--velocity") || "0.8")
            gestureOpen = false
            setVelocity(pitch, step, current - Math.sign(event.deltaY) * 0.05)
            gestureOpen = false
        }, {passive: false})
    )

    // ---------- sync ----------
    let rowsKey = ""
    const onContentChange = () => {
        const nextKey = rowsOf().map(row => row.pitch).join(",")
        if (nextKey !== rowsKey) {
            rowsKey = nextKey
            renderGrid()
        } else {
            update()
        }
    }
    let playing = -1
    const playhead = () => {
        let step = -1
        if (engine.isPlaying.getValue() && reader.loopDuration > 0) {
            const position = engine.position.getValue()
            if (position >= reader.position && position < reader.complete) {
                const local = reader.mapPlaybackCursor(position) - reader.offset
                step = Model.stepOf(local, state.resolution)
                if (step >= state.steps) {step = -1}
            }
        }
        if (step === playing) {return}
        columnCells[playing]?.forEach(cell => cell.classList.remove("playing"))
        playing = step
        columnCells[playing]?.forEach(cell => cell.classList.add("playing"))
    }
    lifecycle.ownAll(
        collection.subscribeChange(onContentChange),
        reader.subscribeChange(() => renderHeader()),
        // pad mute/solo can also change in the Playfield device: keep the lights in sync
        Runtime.scheduleInterval(() => update(), 500),
        AnimationFrame.add(playhead)
    )
    render()
    rowsKey = rowsOf().map(row => row.pitch).join(",")
    return (
        <div className={className} data-logic="step-sequencer" style={{"--hue": String(reader.hue)}}>
            {header}
            {grid}
        </div>
    )
}
