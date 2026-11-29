# MIDI pads and the MIDI check

Drippy Beats is based on openDAW by André Michelle.

Plug in a pad controller (MPC-style pads, Launchpad, Maschine in MIDI mode, a keyboard with pads) and play the
Channel Rack with it, like FL Studio's channel-rack MIDI input.

![MIDI check](../../assets/drippy-beats/midi-check.png)

## Switching it on

- Click **Pads** in the Channel Rack header. The browser asks once for MIDI access, and the light turns green.
  Once MIDI is on, clicking **Pads** again opens the **MIDI check**.
- *Help → MIDI check…* shows the same dialog at any time.
- The light in **Pads** blinks on every hit. The channel you hit flashes too.

**Browsers.** Web MIDI only works in Chromium browsers (Chrome, Edge, Brave, Opera, Arc) on desktop, over https
(the Pages site is https). Safari and every iOS browser have no Web MIDI, and Firefox asks for a site permission
add-on. In those browsers **Pads** is greyed out and the MIDI check explains why.

## Which pad plays which channel

1. **A learned pad** wins. Right-click a channel name → **Learn pad**. The name pulses; hit any pad or key, and
   that note now plays the channel. **Forget learned pad** removes it. Learning is one undo step.
2. **Same note (GM drums).** Playfield pads sit on MIDI notes, and the Drippy Trap Kit uses the GM drum notes
   (36 kick, 38 snare, 42 closed hat, 46 open hat …). A pad that sends the channel's own note plays it.
3. **Sequential from 36.** Otherwise note 36 (C1, pad 1 on most controllers) plays the first channel, 37 the
   second, and so on in Channel Rack order.

Hover a channel name to see its pad (for example `MIDI C1 (36)` or `MIDI C3 (60), learned`).

**Learned pads are saved in the project.** The map is stored in the drum instrument's metadata, in the project file,
so it travels with exports, bundles, cloud saves and shared beats.

## Recording pad hits

Press **R** (count-in) or **Shift+R** (no count-in) and play. Every hit inside the pattern's range is written into
the pattern, **snapped to the nearest step** at the pattern's resolution, with the hit's velocity. Hits on a step
that already has a note keep the note. With polymeter, a hit on a repeated step writes its source step and the
repeats follow. Each hit is its own undo step. **Space** stops.

If the drum track is **armed** for recording (openDAW's track record button), the engine already plays and records
that track's MIDI input. Then the Channel Rack doesn't play or write the hits a second time.

## Limits

- One controller note → one channel. Chokes and mute groups come from the Playfield pads' own settings.
- Hits are snapped to steps. For free timing, arm the track and record into a new region, or use the piano roll.
- Web MIDI needs Chromium; see above. MIDI over Bluetooth works if the OS exposes it as a MIDI port.

## Code

| File | Role |
|---|---|
| `ui/logic/midi/DrippyPadsModel.ts` (+ `.test.ts`) | Message parsing, note → channel resolution, learning, step quantize |
| `ui/logic/midi/DrippyMidi.tsx` | Permission, activity feed, the MIDI check dialog |
| `ui/logic/step-sequencer/StepSequencer.tsx` | Pads button, Learn pad menu, preview, recording into the pattern |
