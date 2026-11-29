// Drippy Trap Kit: original drum sounds synthesized from scratch (oscillators, noise and filters).
// Written for Drippy Beats, dedicated to the public domain (CC0 1.0). No samples from any other product are used.
// Plain JavaScript without imports, so that it runs in Node (to render the WAV files) and inside a studio script.
function dripRandom(seed) {
    let state = seed >>> 0
    return function () {
        state = (state + 0x6D2B79F5) >>> 0
        let t = state
        t = Math.imul(t ^ (t >>> 15), t | 1)
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
        return (((t ^ (t >>> 14)) >>> 0) / 4294967296) * 2 - 1
    }
}

function dripBiquad(type, frequency, q, sampleRate) {
    const w = 2 * Math.PI * Math.min(frequency, sampleRate * 0.45) / sampleRate
    const cos = Math.cos(w), alpha = Math.sin(w) / (2 * q)
    let b0, b1, b2
    if (type === "lowpass") {b0 = (1 - cos) / 2; b1 = 1 - cos; b2 = (1 - cos) / 2}
    else if (type === "highpass") {b0 = (1 + cos) / 2; b1 = -(1 + cos); b2 = (1 + cos) / 2}
    else {b0 = alpha; b1 = 0; b2 = -alpha} // bandpass (constant peak gain)
    const a0 = 1 + alpha, a1 = -2 * cos, a2 = 1 - alpha
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0
    return function (x) {
        const y = (b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0
        x2 = x1; x1 = x; y2 = y1; y1 = y
        return y
    }
}

function dripNormalize(buffer, peak) {
    let max = 0
    for (let i = 0; i < buffer.length; i++) {max = Math.max(max, Math.abs(buffer[i]))}
    if (max > 0) {for (let i = 0; i < buffer.length; i++) {buffer[i] *= peak / max}}
    const fade = Math.min(buffer.length, 64)
    for (let i = 0; i < fade; i++) {buffer[buffer.length - 1 - i] *= i / fade}
    return buffer
}

function dripKick(sampleRate) {
    const length = Math.floor(sampleRate * 0.65), out = new Float32Array(length)
    const noise = dripRandom(1), click = dripBiquad("highpass", 2500, 0.7, sampleRate)
    let phase = 0
    for (let i = 0; i < length; i++) {
        const t = i / sampleRate
        const frequency = 47 + 140 * Math.exp(-t / 0.035)
        phase += 2 * Math.PI * frequency / sampleRate
        const body = Math.sin(phase) * Math.exp(-t / 0.28)
        const transient = click(noise()) * Math.exp(-t / 0.004) * 0.6
        out[i] = Math.tanh((body + transient) * 1.8)
    }
    return dripNormalize(out, 0.95)
}

function drip808(sampleRate) {
    // tuned to C2 (65.41 Hz) so the pad plays a C
    const length = Math.floor(sampleRate * 1.9), out = new Float32Array(length)
    let phase = 0
    for (let i = 0; i < length; i++) {
        const t = i / sampleRate
        const frequency = 65.41 * (1 + 1.2 * Math.exp(-t / 0.03))
        phase += 2 * Math.PI * frequency / sampleRate
        const envelope = Math.min(1, t / 0.002) * Math.exp(-t / 0.75)
        out[i] = Math.tanh(Math.sin(phase) * envelope * 2.6) * 0.9
    }
    return dripNormalize(out, 0.95)
}

function dripSnare(sampleRate) {
    const length = Math.floor(sampleRate * 0.4), out = new Float32Array(length)
    const noise = dripRandom(2), band = dripBiquad("bandpass", 3800, 0.6, sampleRate), high = dripBiquad("highpass", 900, 0.7, sampleRate)
    let p1 = 0, p2 = 0
    for (let i = 0; i < length; i++) {
        const t = i / sampleRate
        p1 += 2 * Math.PI * (190 + 60 * Math.exp(-t / 0.01)) / sampleRate
        p2 += 2 * Math.PI * 335 / sampleRate
        const tone = (Math.sin(p1) * 0.7 + Math.sin(p2) * 0.35) * Math.exp(-t / 0.06)
        const rattle = high(band(noise())) * Math.exp(-t / 0.13) * 2.2
        out[i] = Math.tanh((tone + rattle) * 1.4)
    }
    return dripNormalize(out, 0.9)
}

function dripClap(sampleRate) {
    const length = Math.floor(sampleRate * 0.45), out = new Float32Array(length)
    const noise = dripRandom(3), band = dripBiquad("bandpass", 1250, 1.1, sampleRate), high = dripBiquad("highpass", 600, 0.7, sampleRate)
    const bursts = [0, 0.011, 0.022, 0.031]
    for (let i = 0; i < length; i++) {
        const t = i / sampleRate
        let envelope = 0
        for (let b = 0; b < bursts.length; b++) {
            const d = t - bursts[b]
            if (d >= 0) {envelope = Math.max(envelope, Math.exp(-d / (b === bursts.length - 1 ? 0.12 : 0.008)))}
        }
        out[i] = high(band(noise())) * envelope
    }
    return dripNormalize(out, 0.9)
}

function dripMetal(sampleRate, seconds, decay, seed) {
    // six detuned square waves (classic analog cymbal recipe) plus noise, high-passed
    const ratios = [1, 1.4826, 1.8013, 2.5444, 2.6314, 3.8962], base = 410
    const length = Math.floor(sampleRate * seconds), out = new Float32Array(length)
    const noise = dripRandom(seed), hp1 = dripBiquad("highpass", 7200, 0.8, sampleRate), hp2 = dripBiquad("highpass", 6000, 0.7, sampleRate)
    const band = dripBiquad("bandpass", 10000, 0.9, sampleRate)
    const phases = new Float64Array(ratios.length)
    for (let i = 0; i < length; i++) {
        const t = i / sampleRate
        let metal = 0
        for (let r = 0; r < ratios.length; r++) {
            phases[r] = (phases[r] + base * ratios[r] / sampleRate) % 1
            metal += phases[r] < 0.5 ? 1 : -1
        }
        const x = band(metal / ratios.length + noise() * 0.45)
        out[i] = hp2(hp1(x)) * Math.min(1, t / 0.0005) * Math.exp(-t / decay)
    }
    return dripNormalize(out, 0.8)
}

function dripClosedHat(sampleRate) {return dripMetal(sampleRate, 0.18, 0.035, 4)}

function dripOpenHat(sampleRate) {return dripMetal(sampleRate, 0.9, 0.28, 5)}

function dripCrash(sampleRate) {return dripMetal(sampleRate, 2.4, 0.9, 6)}

function dripRim(sampleRate) {
    const length = Math.floor(sampleRate * 0.12), out = new Float32Array(length)
    const noise = dripRandom(7), band = dripBiquad("bandpass", 2600, 3, sampleRate)
    let p1 = 0, p2 = 0
    for (let i = 0; i < length; i++) {
        const t = i / sampleRate
        p1 += 2 * Math.PI * 1720 / sampleRate
        p2 += 2 * Math.PI * 480 / sampleRate
        out[i] = (Math.sin(p1) * 0.6 + Math.sin(p2) * 0.5) * Math.exp(-t / 0.012) + band(noise()) * Math.exp(-t / 0.006)
    }
    return dripNormalize(out, 0.85)
}

function dripPerc(sampleRate) {
    // a short pitched "drip" blip
    const length = Math.floor(sampleRate * 0.3), out = new Float32Array(length)
    let phase = 0
    for (let i = 0; i < length; i++) {
        const t = i / sampleRate
        phase += 2 * Math.PI * (620 + 900 * Math.exp(-t / 0.018)) / sampleRate
        out[i] = Math.sin(phase + 0.8 * Math.sin(phase * 2.01)) * Math.exp(-t / 0.07)
    }
    return dripNormalize(out, 0.85)
}

// name, MIDI note of the pad, render function, slot options
const DrippyKit = [
    {name: "Drip Kick", note: 36, render: dripKick},
    {name: "Drip 808", note: 37, render: drip808},
    {name: "Drip Snare", note: 38, render: dripSnare},
    {name: "Drip Clap", note: 39, render: dripClap},
    {name: "Drip Rim", note: 40, render: dripRim},
    {name: "Drip Closed Hat", note: 42, render: dripClosedHat, exclude: true},
    {name: "Drip Open Hat", note: 46, render: dripOpenHat, exclude: true},
    {name: "Drip Perc", note: 47, render: dripPerc},
    {name: "Drip Crash", note: 49, render: dripCrash}
]
