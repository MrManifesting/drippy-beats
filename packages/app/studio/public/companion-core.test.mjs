// Phone companion core: node --test. Run: node --test packages/app/studio/public/companion-core.test.mjs
import {test} from "node:test"
import assert from "node:assert/strict"
import {pitchTrack, notesFromPitch, encodeWavPCM16, isValidCode, snapMidi} from "./companion-core.js"

const sine = (hz, seconds, sampleRate = 48000, amplitude = 0.5) => {
    const samples = new Float32Array(Math.floor(seconds * sampleRate))
    for (let i = 0; i < samples.length; i++) {samples[i] = amplitude * Math.sin(2 * Math.PI * hz * i / sampleRate)}
    return samples
}
const median = (values) => {
    const sorted = [...values].sort((a, b) => a - b)
    return sorted[Math.floor(sorted.length / 2)]
}

test("YIN finds a 440 Hz sine", () => {
    const track = pitchTrack(sine(440, 1), 48000)
    const voiced = track.filter(frame => frame.hz > 0)
    assert.ok(voiced.length > track.length * 0.8, `most frames voiced, got ${voiced.length}/${track.length}`)
    const hz = median(voiced.map(frame => frame.hz))
    assert.ok(Math.abs(hz - 440) < 3, `median ${hz.toFixed(1)} Hz, expected ~440`)
})

test("YIN finds a 220 Hz sine and silence is unvoiced", () => {
    const track = pitchTrack(sine(220, 0.5), 48000)
    const voiced = track.filter(frame => frame.hz > 0)
    assert.ok(Math.abs(median(voiced.map(frame => frame.hz)) - 220) < 3)
    const silent = pitchTrack(new Float32Array(48000), 48000)
    assert.ok(silent.every(frame => frame.hz === 0), "silence has no pitch")
})

test("hum-to-notes: two sung notes become two notes, snapped to C major", () => {
    const sampleRate = 48000
    const first = sine(261.63, 0.5, sampleRate) // C4
    const second = sine(329.63, 0.5, sampleRate) // E4
    const joined = new Float32Array(first.length + second.length)
    joined.set(first, 0); joined.set(second, first.length)
    const track = pitchTrack(joined, sampleRate)
    // C major mask: C D E F G A B = bits 0,2,4,5,7,9,11
    const major = (1 << 0) | (1 << 2) | (1 << 4) | (1 << 5) | (1 << 7) | (1 << 9) | (1 << 11)
    const notes = notesFromPitch(track, {bpm: 120, keyRoot: 0, scaleMask: major})
    assert.equal(notes.length, 2, `expected 2 notes, got ${JSON.stringify(notes)}`)
    assert.equal(notes[0].pitch, 60, "first note is C4 (60)")
    assert.equal(notes[1].pitch, 64, "second note is E4 (64)")
    assert.ok(notes[0].start === 0, "first note starts at step 0")
    assert.ok(notes[1].start > notes[0].start, "second note starts later")
})

test("snapMidi respects the scale mask", () => {
    const major = (1 << 0) | (1 << 2) | (1 << 4) | (1 << 5) | (1 << 7) | (1 << 9) | (1 << 11)
    assert.equal(snapMidi(61.4, 0, major), 62, "61.4 is nearer D (0.6) than C (1.4)")
    assert.equal(snapMidi(60.6, 0, major), 60, "60.6 is nearer C (0.6) than D (1.4)")
    assert.equal(snapMidi(61.0, 0, major), 60, "exact C# is equidistant; ties go to the lower note")
})

test("WAV encode: header and length", () => {
    const samples = new Float32Array([0, 0.5, -0.5, 1, -1])
    const buffer = encodeWavPCM16(samples, 48000)
    assert.equal(buffer.byteLength, 44 + 10)
    const view = new DataView(buffer)
    const text = (offset, length) => String.fromCharCode(...new Uint8Array(buffer, offset, length))
    assert.equal(text(0, 4), "RIFF"); assert.equal(text(8, 4), "WAVE"); assert.equal(text(36, 4), "data")
    assert.equal(view.getUint32(24, true), 48000, "sample rate")
    assert.equal(view.getUint16(22, true), 1, "mono")
    assert.equal(view.getInt16(44 + 2 * 2, true), -16384, "sample -0.5 encodes as -16384")
})

test("pairing code validation", () => {
    assert.equal(isValidCode("K7M2QX"), true)
    assert.equal(isValidCode("K7M2Q"), false, "too short")
    assert.equal(isValidCode("K7M2QXY"), false, "too long")
    assert.equal(isValidCode("K7M2Q0"), false, "0 is not in the alphabet")
    assert.equal(isValidCode("k7m2qx"), false, "lowercase is not in the alphabet")
})
