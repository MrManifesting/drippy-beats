// @label Drip SuperSaw
// Drippy Beats original supersaw lead and pad synth: seven detuned oscillators per voice, spread in stereo, with a
// wave morph from saw through a hollow double-saw to a square (a simple wavetable sweep) and a resonant filter.
// @group Saw orange
// @param sawDetune 0.35
// @param sawMix 0.7
// @param sawWidth 0.9
// @param sawMorph 0
// @group Filter blue
// @param filterCutoff 5200 60 18000 exp Hz
// @param filterResonance 0.15
// @param filterEnvelope 0.25
// @group Amp green
// @param ampAttack 0.01 0.001 6 exp s
// @param ampDecay 0.6 0.005 6 exp s
// @param ampSustain 0.75
// @param ampRelease 0.5 0.005 8 exp s
// @param volume 0.5
const VOICES = 10
const SAWS = 7
const SPREAD = [-1, -0.62, -0.31, 0, 0.29, 0.6, 0.97]
const PAN = [-1, 0.66, -0.33, 0, 0.33, -0.66, 1]
function polyBlep(t, dt) {
    if (t < dt) {t /= dt; return t + t - t * t - 1}
    if (t > 1 - dt) {t = (t - 1) / dt; return t * t + t + t + 1}
    return 0
}
class Processor {
    p = {
        sawDetune: 0.35, sawMix: 0.7, sawWidth: 0.9, sawMorph: 0,
        filterCutoff: 5200, filterResonance: 0.15, filterEnvelope: 0.25,
        ampAttack: 0.01, ampDecay: 0.6, ampSustain: 0.75, ampRelease: 0.5, volume: 0.5
    }
    voices = []
    seed = 12345
    constructor() {
        for (let i = 0; i < VOICES; i++) {
            this.voices.push({active: false, id: -1, pitch: 60, cent: 0, velocity: 0, gate: false, stage: 0, env: 0, age: 0,
                phases: new Float64Array(SAWS), lowL: 0, bandL: 0, lowR: 0, bandR: 0})
        }
    }
    paramChanged(label, value) {this.p[label] = value}
    noteOn(pitch, velocity, cent, id) {
        let voice = this.voices.find(v => !v.active)
        if (!voice) {voice = this.voices.reduce((a, b) => (a.age > b.age ? a : b))}
        voice.active = true; voice.id = id; voice.pitch = pitch; voice.cent = cent; voice.velocity = velocity
        voice.gate = true; voice.stage = 0; voice.age = 0
        if (voice.env < 0.001) {
            for (let i = 0; i < SAWS; i++) {
                this.seed = (this.seed * 1664525 + 1013904223) >>> 0
                voice.phases[i] = this.seed / 4294967296 // free-running phases, like an analog supersaw
            }
            voice.lowL = voice.bandL = voice.lowR = voice.bandR = 0
        }
    }
    noteOff(id) {for (const v of this.voices) {if (v.active && v.id === id) {v.gate = false; v.stage = 3}}}
    reset() {for (const v of this.voices) {if (v.active) {v.gate = false; v.stage = 4}}}
    process(output, block) {
        const [outL, outR] = output
        const p = this.p
        const detune = Math.pow(p.sawDetune, 2) * 0.12 // up to +-12% (about two semitones)
        const centerGain = 1 - p.sawMix * 0.6, sideGain = p.sawMix
        const attackStep = 1 / (p.ampAttack * sampleRate)
        const decayCoef = Math.exp(-1 / (p.ampDecay * sampleRate))
        const releaseCoef = Math.exp(-1 / (p.ampRelease * sampleRate))
        const fastCoef = Math.exp(-1 / (0.005 * sampleRate))
        const k = 2 - 1.96 * p.filterResonance
        const morph = p.sawMorph
        for (const v of this.voices) {
            if (!v.active) {continue}
            const base = 440 * Math.pow(2, (v.pitch - 69 + v.cent / 100) / 12)
            for (let s = block.s0; s < block.s1; s++) {
                if (v.stage === 0) {v.env += attackStep; if (v.env >= 1) {v.env = 1; v.stage = 1}}
                else if (v.stage === 1) {v.env = p.ampSustain + (v.env - p.ampSustain) * decayCoef}
                else if (v.stage === 3) {v.env *= releaseCoef}
                else if (v.stage === 4) {v.env *= fastCoef}
                let left = 0, right = 0
                for (let i = 0; i < SAWS; i++) {
                    const dt = Math.min(0.45, base * (1 + SPREAD[i] * detune) / sampleRate)
                    let t = v.phases[i] + dt
                    if (t >= 1) {t -= 1}
                    v.phases[i] = t
                    const saw = 2 * t - 1 - polyBlep(t, dt)
                    const t2 = (t + 0.5) % 1
                    const saw2 = 2 * t2 - 1 - polyBlep(t2, dt)
                    // morph 0..0.5: saw -> double saw (octave-ish hollow), 0.5..1: -> square (saw minus shifted saw)
                    const x = morph < 0.5
                        ? saw + (saw2 * 0.8) * (morph * 2) * 0.5
                        : (saw * (1 - (morph - 0.5) * 2) + (saw - saw2) * 0.5 * ((morph - 0.5) * 2))
                    const gain = i === 3 ? centerGain : sideGain / 3
                    const pan = PAN[i] * p.sawWidth
                    left += x * gain * (1 - pan) * 0.5
                    right += x * gain * (1 + pan) * 0.5
                }
                const cutoff = Math.min(18000, p.filterCutoff * Math.pow(2, p.filterEnvelope * 5 * v.env))
                const g = Math.tan(Math.PI * Math.min(cutoff, sampleRate * 0.45) / sampleRate)
                const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2
                const l3 = left - v.lowL, l1 = a1 * v.bandL + a2 * l3, l2 = v.lowL + a2 * v.bandL + a3 * l3
                v.bandL = 2 * l1 - v.bandL
                v.lowL = 2 * l2 - v.lowL
                const r3 = right - v.lowR, r1 = a1 * v.bandR + a2 * r3, r2 = v.lowR + a2 * v.bandR + a3 * r3
                v.bandR = 2 * r1 - v.bandR
                v.lowR = 2 * r2 - v.lowR
                const gain = v.env * v.velocity * p.volume * 0.8
                outL[s] += l2 * gain
                outR[s] += r2 * gain
            }
            v.age++
            if (v.stage >= 3 && v.env < 0.0001) {v.active = false; v.env = 0}
        }
    }
}
