// @label Drip Tune
// @group Key blue
// @param key 0 0 11 int
// @param scale 2 0 7 int
// @group Tune green
// @param amount 1 0 1 linear
// @param speed 0.7 0 1 linear
// @param mix 1 0 1 linear
// Basic pitch correction (Drippy Beats, AGPL-3.0-or-later). Every 256 samples a YIN pitch detector (on a 4x
// decimated copy of the voice) finds the sung note, snaps it to the nearest note of the scale (key 0 = C,
// scale 0-7: chromatic, major, minor, major pentatonic, minor pentatonic, blues, dorian, mixolydian) and glides a
// two-tap delay-line pitch shifter there. `speed` 1 is the hard robotic snap, low values sound natural.
// For the best quality use openDAW's built-in Autotune; this one is small, readable and hackable.
const Scales = [
    [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], [0, 2, 4, 5, 7, 9, 11], [0, 2, 3, 5, 7, 8, 10], [0, 2, 4, 7, 9],
    [0, 3, 5, 7, 10], [0, 3, 5, 6, 7, 10], [0, 2, 3, 5, 7, 9, 10], [0, 2, 4, 5, 7, 9, 10]
]
const Hop = 256, Decimate = 4, Window = 512, MinHz = 70, MaxHz = 900, ShiftSize = 2048
class Processor {
    key = 0
    scale = 2
    amount = 1
    speed = 0.7
    mix = 1
    det = new Float32Array(Window * 2)      // decimated detection history
    detPos = 0
    acc = 0
    accCount = 0
    hopCount = 0
    ratio = 1
    target = 1
    line = [new Float32Array(ShiftSize * 2), new Float32Array(ShiftSize * 2)]
    write = 0
    phase = 0
    level = 0
    yin = new Float32Array(Window)
    paramChanged(label, value) {
        if (label === "key") this.key = Math.round(value)
        else if (label === "scale") this.scale = Math.round(value)
        else if (label === "amount") this.amount = value
        else if (label === "speed") this.speed = value
        else if (label === "mix") this.mix = value
    }
    reset() {
        this.det.fill(0); this.line[0].fill(0); this.line[1].fill(0)
        this.ratio = 1; this.target = 1; this.level = 0
    }
    // YIN on the last Window decimated samples; returns Hz or 0 when unvoiced
    detect() {
        const rate = sampleRate / Decimate
        const minLag = Math.max(2, Math.floor(rate / MaxHz)), maxLag = Math.min(Window - 1, Math.ceil(rate / MinHz))
        const n = Window, det = this.det, start = this.detPos - n
        const at = i => det[(start + i + det.length) % det.length]
        let running = 0, best = -1
        const d = this.yin
        for (let lag = 1; lag <= maxLag + 1; lag++) {
            let sum = 0
            for (let i = 0; i < n - maxLag - 1; i++) {const diff = at(i) - at(i + lag); sum += diff * diff}
            running += sum
            d[lag] = running > 0 ? sum * lag / running : 1
        }
        for (let lag = minLag; lag <= maxLag; lag++) {
            if (d[lag] < 0.15) {
                while (lag + 1 <= maxLag && d[lag + 1] < d[lag]) lag++
                best = lag
                break
            }
        }
        if (best < 0) return 0
        const a = d[best - 1], b = d[best], c = d[best + 1]
        const shift = (a - 2 * b + c) !== 0 ? 0.5 * (a - c) / (a - 2 * b + c) : 0
        return rate / (best + Math.max(-1, Math.min(1, shift)))
    }
    snap(hz) {
        const midi = 69 + 12 * Math.log2(hz / 440)
        const notes = Scales[this.scale] ?? Scales[0]
        let best = midi, distance = Infinity
        const base = Math.floor(midi) - 12
        for (let m = base; m <= base + 24; m++) {
            const pc = ((m - this.key) % 12 + 12) % 12
            if (!notes.includes(pc)) continue
            if (Math.abs(m - midi) < distance) {distance = Math.abs(m - midi); best = m}
        }
        return Math.pow(2, (best - midi) * this.amount / 12)
    }
    process({src, out}, {s0, s1}) {
        const [il, ir] = src
        const [ol, or] = out
        const glide = 1 - Math.pow(1 - (0.02 + this.speed * 0.9), Hop / 256)
        for (let i = s0; i < s1; i++) {
            const mono = 0.5 * (il[i] + ir[i])
            this.level = Math.max(Math.abs(mono), this.level * 0.9995)
            // detection: decimate by averaging
            this.acc += mono
            if (++this.accCount === Decimate) {
                this.det[this.detPos++ % this.det.length] = this.acc / Decimate
                this.acc = 0
                this.accCount = 0
            }
            if (++this.hopCount === Hop) {
                this.hopCount = 0
                const hz = this.level > 0.01 ? this.detect() : 0
                this.target = hz > 0 ? this.snap(hz) : 1
                this.ratio += (this.target - this.ratio) * glide
            }
            // shifting: two read taps half a window apart, cross-faded
            const w = this.write
            this.line[0][w] = this.line[0][w + ShiftSize] = il[i]
            this.line[1][w] = this.line[1][w + ShiftSize] = ir[i]
            this.phase = (this.phase + (1 - this.ratio) / ShiftSize + 1) % 1
            let wetL = 0, wetR = 0
            for (let tap = 0; tap < 2; tap++) {
                const p = (this.phase + tap * 0.5) % 1
                const delay = p * (ShiftSize - 2) + 1
                const pos = w + ShiftSize - delay
                const k = Math.floor(pos), f = pos - k
                const gain = Math.sin(Math.PI * p) ** 2
                wetL += gain * (this.line[0][k] + f * (this.line[0][k + 1] - this.line[0][k]))
                wetR += gain * (this.line[1][k] + f * (this.line[1][k + 1] - this.line[1][k]))
            }
            this.write = (w + 1) % ShiftSize
            ol[i] = il[i] + this.mix * (wetL - il[i])
            or[i] = ir[i] + this.mix * (wetR - ir[i])
        }
    }
}
