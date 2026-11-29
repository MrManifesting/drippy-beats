import css from "./StepSequencer.sass?inline"
import {int, isDefined, Lifecycle, Option, UUID} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import {ppqn} from "@opendaw/lib-dsp"
import {Box} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {
    AudioUnitBoxAdapter,
    MetaData,
    NoteSignal,
    NoteEventBoxAdapter,
    NoteRegionBoxAdapter,
    PlayfieldDeviceBoxAdapter,
    PlayfieldSampleBoxAdapter
} from "@opendaw/studio-adapters"
import {Terminator} from "@opendaw/lib-std"
import {Runtime} from "@opendaw/lib-runtime"
import {ContextMenu, MenuItem, MidiDevices} from "@opendaw/studio-core"
import {PPQN} from "@opendaw/lib-dsp"
import {Knob} from "@/ui/components/Knob"
import {RelativeUnitValueDragging} from "@/ui/wrapper/RelativeUnitValueDragging"
import {StudioService} from "@/service/StudioService"
import {NoteEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader"
import {StepSequencerModel as Model} from "./StepSequencerModel"
import {DrippyPadsModel as Pads} from "@/ui/logic/midi/DrippyPadsModel"
import {DrippyMidi} from "@/ui/logic/midi/DrippyMidi"

const className = Html.adoptStyleSheet(css, "StepSequencer")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    reader: NoteEventOwnerReader
}

type Row = { readonly pitch: int, readonly label: string, readonly pad: boolean, readonly sample?: PlayfieldSampleBoxAdapter }

// UI-only settings per note collection (the notes themselves live in the project)
type PatternState = {
    resolution: ppqn, steps: int, extraRows: Set<int>, solo: Set<int>, soloMuted: Set<int>
    rowSteps: Map<int, int> // polymeter: steps per row (missing = the pattern length)
    lane: Model.Lane | "off" // graph editor lane
    selectedRow: int | null // the row the graph editor edits
}
const patternStates = new Map<string, PatternState>()
// The graph lane is a per-browser view preference. Row lengths (polymeter) live in the project: a MetaDataBox on
// every region/clip that owns the note collection, so they travel with exports, bundles and cloud saves.
// Older builds kept row lengths in localStorage; they are moved into the project once (see migrateRowSteps).
const PersistPrefix = "drippy:step-seq:"
export const RowStepsOrigin = "drippy-beats.step-sequencer.row-steps.v1"
type Persisted = { rowSteps?: Record<string, number>, lane?: Model.Lane | "off" }
const parseRowSteps = (value: unknown): Map<int, int> | null => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) {return null}
    const map = new Map<int, int>()
    Object.entries(value as Record<string, unknown>).forEach(([pitch, steps]) => {
        const p = parseInt(pitch)
        if (Number.isInteger(p) && typeof steps === "number" && Number.isInteger(steps) && steps >= 1) {map.set(p, steps)}
    })
    return map
}
const loadPersisted = (key: string): Persisted => {
    try {return JSON.parse(localStorage.getItem(PersistPrefix + key) ?? "{}") as Persisted} catch {return {}}
}
const savePersisted = (key: string, state: PatternState): void => {
    try {
        localStorage.setItem(PersistPrefix + key, JSON.stringify({
            lane: state.lane
        } satisfies Persisted))
    } catch {/* private mode */}
}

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
        const persisted = loadPersisted(key)
        const created: PatternState = {
            resolution, steps: Model.stepsFor(reader.loopDuration, resolution),
            extraRows: new Set(), solo: new Set(), soloMuted: new Set(),
            rowSteps: new Map(), // filled from the project below (syncRowSteps)
            lane: persisted.lane ?? "velocity", selectedRow: null
        }
        patternStates.set(key, created)
        return created
    })()
    let mode: "note" | "velocity" = "note"

    // ---------- polymeter storage (project) ----------
    type MetaTarget = Box<Pointers.MetaData | Pointers>
    const ownerBoxes = (): ReadonlyArray<MetaTarget> => collection.box.owners.pointerHub
        .filter(Pointers.NoteEventCollection).map(({box}) => box as unknown as MetaTarget)
    const readRowSteps = (): Map<int, int> | null => {
        for (const owner of ownerBoxes()) {
            const value = parseRowSteps(MetaData.read(owner, RowStepsOrigin))
            if (value !== null) {return value}
        }
        return null
    }
    // must run inside an editing transaction (it is part of the row-length gesture, so undo restores it)
    const writeRowSteps = (): void => {
        const value = Object.fromEntries([...state.rowSteps].map(([pitch, steps]) => [String(pitch), steps]))
        ownerBoxes().forEach(owner => state.rowSteps.size === 0
            ? MetaData.clear(owner, RowStepsOrigin)
            : MetaData.store(owner, value, RowStepsOrigin))
    }
    const syncRowSteps = (): boolean => {
        const next = readRowSteps() ?? new Map<int, int>()
        const same = next.size === state.rowSteps.size && [...next].every(([pitch, steps]) => state.rowSteps.get(pitch) === steps)
        if (!same) {state.rowSteps = next}
        return !same
    }
    // one-time move of row lengths saved by older builds (localStorage) into the project
    const migrateRowSteps = (): void => {
        const legacy = parseRowSteps(loadPersisted(key).rowSteps ?? null)
        if (legacy !== null && legacy.size > 0 && readRowSteps() === null && ownerBoxes().length > 0) {
            state.rowSteps = legacy
            // outside the undo history (like the plugin-URL repair in WclapMissing): undo must not drop it again
            const {boxGraph} = project
            if (boxGraph.inTransaction()) {writeRowSteps()} else {
                boxGraph.beginTransaction()
                writeRowSteps()
                boxGraph.endTransaction()
            }
        }
        if (legacy !== null) {
            try {
                const persisted = loadPersisted(key)
                delete persisted.rowSteps
                localStorage.setItem(PersistPrefix + key, JSON.stringify(persisted))
            } catch {/* private mode */}
        }
    }
    migrateRowSteps()
    syncRowSteps()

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
    // ---------- polymeter ----------
    const rowLength = (pitch: int): int => Math.min(state.rowSteps.get(pitch) ?? state.steps, state.steps)
    const sourceStep = (pitch: int, step: int): int => Model.sourceStepOf(step, rowLength(pitch), state.steps)
    // rewrite the repeats of a short row from its first rowLength steps (inside the current gesture)
    const propagateRow = (pitch: int): void => {
        const length = rowLength(pitch)
        if (length >= state.steps) {return}
        const span = length * state.resolution
        const end = state.steps * state.resolution
        const row = notes().filter(note => note.pitch === pitch)
        const source = row.filter(note => note.position >= 0 && note.position < span)
        const stale = row.filter(note => note.position >= span && note.position < end)
        const repeats = Model.repeatsOf(source, length, state.steps, state.resolution)
        change(() => {
            stale.forEach(note => note.box.delete())
            repeats.forEach(({note, position}) => collection.createEvent({
                position, duration: note.duration, velocity: note.velocity, pitch,
                cent: note.cent, chance: note.chance, playCount: note.playCount
            }))
        })
    }
    // FL channel tools: fill each N steps, rotate (Ctrl+Shift+←/→ in FL), clear
    const rowSourceNotes = (pitch: int): ReadonlyArray<NoteEventBoxAdapter> => {
        const span = rowLength(pitch) * state.resolution
        return notes().filter(note => note.pitch === pitch && note.position >= 0 && note.position < span)
    }
    const fillRow = (pitch: int, every: int): void => {
        gestureOpen = false
        const length = rowLength(pitch)
        const chance = rowMuted(pitch) || state.soloMuted.has(pitch) ? 0 : 100
        const stale = notes().filter(note => note.pitch === pitch && note.position >= 0 && note.position < state.steps * state.resolution)
        change(() => {
            stale.forEach(note => note.box.delete())
            for (let step = 0; step < length; step += every) {
                collection.createEvent({position: step * state.resolution, duration: state.resolution,
                    velocity: lastVelocity, pitch, cent: 0.0, chance, playCount: 1})
            }
        })
        propagateRow(pitch)
        gestureOpen = false
    }
    const rotateRow = (pitch: int, direction: 1 | -1): void => {
        gestureOpen = false
        const span = rowLength(pitch) * state.resolution
        const source = rowSourceNotes(pitch)
        if (source.length === 0) {return}
        change(() => source.forEach(note =>
            note.box.position.setValue(((note.position + direction * state.resolution) % span + span) % span)))
        propagateRow(pitch)
        gestureOpen = false
    }
    const clearRow = (pitch: int): void => {
        gestureOpen = false
        const row = notes().filter(note => note.pitch === pitch && note.position < state.steps * state.resolution)
        if (row.length > 0) {change(() => row.forEach(note => note.box.delete()))}
        gestureOpen = false
    }
    const setRowLength = (pitch: int, length: int): void => {
        if (length >= state.steps) {state.rowSteps.delete(pitch)} else {state.rowSteps.set(pitch, Math.max(1, length))}
        gestureOpen = false
        change(() => writeRowSteps())
        propagateRow(pitch)
        gestureOpen = false
        renderGrid()
    }
    const setStep = (pitch: int, clicked: int, on: boolean): void => {
        const step = sourceStep(pitch, clicked)
        const existing = notesIn(pitch, step)
        if (on && existing.length === 0) {
            const chance = rowMuted(pitch) || state.soloMuted.has(pitch) ? 0 : 100
            change(() => {collection.createEvent({
                position: step * state.resolution, duration: state.resolution, velocity: lastVelocity,
                pitch, cent: 0.0, chance, playCount: 1
            })})
        } else if (!on && existing.length > 0) {
            change(() => existing.forEach(note => note.box.delete()))
        } else {return}
        propagateRow(pitch)
    }
    const setVelocity = (pitch: int, clicked: int, velocity: number): void => {
        const existing = notesIn(pitch, sourceStep(pitch, clicked))
        if (existing.length === 0) {return}
        lastVelocity = Model.clampVelocity(velocity)
        change(() => existing.forEach(note => note.box.velocity.setValue(lastVelocity)))
        propagateRow(pitch)
    }
    // graph editor: write one lane value (0…1) into the notes of a step
    const setLaneValue = (lane: Model.Lane, pitch: int, clicked: int, value: number): void => {
        const existing = notesIn(pitch, sourceStep(pitch, clicked))
        if (existing.length === 0) {return}
        const fields = Model.Lanes[lane].write(value, state.resolution)
        change(() => existing.forEach(({box}) => {
            if (fields.velocity !== undefined) {box.velocity.setValue(fields.velocity)}
            if (fields.cent !== undefined) {box.cent.setValue(fields.cent)}
            if (fields.duration !== undefined) {box.duration.setValue(fields.duration)}
            if (fields.chance !== undefined) {box.chance.setValue(fields.chance)}
            if (fields.playCount !== undefined) {box.playCount.setValue(fields.playCount)}
        }))
        if (fields.velocity !== undefined) {lastVelocity = fields.velocity}
        propagateRow(pitch)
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
        // short rows (polymeter) fill the new length with their repeats
        gestureOpen = false
        state.rowSteps.forEach((_, pitch) => propagateRow(pitch))
        gestureOpen = false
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
            midiButton(),
            select("Graph", [["off", "Off"], ...(Object.keys(Model.Lanes) as Array<Model.Lane>)
                    .map(lane => [lane, Model.Lanes[lane].label] as [string, string])], state.lane, value => {
                state.lane = value as Model.Lane | "off"
                savePersisted(key, state)
                renderGraph()
            }, "step-graph-lane"),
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
            // polymeter: this row's own step count (FL: per-channel pattern length)
            const length = rowLength(row.pitch)
            const lengthSelect: HTMLSelectElement = <select className="row-len" data-logic="step-row-length"
                                                            data-tip="Row steps"/>
            for (let count = state.steps; count >= 1; count--) {
                lengthSelect.appendChild(<option value={String(count)}>{count === state.steps ? `${count}` : `${count}`}</option>)
            }
            lengthSelect.value = String(length)
            lengthSelect.classList.toggle("poly", length < state.steps)
            lengthSelect.onchange = () => setRowLength(row.pitch, parseInt(lengthSelect.value))
            lengthSelect.onpointerdown = (event: PointerEvent) => event.stopPropagation()
            const steps = Array.from({length: state.steps}, (_, step) => {
                const cell: HTMLElement = <div className="step" data-pitch={String(row.pitch)} data-step={String(step)}/>
                if (Math.floor(step / beat) % 2 === 1) {cell.classList.add("odd-beat")}
                if (step >= length) {cell.classList.add("echo")}
                cells.set(`${row.pitch}:${step}`, cell)
                columnCells[step].push(cell)
                return cell
            })
            return (
                <div className={Html.buildClassList("row", row.pitch === selectedRow() && "selected")}
                     data-pitch={String(row.pitch)}>
                    <div className={Html.buildClassList("row-header", row.pad && "pad")}>
                        {mute}
                        {knobs}
                        <span className="name" title={`${row.label} · MIDI ${padLabel(row.pitch)}`} data-tip="Select channel"
                              data-pad={String(padNote(row.pitch) ?? "")}
                              onclick={() => selectRow(row.pitch)}
                              onInit={(name: HTMLElement) => rowLifecycle.own(ContextMenu.subscribe(name, collector => {
                                  selectRow(row.pitch)
                                  collector.addItems(
                                      MenuItem.default({label: "Fill each 2 steps"}).setTriggerProcedure(() => fillRow(row.pitch, 2)),
                                      MenuItem.default({label: "Fill each 4 steps"}).setTriggerProcedure(() => fillRow(row.pitch, 4)),
                                      MenuItem.default({label: "Fill each 8 steps"}).setTriggerProcedure(() => fillRow(row.pitch, 8)),
                                      MenuItem.default({label: "Rotate left", shortcut: "Ctrl+Shift+←", separatorBefore: true})
                                          .setTriggerProcedure(() => rotateRow(row.pitch, -1)),
                                      MenuItem.default({label: "Rotate right", shortcut: "Ctrl+Shift+→"})
                                          .setTriggerProcedure(() => rotateRow(row.pitch, 1)),
                                      MenuItem.default({label: "Clear steps", separatorBefore: true})
                                          .setTriggerProcedure(() => clearRow(row.pitch)),
                                      MenuItem.default({label: learning === row.pitch ? "Learning… hit a pad" : `Learn pad (now ${padLabel(row.pitch)})`,
                                          separatorBefore: true}).setTriggerProcedure(() => startLearn(row.pitch)),
                                      MenuItem.default({label: "Forget learned pad", selectable: learnedFor(row.pitch) !== null})
                                          .setTriggerProcedure(() => forgetPad(row.pitch))
                                  )
                              }))}>{row.label}</span>
                        {lengthSelect}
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
        updateGraph()
    }

    // ---------- graph editor (FL: the Channel Rack's graph editor for the selected channel) ----------
    const graph: HTMLElement = <div className="graph" data-logic="step-graph"/>
    const graphBars: Array<HTMLElement> = []
    let graphLabel: HTMLElement | null = null
    const selectedRow = (): int | null => {
        const rows = rowsOf()
        if (state.selectedRow !== null && rows.some(row => row.pitch === state.selectedRow)) {return state.selectedRow}
        const withNotes = rows.find(row => notes().some(note => note.pitch === row.pitch))
        return withNotes?.pitch ?? rows[0]?.pitch ?? null
    }
    const selectRow = (pitch: int): void => {
        state.selectedRow = pitch
        grid.querySelectorAll<HTMLElement>(".row").forEach(row =>
            row.classList.toggle("selected", parseInt(row.dataset.pitch ?? "-1") === pitch))
        renderGraph()
    }
    const renderGraph = (): void => {
        graphBars.length = 0
        graph.classList.toggle("hidden", state.lane === "off")
        if (state.lane === "off") {
            graph.replaceChildren()
            return
        }
        const info = Model.Lanes[state.lane]
        graphLabel = <span className="graph-value"/>
        const bars = Array.from({length: state.steps}, (_, step) => {
            const bar: HTMLElement = <div className={Html.buildClassList("bar", info.bipolar && "bipolar")}
                                          data-step={String(step)}/>
            graphBars.push(bar)
            return bar
        })
        graph.style.setProperty("--steps", String(state.steps))
        graph.replaceChildren(
            <div className="graph-header">
                <span className="graph-title">{info.label}</span>
                <span className="graph-row"/>
                {graphLabel}
            </div>,
            <div className="bars" data-tip={info.tip}>{bars}</div>
        )
        updateGraph()
    }
    const updateGraph = (): void => {
        if (state.lane === "off" || graphBars.length === 0) {return}
        const info = Model.Lanes[state.lane]
        const pitch = selectedRow()
        const rowName = rowsOf().find(row => row.pitch === pitch)?.label ?? "—"
        const title = graph.querySelector(".graph-row")
        if (title !== null) {title.textContent = rowName}
        const length = pitch === null ? state.steps : rowLength(pitch)
        graphBars.forEach((bar, step) => {
            const note = pitch === null ? undefined : notesIn(pitch, step)[0]
            bar.classList.toggle("on", isDefined(note))
            bar.classList.toggle("echo", step >= length)
            const value = isDefined(note) ? info.read(note, state.resolution) : 0
            bar.style.setProperty("--value", value.toFixed(3))
            if (info.bipolar) {
                bar.style.setProperty("--from", Math.min(value, 0.5).toFixed(3))
                bar.style.setProperty("--to", Math.max(value, 0.5).toFixed(3))
            }
            bar.title = isDefined(note) ? info.format(note, state.resolution) : ""
        })
    }
    const render = (): void => {
        renderHeader()
        renderGrid()
        renderGraph()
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
    const barAt = (event: PointerEvent): HTMLElement | null => {
        const target = document.elementFromPoint(event.clientX, event.clientY)
        const element = target instanceof HTMLElement ? target.closest<HTMLElement>(".bar") : null
        return isDefined(element) && graph.contains(element) ? element : null
    }
    const barValue = (event: PointerEvent, element: HTMLElement): number => {
        const {top, height} = element.getBoundingClientRect()
        return Math.max(0, Math.min(1, 1.0 - (event.clientY - top) / height))
    }
    lifecycle.ownAll(
        Events.subscribe(graph, "contextmenu", (event: Event) => event.preventDefault()),
        // draw values: left-drag sets the value from the pointer height, right-click (or drag) resets
        Events.subscribe(graph, "pointerdown", (event: PointerEvent) => {
            if (state.lane === "off" || (event.button !== 0 && event.button !== 2)) {return}
            const lane = state.lane
            const pitch = selectedRow()
            const hit = barAt(event)
            if (pitch === null || !isDefined(hit)) {return}
            event.preventDefault()
            event.stopPropagation()
            gestureOpen = false
            const reset = event.button === 2
            const apply = (moveEvent: PointerEvent, bar: HTMLElement) => {
                const step = parseInt(bar.dataset.step!)
                const value = reset ? Model.Lanes[lane].reset : barValue(moveEvent, bar)
                setLaneValue(lane, pitch, step, value)
                if (graphLabel !== null) {
                    const note = notesIn(pitch, sourceStep(pitch, step))[0]
                    graphLabel.textContent = isDefined(note) ? `Step ${step + 1}: ${Model.Lanes[lane].format(note, state.resolution)}` : ""
                }
            }
            apply(event, hit)
            const move = (moveEvent: PointerEvent) => {
                const bar = barAt(moveEvent)
                if (isDefined(bar)) {apply(moveEvent, bar)}
            }
            const up = () => {
                gestureOpen = false
                window.removeEventListener("pointermove", move)
                window.removeEventListener("pointerup", up)
            }
            window.addEventListener("pointermove", move)
            window.addEventListener("pointerup", up)
        }),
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
    // ---------- MIDI pads (Web MIDI) ----------
    // incoming notes play the matching channel; while recording they are written into the pattern (snapped to steps)
    const unitBox = () => reader.trackBoxAdapter.map(track => track.audioUnit).unwrapOrNull()
    const learnedPads = (): Map<int, int> => {
        const unit = unitBox()
        return unit === null ? new Map() : Pads.fromJSON(MetaData.read(unit as unknown as MetaTarget, Pads.Origin))
    }
    const rowPitches = (): ReadonlyArray<int> => rowsOf().map(row => row.pitch)
    const learnedFor = (pitch: int): int | null => [...learnedPads()].find(([, row]) => row === pitch)?.[0] ?? null
    // the MIDI note that plays this row (learned, same pitch or sequential from 36)
    const padNote = (pitch: int): int | null => {
        const learned = learnedFor(pitch)
        if (learned !== null) {return learned}
        const rows = rowPitches()
        const map = learnedPads()
        if (!map.has(pitch) && Pads.resolve(pitch, rows, map) === pitch) {return pitch} // same note (GM drums)
        for (let note = 0; note < 128; note++) {
            if (!map.has(note) && Pads.resolve(note, rows, map) === pitch) {return note}
        }
        return null
    }
    const padLabel = (pitch: int): string => {
        const note = padNote(pitch)
        return note === null ? "no pad" : `${Pads.noteName(note)} (${note})${learnedFor(pitch) !== null ? ", learned" : ""}`
    }
    let learning: int | null = null
    const startLearn = (pitch: int): void => {
        learning = pitch
        if (!DrippyMidi.granted()) {DrippyMidi.enable().then(syncMidi)}
        grid.querySelectorAll(".row.learning").forEach(element => element.classList.remove("learning"))
        grid.querySelector(`.row[data-pitch="${pitch}"]`)?.classList.add("learning")
        midiStatus("Hit a pad to assign it…")
    }
    const writePads = (map: Map<int, int>): void => {
        const unit = unitBox()
        if (unit === null) {return}
        gestureOpen = false
        change(() => map.size === 0
            ? MetaData.clear(unit as unknown as MetaTarget, Pads.Origin)
            : MetaData.store(unit as unknown as MetaTarget, Pads.toJSON(map), Pads.Origin))
        gestureOpen = false
    }
    const forgetPad = (pitch: int): void => {
        writePads(new Map([...learnedPads()].filter(([, row]) => row !== pitch)))
        renderGrid()
    }
    const armed = (): boolean => {
        const unit = unitBox()
        return unit !== null && project.captureDevices.get(unit.address.uuid).mapOr(capture => capture.armed.getValue(), false)
    }
    const held = new Map<int, int>() // MIDI note → row pitch (for note-off)
    let padHits = 0
    let recordedHits = 0
    const flash = (pitch: int): void => {
        const element = grid.querySelector(`.row[data-pitch="${pitch}"]`)
        element?.classList.remove("pad-hit")
        void (element as HTMLElement | null)?.offsetWidth
        element?.classList.add("pad-hit")
        midiLight.classList.remove("hit")
        void midiLight.offsetWidth
        midiLight.classList.add("hit")
    }
    const recordHit = (pitch: int, velocity: number): void => {
        if (!engine.isRecording.getValue() || reader.loopDuration <= 0) {return}
        const position = engine.position.getValue()
        if (position < reader.position || position >= reader.complete) {return}
        const local = reader.mapPlaybackCursor(position) - reader.offset
        const step = Pads.stepAt(local, state.resolution, state.steps)
        const previous = lastVelocity
        lastVelocity = Model.clampVelocity(velocity)
        gestureOpen = false
        setStep(pitch, step, true)
        gestureOpen = false
        lastVelocity = previous
        recordedHits++
    }
    const onMidi = (data: Uint8Array | null): void => {
        const message = Pads.parse(data)
        if (message === null) {return}
        const unit = unitBox()
        if (message.type === "off") {
            const pitch = held.get(message.note)
            held.delete(message.note)
            if (pitch !== undefined && unit !== null && !armed()) {engine.noteSignal(NoteSignal.off(unit.address.uuid, pitch))}
            return
        }
        if (learning !== null) {
            const row = learning
            learning = null
            writePads(Pads.learn(learnedPads(), message.note, row))
            midiStatus(`Pad ${Pads.noteName(message.note)} (${message.note}) → ${rowsOf().find(r => r.pitch === row)?.label ?? row}`)
            renderGrid()
            flash(row)
            return
        }
        const pitch = Pads.resolve(message.note, rowPitches(), learnedPads())
        if (pitch === null) {return}
        padHits++
        flash(pitch)
        // an armed track already hears (and records) its MIDI input through the engine
        if (unit !== null && !armed()) {
            held.set(message.note, pitch)
            engine.noteSignal(NoteSignal.on(unit.address.uuid, pitch, message.velocity))
            recordHit(pitch, message.velocity)
        }
    }
    const midiLight: HTMLElement = <span className="midi-light"/>
    const midiText: HTMLElement = <span className="midi-text">Pads</span>
    let statusTimer: ReturnType<typeof setTimeout> | undefined
    const midiStatus = (text: string): void => {
        midiText.textContent = text
        clearTimeout(statusTimer)
        statusTimer = setTimeout(() => midiText.textContent = "Pads", 2500)
    }
    const midiButtonElement: HTMLButtonElement = (
        <button className="midi-pads" data-logic="step-midi" data-tip="MIDI pads">{midiLight}{midiText}</button>
    )
    midiButtonElement.onclick = () => DrippyMidi.granted() ? DrippyMidi.showCheck() : DrippyMidi.enable().then(syncMidi)
    const syncMidi = (): void => {
        midiButtonElement.classList.toggle("active", DrippyMidi.granted())
        midiButtonElement.classList.toggle("unsupported", !DrippyMidi.supported())
    }
    const midiButton = (): HTMLElement => midiButtonElement
    syncMidi()
    lifecycle.ownAll(
        MidiDevices.subscribeMessageEvents(event => onMidi(event.data)),
        MidiDevices.available().subscribe(() => syncMidi()),
        {terminate: () => {
            clearTimeout(statusTimer)
            const unit = unitBox()
            if (unit !== null) {held.forEach(pitch => engine.noteSignal(NoteSignal.off(unit.address.uuid, pitch)))}
            held.clear()
        }}
    )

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
        // row lengths changed by undo/redo, a loaded project or a collaborator
        ...ownerBoxes().map(owner => MetaData.catchupAndSubscribe(owner, RowStepsOrigin, () => {
            if (syncRowSteps()) {renderGrid()}
        })),
        // pad mute/solo can also change in the Playfield device: keep the lights in sync
        Runtime.scheduleInterval(() => update(), 500),
        AnimationFrame.add(playhead)
    )
    render()
    rowsKey = rowsOf().map(row => row.pitch).join(",")
    // read-only state for the headless tests
    ;(window as any).drippyStepSeq = {
        steps: () => state.steps, resolution: () => state.resolution, lane: () => state.lane, selected: () => selectedRow(),
        rowLength: (pitch: int) => rowLength(pitch),
        storedRowSteps: () => Object.fromEntries(readRowSteps() ?? new Map()), key: () => key,
        pads: () => ({learned: Pads.toJSON(learnedPads()), hits: padHits, recorded: recordedHits, learning,
            noteFor: Object.fromEntries(rowPitches().map(pitch => [String(pitch), padNote(pitch)]))}),
        notes: () => notes().map(note => ({
            step: note.position / state.resolution, pitch: note.pitch, velocity: note.velocity, cent: note.cent,
            length: note.duration / state.resolution, chance: note.chance, playCount: note.playCount
        }))
    }
    const root: HTMLElement = (
        <div className={className} data-logic="step-sequencer" tabIndex={-1} style={{"--hue": String(reader.hue)}}>
            {header}
            {grid}
            {graph}
        </div>
    )
    lifecycle.ownAll(
        // keep keyboard focus here after clicks so the channel keys below work
        Events.subscribe(root, "pointerdown", (event: PointerEvent) => {
            if (!(event.target instanceof HTMLSelectElement) && !(event.target instanceof HTMLInputElement)) {root.focus({preventScroll: true})}
        }),
        Events.subscribe(root, "keydown", (event: KeyboardEvent) => {
            const pitch = selectedRow()
            if (pitch === null) {return}
            const ctrl = event.ctrlKey || event.metaKey
            if (ctrl && event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
                event.preventDefault()
                event.stopPropagation()
                rotateRow(pitch, event.key === "ArrowLeft" ? -1 : 1)
            } else if (!ctrl && !event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
                // FL: up/down arrows select the previous/next channel
                const rows = rowsOf()
                const index = rows.findIndex(row => row.pitch === pitch)
                const next = rows[index + (event.key === "ArrowUp" ? -1 : 1)]
                if (isDefined(next)) {
                    event.preventDefault()
                    event.stopPropagation()
                    selectRow(next.pitch)
                }
            }
        })
    )
    return root
}
