import {FFT} from "@opendaw/lib-dsp"

// Drippy Beats (AGPL-3.0-or-later): small, dependency-free analysis for imported samples.
// Everything here is pure (Float32Array in, numbers out) so it runs in tests and on the main thread.
// Long files are analysed on a decimated copy (~11 kHz) and capped in length to stay fast.
export namespace SampleAnalysis {
    export const PitchNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"] as const

    export interface Onset {readonly time: number, readonly strength: number}
    export interface Tempo {readonly bpm: number, readonly confidence: number}
    export interface Key {readonly root: number, readonly minor: boolean, readonly confidence: number}

    export const keyName = ({root, minor}: {root: number, minor: boolean}): string =>
        `${PitchNames[((root % 12) + 12) % 12]} ${minor ? "minor" : "major"}`

    export const toMono = (channels: ReadonlyArray<Float32Array>, frames?: number): Float32Array => {
        const length = frames ?? channels[0]?.length ?? 0
        if (channels.length === 1) {return channels[0].subarray(0, length)}
        const mono = new Float32Array(length)
        const scale = 1 / channels.length
        for (const channel of channels) {
            for (let i = 0; i < length; i++) {mono[i] += channel[i] * scale}
        }
        return mono
    }

    // box-filtered integer decimation to ~targetRate (analysis only, not for listening)
    export const decimate = (mono: Float32Array, sampleRate: number, targetRate = 11025):
        {signal: Float32Array, rate: number} => {
        const factor = Math.max(1, Math.floor(sampleRate / targetRate))
        if (factor === 1) {return {signal: mono, rate: sampleRate}}
        const length = Math.floor(mono.length / factor)
        const signal = new Float32Array(length)
        for (let i = 0, j = 0; i < length; i++) {
            let sum = 0
            for (let k = 0; k < factor; k++, j++) {sum += mono[j]}
            signal[i] = sum / factor
        }
        return {signal, rate: sampleRate / factor}
    }

    const WINDOW = 1024
    const HOP = 256

    // spectral flux onset envelope on the decimated signal: one value per HOP
    export const onsetEnvelope = (signal: Float32Array): Float32Array => {
        const frames = Math.max(0, Math.floor((signal.length - WINDOW) / HOP) + 1)
        const envelope = new Float32Array(frames)
        if (frames === 0) {return envelope}
        const fft = new FFT(WINDOW)
        const real = new Float32Array(WINDOW)
        const imag = new Float32Array(WINDOW)
        const hann = new Float32Array(WINDOW)
        for (let i = 0; i < WINDOW; i++) {hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (WINDOW - 1))}
        const half = WINDOW >> 1
        let previous = new Float32Array(half)
        let current = new Float32Array(half)
        for (let f = 0; f < frames; f++) {
            const offset = f * HOP
            for (let i = 0; i < WINDOW; i++) {
                real[i] = signal[offset + i] * hann[i]
                imag[i] = 0
            }
            fft.process(real, imag)
            let flux = 0
            for (let b = 1; b < half; b++) {
                const magnitude = Math.log1p(Math.hypot(real[b], imag[b]))
                current[b] = magnitude
                const rise = magnitude - previous[b]
                if (rise > 0) {flux += rise}
            }
            envelope[f] = f === 0 ? 0 : flux
            const swap = previous
            previous = current
            current = swap
        }
        return envelope
    }

    // Onsets (seconds, strongest = 1). sensitivity 0..1: higher finds quieter hits.
    export const detectOnsets = (mono: Float32Array, sampleRate: number, sensitivity = 0.5,
                                 minGapSeconds = 0.07): Array<Onset> => {
        const {signal, rate} = decimate(mono, sampleRate)
        const envelope = onsetEnvelope(signal)
        if (envelope.length < 3) {return []}
        let max = 0
        for (const value of envelope) {max = Math.max(max, value)}
        if (max <= 0) {return []}
        const radius = 8
        const sens = Math.min(1, Math.max(0, sensitivity))
        const floor = max * (0.30 - 0.27 * sens) // absolute floor: 30% (strict) .. 3% (loose) of the loudest hit
        const factor = 1.9 - 0.8 * sens          // how far above the local mean a peak must rise
        const minGap = Math.max(1, Math.round(minGapSeconds * rate / HOP))
        const picked: Array<{frame: number, value: number}> = []
        for (let i = 1; i < envelope.length - 1; i++) {
            const value = envelope[i]
            if (value < floor || value < envelope[i - 1] || value < envelope[i + 1]) {continue}
            let sum = 0, count = 0
            for (let k = Math.max(0, i - radius); k <= Math.min(envelope.length - 1, i + radius); k++) {
                sum += envelope[k]
                count++
            }
            if (value < factor * (sum / count)) {continue}
            const last = picked[picked.length - 1]
            if (last !== undefined && i - last.frame < minGap) {
                if (value > last.value) {picked[picked.length - 1] = {frame: i, value}}
                continue
            }
            picked.push({frame: i, value})
        }
        return picked.map(({frame, value}) => ({
            time: refineOnset(mono, sampleRate, (frame * HOP + WINDOW * 0.5) / rate),
            strength: value / max
        }))
    }

    // snap a coarse onset to the first sample that rises to 25% of the hit's peak, minus 2 ms of pre-roll
    export const refineOnset = (mono: Float32Array, sampleRate: number, coarse: number): number => {
        const from = Math.max(0, Math.floor((coarse - 0.05) * sampleRate))
        const to = Math.min(mono.length, Math.floor((coarse + 0.08) * sampleRate))
        if (to <= from) {return Math.max(0, coarse)}
        let peak = 0, peakIndex = from
        for (let i = from; i < to; i++) {
            const value = Math.abs(mono[i])
            if (value > peak) {
                peak = value
                peakIndex = i
            }
        }
        if (peak === 0) {return Math.max(0, coarse)}
        const threshold = peak * 0.25
        let index = peakIndex
        for (let i = from; i <= peakIndex; i++) {
            if (Math.abs(mono[i]) >= threshold) {
                index = i
                break
            }
        }
        return Math.max(0, index / sampleRate - 0.002)
    }

    // Tempo from the autocorrelation of the onset envelope, folded into [foldMin, foldMin * 2)
    export const estimateTempo = (mono: Float32Array, sampleRate: number,
                                  foldMin = 85, maxSeconds = 60): Tempo => {
        const capped = mono.length > maxSeconds * sampleRate ? mono.subarray(0, maxSeconds * sampleRate) : mono
        const {signal, rate} = decimate(capped, sampleRate)
        const envelope = onsetEnvelope(signal)
        const framesPerSecond = rate / HOP
        const n = envelope.length
        if (n < framesPerSecond * 2) {return {bpm: 0, confidence: 0}}
        let mean = 0
        for (const value of envelope) {mean += value}
        mean /= n
        const centered = envelope.map(value => Math.max(0, value - mean))
        const lagOf = (bpm: number) => framesPerSecond * 60 / bpm
        const minLag = Math.floor(lagOf(240)), maxLag = Math.max(Math.ceil(lagOf(50)), Math.floor(n * 0.6))
        const acf = new Float32Array(maxLag + 2)
        for (let lag = minLag; lag <= maxLag + 1 && lag < n; lag++) {
            let sum = 0
            for (let i = 0; i + lag < n; i++) {sum += centered[i] * centered[i + lag]}
            acf[lag] = sum / (n - lag)
        }
        const at = (lag: number): number => {
            const i = Math.floor(lag), t = lag - i
            if (i < minLag || i + 1 >= acf.length) {return 0}
            return acf[i] * (1 - t) + acf[i + 1] * t
        }
        // comb score: a tempo is supported by its beat, half beat and two-beat lags
        let best = 0, bestScore = 0, total = 0
        for (let bpm = foldMin; bpm < foldMin * 2; bpm += 0.25) {
            const lag = lagOf(bpm)
            const score = at(lag) + 0.5 * at(lag * 2) + 0.5 * at(lag / 2) + 0.25 * at(lag * 4)
            total += Math.max(0, score)
            if (score > bestScore) {
                bestScore = score
                best = bpm
            }
        }
        if (best === 0) {return {bpm: 0, confidence: 0}}
        // refine to 0.05 BPM around the winner
        // long-range refinement: the k-th beat lag pins the period far more precisely than the first
        const longScore = (bpm: number): number => {
            const lag = lagOf(bpm)
            let score = 0
            for (let k = 1; k * lag < maxLag; k++) {score += at(k * lag)}
            return score
        }
        let refined = best, refinedScore = longScore(best)
        for (let bpm = best - 2; bpm <= best + 2; bpm += 0.05) {
            const score = longScore(bpm)
            if (score > refinedScore) {
                refinedScore = score
                refined = bpm
            }
        }
        const steps = (foldMin * 2 - foldMin) / 0.25
        const confidence = total > 0 ? Math.min(1, (bestScore / (total / steps)) / 8) : 0
        return {bpm: Math.round(refined * 10) / 10, confidence}
    }

    // Krumhansl-Kessler key profiles
    const MajorProfile = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
    const MinorProfile = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]

    export const chroma = (mono: Float32Array, sampleRate: number, maxSeconds = 90): Float32Array => {
        const {signal, rate} = decimate(mono, sampleRate)
        const size = 4096
        const hop = 2048
        const result = new Float32Array(12)
        const usable = Math.min(signal.length, Math.floor(maxSeconds * rate))
        const frames = Math.floor((usable - size) / hop) + 1
        if (frames <= 0) {return result}
        // spread long files: analyse at most ~600 frames, evenly spaced
        const stride = Math.max(1, Math.floor(frames / 600))
        const fft = new FFT(size)
        const real = new Float32Array(size)
        const imag = new Float32Array(size)
        const hann = new Float32Array(size)
        for (let i = 0; i < size; i++) {hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (size - 1))}
        const binHz = rate / size
        const lo = Math.ceil(55 / binHz), hi = Math.min(size >> 1, Math.floor(2000 / binHz))
        const classOf = new Int8Array(hi + 1)
        for (let b = lo; b <= hi; b++) {
            const midi = 69 + 12 * Math.log2(b * binHz / 440)
            classOf[b] = ((Math.round(midi) % 12) + 12) % 12
        }
        const frameChroma = new Float32Array(12)
        for (let f = 0; f < frames; f += stride) {
            const offset = f * hop
            for (let i = 0; i < size; i++) {
                real[i] = signal[offset + i] * hann[i]
                imag[i] = 0
            }
            fft.process(real, imag)
            frameChroma.fill(0)
            for (let b = lo; b <= hi; b++) {
                // peaks only: a bin louder than both neighbours carries the pitch
                const m = Math.hypot(real[b], imag[b])
                const left = Math.hypot(real[b - 1], imag[b - 1]), right = Math.hypot(real[b + 1], imag[b + 1])
                if (m > left && m >= right) {frameChroma[classOf[b]] += Math.sqrt(m)}
            }
            let norm = 0
            for (const value of frameChroma) {norm = Math.max(norm, value)}
            if (norm > 0) {for (let c = 0; c < 12; c++) {result[c] += frameChroma[c] / norm}}
        }
        return result
    }

    const correlate = (a: ArrayLike<number>, b: ArrayLike<number>, rotation: number): number => {
        let ma = 0, mb = 0
        for (let i = 0; i < 12; i++) {
            ma += a[i]
            mb += b[i]
        }
        ma /= 12
        mb /= 12
        let num = 0, da = 0, db = 0
        for (let i = 0; i < 12; i++) {
            const x = a[(i + rotation) % 12] - ma, y = b[i] - mb
            num += x * y
            da += x * x
            db += y * y
        }
        return da > 0 && db > 0 ? num / Math.sqrt(da * db) : 0
    }

    export const keyFromChroma = (vector: ArrayLike<number>): Key => {
        const scores: Array<{root: number, minor: boolean, r: number}> = []
        for (let root = 0; root < 12; root++) {
            scores.push({root, minor: false, r: correlate(vector, MajorProfile, root)})
            scores.push({root, minor: true, r: correlate(vector, MinorProfile, root)})
        }
        scores.sort((a, b) => b.r - a.r)
        const [best, second] = scores
        if (best.r <= 0) {return {root: 0, minor: false, confidence: 0}}
        return {root: best.root, minor: best.minor, confidence: Math.max(0, Math.min(1, (best.r - second.r) * 5 + best.r * 0.3))}
    }

    export const detectKey = (mono: Float32Array, sampleRate: number): Key => keyFromChroma(chroma(mono, sampleRate))
}
