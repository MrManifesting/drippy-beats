// @label Drip Bitcrusher
// @group Crush blue
// @param bits 8 1 16 int
// @param down 4 1 32 int
// @param mix 1 0 1 linear
// @param level 0.8
// Lo-fi bitcrusher (Drippy Beats, AGPL-3.0-or-later). Holds each sample for `down` samples and
// quantizes the level to `bits`, for crunchy drums, chiptune leads and dusty melodies. At 16 bits
// and down 1 it passes the signal through untouched.
class Processor {
    bits = 8
    down = 4
    mix = 1
    level = 0.8
    held = [0, 0]
    count = 0
    paramChanged(label, value) {
        if (label === "bits") {this.bits = Math.round(value)}
        else if (label === "down") {this.down = Math.round(value)}
        else {this[label] = value}
    }
    reset() {this.held = [0, 0]; this.count = 0}
    process({src, out}, {s0, s1}) {
        const [il, ir] = src
        const [ol, or] = out
        const steps = Math.pow(2, this.bits) - 1
        for (let i = s0; i < s1; i++) {
            if (this.count === 0) {
                this.held[0] = Math.round(il[i] * steps) / steps
                this.held[1] = Math.round(ir[i] * steps) / steps
            }
            this.count = (this.count + 1) % this.down
            ol[i] = (il[i] + this.mix * (this.held[0] - il[i])) * this.level
            or[i] = (ir[i] + this.mix * (this.held[1] - ir[i])) * this.level
        }
    }
}
