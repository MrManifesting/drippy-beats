// Renders the Drippy Trap Kit (synthesized, CC0) to 24-bit 44.1 kHz WAV files.
// Usage: node scripts/render-drippy-kit.mjs
import fs from "node:fs"
import path from "node:path"
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..")
const source = fs.readFileSync(path.join(root, "packages/app/studio/src/ui/logic/drippy/kit-dsp.js"), "utf8")
const DrippyKit = new Function(`${source}\nreturn DrippyKit`)()
const outDir = path.join(root, "packages/app/studio/public/drippy/kit")
fs.mkdirSync(outDir, {recursive: true})
const sampleRate = 44100
const wav = (data) => {
    const bytes = 3, buffer = Buffer.alloc(44 + data.length * bytes)
    buffer.write("RIFF", 0); buffer.writeUInt32LE(36 + data.length * bytes, 4); buffer.write("WAVE", 8)
    buffer.write("fmt ", 12); buffer.writeUInt32LE(16, 16); buffer.writeUInt16LE(1, 20); buffer.writeUInt16LE(1, 22)
    buffer.writeUInt32LE(sampleRate, 24); buffer.writeUInt32LE(sampleRate * bytes, 28); buffer.writeUInt16LE(bytes, 32)
    buffer.writeUInt16LE(24, 34); buffer.write("data", 36); buffer.writeUInt32LE(data.length * bytes, 40)
    data.forEach((v, i) => buffer.writeIntLE(Math.round(Math.max(-1, Math.min(1, v)) * 8388607), 44 + i * bytes, 3))
    return buffer
}
for (const pad of DrippyKit) {
    const file = path.join(outDir, `${pad.name.replace(/ /g, "-")}.wav`)
    const data = pad.render(sampleRate)
    let peak = 0, sum = 0
    data.forEach(v => {peak = Math.max(peak, Math.abs(v)); sum += v * v})
    fs.writeFileSync(file, wav(data))
    console.log(path.relative(root, file), `${(data.length / sampleRate).toFixed(2)}s`, `peak ${peak.toFixed(2)}`, `rms ${Math.sqrt(sum / data.length).toFixed(3)}`)
}
