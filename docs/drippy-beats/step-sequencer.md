# Step Sequencer (Channel Rack)

![Channel Rack](../../assets/drippy-beats/channel-rack.png)

The Step Sequencer combines Logic's Step Sequencer with FL Studio's Channel Rack. It is another view of the same
notes the piano roll shows: every lit step is a note in the region. **The two views always stay in sync.** Edit in one
and switch to the other.

## Opening it

| How | |
|---|---|
| `F6` | FL Studio's Channel Rack key |
| `⌘U` / `Ctrl+U` | Logic's Step Sequencer key |
| **Step Seq** tab | in the editor's tab bar (next to **Piano Roll**) |

If no MIDI region is open in the editor, the selected region opens. Press the key again, or click **Piano Roll**, to
go back to the piano roll. `F7` opens the piano roll directly.

## Rows (channels)

- **Drum machines (Playfield):** one row per pad, named after its sample. Each row has:
  - **Mute light.** Green means the pad plays. Click it to mute the pad, as in FL. This mutes the pad itself, so the
    pad is silent in every pattern and also in the Playfield device.
  - **Pan and volume knobs.** These are the pad's own parameters. Drag to change them. They can be automated.
  - **Name**, and **S** to solo the pad.
- **Pitched instruments:** one row per pitch that has notes. An empty region shows C3–C4. Use **Add row** to add
  any pitch. Mute and solo on these rows set the notes' *chance* to 0, so muted notes stay in the region but never
  play. Pitched rows have no volume or pan knobs, because they share one instrument channel.

## Steps

| Action | Mouse |
|---|---|
| Add a step | **left-click** |
| Add several | left-click and **drag** across the row |
| Remove a step | **right-click** |
| Remove several | right-click and drag |
| Set velocity | **Velocity** mode (or hold `Alt`), then click or drag; the height of the click sets the velocity |
| Nudge velocity | mouse **wheel** over a step |

Each drag is one undo step (`⌘Z`). A step's velocity is shown as the height of its lit bar. Steps of a muted row
show grey. While the song plays, a white outline follows the current step.

## Pattern length, resolution and loop

- **Length:** 4–64 steps. The default is 16, or whatever fits the region's existing loop.
- **Resolution:** 1/4, 1/8, 1/8T, 1/16 (the default), 1/16T or 1/32.
- **Pattern length = steps × resolution.** Changing either one sets the region's **loop length**, so the region
  repeats the pattern for its whole length in the arrange window. For example, 16 steps at 1/16 is a one-bar loop.
- The **Loop** readout shows the pattern length in bars.

## Graph editor (per-step values)

![Graph editor and a 3-step hi-hat](../../assets/drippy-beats/graph-polymeter.png)

Under the rack sits FL's graph editor. It shows the **selected channel** (click a channel name, or `↑`/`↓`); its name
is highlighted. Pick the lane with **Graph**:

| Lane | Writes the note's | Range | Right-click resets to |
|---|---|---|---|
| Velocity | velocity | 1–100 % | 80 % |
| Fine pitch | cent | −50 … +50 ct | 0 |
| Release (length) | duration | 0.1 – 4 steps | 1 step |
| Chance | chance | 0 – 100 % | 100 % |
| Ratchet (rolls) | play count | ×1 – ×8 | ×1 |

Drag up and down across the bars to draw; each drag is one undo step. Steps without a note have no bar. **Off**
hides the graph. FL's graph also has *Pan*; openDAW notes have no pan, so use the pad's pan knob or automation.
Ratchet is the quickest way to hi-hat rolls: draw ×2, ×3 or ×4 on the last steps of a bar.

## Polymeter (per-channel length)

The small number next to each channel name is that channel's **step count**. Set it lower than the pattern length and
the first *N* steps repeat until the pattern ends: a 3-step hat against a 16-step kick shifts every bar, like FL's
per-channel pattern length or an Elektron polymeter. The number turns orange, and the repeated steps are striped.

- Edit the first *N* steps; clicks on a striped step edit the step it repeats, and the repeats follow.
- The repeats are real notes, so playback, export, the piano roll and collaborators all hear them.
- **Row lengths are saved in the project**, as metadata on the pattern (region or clip), so they travel with exports,
  bundles, cloud saves and shared beats. Changing a length is one undo step. Older builds kept lengths in this
  browser's localStorage; opening such a pattern moves them into the project once, and the project wins if both exist.
  Older projects without lengths simply open at full length.
- Patterns are polymetric too: each pattern (region) keeps its own **Length**, and loops on its own.

## MIDI pads

A pad controller plays the channels (note 36 = first channel, GM drum notes, or *Learn pad*), and hits are
recorded into the pattern while recording. See [MIDI pads and the MIDI check](midi-and-pads.md).

## Channel tools

Right-click a channel name:

- **Fill each 2 / 4 / 8 steps** replaces the row with a step every 2, 4 or 8 steps (FL's channel menu).
- **Rotate left / right** shifts the row by a step, wrapping around (also `Ctrl+Shift+←` / `→`).
- **Clear steps** empties the row.

## Patterns

The **Pattern** menu lists the MIDI regions on this track as *Pattern 1, 2, 3 …* with their bar positions. Pick one
to edit it. **+ New pattern** creates an empty region (named *Pattern N*) after the last one on the track and opens it.

## How it works

The code is in `packages/app/studio/src/ui/logic/step-sequencer/`:

- `StepSequencerModel.ts` holds the pure helpers: step mapping, resolutions, and how the resolution is guessed.
- `StepSequencer.tsx` is the view.

The view reads `reader.content`, the region's `NoteEventCollectionBoxAdapter`, which the piano roll also uses:

- A step is added with `collection.createEvent({position: step × resolution, duration: resolution, …})`.
- A step is removed with `note.box.delete()`.
- All changes go through `project.editing`.

There is no separate pattern data, so the engine, saving, export and collaboration all handle step-sequenced notes
like any other notes.

## Limitations

- Notes that are off the grid show on the step they start in. Removing that step deletes them.
- Volume and pan knobs exist only for Playfield pads. For a pitched instrument, use the track's mixer strip.
- There is no swing per row yet. Use the project shuffle in the LCD.
- There is no per-step pan (see above).
