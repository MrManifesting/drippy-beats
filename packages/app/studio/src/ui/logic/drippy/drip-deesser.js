// @label Drip De-Esser
// @group Detect green
// @param freq 6500 3000 12000 exp Hz
// @param threshold -30 -60 0 linear dB
// @group Reduce orange
// @param range 10 0 24 linear dB
// @param speed 0.5 0 1 linear
// Split-band de-esser (Drippy Beats, AGPL-3.0-or-later). A TPT state-variable high-pass splits the voice into a
// low part and a "hiss" band. An envelope follower watches the hiss band and turns only that band down when it gets
// louder than the threshold, by at most `range` dB. Low + band always add back up to the dry signal.
class Processor {
    freq = 6500
    threshold = -30
    range = 10
    speed = 0.5
    ic1 = [0, 0]
    ic2 = [0, 0]
    env = 0
    g = 0
    k = Math.SQRT2
    constructor() {this.update()}
    paramChanged(label, value) {
        if (label === "freq") this.freq = value
        else if (label === "threshold") this.threshold = value
        else if (label === "range") this.range = value
        else if (label === "speed") this.speed = value
        this.update()
    }
    update() {
        this.g = Math.tan(Math.PI * Math.min(this.freq, sampleRate * 0.45) / sampleRate)
        this.attack = Math.exp(-1 / (sampleRate * (0.0005 + (1 - this.speed) * 0.004)))
        this.release = Math.exp(-1 / (sampleRate * (0.02 + (1 - this.speed) * 0.1)))
        this.thresholdLin = Math.pow(10, this.threshold / 20)
        this.floor = Math.pow(10, -this.range / 20)
    }
    reset() {this.ic1 = [0, 0]; this.ic2 = [0, 0]; this.env = 0}
    highpass(channel, x) {
        const g = this.g, k = this.k
        const a1 = 1 / (1 + g * (g + k)), a2 = g * a1, a3 = g * a2
        const v3 = x - this.ic2[channel]
        const v1 = a1 * this.ic1[channel] + a2 * v3
        const v2 = this.ic2[channel] + a2 * this.ic1[channel] + a3 * v3
        this.ic1[channel] = 2 * v1 - this.ic1[channel]
        this.ic2[channel] = 2 * v2 - this.ic2[channel]
        return x - k * v1 - v2
    }
    process({src, out}, {s0, s1}) {
        const [il, ir] = src
        const [ol, or] = out
        for (let i = s0; i < s1; i++) {
            const hl = this.highpass(0, il[i])
            const hr = this.highpass(1, ir[i])
            const level = Math.max(Math.abs(hl), Math.abs(hr))
            const coeff = level > this.env ? this.attack : this.release
            this.env = coeff * this.env + (1 - coeff) * level
            let gain = 1
            if (this.env > this.thresholdLin) gain = Math.max(this.floor, this.thresholdLin / this.env)
            ol[i] = il[i] - hl + hl * gain
            or[i] = ir[i] - hr + hr * gain
        }
    }
}
