import {Snapping} from "@/ui/timeline/Snapping.ts"
import {Editing, Func, int, MutableObservableValue, Procedure, Selection} from "@opendaw/lib-std"
import {NoteTools} from "@/ui/logic/piano/NoteTools"
import {NoteEventBoxAdapter} from "@opendaw/studio-adapters"
import {EventCollection, Harmony, ppqn} from "@opendaw/lib-dsp"
import {NoteEditorShortcuts} from "@/ui/shortcuts/NoteEditorShortcuts"
import {MenuCollector, MenuItem, ProjectApi} from "@opendaw/studio-core"

export const createPitchMenu = ({editing, snapping, selection, events, stepRecording, api, keyAt}: {
    editing: Editing
    snapping: Snapping
    selection: Selection<NoteEventBoxAdapter>
    events: EventCollection<NoteEventBoxAdapter>
    stepRecording: MutableObservableValue<boolean>
    api: ProjectApi
    keyAt: Func<ppqn, Harmony.Key>
}): Procedure<MenuCollector> => {
    const modify = (procedure: Procedure<ReadonlyArray<NoteEventBoxAdapter>>) => {
        const adapters: ReadonlyArray<NoteEventBoxAdapter> = selection.isEmpty() ? events.asArray() : selection.selected()
        if (adapters.length === 0) {return}
        editing.modify(() => procedure(adapters))
    }
    // FL Studio-style piano roll tools (Drippy Beats): strum, chop and slide. All three write ordinary
    // notes through the app's editing API, so each is one undo step. Slide is an overlap: the previous
    // note is held into the target, which is how glide instruments (Drip 808) glide — openDAW notes
    // carry no slide flag, so the painter draws the overlap as a glide connector instead.
    const targetNotes = (): ReadonlyArray<NoteEventBoxAdapter> =>
        selection.isEmpty() ? events.asArray() : selection.selected()
    const strumNotes = (stepTicks: ppqn): void => {
        const adapters = targetNotes()
        if (adapters.length < 2) {return}
        const moved = NoteTools.strum(adapters, stepTicks)
        if (moved.length === 0) {return}
        editing.modify(() => moved.forEach(({note, position}) => note.box.position.setValue(position)))
    }
    const chopNotes = (slices: int): void => {
        const adapters = targetNotes()
        if (adapters.length === 0) {return}
        const created: Array<NoteEventBoxAdapter> = []
        editing.modify(() => {
            for (const adapter of adapters) {
                const parts = NoteTools.chop(adapter, slices)
                if (parts.length < 2) {continue}
                adapter.box.duration.setValue(parts[0].duration)
                for (let index = 1; index < parts.length; index++) {
                    created.push(adapter.copyTo({position: parts[index].position, duration: parts[index].duration}))
                }
            }
        })
        if (created.length > 0) {
            selection.deselectAll()
            created.forEach(adapter => selection.select(adapter))
        }
    }
    const canSlide = (): boolean => {
        const all = events.asArray()
        return targetNotes().some(target => {
            const source = NoteTools.slideSource(all, target)
            return source !== null && source.position + source.duration <= target.position
        })
    }
    const slideNotes = (): void => {
        const all = events.asArray()
        const targets = [...targetNotes()].sort((a, b) => a.position - b.position)
        editing.modify(() => {
            for (const target of targets) {
                const source = NoteTools.slideSource(all, target)
                if (source === null || source.position + source.duration > target.position) {continue}
                source.box.duration.setValue(NoteTools.slideDuration(source, target))
            }
        })
    }
    return (collector: MenuCollector) => collector.addItems(
        MenuItem.default({label: "Delete", selectable: !selection.isEmpty()})
            .setTriggerProcedure(() => editing.modify(() => selection.selected()
                .forEach(adapter => adapter.box.delete()))),
        MenuItem.default({
            label: "Duplicate",
            selectable: !selection.isEmpty(),
            shortcut: NoteEditorShortcuts["duplicate-notes"].shortcut.format()
        }).setTriggerProcedure(() => {
            const selected = selection.selected()
            if (selected.length === 0) {return}
            const copies = editing.modify(() => api.duplicateNotes(selected)).unwrap("duplicateNotes")
            if (copies.length === 0) {return}
            selection.deselectAll()
            copies.forEach(adapter => selection.select(adapter))
        }),
        MenuItem.default({
            label: "Step Recording",
            checked: stepRecording.getValue(),
            shortcut: NoteEditorShortcuts["toggle-step-recording"].shortcut.format()
        })
            .setTriggerProcedure(() => stepRecording.setValue(!stepRecording.getValue())),
        MenuItem.default({
            label: "Consolidate",
            selectable: selection.selected().some(adapter => adapter.canConsolidate())
        }).setTriggerProcedure(() => editing.modify(() => {
            const adapters = selection.selected().filter(adapter => adapter.canConsolidate())
            selection.deselectAll()
            adapters.forEach(adapter => selection.select(...adapter.consolidate()))
        })),
        MenuItem.default({label: "Quantize Notes", separatorBefore: true})
            .setTriggerProcedure(() => modify(adapters => adapters.forEach(({box, position}) =>
                box.position.setValue(snapping.round(position))))),
        MenuItem.default({label: "Strum", separatorBefore: true})
            .setRuntimeChildrenProcedure(parent => parent.addMenuItem(
                MenuItem.default({label: "Light"})
                    .setTriggerProcedure(() => strumNotes(NoteTools.StrumStep.Light)),
                MenuItem.default({label: "Medium"})
                    .setTriggerProcedure(() => strumNotes(NoteTools.StrumStep.Medium)),
                MenuItem.default({label: "Heavy"})
                    .setTriggerProcedure(() => strumNotes(NoteTools.StrumStep.Heavy))
            )),
        MenuItem.default({label: "Chop"})
            .setRuntimeChildrenProcedure(parent => parent.addMenuItem(
                MenuItem.default({label: "÷2"})
                    .setTriggerProcedure(() => chopNotes(2)),
                MenuItem.default({label: "÷3"})
                    .setTriggerProcedure(() => chopNotes(3)),
                MenuItem.default({label: "÷4"})
                    .setTriggerProcedure(() => chopNotes(4))
            )),
        MenuItem.default({label: "Make Slide", selectable: canSlide()})
            .setTriggerProcedure(() => slideNotes()),
        MenuItem.default({label: "Resize x2"})
            .setTriggerProcedure(() => modify(adapters => {
                const origin = adapters.reduce((min, {position}) => Math.min(min, position), Number.MAX_SAFE_INTEGER)
                adapters.forEach(({box, position, duration}) => {
                    box.position.setValue(((position - origin) << 1) + origin)
                    box.duration.setValue(duration << 1)
                })
            })),
        MenuItem.default({label: "Resize ÷2"})
            .setTriggerProcedure(() => modify(adapters => {
                const origin = adapters.reduce((min, {position}) => Math.min(min, position), Number.MAX_SAFE_INTEGER)
                adapters.forEach(({box, position, duration}) => {
                    box.position.setValue(((position - origin) >> 1) + origin)
                    box.duration.setValue(duration >> 1)
                })
            })),
        MenuItem.default({label: "Inverse"})
            .setTriggerProcedure(() => modify(adapters => {
                const origin = adapters.reduce((minmax, {pitch}) => {
                    minmax[0] = Math.max(minmax[0], pitch)
                    minmax[1] = Math.min(minmax[1], pitch)
                    return minmax
                }, [0, 127])
                adapters.forEach(({box, pitch}) =>
                    box.pitch.setValue(origin[1] - (pitch - origin[0])))
            })),
        MenuItem.default({label: "Reverse"})
            .setTriggerProcedure(() => modify(adapters => {
                const origin = adapters.reduce((minmax, {position}) => {
                    minmax[0] = Math.max(minmax[0], position)
                    minmax[1] = Math.min(minmax[1], position)
                    return minmax
                }, [0, Number.MAX_SAFE_INTEGER])
                adapters.forEach(({box, position}) =>
                    box.position.setValue(origin[1] - (position - origin[0])))
            })),
        MenuItem.default({label: "Fit to Key"})
            .setTriggerProcedure(() => modify(adapters => adapters.forEach(({box, position, pitch}) =>
                box.pitch.setValue(Harmony.quantise(pitch, keyAt(position)))))),
        MenuItem.default({label: "Transpose"})
            .setRuntimeChildrenProcedure(parent => parent.addMenuItem(
                MenuItem.default({label: "+1 semitone"})
                    .setTriggerProcedure(() => modify(adapters => adapters
                        .forEach(({box, pitch}) => box.pitch.setValue(Math.min(127, pitch + 1))))),
                MenuItem.default({label: "-1 semitone"})
                    .setTriggerProcedure(() => modify(adapters => adapters
                        .forEach(({box, pitch}) => box.pitch.setValue(Math.max(0, pitch - 1))))),
                MenuItem.default({label: "+1 octave"})
                    .setTriggerProcedure(() => modify(adapters => adapters
                        .forEach(({box, pitch}) => {
                            const newPitch = pitch + 12
                            if (newPitch <= 127) {box.pitch.setValue(newPitch)}
                        }))),
                MenuItem.default({label: "-1 octave"})
                    .setTriggerProcedure(() => modify(adapters => adapters
                        .forEach(({box, pitch}) => {
                            const newPitch = pitch - 12
                            if (newPitch >= 0) {box.pitch.setValue(newPitch)}
                        })))
            ))
    )
}