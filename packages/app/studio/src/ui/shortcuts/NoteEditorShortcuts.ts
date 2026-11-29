import {Key, Shortcut, ShortcutDefinitions, ShortcutValidator} from "@opendaw/lib-dom"

const shift = true
const ctrl = true

export const NoteEditorShortcutsFactory = ShortcutValidator.validate({
    "increment-note-semitone": {
        shortcut: Shortcut.of(Key.ArrowUp),
        description: "Move note up by one semitone"
    },
    "decrement-note-semitone": {
        shortcut: Shortcut.of(Key.ArrowDown),
        description: "Move note down by one semitone"
    },
    "increment-note-octave": {
        shortcut: Shortcut.of(Key.ArrowUp, {shift}),
        description: "Move note up by one octave"
    },
    "decrement-note-octave": {
        shortcut: Shortcut.of(Key.ArrowDown, {shift}),
        description: "Move note down by one octave"
    },
    "increment-note-position": {
        shortcut: Shortcut.of(Key.ArrowRight),
        description: "Move note forwards"
    },
    "decrement-note-position": {
        shortcut: Shortcut.of(Key.ArrowLeft),
        description: "Move note backwards"
    },
    "toggle-step-recording": {
        shortcut: Shortcut.of(Key.KeyS),
        description: "Toggle step recording"
    },
    "duplicate-notes": {
        shortcut: Shortcut.of(Key.KeyD, {ctrl}),
        description: "Duplicate notes"
    },
    "fl-duplicate-notes": {
        shortcut: Shortcut.of(Key.KeyB, {ctrl}),
        description: "Duplicate the selected notes after themselves (FL Studio: Ctrl+B)"
    },
    "fl-quantize": {
        shortcut: Shortcut.of(Key.KeyQ, {alt: true}),
        description: "Quick quantize: snap the selected notes (or all) to the grid (FL Studio: Ctrl+Q / Alt+Q)"
    }
})

export const NoteEditorShortcuts = ShortcutDefinitions.copy(NoteEditorShortcutsFactory)