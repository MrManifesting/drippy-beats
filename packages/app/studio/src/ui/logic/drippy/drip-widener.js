// @label Drip Stereo Widener
// @group Width blue
// @param width 1.4 0 2 linear
// @param mix 1 0 1 linear
// @param level 0.8
// Mid/side stereo widener (Drippy Beats, AGPL-3.0-or-later). Turns up the side signal against the
// middle, so a pad, keys or mix bus gets wider without touching the centre. Width 1 leaves the
// stereo image alone, 0 collapses it to mono, 2 doubles the sides. Mix blends back to the dry
// signal; at mix 0 it passes through untouched.
class Processor {
    width = 1.4
    mix = 1
    level = 0.8
    paramChanged(label, value) {this[label] = value}
    reset() {}
    process({src, out}, {s0, s1}) {
        const [il, ir] = src
        const [ol, or] = out
        for (let i = s0; i < s1; i++) {
            const mid = 0.5 * (il[i] + ir[i])
            const side = 0.5 * (il[i] - ir[i])
            const wetL = mid + side * this.width
            const wetR = mid - side * this.width
            ol[i] = (il[i] + this.mix * (wetL - il[i])) * this.level
            or[i] = (ir[i] + this.mix * (wetR - ir[i])) * this.level
        }
    }
}
