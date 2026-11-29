import {Errors, isDefined, Lifecycle, Option, Terminable, UUID} from "@opendaw/lib-std"
import {Runtime, Promises} from "@opendaw/lib-runtime"
import {AudioUnitBoxAdapter, AudioUnitGroups, ColorCodes, Devices} from "@opendaw/studio-adapters"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {Project, MenuItem} from "@opendaw/studio-core"
import {AudioUnitType} from "@opendaw/studio-enums"
import {RuntimeNotifier} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {Surface} from "@/ui/surface/Surface"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"

/**
 * Logic Pro-style track management on top of openDAW's audio-unit model.
 *
 * Everything here is UI-level: it only calls existing project APIs (grouping, duplicate, delete, labels,
 * region/clip hues) inside `editing.modify`, so every action is a single undo step and the engine is untouched.
 *
 * Mapping to Logic:
 * - Track Stack (summing)  → openDAW group bus (`project.grouping`), collapsible via its disclosure triangle
 * - Rename track           → the unit's input label
 * - Track color            → the hue of every region and clip on the track (Logic recolors regions as well)
 */
export namespace LogicTracks {
    // Logic Pro's track colour palette, approximated as hues (0..360)
    export const Palette: ReadonlyArray<{ readonly name: string, readonly hue: number }> = [
        {name: "Red", hue: 0}, {name: "Orange", hue: 24}, {name: "Amber", hue: 40}, {name: "Yellow", hue: 54},
        {name: "Lime", hue: 85}, {name: "Green", hue: 120}, {name: "Teal", hue: 165}, {name: "Cyan", hue: 190},
        {name: "Blue", hue: 212}, {name: "Indigo", hue: 240}, {name: "Purple", hue: 275}, {name: "Pink", hue: 320}
    ]

    const adapterOf = (project: Project, unit: AudioUnitBox): AudioUnitBoxAdapter =>
        project.boxAdapters.adapterFor(unit, AudioUnitBoxAdapter)

    const isTrack = (unit: AudioUnitBox): boolean => unit.isAttached() && unit.type.getValue() !== AudioUnitType.Output

    // the edited (selected-in-inspector) unit
    export const editedUnit = (project: Project): Option<AudioUnitBox> => project.userEditingManager.audioUnit.get()
        .map(vertex => project.boxAdapters.adapterFor(vertex.box, Devices.isHost).audioUnitBoxAdapter().box)

    // Logic acts on the selected tracks, falling back to the one that has focus
    export const targetUnits = (project: Project): ReadonlyArray<AudioUnitBox> => {
        const selected = project.audioUnitSelection.selected().filter(isTrack)
        if (selected.length > 0) {return selected}
        return editedUnit(project).mapOr(unit => isTrack(unit) ? [unit] : [], [])
    }

    const ensureSelection = (project: Project): boolean => {
        const units = targetUnits(project)
        if (units.length === 0) {
            RuntimeNotifier.notify({message: "Select a track first.", icon: "Info"})
            return false
        }
        if (project.audioUnitSelection.count() === 0) {TrackGrouping.selectTracks(project, units)}
        return true
    }

    export const createStack = (project: Project): void => {
        if (!ensureSelection(project)) {return}
        TrackGrouping.groupSelectedTracks(project)
    }

    export const duplicate = (project: Project): void => {
        if (!ensureSelection(project)) {return}
        TrackGrouping.duplicateSelectedTracks(project)
    }

    // deletes the selected tracks in ONE undo step (a stack deletes with its members)
    export const deleteTracks = (project: Project): void => {
        const units = AudioUnitGroups.roots(targetUnits(project))
        if (units.length === 0) {return}
        const order = project.audioUnitLayout.snapshot.visibleRows.map(row => row.unit)
        const firstIndex = Math.min(...units.map(unit => order.indexOf(unit)).filter(index => index >= 0))
        project.editing.modify(() => {
            units.forEach(unit => project.api.deleteAudioUnit(unit))
            // focus the neighbour like Logic does, so repeated deletes keep working (same undo step)
            const remaining = project.audioUnitLayout.snapshot.visibleRows.map(row => row.unit)
                .filter(unit => isTrack(unit) && !units.includes(unit))
            const next = remaining[Math.min(Math.max(0, firstIndex), remaining.length - 1)]
            if (isDefined(next)) {
                project.userEditingManager.audioUnit.edit(next.editing)
                TrackGrouping.selectTracks(project, [next])
            }
        })
        RuntimeNotifier.notify({
            message: `Deleted ${units.length} track${units.length === 1 ? "" : "s"}. Undo with ${GlobalShortcuts["project-undo"].shortcut.format().join("")}.`,
            icon: "Info"
        })
    }

    export const toggleStack = (project: Project): void => {
        const unit = editedUnit(project).unwrapOrUndefined()
        if (!isDefined(unit)) {return}
        const stack = AudioUnitGroups.isGroup(unit) ? unit : AudioUnitGroups.parent(unit).unwrapOrUndefined()
        if (!isDefined(stack)) {return}
        const collapsed = project.userEditingManager.viewStates.groupCollapsed(stack)
        project.editing.modify(() => collapsed.setValue(!collapsed.getValue()))
        TrackGrouping.selectTracks(project, [stack])
        project.userEditingManager.audioUnit.edit(stack.editing)
    }

    // -------- names --------

    const headerOf = (unit: AudioUnitBox): Option<HTMLElement> => Option.wrap(Array.from(document
        .querySelectorAll<HTMLElement>(`[data-logic-unit="${UUID.toString(unit.address.uuid)}"]`))
        .find(element => element.getClientRects().length > 0))

    export const rename = async (project: Project, unit?: AudioUnitBox): Promise<void> => {
        const target = unit ?? targetUnits(project)[0]
        if (!isDefined(target)) {return}
        const adapter = adapterOf(project, target)
        const anchor = headerOf(target).unwrapOrUndefined()
        const rect = anchor?.getBoundingClientRect()
        const client = isDefined(rect)
            ? {clientX: rect.left, clientY: rect.top + rect.height / 2}
            : {clientX: window.innerWidth / 3, clientY: window.innerHeight / 3}
        const {status, error, value} = await Promises.tryCatch(Surface.get(anchor ?? document.body)
            .requestFloatingTextInput(client, adapter.label))
        if (status === "rejected") {
            if (!Errors.isAbort(error)) {console.warn(error)}
            return
        }
        const name = value.trim()
        if (name.length === 0 || !target.isAttached()) {return}
        project.editing.modify(() => adapter.input.label = name)
    }

    // -------- colours --------

    const regionsAndClipsOf = (adapter: AudioUnitBoxAdapter) => adapter.tracks.values().flatMap(track => [
        ...track.regions.collection.asArray().map(region => region.box),
        ...track.clips.collection.adapters().map(clip => clip.box)
    ])

    const chosen = new WeakMap<AudioUnitBox, number>()

    // the hue a track shows in its header: the user's pick, else its first region/clip, else the type colour
    export const hueOf = (project: Project, unit: AudioUnitBox): Option<number> => {
        const picked = chosen.get(unit)
        if (isDefined(picked)) {return Option.wrap(picked)}
        const adapter = adapterOf(project, unit)
        const first = regionsAndClipsOf(adapter)[0]
        return isDefined(first) && "hue" in first ? Option.wrap((first.hue as { getValue(): number }).getValue()) : Option.None
    }

    export const colorOf = (project: Project, unit: AudioUnitBox): string => hueOf(project, unit)
        .mapOr(hue => `hsl(${hue}, 60%, 55%)`, ColorCodes.forAudioType(adapterOf(project, unit).type).toString())

    export const setColor = (project: Project, units: ReadonlyArray<AudioUnitBox>, hue: number): void => {
        if (units.length === 0) {return}
        project.editing.modify(() => units.forEach(unit => {
            const adapter = adapterOf(project, unit)
            regionsAndClipsOf(adapter).forEach(box => {
                if ("hue" in box) {(box.hue as { setValue(value: number): void }).setValue(hue)}
            })
        }))
        units.forEach(unit => chosen.set(unit, hue))
    }

    // A small floating palette, like Logic's colour window (⌥C)
    export const openColorPalette = (project: Project, client?: { clientX: number, clientY: number }): void => {
        const units = targetUnits(project)
        if (units.length === 0) {
            RuntimeNotifier.notify({message: "Select a track first.", icon: "Info"})
            return
        }
        document.querySelector("[data-logic=color-palette]")?.remove()
        const anchor = headerOf(units[0]).unwrapOrUndefined()?.getBoundingClientRect()
        const x = client?.clientX ?? (anchor ? anchor.right + 8 : 200)
        const y = client?.clientY ?? (anchor ? anchor.top : 200)
        const palette = document.createElement("div")
        palette.dataset.logic = "color-palette"
        palette.className = "logic-color-palette"
        Object.assign(palette.style, {
            position: "fixed", left: `${x}px`, top: `${y}px`, zIndex: "10000", display: "grid",
            gridTemplateColumns: "repeat(6, 20px)", gap: "4px", padding: "8px", borderRadius: "8px",
            background: "hsl(0, 0%, 17%)", border: "1px solid rgba(0,0,0,0.6)",
            boxShadow: "0 8px 24px rgba(0,0,0,0.6)"
        })
        const close = () => {
            palette.remove()
            window.removeEventListener("pointerdown", outside, true)
            window.removeEventListener("keydown", escape, true)
        }
        const outside = (event: PointerEvent) => {if (!palette.contains(event.target as Node)) {close()}}
        const escape = (event: KeyboardEvent) => {
            if (event.key === "Escape") {
                event.stopPropagation()
                close()
            }
        }
        Palette.forEach(({name, hue}) => {
            const swatch = document.createElement("button")
            swatch.title = name
            swatch.dataset.hue = String(hue)
            Object.assign(swatch.style, {
                width: "20px", height: "20px", borderRadius: "4px", border: "1px solid rgba(0,0,0,0.5)",
                background: `hsl(${hue}, 60%, 55%)`, cursor: "pointer", padding: "0"
            })
            swatch.onclick = () => {
                setColor(project, units, hue)
                close()
            }
            palette.appendChild(swatch)
        })
        document.body.appendChild(palette)
        // keep it on screen
        const bounds = palette.getBoundingClientRect()
        if (bounds.right > window.innerWidth) {palette.style.left = `${window.innerWidth - bounds.width - 8}px`}
        if (bounds.bottom > window.innerHeight) {palette.style.top = `${window.innerHeight - bounds.height - 8}px`}
        window.addEventListener("pointerdown", outside, true)
        window.addEventListener("keydown", escape, true)
    }

    // -------- header decoration --------

    // marks a header as the unit's rename anchor and keeps its colour bar / number in sync
    export const decorateHeader = (lifecycle: Lifecycle, project: Project, element: HTMLElement,
                                   nameLabel: HTMLElement, unit: AudioUnitBox, primary: () => boolean): void => {
        nameLabel.dataset.logicUnit = UUID.toString(unit.address.uuid)
        let lastKey = ""
        const update = () => {
            if (!unit.isAttached()) {return}
            const isPrimary = primary()
            const rows = project.audioUnitLayout.snapshot.visibleRows.filter(row => isTrack(row.unit))
            const number = rows.findIndex(row => row.unit === unit) + 1
            const color = colorOf(project, unit)
            const key = `${color}|${number}|${isPrimary}`
            if (key === lastKey) {return}
            lastKey = key
            element.style.setProperty("--logic-track-color", color)
            if (isPrimary && number > 0) {nameLabel.dataset.logicTrackNumber = String(number)}
            else {delete nameLabel.dataset.logicTrackNumber}
            element.classList.toggle("logic-unit-head", isPrimary)
        }
        update()
        lifecycle.ownAll(
            Runtime.scheduleInterval(update, 500),
            Terminable.create(() => delete nameLabel.dataset.logicUnit)
        )
    }

    // Logic-style entries for the track header context menu
    export const menuItems = (service: StudioService, unit: AudioUnitBox): ReadonlyArray<MenuItem> => {
        const {project} = service
        const format = (key: keyof typeof GlobalShortcuts) => GlobalShortcuts[key].shortcut.format()
        const isOutput = unit.type.getValue() === AudioUnitType.Output
        return [
            MenuItem.default({label: "Rename Track…", shortcut: format("rename-track"), separatorBefore: true})
                .setTriggerProcedure(() => {rename(project, unit).catch(console.warn)}),
            MenuItem.default({label: "Track Color…", shortcut: format("track-color"), hidden: isOutput})
                .setTriggerProcedure(() => openColorPalette(project)),
            MenuItem.default({label: "Create Track Stack", shortcut: format("create-track-stack"), hidden: isOutput})
                .setTriggerProcedure(() => createStack(project)),
            MenuItem.default({label: "Delete Track", shortcut: format("delete-track"), hidden: isOutput})
                .setTriggerProcedure(() => deleteTracks(project))
        ]
    }
}
