# Sampling: split stems, chop and stretch

The **🎛 Samples** button in the header opens the **Sample Lab**. It has two pages:

- **✂️ Split stems** pulls a song apart into drums, bass, vocals and other.
- **🔪 Chop & stretch** finds a sample's tempo and key, stretches it to your beat, and chops it into drum pads.

Everything runs in your browser. No audio is uploaded anywhere.

![The Sample Lab chopping a loop on its hits](../../assets/drippy-beats/sample-lab-chop.png)

## Split stems

openDAW ships an AI stem separator (Neural Demux: htdemucs v4, exported to ONNX). The Sample Lab wraps it in a
flow you can trust with a real song:

1. **Pick the source.** Use a region from your project, or press **📂 Choose a song…** for a wav, mp3, flac or m4a.
   You can also right-click an audio region and choose **Split Stems...**. The dashboard's **Split Stems** button
   and *Import → Split Stems (Neural Demux)...* open the same page.
2. **Tick the stems** you want. Untick everything but **Vocals** for an acapella; untick **Vocals** for an
   instrumental.
3. **Read the cost before you start.** The box under the options always shows:
   - the **one-time download** (about 290 MB for either model; on GitHub Pages it comes from the same files on Hugging Face, checked against openDAW's SHA-256), or
     "Model already downloaded";
   - the **memory** it needs. This is roughly 1.4 GB for a short song and grows with the length; it turns red when
     it is more than your device reports;
   - a **length warning** past 6 minutes, and a red one past 12 minutes (likely to run out of memory: trim first);
   - the **time** it takes on the engine you picked.
4. **Engine.**
   - *Auto* uses the graphics card (WebGPU) when the browser offers a usable one, and the processor (CPU) otherwise.
   - If the graphics card fails while it runs, the split finishes on the CPU by itself.
   - *Processor (CPU)* works everywhere. Playback pauses while it runs so the audio doesn't stutter.
5. **✂️ Split stems.** The progress bar shows each stage, with the time left while splitting:
   *Reading audio → Downloading model → Loading model → Splitting → Adding tracks*.
   **Cancel** stops it at any point and adds nothing.

The stems arrive on new tracks named "*song* · Drums", "· Bass", "· Vocals" and "· Other", colour-coded. When the
source was a region, they copy its position, trim, gain and warp markers, so they line up exactly. The original
region is muted (untick **Mute the original region** to keep it playing). **Ctrl+Z** removes all the stems and
unmutes the original in one step.

![Splitting with progress, time left and cancel](../../assets/drippy-beats/split-stems-progress.png)

**How long it takes.** The box measured about 1.1× the song length on the CPU (8 cores, no GPU). For example, a
16-second clip took 17 s once the model was cached. A graphics card is typically several times faster.

## Chop & stretch

1. **Pick a sample.** Choose any audio region, or press **📂 Import a sample…** to put one on a new audio track. You
   can also right-click a region and choose **Chop & Stretch...**.
2. **Tempo and key** are read straight away:
   - **Tempo:** openDAW measures it when the file is imported, and we estimate it when it didn't. If it reads double
     or half, press **½** or **×2**, or type it.
   - **Key:** major or minor, read from the notes we hear. Drums and noise have no clear key, so "not sure" is shown
     then; change it by ear.
   - **The line below compares it with your beat,** for example "Stretch ×1.52, key +3 semitones to fit".
3. **⏩ Stretch to *n* BPM.**
   - From then on the region follows the project tempo, even when you change it later.
   - A loop that is within 1% of whole beats lands exactly on them.
   - *Drums & loops* keeps hits sharp (openDAW's transient time-stretch). *Melodic* is smoother (Signalsmith) and
     can transpose.
   - Tick **Also move to the project key** to shift it by the fewest semitones: a relative major or minor counts as
     a match.
   - One undo step.
4. **🔪 Chop into pads.**
   - Cut **on hits** (transients, with a sensitivity slider), **on the beat grid** (1/16 note up to a bar), or into
     **equal slices**. At most 16 slices; when there are more hits, the strongest are kept.
   - The waveform shows the slice points as you change the settings.
   - Chop makes a new drum-machine (Playfield) track with one pad per slice, starting at C1. Every pad plays the
     same file between its slice points, and pads cut each other off like a real chop.
   - It also writes a pattern that replays the slices in their original rhythm, so the beat sounds right at your
     tempo straight away.
   - Then it opens the **Channel Rack**, where you can flip the pattern.
   - **Tune pads to the project key** retunes every pad.

![A loop chopped into 16 pads with a replay pattern](../../assets/drippy-beats/chop-into-pads.png)

## On import

Whenever you import audio anywhere else (drag and drop, the library, *Import → Audio Files...*), a small card
appears at the bottom left. It shows the tempo and key, with **⏩ Stretch to *n*** and **🔪 Chop…** buttons when the
sample is on the timeline. **Don't show** turns the card off. Imports made by the Sample Lab itself stay quiet.

![The import card](../../assets/drippy-beats/sample-import-card.png)

## Limits

- **Stem quality** is htdemucs v4's. It is strong on drums, bass and vocals, but reverb tails and backing vocals
  can bleed between stems. Synthetic voices may land in *Other*.
- **The 12-minute limit is advice, not a rule.** Memory depends on the browser and the device. Chrome reports
  device memory only up to 8 GB, so the red warning there is a rough guide.
- **The WebGPU label** means the graphics card was *requested*. openDAW's inference worker always lists the CPU as a
  backup, so a browser that can't run the model on its GPU quietly runs it on the CPU instead (slower, same result).
- **Tempo detection** is solid on steady loops. Rubato or beat-less material has no single tempo: type it.
  Double/half readings are common, which is what ½ and ×2 are for.
- **Key detection** compares the notes against major/minor profiles (Krumhansl). It does not know modes, and it
  says "not sure" on drums.
- **Chop pads** reuse one file. The Channel Rack therefore shows the sample name on every row rather than "Slice 1,
  2, …", and the pad view shows note names.
- **Transposing a stretched region** uses the Melodic (Signalsmith) mode; the Drums & loops mode can't transpose.

## Where it lives

| File | What it does |
|---|---|
| `ui/logic/sampling/SampleLab.ts/.sass` | The panel, both pages, the waveform preview |
| `ui/logic/sampling/StemSplitter.ts` | Split flow on `@opendaw/lib-inference`: stages, cancel, WebGPU → CPU retry, placing stems (one undo step) |
| `ui/logic/sampling/StemPlanner.ts` | Download / memory / time estimates and warnings, engine choice, time left |
| `ui/logic/sampling/SampleAnalysis.ts` | Onsets (spectral flux), tempo (onset autocorrelation), key (chroma + Krumhansl) |
| `ui/logic/sampling/ChopPlanner.ts` | Slices from hits / grid / equal parts, replay pattern, tempo octave and key-shift maths |
| `ui/logic/sampling/SampleTools.ts` | Stretch to project tempo (warp markers), chop to Playfield pads |
| `ui/logic/sampling/SampleImportWatcher.ts` | The card on import |
| `service/NeuralDemux.tsx` | The old entry points now open the Sample Lab |
