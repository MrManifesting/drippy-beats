// @label Tri-Osc
// Drippy Beats original three-oscillator synth. Each oscillator: waveform (0 sine, 1 triangle, 2 saw, 3 square, 4 noise),
// coarse tune in semitones, fine tune in cents and level. A resonant low-pass filter with its own envelope follows.
// @group Osc1 orange
// @param osc1Wave 2 0 4 int
// @param osc1Coarse 0 -24 24 int st
// @param osc1Fine 0 -100 100 linear ct
// @param osc1Level 0.8
// @group Osc2 yellow
// @param osc2Wave 3 0 4 int
// @param osc2Coarse -12 -24 24 int st
// @param osc2Fine 7 -100 100 linear ct
// @param osc2Level 0.5
// @group Osc3 cream
// @param osc3Wave 0 0 4 int
// @param osc3Coarse -24 -24 24 int st
// @param osc3Fine 0 -100 100 linear ct
// @param osc3Level 0.3
// @group Filter blue
// @param filterCutoff 3200 40 18000 exp Hz
// @param filterResonance 0.25
// @param filterEnvelope 0.4
// @group Amp green
// @param ampAttack 0.004 0.001 4 exp s
// @param ampDecay 0.3 0.005 4 exp s
// @param ampSustain 0.7
// @param ampRelease 0.25 0.005 6 exp s
// @param volume 0.5
const VOICES = 16
const OSCS = 3
function polyBlep(t, dt) {
    if (t < dt) {t /= dt; return t + t - t * t - 1}
    if (t > 1 - dt) {t = (t - 1) / dt; return t * t + t + t + 1}
    return 0
}
class Processor {
    p = {
        osc1Wave: 2, osc1Coarse: 0, osc1Fine: 0, osc1Level: 0.8,
        osc2Wave: 3, osc2Coarse: -12, osc2Fine: 7, osc2Level: 0.5,
        osc3Wave: 0, osc3Coarse: -24, osc3Fine: 0, osc3Level: 0.3,
        filterCutoff: 3200, filterResonance: 0.25, filterEnvelope: 0.4,
        ampAttack: 0.004, ampDecay: 0.3, ampSustain: 0.7, ampRelease: 0.25, volume: 0.5
    }
    voices = []
    noise = 22222
    constructor() {
        for (let i = 0; i < VOICES; i++) {
            this.voices.push({active: false, id: -1, pitch: 60, cent: 0, velocity: 0, gate: false, stage: 0, env: 0,
                age: 0, phases: new Float64Array(OSCS), tri: new Float64Array(OSCS), low: 0, band: 0})
        }
    }
    paramChanged(label, value) {this.p[label] = value}
    noteOn(pitch, velocity, cent, id) {
        let voice = this.voices.find(v => !v.active)
        if (!voice) {voice = this.voices.reduce((a, b) => (a.age > b.age ? a : b))}
        voice.active = true; voice.id = id; voice.pitch = pitch; voice.cent = cent; voice.velocity = velocity
        voice.gate = true; voice.stage = 0; voice.age = 0
        if (voice.env < 0.001) {voice.low = 0; voice.band = 0; voice.phases.fill(0); voice.tri.fill(0)}
    }
    noteOff(id) {for (const v of this.voices) {if (v.active && v.id === id) {v.gate = false; v.stage = 3}}}
    reset() {for (const v of this.voices) {if (v.active) {v.gate = false; v.stage = 4}}}
    #random() {
        this.noise = (this.noise * 1664525 + 1013904223) >>> 0
        return this.noise / 2147483648 - 1
    }
    process(output, block) {
        const [outL, outR] = output
        const p = this.p
        const waves = [p.osc1Wave, p.osc2Wave, p.osc3Wave]
        const levels = [p.osc1Level, p.osc2Level, p.osc3Level]
        const ratios = [
            Math.pow(2, (p.osc1Coarse + p.osc1Fine / 100) / 12),
            Math.pow(2, (p.osc2Coarse + p.osc2Fine / 100) / 12),
            Math.pow(2, (p.osc3Coarse + p.osc3Fine / 100) / 12)]
        const attackStep = 1 / (p.ampAttack * sampleRate)
        const decayCoef = Math.exp(-1 / (p.ampDecay * sampleRate))
        const releaseCoef = Math.exp(-1 / (p.ampRelease * sampleRate))
        const fastCoef = Math.exp(-1 / (0.005 * sampleRate))
        const k = 2 - 1.96 * p.filterResonance
        for (const v of this.voices) {
            if (!v.active) {continue}
            const base = 440 * Math.pow(2, (v.pitch - 69 + v.cent / 100) / 12)
            for (let s = block.s0; s < block.s1; s++) {
                if (v.stage === 0) {v.env += attackStep; if (v.env >= 1) {v.env = 1; v.stage = 1}}
                else if (v.stage === 1) {v.env = p.ampSustain + (v.env - p.ampSustain) * decayCoef}
                else if (v.stage === 3) {v.env *= releaseCoef}
                else if (v.stage === 4) {v.env *= fastCoef}
                let sum = 0
                for (let o = 0; o < OSCS; o++) {
                    const level = levels[o]
                    if (level <= 0) {continue}
                    const dt = Math.min(0.49, base * ratios[o] / sampleRate)
                    let t = v.phases[o] + dt
                    if (t >= 1) {t -= 1}
                    v.phases[o] = t
                    let x
                    switch (waves[o]) {
                        case 0: x = Math.sin(2 * Math.PI * t); break
                        case 1: {
                            let sq = (t < 0.5 ? 1 : -1) + polyBlep(t, dt) - polyBlep((t + 0.5) % 1, dt)
                            v.tri[o] = dt * sq * 4 + (1 - dt * 0.05) * v.tri[o]
                            x = v.tri[o]
                            break
                        }
                        case 2: x = 2 * t - 1 - polyBlep(t, dt); break
                        case 3: x = (t < 0.5 ? 1 : -1) + polyBlep(t, dt) - polyBlep((t + 0.5) % 1, dt); break
                        default: x = this.#random()
                    }
                    sum += x * level
                }
                const cutoff = Math.min(18000, p.filterCutoff * Math.pow(2, p.filterEnvelope * 5 * v.env))
                const g = Math.tan(Math.PI * Math.min(cutoff, sampleRate * 0.45) / sampleRate)
                const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2
                const v3 = sum - v.low
                const v1 = a1 * v.band + a2 * v3
                const v2 = v.low + a2 * v.band + a3 * v3
                v.band = 2 * v1 - v.band
                v.low = 2 * v2 - v.low
                const sample = v2 * v.env * v.velocity * p.volume * 0.35
                outL[s] += sample
                outR[s] += sample
            }
            v.age++
            if (v.stage >= 3 && v.env < 0.0001) {v.active = false; v.env = 0}
        }
    }
}
