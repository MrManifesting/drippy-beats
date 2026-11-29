# Keyboard shortcuts

Drippy Beats maps Logic Pro's default key commands onto openDAW wherever the feature exists. On macOS, `Ctrl` means `⌘`
and `Alt` means `⌥`.

Shortcuts are defined in `packages/app/studio/src/ui/shortcuts/GlobalShortcuts.ts` and their handlers are registered in
`packages/app/studio/src/service/StudioShortcutManager.ts`. You can remap any of them in **Preferences → Shortcuts**.
Remaps are stored in `localStorage` and take precedence over the defaults.

## Logic key commands

| Logic command | Key | Notes |
|---|---|---|
| Play / Stop | `Space` | |
| Go to Beginning | `Return` | |
| Cycle Mode | `C` | toggles the loop area |
| Metronome | `K` | |
| Record | `R` | openDAW's record (count-in follows preferences) |
| Mixer | `X` | mixer pane docked at the bottom of the arrange window (full mixer screen: `Shift+2`) |
| Piano Roll | `P` | opens the editor area |
| Editors | `E` | opens the editor area |
| Inspector | `I` | |
| Library | `Y` | |
| Smart Controls | `B` | placeholder message |
| Musical Typing | `Caps Lock` | the software MIDI keyboard |
| New Software Instrument Track | `⌥⌘N` | opens the "Add Instrument" dialog |
| New Track With Duplicate Settings | `⌘D` | duplicates the selected tracks, including stacks |
| Create Track Stack | `⇧⌘D` | creates a summing stack from the selection |
| Open/Close Track Stack | `⌥⌘S` | not a Logic default; Logic has no default key for this |
| Delete Track | `⌘⌫` | one undo step |
| Name Track | `⇧N` | |
| Track Color | `⌥C` | 12-colour palette |
| Step Sequencer | `⌘U` | Channel Rack-style grid in the editor area; press again for the piano roll |
| Undo / Redo | `⌘Z` / `⇧⌘Z` | |
| Mute / Solo track | `M` / `S` | |

Musical Typing takes over plain letter keys while its keyboard is open. This happens through openDAW's shortcut
context priority, as in Logic.

## FL Studio keys

FL Studio's window keys work alongside the Logic ones wherever they don't clash.

| FL Studio | Key | What it does in Drippy Beats |
|---|---|---|
| Playlist | `F5` | back to the arrange window |
| Channel Rack | `F6` | opens or closes the step sequencer (Channel Rack) for the selected pattern/region |
| Piano Roll | `F7` | opens or closes the piano roll |
| Plugin picker / Browser | `F8` | shows or hides the library |
| Mixer | `F9` | shows or hides the mixer pane |
| Rename | `F2` | renames the selected track |
| — | `Alt+A` | AI producer panel (Drippy) |
| Duplicate selection | `Ctrl+B` | piano roll: duplicates the selected notes after themselves; playlist: the selected regions |
| Quick quantize | `Alt+Q` | piano roll: snaps the selected notes (or all) to the grid. FL uses `Ctrl+Q`, which quits the browser on macOS |
| Channel Rack: select channel | `↑` / `↓` | moves the graph editor's channel |
| Channel Rack: shift steps | `Ctrl+Shift+←` / `→` | rotates the selected channel's steps |
| Play / Stop | `Space` | same as Logic |
| Save | `Ctrl+S` | saves the project (⌘S on macOS) |

Where an FL key clashes with a Logic key, the Logic meaning wins. For example, `R` is record, as in Logic.

## All global shortcuts

This table is generated from `GlobalShortcuts.ts`.

| Shortcut | Description | Id |
|---|---|---|
| `Ctrl/⌘+G` | Create a group bus from the selected tracks | `group-tracks` |
| `Ctrl/⌘+Shift+D` | Create a track stack (summing stack / group bus) from the selected tracks (Logic: ⌘⇧D) | `create-track-stack` |
| `Ctrl/⌘+Backspace/Delete` | Delete the selected tracks (Logic: ⌘⌫) | `delete-track` |
| `Shift+N` | Rename the selected track (Logic: ⇧N) | `rename-track` |
| `Alt/⌥+C` | Open the track color palette (Logic: ⌥C) | `track-color` |
| `Ctrl/⌘+U` | Open or close the Step Sequencer for the selected region (Logic: ⌘U) | `toggle-step-sequencer` |
| `F5` | Show the arrange window / playlist (FL Studio: F5) | `fl-arrange` |
| `F6` | Open or close the Channel Rack / Step Sequencer (FL Studio: F6) | `fl-channel-rack` |
| `F7` | Open or close the Piano Roll (FL Studio: F7) | `fl-piano-roll` |
| `F8` | Show or hide the library / browser (FL Studio: F8 plugin picker, Alt+F8 browser) | `fl-browser` |
| `F2` | Rename the selected track (FL Studio: F2) | `fl-rename` |
| `Alt+A` | Show or hide the AI producer panel | `toggle-ai-assistant` |
| `F9` | Show or hide the mixer pane (FL Studio: F9) | `fl-mixer` |
| `Ctrl/⌘+Alt/⌥+S` | Open or close the selected track stack | `toggle-track-stack` |
| `Ctrl/⌘+Shift+G` | Remove the selected group buses (keep tracks) | `ungroup-tracks` |
| `Ctrl/⌘+Z` | Undo last action | `project-undo` |
| `Ctrl/⌘+Shift+Z` | Redo last action | `project-redo` |
| `Ctrl/⌘+O` | Open project from local storage | `project-open` |
| `Ctrl/⌘+S` | Save project to local storage | `project-save` |
| `Ctrl/⌘+Shift+S` | Save project as new file | `project-save-as` |
| `Space` | Start or pause playback | `toggle-playback` |
| `.` | Stop playback | `stop-playback` |
| `Return` | Go to the beginning of the project (Logic: Return) | `go-to-start` |
| `R` | Start recording | `start-recording` |
| `Ctrl/⌘+R` | Restart recording (deletes recordings and starts over) | `restart-recording` |
| `Shift+R` | Start recording without count-in | `start-recording-direct` |
| `CapsLock` | Show or hide Musical Typing (Logic: Caps Lock) | `toggle-software-keyboard` |
| `Shift+D` | Show or hide device panel | `toggle-device-panel` |
| `E` | Show or hide the editor (Logic: E) | `toggle-content-editor-panel` |
| `Y` | Show or hide the library (Logic: Y) | `toggle-browser-panel` |
| `I` | Show or hide the inspector (Logic: I) | `toggle-inspector-panel` |
| `P` | Show or hide the piano roll (Logic: P) | `toggle-piano-roll` |
| `X` | Show or hide the mixer pane at the bottom of the arrange window (Logic: X) | `toggle-mixer` |
| `B` | Show or hide Smart Controls (Logic: B, placeholder) | `toggle-smart-controls` |
| `Ctrl/⌘+Alt/⌥+N` | New software instrument track (Logic: ⌥⌘N) | `new-track` |
| `Shift+T` | Show or hide tempo track | `toggle-tempo-track` |
| `Shift+M` | Show or hide markers track | `toggle-markers-track` |
| `Shift+S` | Show or hide signature track | `toggle-signature-track` |
| `Shift+K` | Show or hide key track | `toggle-key-track` |
| `Shift+C` | Show or hide chord track | `toggle-chord-track` |
| `Shift+G` | Show or hide clips | `toggle-clips` |
| `Shift+F` | Toggle follow playhead | `toggle-follow-cursor` |
| `K` | Toggle metronome (Logic: K) | `toggle-metronome` |
| `C` | Toggle cycle mode (Logic: C) | `toggle-loop` |
| `M` | Toggle mute of the edited audio unit | `toggle-mute` |
| `S` | Toggle solo of the edited audio unit | `toggle-solo` |
| `Shift+I` | Add an instrument track | `add-instrument` |
| `Shift+A` | Add an audio track | `add-audio-track` |
| `Ctrl/⌘+D` | Duplicate the selected tracks (Logic: ⌘D) | `copy-device` |
| `Tab` | Switch to next screen | `workspace-next-screen` |
| `Shift+Tab` | Switch to previous screen | `workspace-prev-screen` |
| `Shift+0` | Go to dashboard | `workspace-screen-dashboard` |
| `Shift+1` | Go to arrangement view | `workspace-screen-default` |
| `Shift+2` | Go to mixer view | `workspace-screen-mixer` |
| `Shift+3` | Go to modulation view | `workspace-screen-modulation` |
| `Shift+4` | Go to piano roll | `workspace-screen-piano` |
| `Shift+5` | Go to project settings | `workspace-screen-project` |
| `Shift+6` | Go to shader visualizer | `workspace-screen-shadertoy` |
| `Shift+7` | Go to tap tempo | `workspace-screen-tap` |
| `Ctrl/⌘+Shift+M` | Commit captured MIDI notes | `capture-midi` |
| `Ctrl/⌘+,` | Open preferences | `show-preferences` |
| `Shift+Return` | Open or close the spotlight | `open-spotlight` |
| `Ctrl/⌘+F` | Open or close the spotlight | `open-spotlight-alt` |
| `Alt/⌥+Shift+M` | Mute or unmute the microphone in a room call | `call-toggle-mic` |
| `Alt/⌥+Shift+V` | Turn the camera on or off in a room call | `call-toggle-camera` |
| `Alt/⌥+Shift+H` | Raise or lower your hand in a room call | `call-toggle-hand` |

Panels have their own contexts as well (note editor, regions, device panel, software MIDI keyboard). See
`packages/app/studio/src/ui/shortcuts/*.ts`.

## Help and tooltips

- **Keys on hover.** Hover any control to see its keys as **Logic** and **FL** chips.
- **Tour keys.** In the tour and the walkthroughs, `→` / `Enter` goes to the next step, `←` goes back and `Esc` skips.
- **Help menu.** The header's **Help** button has the tour, the walkthroughs and the tooltip switch. See
  [help-and-tooltips.md](help-and-tooltips.md).

## Channel Rack: MIDI pads and recording

| Key | Action |
|---|---|
| `R` / `Shift+R` | Record (with / without count-in); pad hits are written into the pattern, snapped to steps |
| Right-click a channel → *Learn pad* | The next pad you hit plays that channel (saved in the project) |
