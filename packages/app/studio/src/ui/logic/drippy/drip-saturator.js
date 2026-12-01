// @label Drip Saturator
// @group Drive orange
// @param drive 4 1 24 exp
// @param tone 9000 500 18000 exp Hz
// @param mix 1 0 1 linear
// @param level 0.8
// Tape-style saturator (Drippy Beats, AGPL-3.0-or-later). A tanh waveshaper fattens 808s, drums and
// vocals, a tone control tames the top end it adds, and mix blends the driven signal back with the dry
// one. The output is normalised, so turning the drive up does not turn the level up.
class Processor {
    drive = 4
    tone = 9000
    mix = 1
    level = 0.8
    lp = [0, 0]
    paramChanged(label, value) {this[label] = value}
    reset() {this.lp = [0, 0]}
    process({src, out}, {s0, s1}) {
        const [il, ir] = src
        const [ol, or] = out
        const norm = 1 / Math.tanh(this.drive)
        const coef = 1 - Math.exp(-2 * Math.PI * this.tone / sampleRate)
        for (let i = s0; i < s1; i++) {
            const shapedL = Math.tanh(il[i] * this.drive) * norm
            const shapedR = Math.tanh(ir[i] * this.drive) * norm
            this.lp[0] += (shapedL - this.lp[0]) * coef
            this.lp[1] += (shapedR - this.lp[1]) * coef
            ol[i] = (il[i] + this.mix * (this.lp[0] - il[i])) * this.level
            or[i] = (ir[i] + this.mix * (this.lp[1] - ir[i])) * this.level
        }
    }
}
