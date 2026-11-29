# Architecture overview

Drippy Beats is based on openDAW by André Michelle. It is openDAW with an extra UI layer. To understand the fork, first understand how openDAW is layered.

```
┌──────────────────────────────────────────────────────────────┐
│ app/studio (UI)  ← Logic skin, Inspector, Library, tracks    │   TypeScript, custom JSX → real DOM
├──────────────────────────────────────────────────────────────┤
│ studio/core      Project, Engine facade, editing/undo, API   │
│ studio/adapters  typed views over boxes (units, tracks, …)   │
│ studio/boxes     generated data model (from forge-boxes)     │
├──────────────────────────────────────────────────────────────┤
│ studio/core-processors / core-workers  AudioWorklet glue     │
│ studio/core-wasm  Rust → WebAssembly DSP engine              │   ← untouched by this fork
└──────────────────────────────────────────────────────────────┘
        lib/*  std, dom, jsx, box (object graph), dsp, midi, runtime
```

## Key concepts

- **Boxes and the box graph.** A project is a graph of typed *boxes* (`AudioUnitBox`, `TrackBox`, `NoteRegionBox`, …)
  that are linked by pointers. The schemas live in `studio/forge-boxes`, and the classes are generated into
  `studio/boxes`. The engine observes this graph, so editing the model is how the UI drives audio.
- **Adapters** (`studio/adapters`) wrap boxes with typed, observable APIs. Examples are `AudioUnitBoxAdapter`,
  `TrackBoxAdapter` and region adapters.
- **Editing.** Every change goes through `project.editing.modify(() => …)`. One `modify` call is one undo step. The
  fork relies on this for its single-step undo of deletes and colour changes.
- **Audio units** are channels: an instrument, an audio track, an aux bus, a group bus or the Output. Each one has
  *tracks* (lanes) holding regions and clips. **Groups** (`project.grouping`) route child units into a group bus. A
  Logic summing stack is the same thing.
- **The workspace** (`app/studio/src/ui/workspace`) arranges panels per screen ("default"/arrange, "mixer", …).
  `PanelType`, `Default.ts` and `PanelFactory.tsx` define which panels exist and where they go.
- **Shortcuts** are `ShortcutValidator` definitions (`ui/shortcuts`). They are registered by context with priority in
  `StudioShortcutManager`.
- **Styles.** Each component imports its `.sass?inline`. `Html.adoptStyleSheet(css, "Name")` scopes the sheet to a
  generated class, and in sass `component` refers to the component's root element. Theme colours are CSS variables
  (`--color-*`) written by `initializeColors` from `studio/enums/src/Colors.ts`.

## What this fork changes

All changes are in the UI layer or in UI-facing enums. There are **no changes** to `core-wasm`, `core-processors`,
`core-workers` or the box schemas.

| Area | Files |
|---|---|
| Theme | `studio/enums/src/Colors.ts` (new `logic` scheme, now the default), `app/studio/src/main.sass` (font), `ui/pages/PreferencesPageLabels.ts`, `studio/adapters/src/factories/ColorCodes.ts` (green MIDI regions) |
| Control bar and LCD | `ui/header/Header.tsx`, `Header.sass`, `UnitDisplay.sass`, `TimeStateDisplay.sass`, `MusicalUnitDisplay.tsx` |
| Panels | `ui/workspace/PanelType.ts`, `Default.ts`, `PanelFactory.tsx` (Inspector panel; Browser renamed to Library) |
| Inspector | `ui/logic/LogicInspector.tsx/.sass` |
| Library | `ui/logic/LogicLibrary.tsx/.sass`, `ui/browse/BrowserPanel.tsx`, `BrowseScope.tsx`, `service/StudioService.ts` (default tab) |
| View toggles | `ui/logic/LogicViews.ts`, `ui/logic/LogicControls.tsx` |
| Shortcuts | `ui/shortcuts/GlobalShortcuts.ts`, `service/StudioShortcutManager.ts`, `lib/dom/src/shortcut-manager.ts` (falls back to the physical key code so ⌥ combinations work on macOS) |
| Track management | `ui/logic/LogicTracks.ts`, `ui/timeline/tracks/audio-unit/headers/AudioUnitTrackHeader.tsx`, `headers/TrackHeader.sass`, `headers/TrackHeaderMenu.ts`, `UnitLane.tsx`, `TrackGrouping.ts` (menu label) |
| Step Sequencer / Channel Rack | `ui/logic/step-sequencer/StepSequencer.tsx/.sass`, `StepSequencerModel.ts`, `ui/timeline/editors/ContentEditor.tsx/.sass` (Piano Roll / Step Seq tabs) |
| Mixer pane | `ui/workspace/Default.ts` (Mixer docked at the bottom of the arrange screen), `ui/logic/LogicViews.ts` (X/F9, one bottom pane at a time) |
| Drippy instruments and template | `ui/logic/drippy/` (`kit-dsp.js`, `drip-808.js`, `tri-osc.js`, `drip-supersaw.js`, `trap-template.js`, `DrippyContent.ts`, `DrippyPresets.ts`, `DrippyTemplate.ts`), `opendaw-api/CommunityAPI.ts` + `OpenPresetAPI.ts` (bundled entries listed first), `service/StudioScriptHost.ts` (script host shared with the code editor), `scripts/render-drippy-kit.mjs`, `public/drippy/kit/` |
| Tooltips | `ui/logic/tips/`, `ui/surface/TextTooltip.*`, `ui/surface/ValueTooltip.*`, `boot.ts` (install) |
| Guided help | `ui/logic/guide/` (coach marks, welcome, tour, walkthroughs, Help menu), `ui/header/Header.tsx` (Help button), `service/StudioMenu.ts` |
| Freestyle mode | `ui/logic/freestyle/` (`FreestyleSession.ts`: vocal track, takes, comp cells; `FreestylePanel.ts/.sass`: the drawer UI; `FreestyleTools.ts`: Drippy Vocal chain and bounce/stems/MP3), `ui/logic/drippy/vocal-chain.js` + `drip-deesser.js`, `ui/header/Header.tsx` (🎤 button), `service/StudioMenu.ts`. It uses openDAW's `RecordingSession`/`CaptureAudio` takes, `Mixdowns.render` and the FFmpeg MP3 encoder, with no engine changes. See [freestyle.md](freestyle.md) |
| Static hosting (GitHub Pages) | `packages/app/studio/vite.config.ts` (`DRIPPY_BASE`), `lib/jsx/src/routes.ts` + `std/LocalLink.tsx` (route base), `src/hosting.ts` (base, docs links, source URL), `public/coi-serviceworker.js` (COOP/COEP + root-path mapping), `opendaw-api/CloudAccess.ts` (skip openDAW cloud catalogues and rooms on other origins, self-hosted FFmpeg), `boot.ts` (extension check ignores the service worker loader), `scripts/build-pages.sh`, `scripts/deploy-pages.sh` |
| Drippy Cloud (Supabase) | `src/cloud/CloudConfig.ts` (URL/key/ICE servers from `drippy-config.json` or `VITE_*`, guest mode otherwise), `DrippyCloud.ts` (auth, profiles, cloud projects), `DrippyRoom.ts` (private Realtime channel: presence, Y.Doc chat, awareness and WebRTC signaling feeding openDAW's `CallService`/`ChatService`), `AccountPanel.ts` (account drawer), `call/CallService.ts` (pluggable signaling + ICE config), `ui/call/CallTile.tsx` (mute/hide/pop-out), `supabase/migrations/*.sql` (tables, bucket, RLS, Realtime policies), `supabase/tests/cloud.test.mjs` |
| Graph editor, polymeter, channel tools | `src/ui/logic/step-sequencer/StepSequencerModel.ts` (lanes, `repeatsOf`, `sourceStepOf`, tested in `StepSequencerModel.test.ts`), `StepSequencer.tsx` (graph pane, row length select, channel menu and keys) |
| Polymeter in the project | `StepSequencer.tsx`: row lengths as a `MetaDataBox` (origin `drippy-beats.step-sequencer.row-steps.v1`) on every region/clip owning the note collection; one-time move of old localStorage values |
| MIDI pads | `src/ui/logic/midi/DrippyPadsModel.ts` (+ test), `DrippyMidi.tsx` (MIDI check), `StepSequencer.tsx` (pads, Learn pad, recording); pad map as a `MetaDataBox` (origin `drippy-beats.midi-pads.v1`) on the drum `AudioUnitBox` |
| AI producer | `src/ui/logic/ai/` (`AiModel.ts` + test, `AiClient.ts`, `AiProject.ts`, `AiPanel.tsx`), header button, `toggle-ai-assistant` shortcut, menu item |
| Ghost notes | `src/ui/logic/ghost/GhostNotes.ts`, `ui/timeline/editors/notes/pitch/PitchPainter.ts` + `PitchEditor.tsx` (painting), `ContentEditor.tsx` (👻 toggle), `NoteViewMenu.ts` |
| FL polish keys | `ui/shortcuts/NoteEditorShortcuts.ts` + `NoteEditor.tsx` (Ctrl+B, Alt+Q), `RegionsShortcuts.ts` + `RegionsArea.tsx` (Ctrl+B), `GlobalShortcuts.ts` + `service/StudioShortcutManager.ts` (F8, F2) |
| Branding | `app/studio/index.html`, `ui/header/Header.tsx`, `service/StudioMenu.ts`, `ui/dashboard/Dashboard.tsx`, `main.ts`, root `package.json` |
| Docs | `README.md`, `README.openDAW.md` (the original), `docs/drippy-beats/*` |

### How the Logic features map onto openDAW

| Logic | openDAW mechanism used |
|---|---|
| Inspector channel strip | the existing `ChannelStrip` component, hosted in a subgrid |
| Region inspector | `project.regionSelection`, region boxes, `signatureTrack.toParts` for bar/beat positions |
| Library patches | `DeviceCatalog.entriesFor(slot, sources)` plus `DeviceAudition.pick/approve` (the same pipeline as the Add/Replace Instrument dialog) |
| Track Stack (summing) | `project.grouping.create/move/ungroup`, with collapse state in `userEditingManager.viewStates.groupCollapsed` |
| Rename track | `AudioUnitBoxAdapter.input.label` |
| Track colour | the `hue` field of every region and clip on the unit |
| Duplicate track | `project.grouping.duplicate` |
| Delete track | `project.api.deleteAudioUnit` for each selected root, inside one `modify` |
| Step Sequencer steps | `NoteEventCollectionBoxAdapter.createEvent` / `NoteEventBox.delete`, the same collection the piano roll edits |
| Channel Rack pad knobs and mute light | `PlayfieldSampleBox` `volume`, `panning`, `mute`, `solo` parameters |
| Patterns | the track's `NoteRegionBox`es, created with `project.api.createNoteRegion` |
| Wallpaper | `ui/DrippyWallpaper.ts`: a fixed, click-through layer (looping muted video over the still image; still image only with reduced motion) behind the app; the start screen shows it under a dark veil, the studio panels stay opaque; paused while stems split |
| Split stems | `@opendaw/lib-inference` (htdemucs v4 ONNX, WebGPU/WASM) via `ui/logic/sampling/StemSplitter`; stems imported with `SampleService.importFile`, placed with `AudioContentFactory`, one undo step with `BoxEditing.checkpoint` |
| Chop & stretch | `AudioContentModifier.toTimeStretch` / `toSignalsmith` + rescaled `WarpMarkerBox`es; chops are `PlayfieldSampleBox`es sharing one `AudioFileBox` with `sample-start`/`sample-end` |
| Live co-producing | openDAW `YSync.populateRoom` / `joinRoom` on a Y.Doc carried by `cloud/collab/CollabTransport` over a private Supabase Realtime channel; samples via `ChainedSampleProvider.attachPeer` + `AssetZip` in Storage |
| Share links & versions | `cloud/share` bounces with `Mixdowns.render` on a project copy (song section) → FFmpeg MP3; Supabase `shares` / `share_comments` + `get_share` / `add_share_comment`; `project_versions` with compare-and-set `commit_project_save` ([sharing.md](sharing.md)) |
| Cloud sync | `cloud/sync/CloudSync` listens to `project.editing`, autosaves with `ProjectBundle.encode`, queues offline saves in IndexedDB and checks `projects.revision` for conflicts; responsive layout and timeline pins are UI only |
| Auto comp | `FreestyleSession.barStats` (sample data) → `AutoComp.autoComp` → `FreestyleSession.writeCells` (comp `AudioRegionBox` slices) |
| Vocal chain presets | the scripting API (`vocal-chain.js` with a `PRESET` object), Werkstatt devices for Drip De-Esser and Drip Tune, preset id in `MetaData` on the vocal unit |
| Make it a song | `MarkerBox`es on the marker track, `NoteRegionBoxAdapter.copyTo` (linked events) + `overlapResolver`, `project.api.duplicateRegion` for audio, all in one `modify` |
