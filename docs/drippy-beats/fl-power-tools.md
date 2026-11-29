# FL power tools

Things an FL Studio user reaches for without thinking, added in the `drippy-next` round. The piano roll's own tools — scale highlighting, slide notes, strum and chop — live in [piano-roll.md](piano-roll.md). All of them are UI-layer
features: they write ordinary openDAW notes and regions, so the engine, saving, export and collaboration are unchanged.

## Graph editor, polymeter and channel tools (Channel Rack)

See [step-sequencer.md](step-sequencer.md#graph-editor-per-step-values). In short:

- **Graph editor** under the rack for the selected channel: velocity, fine pitch, release (length), chance, ratchet.
- **Polymeter**: a step count per channel; short rows repeat to the end of the pattern. The lengths are saved in the
  project, so they travel with the beat when it is shared.
- **Channel menu** (right-click a name): fill each 2/4/8 steps, rotate, clear. `↑`/`↓` select, `Ctrl+Shift+←/→` rotate.

## Ghost notes (piano roll)

![Ghost notes](../../assets/drippy-beats/ghost-notes.png)

- **👻 Ghosts** in the editor bar (or *View → Ghost Notes (other patterns)*) toggles them; the choice is remembered.
- Every other pattern that plays at the same time as the region you edit, on any track, is drawn faintly behind your
  notes in its own colour. Loops are unrolled, muted regions are skipped. Patterns on the same track are a little
  brighter.
- Ghost notes are only a picture: you can't select or move them. To edit one, open its region.
- FL ghosts the other channels of the same pattern. Drippy's patterns live on a timeline, so "the same pattern" means
  "playing at the same time", which is what you want when you write an 808 against the kick or a melody over chords.
- Not shown in the clip launcher's editor.

Code: `src/ui/logic/ghost/GhostNotes.ts` (collects the notes), `notes/pitch/PitchPainter.ts` (draws them),
`ContentEditor.tsx` (toggle).

## Polish pass: what changed

| Change | Why (FL habit) |
|---|---|
| `Ctrl+B` duplicates selected notes (piano roll) and selected regions (playlist) right after themselves | FL's *Duplicate* key; openDAW only had `Ctrl+D` in the piano roll |
| `Alt+Q` quick quantize of the selected notes, or all notes, to the snap grid | FL's quick quantize (`Ctrl+Q` would quit the browser on macOS, so Alt+Q, FL's quantize-tool key) |
| `F8` shows the library | FL's plugin picker / browser key |
| `F2` renames the selected track | FL's rename key |
| `↑`/`↓` select channels and `Ctrl+Shift+←/→` shift steps in the Channel Rack | FL's channel-rack keys |
| Channel menu with *Fill each 2/4/8 steps*, *Rotate*, *Clear* | FL's channel right-click menu |
| Ratchet lane for rolls | FL users build hi-hat rolls with note slicing or the graph; this is one drag |
| Tooltips for every new control and a new walkthrough (*Help → Graph editor, polymeter & ghost notes*) | discoverability |

Earlier in the same branch the openDAW community index requests are skipped off openDAW's sites, and the
coi-serviceworker fixes (first-visit hang, 204 responses) went live.
