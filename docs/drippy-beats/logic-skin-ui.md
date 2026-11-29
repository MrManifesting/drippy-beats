# Logic skin UI guide

![Arrange window](../../assets/drippy-beats/arrange.png)

## Control bar

From left to right:

1. **Drippy Beats menu.** File, Edit, Export (Mixdown/Stems) and so on.
2. **View buttons.** Library (`Y`), Inspector (`I`), Smart Controls (`B`), Mixer (`X`), Editors (`E`). The active
   views are highlighted.
3. **Undo / Redo.**
4. **Transport.** Rewind one bar, forward one bar, go to start, stop, play, record, and **Cycle**. Cycle turns yellow
   when it is on, as in Logic.
5. **LCD.** Bar · beat · div · tick, then hr:min:sec:frame.sub, tempo (BPM), time signature, shuffle and key. You can
   drag or double-click the values to edit them.
6. **Modes.** Metronome (`K`), Musical Typing (`Caps Lock`), MIDI input and capture, and the tuning reference.
7. On the right: help and spotlight, the CPU and peak meters, and the screen selector.

## Inspector (`I`)

The Inspector is the left column of the arrange window.

- **Region.** Shows the selected region's type (MIDI, Audio or Automation), its position and length in bar.beat.div.tick,
  and its loop. It also has a **Mute** toggle and the region colour.
- **Track.** Two channel strips side by side, like Logic: the selected track and the Output it feeds. Each strip has:
  - Setting: the channel name.
  - Instrument: the input device.
  - Audio FX inserts. Click the dot to bypass an insert, or double-click the device in the Devices panel to edit it.
  - Fader, pan, sends, mute, solo and the meter.

## Library (`Y`)

The Library opens on the **Instruments** tab.

- **Patches for: _track name_.** The list applies to the selected instrument track. With no instrument track
  selected, clicking an entry creates a new instrument track.
- **Instruments.** openDAW's stock instruments (Vaporisateur, Playfield, Nano, …).
- **Patches.** Stock presets from the openDAW cloud and your own presets.
- **Soundfonts.** Stock and imported soundfonts.
- A **search** field filters by name and tag.
- Clicking an entry loads it onto the track at once. Undo with `⌘Z`. The current instrument is highlighted in blue.

The **Samples** and **Soundfonts** tabs are openDAW's original browsers. You can drag samples onto the timeline.

## Track headers

Each header shows:

- A colour bar on the left edge.
- The track number.
- The instrument icon and the track name (double-click to rename).
- Mute, solo and record-arm buttons.
- The menu (⋯).

Lanes that belong to the same track (extra note lanes, automation) are indented under the track and use a muted label.
For stacks, colours and the context menu, see [track-management.md](track-management.md).

## Mixer pane (`X` / `F9`)

![Mixer pane](../../assets/drippy-beats/mixer-pane.png)

`X` (or FL's `F9`) toggles a mixer docked at the bottom of the arrange window. Drag the divider above it to resize it.
As in Logic, the bottom area shows one pane at a time, so opening the mixer closes the editor and the other way
round. The full mixer screen is still available with `Shift+2` or the screen selector on the right of the control
bar. Pressing `X` there returns to the arrange window with the pane open. Stacks fold in the mixer as well, using the
arrow on their channel strip.

## Editor tabs

For MIDI regions, the editor's tab bar switches between **Piano Roll** and **Step Seq**. Step Seq is the
Channel Rack-style step sequencer; see [step-sequencer.md](step-sequencer.md). Its keys are `⌘U` (Logic) and `F6`
(FL). `F7` opens the piano roll.

## Theme

The **Logic Pro** colour scheme is the default. You can switch to openDAW's original schemes in
**Preferences** (colour scheme). The font stack is `-apple-system, "SF Pro Text", "Helvetica Neue", Rubik, sans-serif`.
