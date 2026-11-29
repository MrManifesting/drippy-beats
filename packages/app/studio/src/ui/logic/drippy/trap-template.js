// Drippy Trap Starter: the default Drippy Beats template.
// Builds a 140 bpm trap project with the Drippy Trap Kit (synthesized, CC0), the Drip 808 with slides,
// a sidechained SuperSaw pad, a Tri-Osc lead, reverb and delay sends and a limiter on the master.
// Expects DrippyKit (kit-dsp.js) and DRIP_808_CODE, DRIP_SUPERSAW_CODE, TRI_OSC_CODE to be defined before it.
const project = openDAW.newProject("Drippy Trap Beat")
project.bpm = 140
// the beat is in C minor: autotune on a freestyle vocal follows this key
project.keyTrack.root = 0
project.keyTrack.scale = 0b010110101101
const step = PPQN.SemiQuaver
const bar = PPQN.Bar

// ---- samples: reuse the kit if it was imported before, else synthesize it
const existing = await openDAW.listSamples()
const kitSamples = []
for (const pad of DrippyKit) {
    let sample = existing.find(entry => entry.name === pad.name)
    if (!sample) {
        const rendered = pad.render(44100)
        const audio = AudioData.create(44100, rendered.length, 1)
        audio.frames[0].set(rendered)
        sample = await openDAW.addSample(audio, pad.name)
    }
    kitSamples.push({pad, sample})
}

// ---- sends
const reverb = project.addAuxUnit({label: "Drip Reverb", volume: -4})
reverb.addAudioEffect("Reverb", {decay: 0.72, preDelay: 0.03, damp: 0.45, wet: 0, dry: -60})
const delay = project.addAuxUnit({label: "Drip Delay", volume: -6})
delay.addAudioEffect("Delay", {delay: 13, feedback: 0.38, filter: -0.35, wet: 0, dry: -60})

// ---- the trap kit
const kit = project.addInstrumentUnit("Playfield", {label: "Drip Kit", volume: -3})
const slots = {}
for (const {pad, sample} of kitSamples) {
    slots[pad.name] = kit.instrument.addSample(sample, {note: pad.note, exclude: pad.exclude === true})
}
slots["Drip Closed Hat"].volume = -5
slots["Drip Open Hat"].volume = -7
slots["Drip Perc"].volume = -9
slots["Drip Crash"].volume = -10
slots["Drip Rim"].volume = -6
const drums = kit.noteTracks[0].addRegion({position: 0, duration: bar * 8, loopDuration: bar, label: "Pattern 1", hue: 200})
const hit = (pad, steps, velocity) => steps.forEach((s, i) => drums.addEvent({
    position: s * step, duration: step, pitch: DrippyKit.find(p => p.name === pad).note,
    velocity: Array.isArray(velocity) ? velocity[i] : velocity
}))
hit("Drip Kick", [0, 7, 10], [1, 0.8, 0.95])
hit("Drip Snare", [8], 0.85)
hit("Drip Clap", [8], 1)
hit("Drip Closed Hat", [0, 2, 4, 6, 8, 10, 12, 13, 14, 15], [0.9, 0.6, 0.85, 0.6, 0.9, 0.6, 0.8, 0.5, 0.65, 0.5])
hit("Drip Open Hat", [11], 0.6)
hit("Drip Perc", [5, 13], [0.5, 0.4])

// ---- Drip 808 with slides (overlapping notes glide)
const bass = project.addInstrumentUnit("Apparat", {label: "Drip 808", volume: -5})
bass.instrument.code = DRIP_808_CODE
const bassDuck = bass.addAudioEffect("Compressor", {threshold: -24, ratio: 4, attack: 1, release: 90, automakeup: false})
bassDuck.sideChain = slots["Drip Kick"]
const bassRegion = bass.noteTracks[0].addRegion({position: 0, duration: bar * 8, loopDuration: bar * 2, label: "808", hue: 20})
const bassNotes = [
    // [step, length in steps, pitch]  overlaps make slides
    [0, 6, 36], [7, 3, 36], [10, 4, 36], [13, 3, 43],
    [16, 6, 39], [23, 3, 39], [26, 4, 34], [29, 3, 31]
]
bassNotes.forEach(([s, length, pitch]) => bassRegion.addEvent({position: s * step, duration: length * step, pitch, velocity: 0.95}))

// ---- SuperSaw pad, pumping from the kick
const pad = project.addInstrumentUnit("Apparat", {label: "Drip Pad", volume: -15})
pad.instrument.code = DRIP_SUPERSAW_CODE
const pump = pad.addAudioEffect("Compressor", {threshold: -32, ratio: 10, attack: 0.5, release: 160, automakeup: false, makeup: 4})
pump.sideChain = slots["Drip Kick"]
const padEq = pad.addAudioEffect("Revamp")
padEq.highPass.enabled = true
padEq.highPass.frequency = 220
pad.addSend(reverb, {amount: -8})
const padRegion = pad.noteTracks[0].addRegion({position: 0, duration: bar * 8, loopDuration: bar * 2, label: "Pad", hue: 280})
const chords = [[60, 63, 67, 70], [56, 60, 63, 67]]
chords.forEach((chord, i) => chord.forEach(pitch => padRegion.addEvent({position: i * bar, duration: bar, pitch, velocity: 0.7})))

// ---- Tri-Osc lead
const lead = project.addInstrumentUnit("Apparat", {label: "Tri-Osc Lead", volume: -16})
lead.instrument.code = TRI_OSC_CODE
lead.addSend(delay, {amount: -6})
lead.addSend(reverb, {amount: -12})
const leadRegion = lead.noteTracks[0].addRegion({position: 0, duration: bar * 8, loopDuration: bar * 2, label: "Lead", hue: 140})
const melody = [[0, 75], [3, 74], [6, 72], [10, 70], [12, 72], [16, 75], [19, 77], [22, 79], [26, 77], [28, 75]]
melody.forEach(([s, pitch]) => leadRegion.addEvent({position: s * step, duration: step * 2, pitch, velocity: 0.8}))

// ---- master
project.output.addAudioEffect("Maximizer", {threshold: -2})
project.loop.from = 0
project.loop.to = bar * 4
project.loop.enabled = true
project.openInStudio()
