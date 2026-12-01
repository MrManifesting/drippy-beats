// @label Drip Tremolo
// @group Tremolo blue
// @param rate 4 0.1 12 exp Hz
// @param depth 0.7 0 1 linear
// @param shape 0 0 1 linear
// @param mix 1 0 1 linear
// @param level 0.8
// Amplitude tremolo (Drippy Beats, AGPL-3.0-or-later). An LFO rides the volume up and down, for
// pulsing keys, choppy guitars and wobbling pads. Shape morphs the wave from a smooth sine (0) to
// a choppy near-square (1); at depth 0 the level never moves.
class Processor {
    rate = 4
    depth = 0.7
    shape = 0
    mix = 1
    level = 0.8
    phase = 0
    paramChanged(label, value) {this[label] = value}
    reset() {this.phase = 0}
    process({src, out}, {s0, s1}) {
        const [il, ir] = src
        const [ol, or] = out
        const step = 2 * Math.PI * this.rate / sampleRate
        for (let i = s0; i < s1; i++) {
            this.phase += step
            if (this.phase >= 2 * Math.PI) {this.phase -= 2 * Math.PI}
            const s = Math.sin(this.phase)
            const shaped = (1 - this.shape) * s + this.shape * Math.sign(s) * Math.pow(Math.abs(s), 0.25)
            const gain = 1 - this.depth * (0.5 + 0.5 * shaped)
            ol[i] = (il[i] + this.mix * (il[i] * gain - il[i])) * this.level
            or[i] = (ir[i] + this.mix * (ir[i] * gain - ir[i])) * this.level
        }
    }
}
