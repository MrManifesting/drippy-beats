import {Key, Shortcut, ShortcutDefinitions, ShortcutValidator} from "@opendaw/lib-dom"
import {CommonShortcuts} from "@/ui/shortcuts/CommonShortcuts"

const shift = true
const ctrl = true
const alt = true

export const GlobalShortcutsFactory = ShortcutValidator.validate({
    "group-tracks": {
        shortcut: Shortcut.of(Key.KeyG, {ctrl}),
        description: "Create a group bus from the selected tracks"
    },
    "create-track-stack": {
        shortcut: Shortcut.of(Key.KeyD, {ctrl, shift}),
        description: "Create a track stack (summing stack / group bus) from the selected tracks (Logic: ⌘⇧D)"
    },
    "delete-track": {
        shortcut: Shortcut.of(Key.DeleteAction, {ctrl}),
        description: "Delete the selected tracks (Logic: ⌘⌫)"
    },
    "rename-track": {
        shortcut: Shortcut.of(Key.KeyN, {shift}),
        description: "Rename the selected track (Logic: ⇧N)"
    },
    "track-color": {
        shortcut: Shortcut.of(Key.KeyC, {alt}),
        description: "Open the track color palette (Logic: ⌥C)"
    },
    "toggle-step-sequencer": {
        shortcut: Shortcut.of(Key.KeyU, {ctrl}),
        description: "Open or close the Step Sequencer for the selected region (Logic: ⌘U)"
    },
    "fl-arrange": {
        shortcut: Shortcut.of(Key.F5),
        description: "Show the arrange window / playlist (FL Studio: F5)"
    },
    "fl-channel-rack": {
        shortcut: Shortcut.of(Key.F6),
        description: "Open or close the Channel Rack / Step Sequencer (FL Studio: F6)"
    },
    "fl-piano-roll": {
        shortcut: Shortcut.of(Key.F7),
        description: "Open or close the Piano Roll (FL Studio: F7)"
    },
    "toggle-ai-assistant": {
        shortcut: Shortcut.of(Key.KeyA, {alt}),
        description: "Show or hide the AI producer panel"
    },
    "fl-browser": {
        shortcut: Shortcut.of(Key.F8),
        description: "Show or hide the library / browser (FL Studio: F8 plugin picker, Alt+F8 browser)"
    },
    "fl-rename": {
        shortcut: Shortcut.of(Key.F2),
        description: "Rename the selected track (FL Studio: F2)"
    },
    "fl-mixer": {
        shortcut: Shortcut.of(Key.F9),
        description: "Show or hide the mixer pane (FL Studio: F9)"
    },
    "toggle-track-stack": {
        shortcut: Shortcut.of(Key.KeyS, {ctrl, alt}),
        description: "Open or close the selected track stack"
    },
    "ungroup-tracks": {
        shortcut: Shortcut.of(Key.KeyG, {ctrl, shift}),
        description: "Remove the selected group buses (keep tracks)"
    },
    "project-undo": {
        shortcut: Shortcut.of(Key.KeyZ, {ctrl}),
        description: "Undo last action"
    },
    "project-redo": {
        shortcut: Shortcut.of(Key.KeyZ, {ctrl, shift}),
        description: "Redo last action"
    },
    "project-open": {
        shortcut: Shortcut.of(Key.KeyO, {ctrl}),
        description: "Open project from local storage"
    },
    "project-save": {
        shortcut: Shortcut.of(Key.KeyS, {ctrl}),
        description: "Save project to local storage"
    },
    "project-save-as": {
        shortcut: Shortcut.of(Key.KeyS, {ctrl, shift}),
        description: "Save project as new file"
    },
    ...CommonShortcuts.Position,
    "toggle-playback": {
        shortcut: Shortcut.of(Key.Space),
        description: "Start or pause playback"
    },
    "stop-playback": {
        shortcut: Shortcut.of(Key.Period),
        description: "Stop playback"
    },
    "go-to-start": {
        shortcut: Shortcut.of(Key.Enter),
        description: "Go to the beginning of the project (Logic: Return)"
    },
    "start-recording": {
        shortcut: Shortcut.of(Key.KeyR),
        description: "Start recording"
    },
    "restart-recording": {
        shortcut: Shortcut.of(Key.KeyR, {ctrl}),
        description: "Restart recording (deletes recordings and starts over)"
    },
    "start-recording-direct": {
        shortcut: Shortcut.of(Key.KeyR, {shift}),
        description: "Start recording without count-in"
    },
    "toggle-software-keyboard": {
        shortcut: Shortcut.of("CapsLock"),
        description: "Show or hide Musical Typing (Logic: Caps Lock)"
    },
    "toggle-device-panel": {
        shortcut: Shortcut.of(Key.KeyD, {shift}),
        description: "Show or hide device panel"
    },
    "toggle-content-editor-panel": {
        shortcut: Shortcut.of(Key.KeyE),
        description: "Show or hide the editor (Logic: E)"
    },
    "toggle-browser-panel": {
        shortcut: Shortcut.of(Key.KeyY),
        description: "Show or hide the library (Logic: Y)"
    },
    "toggle-inspector-panel": {
        shortcut: Shortcut.of(Key.KeyI),
        description: "Show or hide the inspector (Logic: I)"
    },
    "toggle-piano-roll": {
        shortcut: Shortcut.of(Key.KeyP),
        description: "Show or hide the piano roll (Logic: P)"
    },
    "toggle-mixer": {
        shortcut: Shortcut.of(Key.KeyX),
        description: "Show or hide the mixer pane at the bottom of the arrange window (Logic: X)"
    },
    "toggle-smart-controls": {
        shortcut: Shortcut.of(Key.KeyB),
        description: "Show or hide Smart Controls (Logic: B, placeholder)"
    },
    "new-track": {
        shortcut: Shortcut.of(Key.KeyN, {ctrl, alt}),
        description: "New software instrument track (Logic: ⌥⌘N)"
    },
    "toggle-tempo-track": {
        shortcut: Shortcut.of(Key.KeyT, {shift}),
        description: "Show or hide tempo track"
    },
    "toggle-markers-track": {
        shortcut: Shortcut.of(Key.KeyM, {shift}),
        description: "Show or hide markers track"
    },
    "toggle-signature-track": {
        shortcut: Shortcut.of(Key.KeyS, {shift}),
        description: "Show or hide signature track"
    },
    "toggle-key-track": {
        shortcut: Shortcut.of(Key.KeyK, {shift}),
        description: "Show or hide key track"
    },
    "toggle-chord-track": {
        shortcut: Shortcut.of(Key.KeyC, {shift}),
        description: "Show or hide chord track"
    },
    "toggle-clips": {
        shortcut: Shortcut.of(Key.KeyG, {shift}),
        description: "Show or hide clips"
    },
    "toggle-follow-cursor": {
        shortcut: Shortcut.of(Key.KeyF, {shift}),
        description: "Toggle follow playhead"
    },
    "toggle-metronome": {
        shortcut: Shortcut.of(Key.KeyK),
        description: "Toggle metronome (Logic: K)"
    },
    "toggle-loop": {
        shortcut: Shortcut.of(Key.KeyC),
        description: "Toggle cycle mode (Logic: C)"
    },
    "toggle-mute": {
        shortcut: Shortcut.of(Key.KeyM),
        description: "Toggle mute of the edited audio unit"
    },
    "toggle-solo": {
        shortcut: Shortcut.of(Key.KeyS),
        description: "Toggle solo of the edited audio unit"
    },
    "add-instrument": {
        shortcut: Shortcut.of(Key.KeyI, {shift}),
        description: "Add an instrument track"
    },
    "add-audio-track": {
        shortcut: Shortcut.of(Key.KeyA, {shift}),
        description: "Add an audio track"
    },
    "copy-device": {
        shortcut: Shortcut.of(Key.KeyD, {ctrl}),
        description: "Duplicate the selected tracks (Logic: ⌘D)"
    },
    "workspace-next-screen": {
        shortcut: Shortcut.of(Key.Tab),
        description: "Switch to next screen"
    },
    "workspace-prev-screen": {
        shortcut: Shortcut.of(Key.Tab, {shift}),
        description: "Switch to previous screen"
    },
    "workspace-screen-dashboard": {
        shortcut: Shortcut.of(Key.Digit0, {shift}),
        description: "Go to dashboard"
    },
    "workspace-screen-default": {
        shortcut: Shortcut.of(Key.Digit1, {shift}),
        description: "Go to arrangement view"
    },
    "workspace-screen-mixer": {
        shortcut: Shortcut.of(Key.Digit2, {shift}),
        description: "Go to mixer view"
    },
    "workspace-screen-modulation": {
        shortcut: Shortcut.of(Key.Digit3, {shift}),
        description: "Go to modulation view"
    },
    "workspace-screen-piano": {
        shortcut: Shortcut.of(Key.Digit4, {shift}),
        description: "Go to piano roll"
    },
    "workspace-screen-project": {
        shortcut: Shortcut.of(Key.Digit5, {shift}),
        description: "Go to project settings"
    },
    "workspace-screen-shadertoy": {
        shortcut: Shortcut.of(Key.Digit6, {shift}),
        description: "Go to shader visualizer"
    },
    "workspace-screen-tap": {
        shortcut: Shortcut.of(Key.Digit7, {shift}),
        description: "Go to tap tempo"
    },
    "capture-midi": {
        shortcut: Shortcut.of(Key.KeyM, {ctrl, shift}),
        description: "Commit captured MIDI notes"
    },
    "show-preferences": {
        shortcut: Shortcut.of(Key.Comma, {ctrl}),
        description: "Open preferences"
    },
    "open-spotlight": {
        shortcut: Shortcut.of(Key.Enter, {shift}),
        description: "Open or close the spotlight"
    },
    "open-spotlight-alt": {
        shortcut: Shortcut.of(Key.KeyF, {ctrl}),
        description: "Open or close the spotlight"
    },
    "call-toggle-mic": {
        shortcut: Shortcut.of(Key.KeyM, {shift, alt}),
        description: "Mute or unmute the microphone in a room call"
    },
    "call-toggle-camera": {
        shortcut: Shortcut.of(Key.KeyV, {shift, alt}),
        description: "Turn the camera on or off in a room call"
    },
    "call-toggle-hand": {
        shortcut: Shortcut.of(Key.KeyH, {shift, alt}),
        description: "Raise or lower your hand in a room call"
    }
})

export const GlobalShortcuts = ShortcutDefinitions.copy(GlobalShortcutsFactory)