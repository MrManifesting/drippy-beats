# 💧 Drippy Beats

**A Logic Pro-style DAW with an FL Studio Channel Rack, running in your browser.**

### ▶ Try it: **[mrmanifesting.github.io/drippy-beats](https://mrmanifesting.github.io/drippy-beats/)**

**Drippy Beats is based on openDAW by André Michelle.** It is a browser-based digital audio workstation that looks and
works like Apple Logic Pro 11, and it borrows FL Studio's fastest habits: the Channel Rack step sequencer and the F5–F9
window keys. All of the audio engine, devices, file formats and most of the studio UI come from
[openDAW](https://github.com/andremichelle/openDAW) by André Michelle and the openDAW contributors. Drippy Beats adds a
**Logic and FL workflow layer** on top:

- the colour scheme, the control bar and LCD
- the Inspector and the Library
- the Channel Rack / Step Sequencer and a docked mixer
- Logic-style track management
- Logic and FL key commands

> **Attribution.** Drippy Beats is based on openDAW by André Michelle. It is a modified version of openDAW (upstream commit `9be7212`, 25 Nov 2026).
> openDAW is © André Michelle and contributors and is licensed under the GNU AGPL v3 or later.
> The original openDAW README is kept unchanged in [`README.openDAW.md`](README.openDAW.md), and the original
> [`LICENSE`](LICENSE) and the third-party notices in [`licenses/`](licenses) are unchanged.
> "Logic Pro" is a trademark of Apple Inc. "FL Studio" is a trademark of Image-Line. This project is not affiliated with or endorsed by Apple, Image-Line or openDAW.

<p align="center"><img src="assets/drippy-beats/arrange.png" width="900" alt="Drippy Beats arrange window"/></p>

---

## Try it

Open **https://mrmanifesting.github.io/drippy-beats/** in a desktop Chrome, Edge or Firefox. There's nothing to
install and no account to make (signing in to **Drippy Cloud** is optional, see below).

1. **First visit.** The page reloads itself once to turn on the audio engine's shared memory (see *How the live site
   works* below). If you ever see "crossOriginIsolated must be enabled", reload once.
2. **Start a beat.** Click **New Drippy Beat** on the dashboard. A 140 bpm trap project opens in the Channel Rack.
   Press **Space** to play.
3. **Record vocals.** Plug in headphones and click **🎤 Freestyle** (allow the microphone). Hit the big red button.
4. **Export.** Use **⤓ Bounce song** in Freestyle (WAV, MP3 and stems), or *Drippy Beats menu → Export → Mixdown*.

Projects, takes and samples are stored in your browser (OPFS). Nothing is uploaded. Use *Save* / *Export bundle* to
keep a copy.

**What works on the live site:**
- Everything bundled with Drippy Beats: the Drippy Trap Kit, Drip 808, Tri-Osc and Drip SuperSaw, the Drip presets,
  the New Drippy Beat template, the Channel Rack, the mixer and all stock devices.
- Freestyle recording, takes, comping and the Drippy Vocal chain.
- Mixdown and stem export, and MP3. The FFmpeg core is served from the site.
- Importing your own samples.

**What's missing on the live site.** openDAW's cloud servers only answer openDAW's own site and local installs. So
here you won't get:
- openDAW's cloud sample, soundfont and preset libraries, and the demo projects. The Library shows the bundled Drippy
  content instead.
- **Live rooms** (*New Live Room*, Freestyle's **Invite a friend**): the room server `live.opendaw.studio` closes
  connections from other sites. To record with a friend remotely, both of you run Drippy Beats locally (`npm run
  dev`, see below; `https://localhost:8080` is allowed), or host your own room server (`packages/server/yjs-server`).
- The openDAW manuals and scripting docs, which open on opendaw.studio.
- Cloud backup sign-in (Dropbox, Google Drive). These apps are registered to openDAW's addresses, so expect sign-in
  to fail. It hasn't been tested.

### Drippy Cloud (optional): accounts, cloud projects, video rooms

When the site is configured with a [Supabase](https://supabase.com) project (free tier), a **👤 Sign in** button
appears in the header:

- **Sign in** with an email magic link or Google. Pick a **display name** and colour, shown to friends in rooms.
- **☁ Save current project** to your private cloud storage (project + samples), and open or delete it from any browser.
- **🎛 Co-produce live:** start a room from the beat you have open and send the invite link. Everyone signed in with
  the link edits **the same beat at the same time**: notes, patterns, mixer, devices and Freestyle recordings sync
  instantly, with coloured cursors, who's-editing-where and a sync pill (*Live / Syncing / Reconnecting*). The room
  is saved in the cloud, so friends can join later even when nobody is online.
  See [docs/drippy-beats/co-producing.md](docs/drippy-beats/co-producing.md).
- **🔗 Share a beat as a link:** friends play a bounced preview in any browser (no account) and leave comments pinned
  to the exact moment. Comments show as pins on your timeline; mark them done or reply. **🕘 Version history** keeps
  every cloud save (autosaves, saves, named versions) with one-click restore, pruned to fit the free plan.
- **☁ Cloud sync:** autosave after you pause editing, a status chip (*Saved / Unsaved / Offline · 1 waiting /
  Conflict*), saves that wait offline and upload by themselves, and a keep-mine-or-theirs choice when another device
  changed the beat. See [docs/drippy-beats/sharing.md](docs/drippy-beats/sharing.md).
- **Rooms:** pick a room name and send the link (`…/drippy-beats/?room=<name>`). Everyone signed in sees who's here
  (and who's recording), chats, and starts **video or voice** in the chat tab. Each video tile can be **muted**,
  **hidden** or **popped out** (Picture-in-Picture). Freestyle's **Invite a friend** opens a room on the live site.

Without that configuration the app runs in guest mode exactly as described above. Setup, schema, security and TURN
options: [docs/drippy-beats/cloud-setup.md](docs/drippy-beats/cloud-setup.md).

### How the live site works

- **Hosting.** The site is a static build on **GitHub Pages**, published as a prebuilt bundle on the `gh-pages`
  branch by [`scripts/deploy-pages.sh`](scripts/deploy-pages.sh), which builds with
  [`scripts/build-pages.sh`](scripts/build-pages.sh). `DRIPPY_BASE=/drippy-beats/` sets the sub path.
- **Cross-origin isolation.** openDAW needs `SharedArrayBuffer`, which needs the COOP/COEP headers, and Pages can't
  set headers. [`coi-serviceworker`](https://github.com/gzuidhof/coi-serviceworker) (MIT, in
  `packages/app/studio/public/`) adds them from a service worker. It also maps openDAW's root-absolute file paths
  into `/drippy-beats/`.
- **Deep links.** `/join/<room>` and other routes fall back to the app through `404.html`.
- **Source code.** The **Source code (AGPL)** link in the footer and *Help → Source Code (AGPL-3.0) on GitHub* point
  to this repository, as the AGPL requires for a hosted version.

To publish a new version after changing the code: run `npm run build` (the first time only), then
`./scripts/deploy-pages.sh`.

---

## License

This project is licensed under the **GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)**, the same as
openDAW. See [`LICENSE`](LICENSE).

The AGPL means:

- You may use, study, modify and share this code.
- If you distribute it, **or let people use a modified version over a network** (for example by hosting it on a
  website), you must offer them the complete corresponding source code under the same license.
- Modified files must keep their copyright notices. Changes made in Drippy Beats are listed in
  [docs/drippy-beats/architecture.md](docs/drippy-beats/architecture.md#what-this-fork-changes).

Some ported plugins (Compressor, Mastering) carry their own licenses. See `licenses/` and `README.openDAW.md`.

The **Drippy Trap Kit** sounds (`packages/app/studio/public/drippy/kit/`) are original synthesized sounds, dedicated
to the public domain under **CC0 1.0**. See the
[kit LICENSE](packages/app/studio/public/drippy/kit/LICENSE.md). Drippy Beats contains no Image-Line or FL Studio code,
samples, names or artwork. FL Studio is a trademark of Image-Line and is named only to compare features.

---

## Features

All openDAW features are kept. These include:

- About 35 stock instruments and effects (Vaporisateur, Playfield, Nano, Soundfont, Revamp and others).
- WebCLAP plugin hosting.
- A piano roll and audio, automation and clip editing.
- Recording.
- Offline mixdown and stem export.
- Live collaboration rooms and the openDAW project format.

This fork adds the following.

### 💧 New Drippy Beat: start making a beat right away

**New Drippy Beat** on the dashboard (or *Drippy Beats menu → New Drippy Trap Beat*) builds a 140 bpm trap project
and opens straight into the Channel Rack. It contains:

- the original **Drippy Trap Kit**, nine synthesized CC0 drums;
- the **Drip 808** with slides, ducking under the kick through a sidechain;
- a **Drip SuperSaw** pad that pumps from the kick;
- a **Tri-Osc** lead;
- reverb and delay sends, and a limiter on the master.

<p align="center"><img src="assets/drippy-beats/trap-template.png" width="900" alt="Drippy Trap Starter"/></p>

### 🎤 Freestyle mode: your friends rap, you keep the best takes

Hit **🎤 Freestyle** in the header. It opens a recording drawer:

1. **Beat.** Pick the beat and the loop length (1–16 bars), and set a count-in.
2. **Mic.** Pick the mic. There's a level meter with a **CLIP** warning, a gain control, monitoring (Off / Dry / With
   FX) and headphone latency compensation (wired 10 ms by default, presets for an interface and Bluetooth, or
   **Measure**).
3. **Record.** Press the **big red button** (`R`). Every loop pass becomes **Take 1, 2, 3…** in the take folder of
   the *Freestyle Vocals* track. You can audition (solo), mute, rename and delete takes; undo works.
4. **Comp.** Swipe across the take rows to build one comp from the best lines. Short crossfades are added for you.
5. **Finish.**
   - **Auto comp** picks the best take for every bar (most words, no clipping, few cuts).
   - **✨ Vocal chain presets** (Drippy Vocal, Hard Tune, Smooth, Ad-libs, Raw): high-pass and EQ, compressor,
     **Drip De-Esser** (JS), tuning in the project key (Autotune, or the small JS **Drip Tune**), and reverb and
     delay sends.
   - **🎼 Make it a song** copies the loop into Intro, Verse, Hook, Verse, Hook and Outro (or follows your markers),
     with drums, 808 and the comp dropping in and out. One undo step.
     See [docs/drippy-beats/freestyle-to-song.md](docs/drippy-beats/freestyle-to-song.md).
   - **⤓ Bounce song** saves a zip with a WAV mixdown, an MP3, and **Beat** and **Vocals** stems.
   - **👥 Invite a friend** opens a live room. Your friend joins from a link and records on their own track.

*Help → Walkthroughs → Record a freestyle* walks through it. The full guide, including what remote recording needs and
what was tested, is in [docs/drippy-beats/freestyle.md](docs/drippy-beats/freestyle.md).

<p align="center"><img src="assets/drippy-beats/freestyle-takes.png" width="900" alt="Freestyle: takes and comping"/></p>

### 🎛 Sample Lab: split stems, chop and stretch

- **✂️ Split stems:** drums, bass, vocals and other from any song or region, right in the browser (openDAW's
  htdemucs v4 Neural Demux).
  - You see the one-time download, the memory it needs and the time it takes before it starts.
  - Progress shows the time left, and **Cancel** works at every stage.
  - The graphics card (WebGPU) is used when there is one, with the processor (CPU) as the fallback.
  - The stems land lined up with the original (which gets muted), in one undo step.
- **🔪 Chop & stretch:**
  - The tempo and key of any sample are read straight away, and a card shows them when you import audio.
  - **⏩ Stretch to the project tempo** (optionally into the project key) takes one click.
  - **Chop into pads** cuts on hits, the beat grid or equal slices into a drum-machine track, with a pattern that
    replays them in time. Then flip it in the Channel Rack.

See [docs/drippy-beats/sampling.md](docs/drippy-beats/sampling.md).

### Instruments & effects (FL Studio equivalents)

| If you used… in FL | …use this in Drippy Beats |
|---|---|
| FPC | Playfield with the **Drippy Trap Kit** (new) |
| 3xOSC | **Tri-Osc** (new) |
| Sytrus / Harmor | **Drip SuperSaw** (new), Vaporisateur with the **Drip** presets, Tubular (FM) |
| Slicex / Fruity Slicer | Playfield **Chop** (slices onto pads by transients or grid) |
| 808 + slide notes | **Drip 808**: overlapping notes glide (new). Also the *Drip Sub 808 (mono glide)* preset |
| Parametric EQ 2 / Limiter / Delay 3 / Reeverb 2 | Revamp / Maximizer / Delay / Reverb, with **Drip** presets |
| Sidechain (Fruity Limiter) | Compressor with **Side Chain** set to the kick pad (*Drip Sidechain Pump*) |

The full map, the details of each device and the sample licensing are in
[docs/drippy-beats/instruments-and-effects.md](docs/drippy-beats/instruments-and-effects.md).

<p align="center"><img src="assets/drippy-beats/device-drip-808.png" width="900" alt="Drip 808 with a sidechained compressor"/></p>

### Tooltips, tour and walkthroughs

- **Tooltips.** Hover any button, knob, fader, tab or panel to see its name, a one-line description and its **Logic**
  and **FL** keys. You can turn them off in *Help → Tooltips*.
- **First launch.** A welcome dialog offers **Take the tour** or **Skip**, and the choice is remembered.
- **Studio tour.** Coach marks cover the transport, Channel Rack, piano roll, mixer, library and export, with Back,
  Next and Skip.
- **Walkthroughs.** *Make your first beat*, *Using the Channel Rack*, *Graph editor, polymeter & ghost notes*,
  *MIDI pads & controller check*, *AI producer (bring your own key)*, *Piano roll & 808 glide*, *Mixing & sidechain* and *Record a freestyle* run anytime from the **Help** button in the header.
- More in [docs/drippy-beats/help-and-tooltips.md](docs/drippy-beats/help-and-tooltips.md).

<p align="center"><img src="assets/drippy-beats/tour.png" width="900" alt="Studio tour"/></p>

### Logic Pro skin
- **Logic Pro 11 dark theme.** The neutral greys of the new `logic` colour scheme (now the default, and selectable
  in Preferences), an SF Pro / Helvetica font stack, green MIDI regions, and Logic-style track headers.
- **Control bar.** View buttons (Library, Inspector, Smart Controls, Mixer, Editors), the transport (rewind, forward,
  go to start, stop, play, record, cycle), and a central **LCD** showing `bar.beat.div.tick`, `hr:min:sec:frame.sub`,
  tempo, time signature, shuffle and key. Next to it are the metronome and Musical Typing buttons.
- **Inspector** (`I`). Shows the selected region's type, position, length, loop, mute and colour. Below that are two
  channel strips: the selected track and the Output. Each strip has its setting, instrument slot, Audio FX inserts
  (each with an on/off toggle), fader, pan and sends.
- **Library** (`Y`). Instruments, Patches (stock and user presets) and Soundfonts for the selected track. Click an entry
  to load it, and use undo to revert. The Samples and Soundfonts browsers from openDAW are also there.

### Channel Rack / Step Sequencer (`F6` or `⌘U`)
- A row per instrument pad, showing the pad's name, its **volume and pan knobs**, a **mute light** and a solo button.
- **16 steps by default**, with an adjustable length (4–64) and resolution (1/4 to 1/32, including triplets).
- **Left-click adds** steps and **right-click removes** them; you can drag to paint either way.
- Per-step **velocity**: use Velocity mode, Alt-drag, or the mouse wheel.
- A **pattern selector**: the MIDI regions on the track, plus *New pattern*.
- The pattern length sets the region's **loop**.
- It reads and writes the **same notes as the piano roll**, so the two views stay in sync, and every edit can be
  undone.
- Works for drum machines (Playfield pads) and for pitched instruments (one row per pitch).
- **Graph editor** under the rack, like FL's: draw **velocity, fine pitch, release (note length), chance or ratchet
  (rolls up to ×8)** per step for the selected channel. Right-click resets a step.
- **Polymeter:** every channel has its own step count. A 3-step hi-hat over a 16-step kick repeats across the pattern;
  the repeats are real notes, so playback, export and the piano roll hear them. The lengths are **saved in the
  project**, so they travel with shared beats, bundles and cloud saves. Patterns keep their own lengths too.
- **MIDI pads:** a pad controller plays the channels (note 36 = first channel, GM drum notes, or right-click →
  *Learn pad*, saved in the project). While recording, hits are written into the pattern, snapped to steps.
  *Help → MIDI check…* shows the controllers the browser sees and lights up on every note (Chromium browsers only).
  See [docs/drippy-beats/midi-and-pads.md](docs/drippy-beats/midi-and-pads.md).
- **Channel tools:** right-click a channel name to *Fill each 2/4/8 steps*, *Rotate* or *Clear*. `↑`/`↓` select a
  channel, `Ctrl+Shift+←/→` rotates its steps (FL keys).
- See [docs/drippy-beats/step-sequencer.md](docs/drippy-beats/step-sequencer.md).

### Piano roll extras (FL muscle memory)
- **Ghost notes** (👻 *Ghosts* in the editor bar, or *View → Ghost Notes*): every other pattern that plays at the
  same time, on any track, is drawn faintly behind the notes you edit, so the 808 lines up with the kick and chords.
- `Ctrl+B` duplicates the selection after itself (piano roll and playlist), `Alt+Q` quick-quantizes to the grid.
- See [docs/drippy-beats/fl-power-tools.md](docs/drippy-beats/fl-power-tools.md).

<p align="center"><img src="assets/drippy-beats/channel-rack.png" width="900" alt="Channel Rack"/></p>

### ✨ AI producer (bring your own key, `Alt+A`)
- Chat with an AI producer using **your own** OpenAI, Anthropic, xAI, OpenRouter or Gemini key. The key stays in your
  browser's localStorage and is never saved in projects or the cloud; *Forget key* removes it.
- It reads a compact summary of the beat and proposes **drum patterns with hat rolls, 808 lines, chords and
  melodies, tempo changes and mix tips**. You preview every change; **Apply** is one undo step, *Discard* drops it.
- Bad keys, rate limits and network errors get plain messages. See [docs/drippy-beats/ai-assistant.md](docs/drippy-beats/ai-assistant.md).

<p align="center"><img src="assets/drippy-beats/ai-proposal.png" width="900" alt="AI producer"/></p>

### Docked mixer (`X` / `F9`)
- A mixer docked at the bottom of the arrange window, as in Logic. You can resize it by dragging its divider.
- As in Logic, the bottom of the window shows one pane at a time: opening the mixer closes the editor, and opening
  the editor closes the mixer.
- The full-screen mixer is still available with `Shift+2` or the screen selector. From there, `X` brings you back
  with the pane open.

### Track management (Logic style)
- **Track Stacks.** Summing stacks (openDAW group buses) that sum their child tracks. Fold them open or closed with the
  disclosure triangle or `Ctrl+Alt+S`.
- **Multi-select.** Click, Shift-click for a range, and ⌘/Ctrl-click to add or remove one track.
- **Drag to reorder.** Drag a track by its icon. You can also drag tracks into or out of a stack.
- **Rename** with a double-click on the name or `⇧N`.
- **Duplicate** with `⌘D`, **delete** with `⌘⌫` (one undo step), and **track colours** with `⌥C` (Logic's 12-colour
  palette).
- **Cleaner headers.** A colour bar on the left edge, Logic-style track numbers, and a bolder track name.

See [docs/drippy-beats/track-management.md](docs/drippy-beats/track-management.md).

### Keyboard shortcuts (Logic key commands)

On macOS, `Ctrl` in openDAW shortcuts means `⌘`, and `Alt` means `⌥`.

| Key | Action |
|---|---|
| `Space` | Play / stop |
| `Return` | Go to start |
| `C` | Cycle on/off |
| `K` | Metronome on/off |
| `R` | Record |
| `X` | Mixer pane (full mixer screen: `Shift+2`) |
| `P` | Piano roll |
| `E` | Editor |
| `⌘U` / `Ctrl+U` | Step Sequencer |
| `I` | Inspector |
| `Y` | Library |
| `B` | Smart Controls (placeholder) |
| `Caps Lock` | Musical Typing |
| `⌥⌘N` / `Ctrl+Alt+N` | New software instrument track |
| `⌘D` / `Ctrl+D` | Duplicate selected tracks |
| `⌘⇧D` / `Ctrl+Shift+D` | Create Track Stack from the selection |
| `⌘⌥S` / `Ctrl+Alt+S` | Open or close the selected Track Stack |
| `⌘⌫` / `Ctrl+Backspace` | Delete selected tracks |
| `⇧N` | Rename track |
| `⌥C` | Track colour palette |
| `⌘Z` / `⇧⌘Z` | Undo / redo |
| `M` / `S` | Mute / solo |

**FL Studio keys** work as well:

| Key | FL Studio window | Drippy Beats |
|---|---|---|
| `F5` | Playlist | arrange window |
| `F6` | Channel Rack | step sequencer |
| `F7` | Piano Roll | piano roll |
| `F8` | Plugin picker / browser | library |
| `F9` | Mixer | mixer pane |
| `F2` | Rename | rename the selected track |
| `Alt+A` | — | AI producer panel |
| `Ctrl+B` | Duplicate selection | piano roll notes, playlist regions |
| `Alt+Q` | Quick quantize | piano roll (`Ctrl+Q` would quit the browser on macOS) |
| `↑` `↓` / `Ctrl+Shift+←→` | Channel Rack: select channel / rotate steps | same |
| `Space` | play / stop | play / stop |
| `Ctrl+S` | save | save |

For the full list, see [docs/drippy-beats/keyboard-shortcuts.md](docs/drippy-beats/keyboard-shortcuts.md). You can change
any of these in **Preferences → Shortcuts**.

---

## Requirements

| Tool | Version | Why |
|---|---|---|
| [Node.js](https://nodejs.org) | **≥ 23** (tested with 24.22) | build tooling, Vite dev server |
| npm | ≥ 10 (tested with 11.21) | workspaces |
| [Rust](https://rustup.rs) | stable + nightly (tested with 1.100) | the audio engine in `packages/studio/core-wasm` |
| Rust target | `wasm32-unknown-unknown`, plus `rust-src` for nightly | WASM build |
| Git | any recent version | |
| mkcert *or* openssl | | the local HTTPS certificate |
| A Chromium-based browser or Firefox | recent | AudioWorklet, SharedArrayBuffer, File System Access |

Install the Rust toolchain:

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
. ~/.cargo/env
rustup toolchain install nightly
rustup target add wasm32-unknown-unknown
rustup target add wasm32-unknown-unknown --toolchain nightly
rustup component add rust-src --toolchain nightly
```

## Install, build and run

```bash
git clone https://github.com/MrManifesting/drippy-beats.git && cd drippy-beats
npm install

# HTTPS certificate for https://localhost:8080 (see the note below)
npm run cert            # needs mkcert
# or, without mkcert:
mkdir -p certs && openssl req -x509 -newkey rsa:2048 -nodes -days 825 \
  -keyout certs/localhost-key.pem -out certs/localhost.pem \
  -subj "/CN=localhost" -addext "subjectAltName=DNS:localhost,IP:127.0.0.1"

# full build: TypeScript libraries plus the Rust/WASM engine
. ~/.cargo/env
npx turbo build --concurrency=2

# dev server: https://localhost:8080
npm run dev:studio
```

Open **https://localhost:8080** and open a demo from the **Demos** tab.

> **HTTPS note.** The dev server has to run on `https://localhost:8080`. The openDAW cloud APIs (demos, presets,
> samples, soundfonts at `api.opendaw.studio`) only allow CORS requests from that origin. The engine also needs a
> secure context (SharedArrayBuffer and AudioWorklet). Vite switches to HTTPS automatically when
> `certs/localhost.pem` and `certs/localhost-key.pem` exist. With mkcert, the certificate is trusted automatically.
> With a self-signed openssl certificate, accept the browser warning once. Certificates are git-ignored.

Other useful commands:

```bash
npm run build-wasm                           # rebuild only the Rust engine
npm --workspace @opendaw/app-studio run build   # type-check + production build of the studio
npm test                                     # unit tests (vitest)
npm run lint
```

After you rebuild a library package (for example `packages/studio/enums`), restart `npm run dev:studio` so that Vite
picks up the new `dist/`.

---

## Project structure

```
packages/
  lib/          generic libraries: std, dom, jsx (custom JSX runtime), box (object graph), dsp, midi, runtime, …
  studio/
    forge-boxes/  box schemas (the project data model); generates studio/boxes
    boxes/        generated box classes
    adapters/     typed adapters over boxes (tracks, regions, audio units, devices)
    enums/        colours, icons, enums (the "logic" colour scheme lives here)
    core/         Project, engine facade, editing/undo, grouping, export
    core-wasm/    the Rust/WASM audio engine (unchanged by Drippy Beats)
    core-processors, core-workers   AudioWorklet and worker glue (unchanged)
  app/studio/   the web studio (UI)
    src/ui/logic/   ← everything Logic/FL-specific added by Drippy Beats
      LogicViews.ts        panel and screen toggles (Inspector, Library, Mixer, Editor, Smart Controls)
      LogicControls.tsx    control-bar view buttons, locate buttons, Musical Typing button
      LogicInspector.tsx   the Inspector panel
      LogicLibrary.tsx     the Library's Instruments tab
      LogicTracks.ts       track stacks, rename, duplicate, delete, colours, header decoration
docs/drippy-beats/   documentation for Drippy Beats
README.openDAW.md the original openDAW README
```

For details, see [docs/drippy-beats/architecture.md](docs/drippy-beats/architecture.md).

## Documentation

- [Architecture overview](docs/drippy-beats/architecture.md)
- [Logic skin UI guide](docs/drippy-beats/logic-skin-ui.md)
- [Keyboard shortcuts](docs/drippy-beats/keyboard-shortcuts.md)
- [Track management](docs/drippy-beats/track-management.md)
- [Instruments & Effects (FL → Drippy map, sample licensing)](docs/drippy-beats/instruments-and-effects.md)
- [Freestyle mode](docs/drippy-beats/freestyle.md)
- [Freestyle to song](docs/drippy-beats/freestyle-to-song.md)
- [Co-producing live](docs/drippy-beats/co-producing.md)
- [Share links, comments, versions and cloud sync](docs/drippy-beats/sharing.md)
- [Sampling: split stems, chop and stretch](docs/drippy-beats/sampling.md)
- [FL power tools (graph editor, polymeter, ghost notes, FL keys)](docs/drippy-beats/fl-power-tools.md)
- [Drippy Cloud setup (Supabase accounts, cloud projects, video rooms, TURN)](docs/drippy-beats/cloud-setup.md)
- [Help, tour and tooltips](docs/drippy-beats/help-and-tooltips.md)
- [Small screens (fits laptops at 100% zoom, Fit to Window)](docs/drippy-beats/small-screens.md)
- [Contributing](docs/drippy-beats/contributing.md)

---

## Known limitations

- **Small screens:** below 1024x560 some panels get very short. On a 1280 px wide window the header uses two
  rows. Use *Fit to Window* or browser zoom (90%) for more room.
- **Folder stacks don't exist.** openDAW groups are routing-based, so every Track Stack is a summing stack: its
  children are summed into a group bus. A folder that doesn't sum would need a change to the data model.
- **Track colour lives on regions and clips.** The model has no track colour field, so the header colour comes from
  the track's regions and clips. An empty track keeps its colour for the current session only. New regions use the
  default colour for their track type.
- **`P` and `E`** both toggle the same editor area. Inside it, the tab bar switches between the Piano Roll and the
  Step Sequencer.
- **The docked mixer** uses openDAW's full-size channel strips, so on short screens the faders are compact. Make the
  pane taller by dragging its divider.
- **Step Sequencer:** volume and pan knobs exist only for drum pads. Mute and solo on pitched rows work through note
  chance. There is no per-step pan in the graph editor: openDAW notes have no pan field, and adding one would change
  the engine and the file format. Use the pad's pan knob (or automation) instead.
- **MIDI pads** need Web MIDI: Chromium browsers (Chrome, Edge, Brave, Opera, Arc) on desktop. Safari and iOS have
  none. Recorded pad hits are snapped to steps.
- **AI producer** answers depend on the model you pick, and they cost whatever your provider charges. Your key stays in
  your browser; the request includes a small project summary. It can't add devices or automation yet.
- **Ghost notes** show other patterns at the same time in the arrangement (FL shows other channels of the same
  pattern; in a linear arrangement that is the same idea). They are not shown for clips.
- **Slides are overlapping notes.** There is no separate slide flag on notes, because that would change the saved
  format. Drip 808 and the mono-glide preset slide on overlaps.
- **Drip 808, Tri-Osc and Drip SuperSaw are JavaScript (Apparat) instruments.** They use more CPU than the built-in
  devices.
- **Effect presets do not save a sidechain source.** After loading *Drip Sidechain Pump*, pick the kick yourself (the
  template wires it up).
- **Tooltips** cover controls that have a name (a title, text, icon or catalog entry). A few canvas-drawn areas (the
  timeline grid, waveforms) have no hover tooltip.
- **Smart Controls (`B`)** is a placeholder. For now, use the Devices panel to tweak an instrument.
- **Caps Lock** on macOS only sends a key event when it turns on, so closing Musical Typing can take two presses.
- **Rewind and forward** always jump one 4/4 bar.
- **Saved settings take precedence.** Shortcut remaps or saved panel layouts from an earlier openDAW session override
  the new defaults. Reset them in Preferences.
- The SF Pro font is only used where it is installed (macOS). Other systems fall back to Helvetica or Rubik.
- **`R` (record)** keeps openDAW's behaviour.
- **Freestyle was tested with Chromium's fake microphone only.** The recording, takes, comping, the vocal chain,
  bounce and the latency offsets all work in headless runs. Real-mic timing and **Measure** have not been tried on
  real hardware.
- **Friend recording in live rooms:**
  - Joining, recording and take sync are verified.
  - The friend's audio reaching the host's browser could not be verified, because the test machine can't open WebRTC
    connections.
  - Friends need the app served at a public HTTPS address; `localhost` won't work for them.
- **Freestyle MP3 export** loads the FFmpeg encoder the first time: on the live site from the site itself, and
  locally from openDAW's package server. When it can't load you get the WAV and stems only.
- **The live site (GitHub Pages)** has no openDAW cloud libraries, demos, live rooms or cloud backup, because
  openDAW's servers only accept openDAW's own site and local installs. See [Try it](#try-it).
- **Drippy Cloud video chat:** sign-in, profiles, cloud projects, room presence, chat and the WebRTC offer/answer
  exchange are tested against a local Supabase stack. The audio/video stream itself could not be tested here: the
  test machine's managed browser policy blocks WebRTC network candidates. Without a TURN server, calls between
  strict networks (some mobile carriers, offices) connect signaling but show no picture; see the TURN options in the
  setup guide.
- **Magic-link email** through Supabase's built-in mailer only reaches the Supabase organization's members (2 per
  hour). Use Google sign-in or add a custom SMTP sender for friends.
- **Comping** snaps to ½-, 1- or 2-beat cells inside the current loop. Auto comp judges level, words and clipping,
  not lyrics or timing.
- **Share links and versions** need the share migration (`supabase/migrations/20261129200000_drippy_share.sql`) run
  once on the live database; until then saves work as before and the Share/Versions tabs say so. Previews are
  128 kbps MP3s of the whole song (max 15 MB, about 15 minutes), bounced in your browser. Anyone with a link can
  comment; there is no moderation beyond delete and per-minute limits. Comment polling (20 s on the listen page,
  60 s in the studio) is not live push. Conflicts are per file: you keep one version or the other, there is no
  note-by-note merge (use co-producing for that).
- **Co-producing** was tested end to end against a local Supabase stack only. The live site needs the collab
  migration run once (see the cloud setup guide). The invite link lets anyone signed in join, and the last write
  wins when two people change the same value. Soundfonts and plugins aren't shared.
- **Stem splitting** downloads about 290 MB once and needs roughly 1.4 GB of memory for a short song (more for long
  ones; over 12 minutes is likely to run out). On GitHub Pages the model comes from the same files on Hugging Face,
  because openDAW's asset server only serves its own sites. A browser without a usable GPU runs it on the CPU
  (about the song's length on the test machine).
- **Tempo and key detection** can read double or half time (½ and ×2 fix it) and has no key for drums. Chop pads all
  show the sample's name in the Channel Rack.
- **Drip Tune** (the JS pitch correction in the Ad-libs preset) is basic: no formant preservation, about 43 ms of
  latency. The other presets use openDAW's Autotune.

## Roadmap

1. A folder (non-summing) stack, which needs a model field and an engine-neutral grouping flag.
2. A persistent track colour field, with new regions inheriting the track colour.
3. A real slide flag on notes.
4. More Drippy kits, and a per-row swing in the Channel Rack.
5. Smart Controls: macro knobs mapped to instrument parameters.
6. Logic-style region and marker tools (the tool menu on `T`, marquee, scissors, glue).
7. Track alternatives, take folders and quick swipe comping.
8. Logic key-command presets in Preferences, with an import of Logic's `.logikcs` file.
9. A desktop wrapper (Tauri) for an offline app.

## Credits

- **openDAW**: André Michelle and the [openDAW contributors](https://github.com/andremichelle/openDAW/graphs/contributors).
  See [`README.openDAW.md`](README.openDAW.md) for openDAW's credits, supporters and third-party libraries.
- **Drippy Beats** (the Logic and FL workflow layer): Nicholas Kelley.
- **coi-serviceworker** by Guido Zuidhof and contributors (MIT), for cross-origin isolation on GitHub Pages.
- The live site serves the **FFmpeg core** (`@ffmpeg/core` 0.12.6 from [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm),
  GPL-2.0-or-later) for MP3 export. It is the same build openDAW loads, and it is downloaded at deploy time, not
  stored in this repository.
