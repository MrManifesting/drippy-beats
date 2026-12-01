// @label Drip Pluck
// Drippy Beats original plucked-string synth (Karplus-Strong): a burst of noise circulates in a
// tuned delay line, so every note blooms like a plucked string and rings out on its own. Bright
// trap plucks, kalimba-like tones, mellow keys when the brightness is down.
// @group String orange
// @param bright 0.65 0 1 linear
// @param decay 2.2 0.1 8 exp s
// @param tone 8000 200 16000 exp Hz
// @group Out green
// @param level 0.8
class Processor {
    bright = 0.65
    decay = 2.2
    tone = 8000
    level = 0.8
    voices = []
    toneState = 0
    paramChanged(label, value) {this[label] = value}
    #frequencyOf(pitch, cent) {return 440 * Math.pow(2, (pitch - 69 + cent / 100) / 12)}
    noteOn(pitch, velocity, cent, id) {
        if (this.voices.length >= 8) {this.voices.shift()} // steal the oldest voice
        const freq = this.#frequencyOf(pitch, cent)
        const period = sampleRate / freq
        const len = Math.max(8, Math.ceil(period) + 2)
        const buf = new Float32Array(len)
        for (let i = 0; i < len; i++) {buf[i] = (Math.random() * 2 - 1) * 0.5}
        // loop gain for -60 dB after `decay` seconds: g^(decay * sampleRate / period) = 0.001
        const gain = Math.pow(0.001, period / (this.decay * sampleRate))
        this.voices.push({id, buf, len, period, read: 0, gain, velocity, peak: 1, done: false})
    }
    noteOff(id) {
        const voice = this.voices.find(voice => voice.id === id)
        if (voice !== undefined) {voice.gain = Math.min(voice.gain, 0.9)} // let go: die faster
    }
    reset() {this.voices.length = 0; this.toneState = 0}
    process(output, block) {
        if (this.voices.length === 0) {return}
        const [outL, outR] = output
        const toneCoef = 1 - Math.exp(-2 * Math.PI * this.tone / sampleRate)
        for (let s = block.s0; s < block.s1; s++) {
            let sample = 0
            for (const voice of this.voices) {
                if (voice.done) {continue}
                const i0 = Math.floor(voice.read) % voice.len
                const i1 = (i0 + 1) % voice.len
                const frac = voice.read - Math.floor(voice.read)
                const a = voice.buf[i0], b = voice.buf[i1]
                const current = a + (b - a) * frac
                // bright = 1: the loop feeds back untouched (bright ring); bright = 0: full
                // averaging (dark, fast decay of the highs)
                const damp = 1 - this.bright
                const next = voice.gain * (current * (1 - damp) + 0.5 * (a + b) * damp)
                voice.buf[i0] = next
                voice.read += 1
                if (voice.read >= voice.len) {voice.read -= voice.len}
                const value = current * voice.velocity
                sample += value
                voice.peak = Math.max(Math.abs(value), voice.peak * 0.999)
                if (voice.peak < 0.0005) {voice.done = true}
            }
            this.toneState += (sample - this.toneState) * toneCoef
            const mixed = this.toneState * this.level
            outL[s] += mixed
            outR[s] += mixed
            if (this.voices.every(voice => voice.done)) {this.voices.length = 0}
        }
    }
}
