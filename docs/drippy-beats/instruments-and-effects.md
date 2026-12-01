# Instruments & Effects

Drippy Beats is based on openDAW by André Michelle. Most of what an FL Studio user reaches for already exists among
openDAW's devices. Drippy Beats adds the missing pieces: an original synthesized trap kit, five instruments, eight new effects, a preset
pack and a starter template. All names, code and sounds are original. No Image-Line code, samples, names or artwork
are used.

![Drip 808 and a sidechained compressor](../../assets/drippy-beats/device-drip-808.png)

## If you used X in FL, use Y here

| If you used… in FL Studio | …use this in Drippy Beats | New or existing |
|---|---|---|
| FPC (drum pads) | **Playfield** loaded with the **Drippy Trap Kit**, or open **New Drippy Beat** | Playfield existing; kit **new** |
| 3xOSC | **Tri-Osc** (three oscillators: sine/triangle/saw/square/noise, coarse and fine tune, level, filter, ADSR) | **new** (Apparat script) |
| Sytrus / Harmor (leads and pads) | **Drip SuperSaw** (7-voice supersaw with a saw→square wave morph), **Vaporisateur** with the Drip presets, **Tubular** for FM | SuperSaw **new**; Vaporisateur and Tubular existing; presets **new** |
| Slicex / Fruity Slicer | **Playfield Chop**: drop a loop on a pad, slice by transients or grid onto keys | existing |
| 808 with slide notes | **Drip 808**: overlapping notes glide without retriggering. Or the preset **Drip Sub 808 (mono glide)** | **new** |
| Pluck / keys (FL Keys, Plucked!) | **Drip Pluck** (Karplus-Strong plucked string: bright trap plucks, kalimba tones, mellow keys) | **new** (Apparat script) |
| Electric piano / Rhodes (FL Keys) | **Drip Keys** (Rhodes-style electric piano: sine fundamental plus a fast-decaying tine partial) | **new** (Apparat script) |
| Fruity Parametric EQ 2 | **Revamp** (7-band parametric EQ), preset *Drip Clean Low End* | existing; preset **new** |
| Fruity Limiter (limiter) | **Maximizer**, preset *Drip Limiter* | existing; preset **new** |
| Fruity Limiter (sidechain compression) | **Compressor** with **Side Chain** set to the kick pad, preset *Drip Sidechain Pump* | existing; preset **new** |
| Fruity Delay 3 | **Delay** (synced, ping-pong, filtered feedback), preset *Drip Dotted Delay* | existing; preset **new** |
| Fruity Reeverb 2 | **Reverb** (preset *Drip Hall*), **Dattorro Reverb**, **Convolver** | existing; preset **new** |
| Chorus (Fruity Chorus) | **Drip Chorus** (modulated-delay chorus, opposite-phase stereo lines) | **new** (Werkstatt script) |
| Saturation / distortion (Fruity Fast Dist) | **Drip Saturator** (tanh waveshaper, normalised output) | **new** (Werkstatt script) |
| Bitcrusher / lo-fi | **Drip Bitcrusher** (sample hold + level quantization) | **new** (Werkstatt script) |
| Pitch correction (NewTone, Pitcher) | **Drip Tune** (YIN pitch correction, snaps to the project scale); the built-in **Drip Autotune** is the higher-quality option | **new** (Werkstatt script) |
| Phaser (Fruity Phaser) | **Drip Phaser** (four-stage phaser, LFO-swept notches) | **new** (Werkstatt script) |
| Tremolo (PanOMatic autopan) | **Drip Tremolo** (amplitude LFO, smooth sine to choppy near-square) | **new** (Werkstatt script) |
| Auto-wah (Love Philter) | **Drip Auto-Wah** (envelope-follower band-pass) | **new** (Werkstatt script) |
| Stereo widener (Fruity Stereo Enhancer) | **Drip Stereo Widener** (mid/side, 0 = mono, 2 = double sides) | **new** (Werkstatt script) |
| Default "trap" template | **New Drippy Beat** on the dashboard or in the Drippy Beats menu | **new** |
| Channel Rack | **Channel Rack / Step Sequencer** (`F6`, `⌘U`), see [step-sequencer.md](step-sequencer.md) | added in the previous release |

## What's new

### Drippy Trap Kit (FPC-style)

Nine sounds made from oscillators, noise and filters. Each one sits on its own Playfield pad:

| Pad (MIDI) | Sound | Notes |
|---|---|---|
| 36 | Drip Kick | pitch-swept sine plus a noise click |
| 37 | Drip 808 | long 808 tuned to C, with drive |
| 38 | Drip Snare | two tones plus band-passed noise |
| 39 | Drip Clap | four noise bursts plus a tail |
| 40 | Drip Rim | short click |
| 42 | Drip Closed Hat | six-square metallic hat; *exclusive*, so the open hat chokes it |
| 46 | Drip Open Hat | longer hat; *exclusive* |
| 47 | Drip Perc | pitched "drip" blip |
| 49 | Drip Crash | long metallic crash |

- The WAV files are in `packages/app/studio/public/drippy/kit/`, at 24-bit / 44.1 kHz.
- Run `node scripts/render-drippy-kit.mjs` to render them again.
- When the template runs, the studio synthesizes the same sounds and imports them into your sample library, so you
  can use them anywhere.

### Drip 808

An Apparat script: a sine with a pitch "punch", drive, a tone filter and FL-style slides.

| Knob | What it does |
|---|---|
| Punch | Pitch drop at the start of the note, in semitones |
| Decay | Length of the 808 tail |
| Drive | Saturation |
| Tone | Low-pass filter |
| Slide | Glide time |
| Always | On: every note glides from the previous one. Off: only overlapping notes glide |
| Release, Level | Note release and output level |

**Slides.** Make a note overlap the next one in the piano roll. The pitch glides to the new note and the envelope
keeps running, which is how FL's slide notes sound. When you let go of the later note while the earlier one is still
held, the pitch glides back to it.

### Tri-Osc

A three-oscillator synth, in the spirit of 3xOSC.

- **Each oscillator:** waveform (0 sine, 1 triangle, 2 saw, 3 square, 4 noise), coarse (±24 semitones), fine (±100
  cents) and level.
- **After the oscillators:** a resonant low-pass filter with an envelope amount, an amp ADSR and a volume control.
- **Voices:** 16, using polyBLEP anti-aliased oscillators.

### Drip SuperSaw

A lead and pad synth for supersaw sounds, in the spirit of Sytrus and Harmor.

- **Oscillators:** seven detuned saws per voice. Detune, Mix (centre against side voices) and Width (stereo) shape
  them.
- **Morph:** sweeps the wave from saw, through a hollow double-saw, to square. This works like a simple wavetable.
- **After the oscillators:** a resonant filter with an envelope amount and an ADSR.
- **Voices:** 10.

### Drip Pluck

A plucked-string synth, in the spirit of FL Keys and Plucked!. A burst of noise circulates in a tuned delay line (Karplus-Strong), so every note blooms like a plucked string and rings out on its own.

- **Bright:** how much of the highs survive each trip around the loop (1 = bright ring, 0 = dark and fast-fading).
- **Decay:** how long the ring lasts before it fades to silence.
- **Tone:** a low-pass filter on the output.
- **Level:** output level.
- **Voices:** 8, with voice stealing (the oldest voice is cut when a ninth note starts). Letting go of a note shortens the ring.

### Drippy preset pack

| Device | Preset |
|---|---|
| Vaporisateur | Drip Supersaw Lead, Drip Super Pad, Drip Pluck, Drip Sub 808 (mono glide) |
| Compressor | Drip Sidechain Pump (pick the kick in *Side Chain*) |
| Reverb | Drip Hall |
| Delay | Drip Dotted Delay (3/16) |
| Maximizer | Drip Limiter |
| Revamp | Drip Clean Low End |
| Compressor | Drip Drum Glue (gluey bus compression for drums) |
| Revamp | Drip Vocal Air (gentle air shelf on top, low cut underneath) |

- These presets are built into the app, so they work offline. They show up in the Library (Patches), in each device's
  preset pager and in Spotlight (`Shift+Enter`, then type "Drip").
- The Drippy scripts (Drip 808, Tri-Osc, Drip SuperSaw, Drip Pluck, Drip Keys, Drip Chorus, Drip Saturator, Drip Bitcrusher, Drip Tune, Drip Phaser, Drip Tremolo, Drip Auto-Wah, Drip Stereo Widener, Drip De-Esser) show up in Spotlight and in the *Community Scripts* browsers, as *Script by Drippy Beats*.

### Drip De-Esser and the Drippy Vocal chain

- **Drip De-Esser** is a Werkstatt script (openDAW has no stock de-esser). A state-variable high-pass splits off the
  "s" band, and an envelope follower turns down only that band when it jumps. The knobs are Freq (3–12 kHz, default
  6.5 kHz), Threshold, Range and Speed. It is listed under *Community → Drip De-Esser*.
- **Drippy Vocal** (the one-click button in Freestyle) adds Drip Vocal EQ (Revamp), Drip Vocal Comp (Compressor),
  the Drip De-Esser and Drip Autotune (key from the project, Follow on) to the vocal track, plus Vocal Reverb and
  Vocal Delay sends. Details are in [freestyle.md](freestyle.md).

### Drip Chorus, Drip Saturator, Drip Bitcrusher and Drip Tune

Four new Werkstatt scripts. They show up in Spotlight and in the device browser, as *Script by Drippy Beats*.

- **Drip Chorus** — classic modulated-delay chorus. Two delay lines, one per channel, wobble in opposite phase around a short base delay, so a lead, pad or vocal gets wide without losing its centre. Knobs: Rate, Depth, Feedback, Mix. At depth 0 it is a plain doubling delay.
- **Drip Saturator** — tape-style tanh saturator. Drive fattens 808s, drums and vocals, Tone tames the top end it adds, Mix blends the driven signal back with the dry one. The output is normalised, so turning the drive up does not turn the level up. Knobs: Drive, Tone, Mix, Level.
- **Drip Bitcrusher** — lo-fi bitcrusher. Holds each sample for `down` samples and quantizes the level to `bits`, for crunchy drums, chiptune leads and dusty melodies. At 16 bits and down 1 it passes the signal through untouched. Knobs: Bits, Down, Mix, Level.
- **Drip Tune** — basic pitch correction. Every 256 samples a YIN detector finds the sung pitch and snaps it to the nearest note of the scale (key 0 = C; scales: chromatic, major, minor, major pentatonic, minor pentatonic, blues, dorian, mixolydian), gliding a two-tap delay-line pitch shifter there. Speed 1 is the hard robotic snap; low values sound natural. For the best quality use the built-in Drip Autotune; this one is small, readable and hackable. Knobs: Key, Scale, Amount, Speed, Mix.

### Drip Phaser, Drip Tremolo, Drip Auto-Wah, Drip Stereo Widener and Drip Keys

Five more Werkstatt scripts and one more Apparat instrument. They show up in Spotlight and in the device browser, as *Script by Drippy Beats*.

- **Drip Phaser** — classic four-stage phaser. An LFO sweeps four all-pass stages in series, so a slow whoosh rides over pads, keys and guitars. Feedback sharpens the notches; at depth 0 it is a plain passthrough. Knobs: Rate, Depth, Feedback, Mix.
- **Drip Tremolo** — amplitude tremolo. An LFO rides the volume up and down, for pulsing keys, choppy guitars and wobbling pads. Shape morphs the wave from a smooth sine (0) to a choppy near-square (1); at depth 0 the level never moves. Knobs: Rate, Depth, Shape, Mix, Level.
- **Drip Auto-Wah** — envelope-follower auto-wah. The louder you play, the higher a resonant band-pass sweeps, for funky guitars, clav-style keys and talking bass. Sensitivity sets how hard the envelope pushes the filter; at sensitivity 0 it sits still on the base frequency. Knobs: Sensitivity, Base, Resonance, Mix, Level.
- **Drip Stereo Widener** — mid/side stereo widener. Turns up the side signal against the middle, so a pad, keys or mix bus gets wider without touching the centre. Width 1 leaves the stereo image alone, 0 collapses it to mono, 2 doubles the sides. Knobs: Width, Mix, Level.
- **Drip Keys** — Rhodes-style electric piano. Each note is a sine fundamental with a fast-decaying inharmonic "tine" partial an octave and a bit above it, so a soft touch sounds mellow and a hard hit rings with a bell. Knobs: Decay, Bell, Tone, Level. Voices: 8, with voice stealing (the oldest voice is cut when a ninth note starts). Letting go of a note fades it out in about 0.12 s.

### Drippy Trap Starter (default template)

**New Drippy Beat** (on the dashboard, or *Drippy Beats menu → New Drippy Trap Beat*) builds a 140 bpm project and
opens straight into the Channel Rack.

![Trap template in the Channel Rack](../../assets/drippy-beats/trap-template.png)

| Track | Instrument | What is on it |
|---|---|---|
| Drip Kit | Playfield with the Drippy Trap Kit | A 16-step trap pattern |
| Drip 808 | Drip 808 | Slides; a Compressor sidechained from the kick so the 808 ducks |
| Drip SuperSaw | Drip SuperSaw pad | Sidechain pump from the kick, Revamp high-pass, reverb send |
| Tri-Osc | Tri-Osc lead | Delay and reverb sends |
| Drip Reverb, Drip Delay | — | Send (aux) tracks |
| Master | — | Maximizer |

The template sets the project key to **C minor**, which Drip Autotune follows.

## How it is built

- **No engine changes.**
  - The instruments are Apparat scripts and the effects are Werkstatt scripts: JavaScript DSP that openDAW runs in the audio worklet. They live in
    `packages/app/studio/src/ui/logic/drippy/*.js`.
  - The template is a studio script, written against openDAW's public scripting API, in `trap-template.js`.
  - `DrippyContent.ts` lists the scripts next to the community scripts, so they work offline.
  - `DrippyPresets.ts` builds the presets in memory and lists them next to the cloud presets.
- **Undo and saving.** Everything is ordinary project data: you can undo it, and it is saved with the project.

## Sample licensing

- **Drippy Trap Kit:** original synthesized sounds, dedicated to the public domain under
  [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). See
  [`packages/app/studio/public/drippy/kit/LICENSE.md`](../../packages/app/studio/public/drippy/kit/LICENSE.md). No
  third-party samples are used.
- **Code:** the synthesis code, the instruments, the template and the presets are part of Drippy Beats and licensed
  AGPL-3.0-or-later, like openDAW.
- **Other sounds:** openDAW's own cloud samples and presets keep their own terms. Drippy Beats does not bundle them.

## Limitations

- **The slide flag is note overlap.** There is no separate slide flag on notes, because that would mean changing the
  saved note format. Overlapping notes slide on the Drip 808 and on the *Drip Sub 808* preset (Vaporisateur, mono
  mode).
- **Script instruments run on the audio thread.** Drip 808, Tri-Osc, Drip SuperSaw, Drip Pluck and Drip Keys are JavaScript. They cost more
  CPU than the built-in Rust devices; Drip SuperSaw with 10 voices is the heaviest.
- **Script knobs have no presets.** Their sound is set in the script and by their knobs.
- **Effect presets do not save a sidechain source.** After loading *Drip Sidechain Pump*, pick the kick in *Side
  Chain* yourself. The template wires it up for you.
- **The Chop dialog was not re-tested headless.** It is unchanged from openDAW.
