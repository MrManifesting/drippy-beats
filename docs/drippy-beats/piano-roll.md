# Piano roll

The piano roll (`F7`) is where melodies and 808 lines are written. It is built on openDAW's note editor,
with the FL Studio habits layered on top — the same discipline as the [FL power tools](fl-power-tools.md):
everything here writes ordinary openDAW notes, so the engine, saving, export and collaboration are unchanged.

## Scale highlighting

The header above the roll picks the key and scale:

- **Key picker** — the root note (C, C#, D … B).
- **12 toggles** — one per semitone; click to add or remove a note from the scale.
- **Scale menu** — stock scales (major, natural minor, harmonic minor, pentatonic, blues, dorian …),
  **No Scale** (everything counts as in-scale), and **From Selection** (build the scale from the pitches
  of the selected notes).
- **Follow project key** (magnet icon) — the scale follows the project's key track at the playhead.

Rows outside the scale are tinted red on the grid, and the keyboard on the left marks out-of-scale keys
with a red edge — so a wrong note is visible before it is heard. Notes already in the scale are untouched;
nothing is forced or auto-corrected (use **Fit to Key** in the right-click menu to move notes into the key).

## Ghost notes

Notes from every other pattern playing at the same time are drawn faintly behind the notes being edited,
in that pattern's colour (brighter when it is on the same track). They are only a picture — they cannot be
selected or moved. Toggle with **👻 Ghosts** in the editor bar or *View → Ghost Notes (other patterns)*.
See [fl-power-tools.md](fl-power-tools.md#ghost-notes-piano-roll).

## Slide notes (glide)

FL slide notes glide the previous note's pitch into the next one without retriggering. openDAW notes carry
no slide flag — the engine decides glide per instrument — so Drippy does slides the way its glide
instruments already work: **overlap**. A note that starts while another is still held glides into it
(Drip 808: overlapping notes glide, envelope keeps running; letting go glides back).

- **Right-click → Make Slide** — holds the previous note into the selected note, so glide instruments
  slide to it. It is greyed out when there is no earlier note to hold, or the notes already overlap.
- The roll draws the glide: a line with an arrowhead from the held note to the note it slides into, so
  slides are visible, not just audible. Notes that start together (a chord) never draw a connector.
- On instruments without glide the overlap is harmless — the new note simply retriggers.

## Strum

**Right-click → Strum → Light / Medium / Heavy** staggers the notes of a chord so they land one after
another, lowest pitch first, like a strummed guitar or a rolled chord: Light 12 ticks, Medium 24 ticks,
Heavy 48 ticks (960 ticks = one quarter note; 12 ticks is about 6 ms at 120 BPM). Notes that already
start alone are untouched, and each chord in the selection is strummed on its own. With nothing selected
it strums every chord in the region.

## Chop

**Right-click → Chop → ÷2 / ÷3 / ÷4** splits each selected note into equal slices — a long note becomes
a run of short ones, keeping its pitch, velocity, fine pitch and chance. Any remainder from the division
lands on the last slice, and the new slices end up selected. A note too short to split is left alone.
With nothing selected it chops every note in the region. (The step sequencer's ratchet does the same
trick without splitting — see [step-sequencer.md](step-sequencer.md#graph-editor-per-step-values).)

## Velocity

Velocity is edited per note, three ways:

- **Property table** in the header — select notes and type a velocity % (alongside position, duration,
  pitch, fine pitch, chance, ratchet count and curve).
- **Alt-drag** when drawing a note — the vertical drag sets its velocity.
- Notes are drawn fainter at low velocity, so a quiet note is visible at a glance.

## Quantize

**Alt+Q** (FL's Ctrl+Q would quit the browser on macOS) snaps the selected notes — or all notes when
nothing is selected — to the grid. **Right-click → Quantize Notes** does the same thing.

## FL keyboard habits in the roll

| Key | What it does |
|---|---|
| `F7` | Open or close the Piano Roll |
| `F6` | Open the Channel Rack / Step Sequencer instead |
| `Ctrl+B` | Duplicate the selected notes right after themselves |
| `Alt+Q` | Quick quantize the selected notes (or all) |
| `↑` / `↓` | Move the selected notes a semitone (Shift: an octave) |
| `←` / `→` | Move the selected notes a grid step |
| `Alt` + drag on empty space | Draw a note, vertical drag sets velocity |
| Double-click on empty space | Create a note; double-click a note deletes it |

Code: `packages/app/studio/src/ui/timeline/editors/notes/pitch/` (PitchEditor, PitchPainter, PitchMenu,
ScaleConfig, ScaleSelector, ScaleConfigurator), `packages/app/studio/src/ui/logic/piano/NoteTools.ts`
(strum / chop / slide math, with `NoteTools.test.ts`).
