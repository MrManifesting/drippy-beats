// @label Drip Keys
// A Rhodes-style electric piano (Drippy Beats, AGPL-3.0-or-later). Each note is a sine
// fundamental with a fast-decaying inharmonic "tine" partial an octave and a bit above it, so a
// soft touch sounds mellow and a hard hit rings with a bell. Warm chords, neo-soul keys and
// mellow melodies.
// @group Keys orange
// @param decay 2.5 0.3 6 exp s
// @param bell 0.5 0 1 linear
// @param tone 8000 200 16000 exp Hz
// @group Out green
// @param level 0.8
class Processor {
    decay = 2.5
    bell = 0.5
    tone = 8000
    level = 0.8
    voices = []
    toneState = 0
    paramChanged(label, value) {this[label] = value}
    #frequencyOf(pitch, cent) {return 440 * Math.pow(2, (pitch - 69 + cent / 100) / 12)}
    noteOn(pitch, velocity, cent, id) {
        if (this.voices.length >= 8) {this.voices.shift()} // steal the oldest voice
        const freq = this.#frequencyOf(pitch, cent)
        this.voices.push({
            id, freq, velocity,
            phase1: 0, phase2: 0,
            amp1: velocity, amp2: velocity * this.bell,
            done: false
        })
    }
    noteOff(id) {
        const voice = this.voices.find(voice => voice.id === id)
        // let go: fade out in about 0.12 s instead of ringing on
        if (voice !== undefined) {voice.release = true}
    }
    reset() {this.voices.length = 0; this.toneState = 0}
    process(output, block) {
        if (this.voices.length === 0) {return}
        const [outL, outR] = output
        const toneCoef = 1 - Math.exp(-2 * Math.PI * this.tone / sampleRate)
        // per-sample multipliers: -60 dB after `decay` seconds (fundamental), much faster for the tine
        const d1 = Math.exp(-6.908 / (this.decay * sampleRate))
        const d2 = Math.exp(-6.908 / (this.decay * 0.08 * sampleRate))
        const dRel = Math.exp(-6.908 / (0.12 * sampleRate))
        for (let s = block.s0; s < block.s1; s++) {
            let sample = 0
            for (const voice of this.voices) {
                if (voice.done) {continue}
                const step1 = 2 * Math.PI * voice.freq / sampleRate
                const step2 = 2 * Math.PI * voice.freq * 3.98 / sampleRate
                voice.phase1 += step1
                voice.phase2 += step2
                sample += voice.amp1 * Math.sin(voice.phase1) + voice.amp2 * Math.sin(voice.phase2)
                if (voice.release) {voice.amp1 *= dRel; voice.amp2 *= dRel}
                else {voice.amp1 *= d1; voice.amp2 *= d2}
                if (voice.amp1 < 0.0005 && voice.amp2 < 0.0005) {voice.done = true}
            }
            this.toneState += (sample - this.toneState) * toneCoef
            const mixed = this.toneState * this.level
            outL[s] += mixed
            outR[s] += mixed
            if (this.voices.every(voice => voice.done)) {this.voices.length = 0}
        }
    }
}
