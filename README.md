# Logic DAW: a Logic Pro-style fork of openDAW

**Logic DAW** is a browser-based digital audio workstation that looks and works like Apple Logic Pro 11. It is a fork of
[openDAW](https://github.com/andremichelle/openDAW) by André Michelle and the openDAW contributors. All of the audio
engine, devices, file formats and most of the studio UI come from openDAW. This fork adds a **Logic Pro skin and
workflow layer** on top: the colour scheme, the control bar and LCD, the Inspector, the Library, Logic key commands and
Logic-style track management.

> **Attribution.** This is a modified version of openDAW (upstream commit `9be7212`, 25 Nov 2026).
> openDAW is © André Michelle and contributors and is licensed under the GNU AGPL v3 or later.
> The original openDAW README is kept unchanged in [`README.openDAW.md`](README.openDAW.md), and the original
> [`LICENSE`](LICENSE) and the third-party notices in [`licenses/`](licenses) are unchanged.
> "Logic Pro" is a trademark of Apple Inc. This project is not affiliated with or endorsed by Apple or by openDAW.

<p align="center"><img src="assets/logic-daw/arrange.png" width="900" alt="Logic DAW arrange window"/></p>

---

## License

This project is licensed under the **GNU Affero General Public License v3.0 or later (AGPL-3.0-or-later)**, the same as
openDAW. See [`LICENSE`](LICENSE).

The AGPL means:

- You may use, study, modify and share this code.
- If you distribute it, **or let people use a modified version over a network** (for example by hosting it on a
  website), you must offer them the complete corresponding source code under the same license.
- Modified files must keep their copyright notices. Changes made in this fork are listed in
  [docs/logic-daw/architecture.md](docs/logic-daw/architecture.md#what-this-fork-changes).

Some ported plugins (Compressor, Mastering) carry their own licenses. See `licenses/` and `README.openDAW.md`.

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

### Track management (Logic style)
- **Track Stacks.** Summing stacks (openDAW group buses) that sum their child tracks. Fold them open or closed with the
  disclosure triangle or `Ctrl+Alt+S`.
- **Multi-select.** Click, Shift-click for a range, and ⌘/Ctrl-click to add or remove one track.
- **Drag to reorder.** Drag a track by its icon. You can also drag tracks into or out of a stack.
- **Rename** with a double-click on the name or `⇧N`.
- **Duplicate** with `⌘D`, **delete** with `⌘⌫` (one undo step), and **track colours** with `⌥C` (Logic's 12-colour
  palette).
- **Cleaner headers.** A colour bar on the left edge, Logic-style track numbers, and a bolder track name.

See [docs/logic-daw/track-management.md](docs/logic-daw/track-management.md).

### Keyboard shortcuts (Logic key commands)

On macOS, `Ctrl` in openDAW shortcuts means `⌘`, and `Alt` means `⌥`.

| Key | Action |
|---|---|
| `Space` | Play / stop |
| `Return` | Go to start |
| `C` | Cycle on/off |
| `K` | Metronome on/off |
| `R` | Record |
| `X` | Mixer |
| `P` | Piano roll |
| `E` | Editor |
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

For the full list, see [docs/logic-daw/keyboard-shortcuts.md](docs/logic-daw/keyboard-shortcuts.md). You can change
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
git clone <this-repo-url> logic-daw && cd logic-daw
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
    core-wasm/    the Rust/WASM audio engine (unchanged by this fork)
    core-processors, core-workers   AudioWorklet and worker glue (unchanged)
  app/studio/   the web studio (UI)
    src/ui/logic/   ← everything Logic-specific added by this fork
      LogicViews.ts        panel and screen toggles (Inspector, Library, Mixer, Editor, Smart Controls)
      LogicControls.tsx    control-bar view buttons, locate buttons, Musical Typing button
      LogicInspector.tsx   the Inspector panel
      LogicLibrary.tsx     the Library's Instruments tab
      LogicTracks.ts       track stacks, rename, duplicate, delete, colours, header decoration
docs/logic-daw/   documentation for this fork
README.openDAW.md the original openDAW README
```

For details, see [docs/logic-daw/architecture.md](docs/logic-daw/architecture.md).

## Documentation

- [Architecture overview](docs/logic-daw/architecture.md)
- [Logic skin UI guide](docs/logic-daw/logic-skin-ui.md)
- [Keyboard shortcuts](docs/logic-daw/keyboard-shortcuts.md)
- [Track management](docs/logic-daw/track-management.md)
- [Contributing](docs/logic-daw/contributing.md)

---

## Known limitations

- **Folder stacks don't exist.** openDAW groups are routing-based, so every Track Stack is a summing stack: its
  children are summed into a group bus. A folder that doesn't sum would need a change to the data model.
- **Track colour lives on regions and clips.** The model has no track colour field, so the header colour comes from
  the track's regions and clips. An empty track keeps its colour for the current session only. New regions use the
  default colour for their track type.
- **`X` opens the full mixer screen**, not a mixer pane at the bottom. **`P` and `E`** both toggle the same editor,
  because openDAW has one editor area.
- **Smart Controls (`B`)** is a placeholder. For now, use the Devices panel to tweak an instrument.
- **Caps Lock** on macOS only sends a key event when it turns on, so closing Musical Typing can take two presses.
- **Rewind and forward** always jump one 4/4 bar.
- **Saved settings take precedence.** Shortcut remaps or saved panel layouts from an earlier openDAW session override
  the new defaults. Reset them in Preferences.
- The SF Pro font is only used where it is installed (macOS). Other systems fall back to Helvetica or Rubik.
- **`R` (record)** keeps openDAW's behaviour and hasn't been tested in headless runs, because they have no audio or
  MIDI input.

## Roadmap

1. A folder (non-summing) stack, which needs a model field and an engine-neutral grouping flag.
2. A persistent track colour field, with new regions inheriting the track colour.
3. A mixer pane docked at the bottom of the arrange window (`X`), and a separate step editor next to the piano roll.
4. Smart Controls: macro knobs mapped to instrument parameters.
5. Logic-style region and marker tools (the tool menu on `T`, marquee, scissors, glue).
6. Track alternatives, take folders and quick swipe comping.
7. Logic key-command presets in Preferences, with an import of Logic's `.logikcs` file.
8. A desktop wrapper (Tauri) for an offline app.

## Credits

- **openDAW**: André Michelle and the [openDAW contributors](https://github.com/andremichelle/openDAW/graphs/contributors).
  See [`README.openDAW.md`](README.openDAW.md) for openDAW's credits, supporters and third-party libraries.
- **Logic-style fork**: Nicholas Kelley.
