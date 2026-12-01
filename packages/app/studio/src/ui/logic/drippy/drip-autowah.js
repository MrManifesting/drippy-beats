// @label Drip Auto-Wah
// @group Wah orange
// @param sensitivity 3 0 10 linear
// @param base 400 100 3000 exp Hz
// @param resonance 6 0.5 12 linear
// @param mix 1 0 1 linear
// @param level 0.8
// Envelope-follower auto-wah (Drippy Beats, AGPL-3.0-or-later). The louder you play, the higher a
// resonant band-pass sweeps, for funky guitars, clav-style keys and talking bass. Sensitivity sets
// how hard the envelope pushes the filter; at sensitivity 0 it sits still on the base frequency.
class Processor {
    sensitivity = 3
    base = 400
    resonance = 6
    mix = 1
    level = 0.8
    env = 0
    // biquad band-pass state per channel: x1, x2, y1, y2
    x1 = [0, 0]
    x2 = [0, 0]
    y1 = [0, 0]
    y2 = [0, 0]
    paramChanged(label, value) {this[label] = value}
    reset() {this.env = 0; this.x1 = [0, 0]; this.x2 = [0, 0]; this.y1 = [0, 0]; this.y2 = [0, 0]}
    process({src, out}, {s0, s1}) {
        const [il, ir] = src
        const [ol, or] = out
        for (let i = s0; i < s1; i++) {
            const peak = Math.max(Math.abs(il[i]), Math.abs(ir[i]))
            const coef = peak > this.env ? 0.01 : 0.0002 // fast attack, slow release
            this.env += (peak - this.env) * coef
            let freq = this.base * Math.pow(2, this.sensitivity * Math.min(this.env, 1) * 2.5)
            freq = Math.min(9000, Math.max(120, freq))
            const w0 = 2 * Math.PI * freq / sampleRate
            const alpha = Math.sin(w0) / (2 * this.resonance)
            const cos = Math.cos(w0)
            const a0 = 1 + alpha
            const b0 = alpha / a0, b1 = 0, b2 = -alpha / a0
            const a1 = -2 * cos / a0, a2 = (1 - alpha) / a0
            const ins = [il[i], ir[i]]
            for (let ch = 0; ch < 2; ch++) {
                const wet = b0 * ins[ch] + b1 * this.x1[ch] + b2 * this.x2[ch] - a1 * this.y1[ch] - a2 * this.y2[ch]
                this.x2[ch] = this.x1[ch]
                this.x1[ch] = ins[ch]
                this.y2[ch] = this.y1[ch]
                this.y1[ch] = wet
                const outVal = (ins[ch] + this.mix * (wet - ins[ch])) * this.level
                if (ch === 0) {ol[i] = outVal} else {or[i] = outVal}
            }
        }
    }
}
