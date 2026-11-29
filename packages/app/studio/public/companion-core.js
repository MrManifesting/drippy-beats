// Drippy Beats phone companion — pure audio helpers (no DOM, no network, no imports).
// Used by companion.js (the phone capture page) and by companion-core.test.mjs (node --test).
// ES module, so the page loads it with <script type="module"> and node imports it directly.

// Pairing codes: 6 characters, no look-alikes (no 0/O, 1/I/L).
export const CodeAlphabet = "23456789ABCDEFGHJKMNPQRSTUVWXYZ"
export const CodeLength = 6
export const isValidCode = (code) => typeof code === "string"
    && code.length === CodeLength
    && [...code].every(char => CodeAlphabet.includes(char))

export const hzToMidi = hz => 69 + 12 * Math.log2(hz / 440)
export const midiToHz = midi => 440 * Math.pow(2, (midi - 69) / 12)

// Scales arrive as the project's key-track scale mask: bit n set means pitch class n is in the scale
// (major = 2741, minor = 1453). snapMidi finds the nearest in-scale MIDI note to a float pitch.
export const snapMidi = (midiFloat, keyRoot, scaleMask) => {
    // nearest in-scale note by true distance (same search as Drip Tune's snap)
    let best = Math.round(midiFloat), bestDistance = Infinity
    const base = Math.floor(midiFloat) - 12
    for (let m = base; m <= base + 24; m++) {
        const pc = (((m - keyRoot) % 12) + 12) % 12
        if (((scaleMask >> pc) & 1) !== 1) {continue}
        const distance = Math.abs(m - midiFloat)
        if (distance < bestDistance) {bestDistance = distance; best = m}
    }
    return best
}

// 16-bit PCM WAV, mono. The phone records straight to WAV (no phone-codec container), because the
// studio imports WAVs through its sample service and every browser decodes WAV.
export const encodeWavPCM16 = (samples, sampleRate) => {
    const bytes = 44 + samples.length * 2
    const buffer = new ArrayBuffer(bytes)
    const view = new DataView(buffer)
    const writeString = (offset, text) => {for (let i = 0; i < text.length; i++) {view.setUint8(offset + i, text.charCodeAt(i))}}
    writeString(0, "RIFF"); view.setUint32(4, bytes - 8, true); writeString(8, "WAVE")
    writeString(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true)
    view.setUint16(22, 1, true); view.setUint32(24, sampleRate, true)
    view.setUint32(28, sampleRate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true)
    writeString(36, "data"); view.setUint32(40, samples.length * 2, true)
    for (let i = 0; i < samples.length; i++) {
        const value = Math.max(-1, Math.min(1, samples[i]))
        view.setInt16(44 + i * 2, value < 0 ? value * 0x8000 : value * 0x7FFF, true)
    }
    return buffer
}

// YIN pitch detection, ported from the Drip Tune Werkstatt script (drippy/drip-tune.js):
// cumulative-mean-normalised difference, 0.15 threshold, parabolic interpolation, 70-900 Hz.
// Runs offline over a whole take: 4x decimation, 512-sample window, 256-sample hop.
// Returns [{time (seconds, window centre), hz (0 when unvoiced), level (window RMS)}].
const YinDecimate = 4, YinWindow = 512, YinHop = 64, YinThreshold = 0.15, YinMinHz = 70, YinMaxHz = 900
export const pitchTrack = (mono, sampleRate) => {
    const rate = sampleRate / YinDecimate
    const decimated = new Float32Array(Math.floor(mono.length / YinDecimate))
    for (let i = 0; i < decimated.length; i++) {
        let sum = 0
        for (let k = 0; k < YinDecimate; k++) {sum += mono[i * YinDecimate + k] || 0}
        decimated[i] = sum / YinDecimate
    }
    const minLag = Math.max(2, Math.floor(rate / YinMaxHz))
    const maxLag = Math.min(YinWindow - 1, Math.ceil(rate / YinMinHz))
    const d = new Float32Array(YinWindow)
    const frames = []
    for (let start = 0; start + YinWindow <= decimated.length; start += YinHop) {
        let level = 0
        for (let i = 0; i < YinWindow; i++) {level += decimated[start + i] * decimated[start + i]}
        level = Math.sqrt(level / YinWindow)
        const time = (start + YinWindow / 2) * YinDecimate / sampleRate
        if (level < 0.01) {frames.push({time, hz: 0, level}); continue}
        let running = 0, best = -1
        for (let lag = 1; lag <= maxLag + 1; lag++) {
            let sum = 0
            for (let i = 0; i < YinWindow - maxLag - 1; i++) {
                const diff = decimated[start + i] - decimated[start + i + lag]
                sum += diff * diff
            }
            running += sum
            d[lag] = running > 0 ? sum * lag / running : 1
        }
        for (let lag = minLag; lag <= maxLag; lag++) {
            if (d[lag] < YinThreshold) {
                while (lag + 1 <= maxLag && d[lag + 1] < d[lag]) {lag++}
                best = lag
                break
            }
        }
        if (best < 0) {frames.push({time, hz: 0, level}); continue}
        const a = d[best - 1], b = d[best], c = d[best + 1]
        const shift = (a - 2 * b + c) !== 0 ? 0.5 * (a - c) / (a - 2 * b + c) : 0
        frames.push({time, hz: rate / (best + Math.max(-1, Math.min(1, shift))), level})
    }
    return frames
}

const medianOf = (values) => {
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.floor(sorted.length / 2)]
}

// Turns a pitch track into notes: median-filter, group voiced runs (split on gaps or jumps over
// 1.5 semitones), drop runs under 90 ms, snap to the project key/scale, quantise to 16ths at the
// project tempo. Returns [{pitch (MIDI), start (16th steps), length (16th steps), velocity}].
export const notesFromPitch = (track, {bpm, keyRoot, scaleMask}) => {
    if (track.length === 0 || !(bpm > 0)) {return []}
    const stepSeconds = 60 / bpm / 4
    const hopSeconds = track.length > 1 ? Math.max(0.001, track[1].time - track[0].time) : 0.006
    const midi = track.map(frame => frame.hz > 0 ? hzToMidi(frame.hz) : null)
    const smooth = midi.map((value, i) => {
        const window = [midi[i - 1], value, midi[i + 1]].filter(v => v !== null && v !== undefined)
        return window.length === 0 ? null : medianOf(window)
    })
    const segments = []
    let current = null
    const flush = () => {if (current !== null) {segments.push(current); current = null}}
    track.forEach((frame, i) => {
        const m = smooth[i]
        if (m === null || frame.hz <= 0) {flush(); return}
        if (current === null) {
            current = {start: frame.time, end: frame.time + hopSeconds, midis: [m], level: frame.level}
            return
        }
        if (Math.abs(m - medianOf(current.midis)) > 1.5) {
            flush()
            current = {start: frame.time, end: frame.time + hopSeconds, midis: [m], level: frame.level}
            return
        }
        current.end = frame.time + hopSeconds
        current.midis.push(m)
        current.level = Math.max(current.level, frame.level)
    })
    flush()
    const notes = []
    for (const seg of segments) {
        if (seg.end - seg.start < 0.09) {continue}
        const pitch = snapMidi(medianOf(seg.midis), keyRoot, scaleMask)
        const start = Math.max(0, Math.round(seg.start / stepSeconds))
        const length = Math.max(1, Math.round((seg.end - seg.start) / stepSeconds))
        const velocity = Math.round(Math.min(1, 0.6 + seg.level * 1.5) * 100) / 100
        const last = notes.at(-1)
        if (last !== undefined && last.pitch === pitch && start - (last.start + last.length) <= 1) {
            last.length = start + length - last.start
            continue
        }
        notes.push({pitch, start, length, velocity})
    }
    return notes.slice(0, 256)
}
