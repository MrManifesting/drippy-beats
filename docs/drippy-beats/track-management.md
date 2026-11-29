# Track management

The track management in Drippy Beats follows Logic Pro's track model and is built on openDAW's audio units and groups.
Every action below is **undoable** (`⌘Z`). An action that touches several tracks is a single undo step.

![A summing Track Stack](../../assets/drippy-beats/track-stack.png)

## Selecting tracks

| Action | How |
|---|---|
| Select a track | click its header |
| Select a range | `Shift`-click another header |
| Add or remove one track | `⌘`/`Ctrl`-click |
| Context menu | right-click a header, or click the ⋯ button |

Track actions apply to the selected tracks. If no track is selected, they apply to the track shown in the Inspector.

## Track Stacks

openDAW's **group bus** is a Logic **summing stack**: the child tracks are routed into the stack's bus, and the stack
has its own channel strip, inserts and fader.

- **Create.** Select tracks, then press `⇧⌘D` (or `Ctrl+G`), or choose **Create Track Stack** in the context menu. A
  name field opens straight away.
- **Collapse or expand.** Click the ▾/▸ triangle on the stack header, or press `⌥⌘S` on a stack or one of its tracks.
  A collapsed stack shows a summary of its children's regions.
- **Add or remove tracks.** Drag a track onto the stack header to add it. Drag it out to the left, or use **Move Out of
  Group Bus**, to remove it.
- **Dissolve.** **Remove Group Bus (Keep Tracks)** (`⇧⌘G`) dissolves the stack and keeps its tracks.
- **Delete.** Deleting a stack deletes its tracks too, in one undo step.

> **Folder stacks are not supported yet.** openDAW groups are routing-based, so a folder that doesn't sum would need a
> new field in the data model. This is on the roadmap.

## Reordering

Drag a track by its **icon**, or by the header's empty area. While you drag, a drop line shows where the track will
land: between tracks, inside a stack, or out of a stack. If several tracks are selected, they all move together.

A track with several lanes (for example a drum machine with several note lanes) moves *lanes* when you drag its name
label. Use the icon to move the whole track.

## Rename

Double-click the track name, or select the track and press `⇧N`. Then type the new name and press Return to confirm,
or Escape to cancel. For instrument tracks, the name is the instrument's label.

## Duplicate

Press `⌘D`, or choose **Duplicate Track** in the context menu. This copies the instrument, effects, regions and
routing. Duplicating a stack copies its children as well. The copies are selected afterwards.

## Delete

Press `⌘⌫` (Ctrl+Backspace), or choose **Delete Track** in the context menu. All selected tracks are deleted in one
undo step, and the next track is selected so you can keep deleting. A notification reminds you that `⌘Z` restores
them. Plain `Delete` on a focused header keeps openDAW's behaviour: it deletes the focused lane, or the unit if that
is the last lane.

## Track colour

Press `⌥C`, or choose **Track Color…** in the context menu, to open the 12-colour palette:

- Red, Orange, Amber, Yellow
- Lime, Green, Teal, Cyan
- Blue, Indigo, Purple, Pink

Picking a colour:

- recolours **all regions and clips** of the selected tracks (one undo step), as Logic does
- updates the track header's colour bar

Because openDAW's data model has no track colour field, the header colour comes from the track's first region or
clip. An empty track keeps a picked colour until the page is reloaded. New regions use the default colour for their
track type.

## Header layout

| Element | Meaning |
|---|---|
| colour bar on the left edge | track colour |
| number | the track's position in the arrange window (stacks count as tracks) |
| icon | instrument or bus type; drag it to reorder |
| name | the track name; double-click to rename |
| M / S / R buttons | mute, solo, record arm |
| ⋯ | the track menu |

## Implementation

The code is in `packages/app/studio/src/ui/logic/LogicTracks.ts` and uses these hooks:

- `decorateHeader(...)` is called from `AudioUnitTrackHeader.tsx` and `UnitLane.tsx`. It sets
  `--logic-track-color` and the track number, and marks the rename anchor.
- `menuItems(...)` is added to the header menu in `TrackHeaderMenu.ts`.
- The shortcut handlers are in `StudioShortcutManager.ts`.

All actions use the existing project APIs (`grouping`, `api.deleteAudioUnit`, `input.label`, region/clip `hue`), so
the engine is not modified.
