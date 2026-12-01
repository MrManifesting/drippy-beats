# Freestyle to song

Three clicks in the Freestyle drawer turn a few freestyle passes over a loop into an arranged song.

1. **Auto comp**: picks the best take for every bar.
2. **Vocal chain presets**: one click puts a full chain on the vocal track, in one of five styles.
3. **🎼 Make it a song**: copies the loop into Intro, Verse, Hook, Verse, Hook and Outro, with parts dropping in
   and out.

*Help → Walkthroughs → Freestyle to song* shows it in the app.

## Auto comp, per bar

<p align="center"><img src="../../assets/drippy-beats/auto-comp.png" width="900" alt="Auto comp per bar"/></p>

For every bar of the loop, each take is measured offline (`FreestyleSession.barStats`):

- loudness (RMS);
- peak level;
- the share of clipped samples;
- how much of the bar has a voice in it (16 short blocks, counted when above about −40 dBFS);
- whether the take recorded that bar at all.

`AutoComp.ts` scores each take in each bar:

- **Words**: the share of the bar with voice in it.
- **Level**: points off when a take is much quieter than the loudest one (probably off-mic).
- **Clipping**: a heavy penalty.
- **Recency**: a tiny bonus for later takes, which are usually tighter.

A Viterbi pass then chooses one take per bar with a small cost for every switch, so the comp has few cuts. Bars where
nobody sang stay empty.

The result is written as ordinary comp slices (the same *Comp · Take N* regions as manual comping, with short fades).
Hover the grid to read why each bar was picked; swipe a row to overrule it. One undo removes it.

## Vocal chain presets

Pick a preset, then press **✨ Apply vocal chain**. Applying another preset replaces the chain instead of stacking.
The preset you applied is saved in the project.

| Preset | EQ | Compressor | Tuning | Sends (reverb / delay) |
|---|---|---|---|---|
| ✨ Drippy Vocal | HP 90 Hz, −2.5 dB mud, +2 presence, +2.5 air | −20 dB, 4:1 | Autotune 100 %, retune 0.8 | −10 / −16 dB |
| 🤖 Hard Tune (trap) | HP 110 Hz, brighter | −24 dB, 6:1 | Autotune 100 %, retune 1.0, smooth 0 | −14 / −11 dB |
| 🌙 Smooth (R&B) | HP 80 Hz, airy | −18 dB, 3:1, slow | Autotune 55 %, retune 0.35 | −7 / −20 dB |
| 📞 Ad-libs (phone) | band-limited 450 Hz to 4.2 kHz | −28 dB, 8:1 | **Drip Tune (JS)** 100 %, speed 0.95 | −16 / −10 dB |
| 🎙 Raw (no tune) | HP 80 Hz | −18 dB, 3:1 | none | −14 / −24 dB |

Every preset includes the **Drip De-Esser**, a JS Werkstatt device (`drippy/drip-deesser.js`), with its own
frequency, threshold, range and speed settings.

### Drip Tune: basic pitch correction in plain JS

`drippy/drip-tune.js` is a Werkstatt script. It is also in the Library under *Community → Drip Tune*.

1. Every 256 samples, a **YIN** detector runs on a 4× decimated copy of the voice and finds the sung pitch
   (70–900 Hz).
2. The pitch is snapped to the nearest note of the key and scale (taken from the project key when the chain adds it).
3. The pitch is glided there (*speed* 1 is the hard robotic snap) with a **two-tap delay-line pitch shifter**
   (2048-sample window, sin² crossfade).

Its controls are Key, Scale, Amount, Speed and Mix. The unit tests feed it sine tones:

- 450 Hz is pulled to 440 Hz in A minor.
- 285 Hz is snapped to D (293.7 Hz) in C major.
- In-key notes and amount 0 are left alone.
- Mix 0 passes the dry signal bit for bit.

openDAW's built-in **Autotune** sounds better, so the other presets use it. Drip Tune is small, readable and easy to
hack, and gives the ad-lib preset its crunchy character.

## Make it a song

<p align="center"><img src="../../assets/drippy-beats/make-it-a-song.png" width="900" alt="Make it a song"/></p>

`SongArranger.ts` takes everything that plays inside the Freestyle loop:

- note clips, including the part of a longer pattern clip that falls inside the loop;
- audio regions that sit inside the loop;
- the vocal comp, or the unmuted takes when there is no comp.

It then copies them into sections:

| Section | Bars | Plays |
|---|---|---|
| Intro | 4 | melody and pads only |
| Verse 1 / Verse 2 | 8 | drums, 808, melody (no vocal, so new verses can go there) |
| Hook | 8 | everything, including the comp |
| Bridge (from markers) | 4 | melody and vocal |
| Outro | 4 | melody and drums |

- **Bars are rounded to whole loops.** A 3-bar loop gives 3-, 6- and 9-bar sections.
- **Where the song goes.** By default it is added after the last region in the project, with coloured markers for
  each section. To set your own structure, double-click the marker lane and name markers *Intro*, *Verse*,
  *Hook* / *Chorus* / *Drop*, *Bridge* / *Break* or *Outro*. Make it a song then fills those sections in place, and
  each one runs until the next marker.
- **Which part is which.** Drums are the Playfield kit or tracks named kick, snare, hat, perc and so on. Bass is any
  track named 808, bass or sub. Freestyle vocal tracks are the vocal. Everything else counts as melody.
- **Linked clips.** Note clips are linked copies of the loop's pattern, like FL pattern clips: editing the pattern
  edits every copy. Audio is copied.
- **Overlaps.** They are resolved with openDAW's normal overlap rules.
- **Undo.** The whole song, markers included, is one undo step. The timeline zooms out to show the song.

## Tests

- `AutoComp.test.ts` (6): bars with dropped words lose; clipped bars are never chosen when a clean one exists; few
  cuts; empty and unrecorded bars; level scoring; spreading picks over the cells.
- `DripTune.test.ts` (4): the pitch tests above.
- `SongArranger.test.ts` (5): section names, rounding, the default plan, marker plans, who plays where.
- End to end with the fake microphone (`fs-song.mjs`, 16 checks): three takes; a per-bar auto comp with reasons;
  five presets; Hard Tune, then Ad-libs swapping in the JS Drip Tune without stacking; no script errors; markers and
  linked copies; the comp in both hooks (9×); one undo removes it all; walkthroughs listed; the tooltip.

## Limits

- Auto comp judges level, words and clipping. It doesn't hear lyrics, timing or pitch. Always listen and swipe to fix.
- Drip Tune is basic: one voice, with no formant preservation (big shifts sound chipmunky) and about 43 ms of
  shifter latency. Breaths and noise can make it warble; lower *Amount* or use Autotune.
- Make it a song copies what is in the loop. Automation is not copied. Audio regions that cross the loop edges are
  skipped (note clips are trimmed).
