// @label Drip Phaser
// @group Phaser blue
// @param rate 0.4 0.05 8 exp Hz
// @param depth 0.6 0 1 linear
// @param feedback 0.3 0 0.7 linear
// @param mix 0.5 0 1 linear
// Classic four-stage phaser (Drippy Beats, AGPL-3.0-or-later). An LFO sweeps four all-pass stages
// in series, so a slow whoosh rides over pads, keys and guitars. Feedback sharpens the notches;
// at depth 0 it is a plain passthrough.
class Processor {
    rate = 0.4
    depth = 0.6
    feedback = 0.3
    mix = 0.5
    phase = 0
    // per-channel state: 4 all-pass stages (x1, y1 each) + feedback sample
    x1 = [[0, 0, 0, 0], [0, 0, 0, 0]]
    y1 = [[0, 0, 0, 0], [0, 0, 0, 0]]
    fb = [0, 0]
    paramChanged(label, value) {this[label] = value}
    reset() {
        this.x1 = [[0, 0, 0, 0], [0, 0, 0, 0]]
        this.y1 = [[0, 0, 0, 0], [0, 0, 0, 0]]
        this.fb = [0, 0]
        this.phase = 0
    }
    process({src, out}, {s0, s1}) {
        const [il, ir] = src
        const [ol, or] = out
        const step = 2 * Math.PI * this.rate / sampleRate
        for (let i = s0; i < s1; i++) {
            this.phase += step
            if (this.phase >= 2 * Math.PI) {this.phase -= 2 * Math.PI}
            // sweep 200 Hz - 3.2 kHz around 800 Hz, up to +-2 octaves at full depth
            let freq = 800 * Math.pow(2, 2 * this.depth * Math.sin(this.phase))
            freq = Math.min(6000, Math.max(100, freq))
            const w = 2 * Math.PI * freq / sampleRate
            const t = Math.tan(w / 2)
            const a = (1 - t) / (1 + t)
            const ins = [il[i] + this.feedback * this.fb[0], ir[i] + this.feedback * this.fb[1]]
            const wets = [0, 0]
            for (let ch = 0; ch < 2; ch++) {
                let x = ins[ch]
                for (let stage = 0; stage < 4; stage++) {
                    const y = -a * x + this.x1[ch][stage] + a * this.y1[ch][stage]
                    this.x1[ch][stage] = x
                    this.y1[ch][stage] = y
                    x = y
                }
                wets[ch] = x
                this.fb[ch] = x
            }
            ol[i] = il[i] + this.mix * (wets[0] - il[i])
            or[i] = ir[i] + this.mix * (wets[1] - ir[i])
        }
    }
}
