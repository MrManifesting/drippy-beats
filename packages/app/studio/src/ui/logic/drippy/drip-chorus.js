// @label Drip Chorus
// @group Chorus blue
// @param rate 0.8 0.05 8 exp Hz
// @param depth 4 0 12 linear ms
// @param feedback 0.2 0 0.7 linear
// @param mix 0.5 0 1 linear
// Classic modulated-delay chorus (Drippy Beats, AGPL-3.0-or-later). Two delay lines, one per channel,
// wobble in opposite phase around a short base delay, so a lead, pad or vocal gets wide without losing
// its centre. At depth 0 it is a plain doubling delay; at high feedback it shimmers.
class Processor {
    rate = 0.8
    depth = 4
    feedback = 0.2
    mix = 0.5
    bufL = new Float32Array(4096)
    bufR = new Float32Array(4096)
    write = 0
    phase = 0
    paramChanged(label, value) {this[label] = value}
    reset() {this.bufL.fill(0); this.bufR.fill(0); this.write = 0; this.phase = 0}
    #read(buf, delay) {
        let pos = this.write - delay
        while (pos < 0) {pos += buf.length}
        const i0 = Math.floor(pos) % buf.length
        const i1 = (i0 + 1) % buf.length
        return buf[i0] + (buf[i1] - buf[i0]) * (pos - Math.floor(pos))
    }
    process({src, out}, {s0, s1}) {
        const [il, ir] = src
        const [ol, or] = out
        const base = 0.008 * sampleRate
        const depthSamples = this.depth / 1000 * sampleRate
        const step = 2 * Math.PI * this.rate / sampleRate
        for (let i = s0; i < s1; i++) {
            this.phase += step
            if (this.phase >= 2 * Math.PI) {this.phase -= 2 * Math.PI}
            const delayL = base + depthSamples * (0.5 + 0.5 * Math.sin(this.phase))
            const delayR = base + depthSamples * (0.5 + 0.5 * Math.sin(this.phase + Math.PI))
            const wetL = this.#read(this.bufL, delayL)
            const wetR = this.#read(this.bufR, delayR)
            this.bufL[this.write] = il[i] + this.feedback * wetL
            this.bufR[this.write] = ir[i] + this.feedback * wetR
            this.write = (this.write + 1) % this.bufL.length
            ol[i] = il[i] + this.mix * (wetL - il[i])
            or[i] = ir[i] + this.mix * (wetR - ir[i])
        }
    }
}
