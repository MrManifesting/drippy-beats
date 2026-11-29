// Drippy Vocal: a one-click vocal chain for a freestyle track (Drippy Beats, AGPL-3.0-or-later).
// Expects VOCAL_LABEL and DEESSER_CODE to be defined before this script.
const project = await openDAW.getProject()
const vocal = project.findAudioUnit(VOCAL_LABEL)
if (vocal === null) throw new Error(`No track named "${VOCAL_LABEL}"`)
// a second click replaces the chain instead of stacking it
for (const effect of [...vocal.audioEffects]) {
    if (typeof effect.label === "string" && effect.label.startsWith("Drip ")) effect.remove()
}
// 1. Clean: high-pass the rumble, scoop mud, add presence and air
const eq = vocal.addAudioEffect("Revamp", {
    highPass: {enabled: true, frequency: 90, order: 2, q: 0.7},
    lowBell: {enabled: true, frequency: 280, gain: -2.5, q: 1.2},
    midBell: {enabled: true, frequency: 3200, gain: 2, q: 0.9},
    highShelf: {enabled: true, frequency: 10000, gain: 2.5}
})
eq.label = "Drip Vocal EQ"
// 2. Level: firm compression so every word sits on the beat
const comp = vocal.addAudioEffect("Compressor", {threshold: -20, ratio: 4, attack: 3, release: 80, knee: 6, automakeup: true})
comp.label = "Drip Vocal Comp"
// 3. De-ess: split-band "s" tamer
const deesser = vocal.addAudioEffect("Werkstatt")
deesser.code = DEESSER_CODE
deesser.label = "Drip De-Esser"
// 4. Tune: autotune locked to the project key
const masks = {2741: 1, 1453: 2, 661: 3, 1193: 4, 1257: 5, 1709: 6, 1717: 7}
const key = project.keyTrack
const tune = vocal.addAudioEffect("Autotune", {
    scaleKey: key.root, scale: masks[key.scale] ?? 0, amount: 1, retune: 0.8, smooth: 0.4, follow: true
})
tune.label = "Drip Autotune"
// 5. Space: reverb and delay on their own aux tracks, fed by sends
let reverb = project.findAudioUnit("Vocal Reverb")
if (reverb === null) {
    reverb = project.addAuxUnit({label: "Vocal Reverb", volume: -6})
    reverb.addAudioEffect("Reverb", {decay: 0.6, preDelay: 0.02, damp: 0.55, wet: 0, dry: -60})
}
let delay = project.findAudioUnit("Vocal Delay")
if (delay === null) {
    delay = project.addAuxUnit({label: "Vocal Delay", volume: -8})
    delay.addAudioEffect("Delay", {delay: 13, feedback: 0.3, filter: -0.4, wet: 0, dry: -60})
}
if (!vocal.sends.some(send => send.target === reverb)) vocal.addSend(reverb, {amount: -10})
if (!vocal.sends.some(send => send.target === delay)) vocal.addSend(delay, {amount: -16})
project.openInStudio()
