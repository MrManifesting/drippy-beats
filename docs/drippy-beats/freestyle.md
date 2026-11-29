# Freestyle mode 🎤

Freestyle mode is for recording vocals over a beat. You loop part of the beat, rap over it again and again, keep
every pass as a take, pick the best lines, put a one-click vocal chain on, and bounce the song. It is built on
openDAW's own audio recording (the `RecordingSession` / `CaptureAudio` / `RecordAudio` code in
`packages/studio/core/src/capture`). **The engine is unchanged.** Everything here is UI and project edits.

Open it with the red **🎤 Freestyle** button in the header (or *Drippy Beats menu → Freestyle (record vocals)*).
Then work through the panel from top to bottom. *Help → Walkthroughs → Record a freestyle* walks through the same
steps with coach marks, and every control has a tooltip.

<p align="center"><img src="../../assets/drippy-beats/freestyle-panel.png" width="900" alt="Freestyle panel"/></p>

## 1. Beat

| Control | What it does |
|---|---|
| **Beat** | Which part of the project to loop: the *current loop*, or any pattern or audio region on the beat tracks (the loop jumps to it). |
| **Loop** 1 / 2 / 4 / 8 / 16 bars | The loop length. When you open the panel and there's no loop, or the loop is longer than 16 bars, it sets a 4-bar loop. |
| **Count-in** Off / 1 bar / 2 bars | Bars of click before recording starts. While it counts, the big button shows the beats left. |

The info line shows the tempo, the project key (for example `140 bpm · C minor`) and the loop bars. The *New
Drippy Beat* template sets C minor.

## 2. Mic

| Control | What it does |
|---|---|
| **Input** | The microphone to use (any audio input the browser lists). |
| **Level** | A live meter with the dB reading. When the peak reaches 0 dBFS (≥ 0.98), it shows **CLIP · turn the gain down** for 2 s. |
| **Gain** | Input gain before recording (−24 … +24 dB, stored on the capture). |
| **Monitor** Off / Dry / With FX | Hear yourself in your headphones: off, the plain mic, or the mic through the vocal chain. **Use headphones**, or the speakers will feed back. |
| **Latency** | Headphone latency compensation (see below). |
| **Measure** | Runs openDAW's round-trip test (it plays a click and listens for it), then fills in the measured value. |

### Latency compensation

Every take is shifted earlier by **the latency the browser reports plus the headphone setting**, so the vocal lands
on the beat it was performed to. The presets are:

| Preset | Extra latency |
|---|---|
| **Wired headphones** (default) | 10 ms |
| Audio interface | 5 ms |
| Bluetooth headphones | 180 ms. Bluetooth is slow; wired is much better for recording |
| Measured | Uses the round-trip value from **Measure** |
| Custom | Type any value in ms |

The setting is stored on the vocal track's capture (`CaptureAudioBox.inputLatency`), so it is saved with the project.
If a take still sounds late, raise the value; if it sounds early, lower it.

## 3. Record and takes

The track is called **Freestyle Vocals**. Freestyle creates and arms it (a mono Tape track) the first time.

1. Hit the **big red button** (or **R**). The beat starts from the top of the loop, with the count-in if you set one.
2. Keep rapping. **Each loop pass becomes a new take**: *Take 1*, *Take 2*, …. openDAW puts each pass on its own
   lane of the vocal track, which works as the take folder. Older takes are muted, so you only hear the newest one.
   Pressing Record again starts more takes, and the numbering carries on.
3. Hit the button again to stop.

Each take row has:

- **▶ (Audition):** hear only this take over the beat. Press it again to go back to normal.
- **Name:** click and type to rename it ("Take 2 hard bars").
- **M:** mute or unmute it.
- **✕:** delete it. ⌘Z / Ctrl+Z brings it back.

<p align="center"><img src="../../assets/drippy-beats/freestyle-takes.png" width="900" alt="Takes and comping"/></p>

## 4. Comp

The comp grid has one row per take and one column per cell of the loop. A cell is ½ beat for loops up to 2 bars, 1
beat up to 8 bars, and 2 beats for 16 bars. The shading shows how loud the take is in each cell, so you can see where
the words are.

- **Click or swipe** across a take's row to use that take for those cells. Each cell belongs to exactly one take.
- Freestyle builds the comp as audio slices (*Comp · Take N*) on a **Comp** lane. The slices have short fades, so
  the cuts don't click. All takes are muted, so the comp is what plays.
- **Listen to comp** solos the comp over the beat, **Auto comp** picks the best take for every bar (most words, no
  clipping, a healthy level, few cuts; see [freestyle-to-song.md](freestyle-to-song.md)), and **Clear** removes the
  comp.
- The comp is ordinary regions in the project. Reopening the panel reads it back into the grid, and you can still
  edit the slices in the timeline.

## 5. Finish

### Drippy Vocal (one click)

Pick a preset (Drippy Vocal, Hard Tune, Smooth, Ad-libs, Raw; see [freestyle-to-song.md](freestyle-to-song.md))
and press **✨ Apply vocal chain**. The default *Drippy Vocal* preset puts this chain on the vocal track (applying again
replaces it instead of stacking):

1. **Drip Vocal EQ** (Revamp): high-pass at 90 Hz (12 dB/oct), −2.5 dB at 280 Hz (mud), +2 dB at 3.2 kHz
   (presence), and a +2.5 dB high shelf at 10 kHz (air).
2. **Drip Vocal Comp** (Compressor): −20 dB threshold, 4:1 ratio, 3 ms attack, 80 ms release, 6 dB knee and auto
   make-up gain.
3. **Drip De-Esser** (a Werkstatt script, since openDAW has no stock de-esser). It splits off the band above 6.5 kHz
   and turns down only that band when "s" sounds jump. Its knobs are Freq, Threshold, Range and Speed.
4. **Drip Autotune**: the key and scale come from the project key, with **Follow** on so it tracks key changes.
   Amount 100 %, retune 0.8, smooth 0.4.
5. **Sends** to two new aux buses: **Vocal Reverb** (−10 dB) and **Vocal Delay** (−16 dB).

The de-esser is also in the Library under *Community → Drip De-Esser*. In a headless test with the fake voice, the
chain cut the share of energy above 5 kHz from 8.6 % to 5.8 %.

### Bounce song

**⤓ Bounce song** renders offline (48 kHz, 32-bit float WAV) either the **whole song** (start to the last region) or
**only the loop**, and saves a zip `<project> - Bounce.zip` containing:

| File | Contents |
|---|---|
| `<project>.wav` | The full mix |
| `<project>.mp3` | The full mix as a 320 kbps MP3, if the FFmpeg encoder loads (see the limitations) |
| `Stems/<project> - Beat.wav` | Everything except the vocal track(s) and their reverb/delay buses |
| `Stems/<project> - Vocals.wav` | Only the vocal track(s) with their chain and sends |
| `README.txt` | The tempo, key and the peak level of each file |

The stems are rendered from copies of the project with the other side muted, so each one still goes through the
master chain.

## Remote friend recording (live rooms)

openDAW has live collaboration rooms. A room syncs the project between browsers through `wss://live.opendaw.studio`,
and audio files travel between the browsers directly (WebRTC, with STUN/TURN at `live.opendaw.studio:3478`). The
Freestyle panel uses those rooms.

**Steps:**

1. The beat maker clicks **👥 Invite a friend**. This opens the openDAW room dialog (room name, your name, colour).
   Then click **Connect**.
2. The panel shows the link, `<app address>/join/<room>`. **Copy room link** puts it on the clipboard. Send it to
   your friend.
3. The friend opens the link, types a name, joins and opens **🎤 Freestyle**. Their recordings go to **their own
   track**, *Freestyle Vocals (their name)*, so the two of you never record over each other.
   - Arming is local to each browser, so each person records only from their own mic.
   - The host's panel lists the friend's track, the number of takes and how many have arrived ("audio 2/4 arrived").
4. The friend's takes appear in the host's arrangement as soon as they finish. The audio follows over the direct
   browser connection.

**Requirements.** openDAW's room server (`live.opendaw.studio`) only accepts connections from openDAW's own site and
from `https://localhost:8080`:

- **The live site** (https://mrmanifesting.github.io/drippy-beats/) **can't open openDAW rooms**. When Drippy Cloud is
  configured, Invite opens a **Drippy room** instead: video, voice and chat with your friend while each of you records
  on your own computer (takes don't sync between you). See [cloud-setup.md](cloud-setup.md). Without Drippy Cloud,
  Invite explains why rooms aren't available.
- **What works today:** both of you run Drippy Beats locally (`npm run dev`, which serves `https://localhost:8080`).
  Then the host sends the room name (the link is `https://localhost:8080/join/<room>`, which opens on the friend's own
  copy).
- **Or self-host the room server** (`packages/server/yjs-server`) with your site in its allowed origins. You also need
  to point `wss://live.opendaw.studio` in `StudioLiveRoomConnect.ts` / `YService.ts` at it.
- **Networks:** both browsers need to reach the room server, and audio goes peer to peer over WebRTC (STUN/TURN at
  `live.opendaw.studio:3478`). Some strict corporate or school networks block WebRTC.

**What was verified and what wasn't:**

- ✅ Verified with two separate browsers, both using fake microphones:
  - creating a room from Invite;
  - the join link;
  - the friend joining by name;
  - the friend recording 4 takes on *Freestyle Vocals (Lil Friend)*;
  - the take regions syncing into the host's project.
- ❌ **From the live site:** connecting fails, because the room server rejects the GitHub Pages origin. This was
  tested on the live site and confirmed in the server code.
- ❌ **Not verified:** the friend's audio *arriving* in the host's browser. The test machine could not open WebRTC
  connections at all (its managed browser policy, `WebRtcIPHandling`, hides every network candidate, even for a
  connection to itself), so the host
  saw the friend's takes as regions without audio. Over a normal home internet connection this is the standard openDAW
  room path. It hasn't been tested here, so try it once together before a session.

<p align="center"><img src="../../assets/drippy-beats/freestyle-room.png" width="900" alt="Friend recording in a live room"/></p>

## How it was tested

The tests are headless Chromium (Playwright) runs:

- **Fake mic.** The browser runs with `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream
  --use-file-for-fake-audio-capture=fake-voice.wav`. The file is a generated 140 bpm "rap" with sibilant bursts.
- **Recording.** The test records about 12 s over a 2-bar loop and gets Take 1–3 (3.43 s each, muted) and Take 4
  (unmuted). It checks that every take has audio loaded.
- **Takes.** Audition solos the right take, rename works, and so do mute and delete.
- **Comp.** A swipe sets cells 0–7 to Take 1 and 8–15 to Take 3 (16/16). The comp slices exist, the takes are muted,
  and reopening the panel reads the comp back.
- **Chain.** The Drippy Vocal chain shows up in the Devices panel as Drip Vocal EQ, Drip Vocal Comp, Drip De-Esser
  and Drip Autotune.
- **Bounce.** The zip has the WAV, both stems, the MP3 (320 kbps, 48 kHz) and the README. Both stems have signal (beat
  RMS 0.35, vocal RMS 0.05).
- **Latency.** Recording with *Wired* (10 ms) and then *Bluetooth* (180 ms) moved the take's audio offset by
  165–169 ms, which matches the 170 ms difference.
- **Help.** The *Record a freestyle* walkthrough runs through all 9 steps, and the tooltips show on every new control.

## Limitations

- **Tested with a fake mic only.** The real-mic and headphone timing (how good the default 10 ms is on your setup)
  and the **Measure** button were not tested with real hardware.
- **Remote audio transfer is unverified** (see above). Rooms don't work from the live GitHub Pages site; both people
  need a local install, or you need a self-hosted room server.
- If you open Freestyle *before* joining a room, you keep your plain *Freestyle Vocals* track as well as the named
  one. Delete the empty one.
- Comp edits snap to the cell grid (½, 1 or 2 beats) and cover only the current loop. For finer edits, move the comp
  slices in the timeline.
- The MP3 needs the FFmpeg WebAssembly encoder, which openDAW downloads from `package.opendaw.studio` the first time.
  If you're offline, the bounce still produces the WAV and the stems.
- The de-esser is a JavaScript (Werkstatt) script, so it uses more CPU than a built-in device.
- Renaming a take doesn't change openDAW's take counter: new takes continue the number sequence.
