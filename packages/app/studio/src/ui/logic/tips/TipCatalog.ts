import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"

// What every control is for, in one line, with its Logic and FL Studio keys. Looked up by the control's name.
export type TipEntry = {
    readonly desc: string
    readonly shortcut?: keyof typeof GlobalShortcuts // Logic-style key, formatted from the live shortcut table
    readonly logic?: string                            // fixed Logic-style key when there is no table entry
    readonly fl?: string                               // FL Studio key
}

const e = (desc: string, extra: Omit<TipEntry, "desc"> = {}): TipEntry => ({desc, ...extra})

export const TipCatalog: Record<string, TipEntry> = {
    // transport
    "play": e("Start or stop playback from the playhead.", {shortcut: "toggle-playback", fl: "Space"}),
    "stop": e("Stop playback. Press again to return to the start.", {shortcut: "stop-playback", fl: "Space"}),
    "record": e("Record audio or MIDI into the armed tracks.", {shortcut: "start-recording", fl: "R"}),
    "rewind (one bar)": e("Move the playhead one bar back.", {logic: ",", fl: "←"}),
    "forward (one bar)": e("Move the playhead one bar forward.", {logic: ".", fl: "→"}),
    "go to beginning": e("Jump the playhead to the start of the song.", {shortcut: "go-to-start", fl: "Home"}),
    "loop": e("Cycle the loop range (the yellow bar in the ruler).", {shortcut: "toggle-loop", fl: "–"}),
    "cycle": e("Cycle the loop range (the yellow bar in the ruler).", {shortcut: "toggle-loop"}),
    "metronome": e("Click track while playing and recording.", {shortcut: "toggle-metronome", fl: "Ctrl+M"}),
    "musical typing": e("Play instruments with the computer keyboard.", {shortcut: "toggle-software-keyboard", fl: "Ctrl+T"}),
    "follow": e("Scroll the arrange window with the playhead.", {shortcut: "toggle-follow-cursor"}),
    "count in": e("Count one bar in before recording starts."),
    "bpm": e("Project tempo in beats per minute. Drag or double-click to type."),
    "tempo": e("Project tempo in beats per minute. Drag or double-click to type."),
    "key": e("The song key. Click to listen, a played chord sets the key."),
    // views (control bar)
    "library": e("Instruments, effects, presets, samples and the Drippy pack. Drag onto a track.", {shortcut: "toggle-browser-panel", fl: "Alt+F8"}),
    "inspector": e("Settings of the selected region and track.", {shortcut: "toggle-inspector-panel"}),
    "smart controls": e("Quick controls of the selected instrument (opens the device panel).", {shortcut: "toggle-smart-controls"}),
    "mixer": e("Mixer docked under the arrange window. Full mixer screen: Shift+2.", {shortcut: "toggle-mixer", fl: "F9"}),
    "editor": e("Piano roll / Channel Rack of the selected region.", {shortcut: "toggle-content-editor-panel", fl: "F7"}),
    "editors": e("Piano roll / Channel Rack of the selected region.", {shortcut: "toggle-content-editor-panel", fl: "F7"}),
    "piano roll": e("Edit the notes of the selected MIDI region.", {shortcut: "toggle-piano-roll", fl: "F7"}),
    "step seq": e("Channel Rack step sequencer for the same notes: left-click adds, right-click removes.", {shortcut: "toggle-step-sequencer", fl: "F6"}),
    "channel rack": e("Step sequencer: a row per pad or pitch, 16 steps, pattern selector.", {shortcut: "toggle-step-sequencer", fl: "F6"}),
    "devices": e("Instrument and effect chain of the selected track.", {shortcut: "toggle-device-panel"}),
    "timeline": e("The arrange window (FL: playlist). Drag regions, loop them, cut them.", {fl: "F5"}),
    "tracks": e("The arrange window (FL: playlist).", {fl: "F5"}),
    "help": e("Guided tour and walkthroughs, tooltip settings."),
    "source code": e("Drippy Beats is free software (AGPL-3.0). This opens its complete source on GitHub."),
    "drippy beats": e("Main menu: new beat, open, save, export, help."),
    "manuals": e("Open the device and feature manuals."),
    // channel rack
    "pattern": e("Pick the pattern (MIDI region) to edit, or make a new one."),
    "length": e("Pattern length in steps. Sets the region loop."),
    "resolution": e("Length of one step (1/16 is FL's default)."),
    "note": e("Note mode: left-click adds steps, right-click removes them."),
    "velocity": e("Velocity mode: click or drag in a step to set how hard it hits (Alt+drag, mouse wheel)."),
    "add row": e("Add a pitch row to the rack (pitched instruments)."),
    "mute (fl: channel light)": e("Mute this pad / row (FL: the green channel light)."),
    "mute": e("Mute this track or channel.", {shortcut: "toggle-mute", fl: "–"}),
    "solo": e("Solo: hear only this track or channel.", {shortcut: "toggle-solo"}),
    "s": e("Solo this row."),
    "volume": e("Channel volume. Drag up/down, double-click to type, right-click for automation."),
    "pan": e("Stereo position. Drag up/down, double-click to type."),
    "panning": e("Stereo position. Drag up/down, double-click to type."),
    // panels
    "editor area": e("Piano roll / Channel Rack area."),
    // dashboard
    "new drippy beat": e("The default template: Drippy Trap Kit, Drip 808 with slides, pad and lead, opens in the Channel Rack."),
    "new project": e("Empty project."),
    // generic icons
    "new": e("New project."),
    "folder": e("Open a project or file."),
    "save": e("Save the project.", {shortcut: "project-save", fl: "Ctrl+S"}),
    "undo": e("Undo the last edit.", {shortcut: "project-undo", fl: "Ctrl+Z"}),
    "redo": e("Redo.", {shortcut: "project-redo"}),
    "delete": e("Delete.", {logic: "⌫", fl: "Del"}),
    "add": e("Add a new item."),
    "menu": e("More options."),
    "search": e("Search everything (Spotlight).", {shortcut: "open-spotlight"}),
    "preferences": e("Studio preferences.", {shortcut: "show-preferences"}),
    "settings": e("Studio preferences.", {shortcut: "show-preferences"}),
    // freestyle
    "freestyle": e("Record vocals over the looped beat: takes, comping, vocal chain and bounce.", {fl: "–"}),
    "record take": e("Start recording over the loop (with the count-in). Every loop pass becomes a new take. Press again to stop.", {shortcut: "start-recording", fl: "R"}),
    "play beat": e("Play or stop the looped beat without recording.", {shortcut: "toggle-playback", fl: "Space"}),
    "loop length": e("How many bars the beat loops while you record.", {fl: "–"}),
    "count-in": e("Bars of click before recording starts.", {fl: "–"}),
    "beat": e("Which part of the project to loop: the current loop or a pattern.", {fl: "–"}),
    "microphone": e("Which input to record from.", {fl: "–"}),
    "input level": e("Live mic level. Red means clipping: back off the mic or turn the gain down.", {fl: "–"}),
    "mic gain": e("Input gain before recording, in dB.", {fl: "–"}),
    "monitoring": e("Hear yourself: Off, Dry (straight mic) or With FX (through the vocal chain). Use headphones.", {fl: "–"}),
    "headphone latency": e("Shifts takes earlier to make up for headphone and interface delay.", {fl: "–"}),
    "measure latency": e("Measures the real round trip: hold the headphones to the mic (or use speakers) and stay quiet.", {fl: "–"}),
    "audition take": e("Hear only this take over the beat.", {fl: "–"}),
    "mute take": e("Mute or unmute this take.", {fl: "–"}),
    "delete take": e("Delete this take. Undo (⌘Z / Ctrl+Z) brings it back.", {fl: "–"}),
    "take name": e("Rename the take.", {fl: "–"}),
    "comp": e("Click or swipe across a take's row to use that take for those beats. The comp plays instead of the takes.", {fl: "–"}),
    "listen to comp": e("Mute the takes and play the comp.", {fl: "–"}),
    "auto comp": e("Start the comp from the newest take everywhere, then swipe to fix lines.", {fl: "–"}),
    "clear comp": e("Remove the comp and hear the takes again.", {fl: "–"}),
    "drippy vocal": e("One click: high-pass + EQ, compressor, de-esser, autotune in the project key, reverb and delay sends.", {fl: "–"}),
    "bounce song": e("Export the song as WAV (and MP3), plus Beat and Vocals stems, in one zip.", {fl: "–"}),
    "bounce range": e("Bounce the whole song or only the loop.", {fl: "–"}),
    "invite a friend": e("Open a live room and share its link: a friend joins from their browser and records on their own track.", {fl: "–"})
}
