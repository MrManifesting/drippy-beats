// Small pure helpers for share previews and comment pins (unit-tested; the listen page has a copy of `format`).
export namespace ShareMath {
    // the loudest sample (any channel) in each of `count` equal slices, 0..1
    export const peaks = (frames: ReadonlyArray<Float32Array>, length: number, count: number): Array<number> => {
        const result = new Array<number>(count).fill(0)
        if (length === 0 || frames.length === 0) {return result}
        const step = length / count
        for (let bin = 0; bin < count; bin++) {
            const from = Math.floor(bin * step), to = Math.min(length, Math.floor((bin + 1) * step))
            let max = 0
            for (const channel of frames) {
                for (let index = from; index < to; index += 4) {
                    const value = Math.abs(channel[index])
                    if (value > max) {max = value}
                }
            }
            result[bin] = Math.min(1, max)
        }
        return result
    }

    // 16-bit stereo-or-mono PCM WAV: the fallback preview when the MP3 encoder cannot load
    export const toWav16 = (frames: ReadonlyArray<Float32Array>, length: number, sampleRate: number): ArrayBuffer => {
        const channels = Math.min(2, frames.length)
        const bytes = new ArrayBuffer(44 + length * channels * 2)
        const view = new DataView(bytes)
        const text = (offset: number, value: string) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)))
        text(0, "RIFF"); view.setUint32(4, 36 + length * channels * 2, true); text(8, "WAVE")
        text(12, "fmt "); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, channels, true)
        view.setUint32(24, sampleRate, true); view.setUint32(28, sampleRate * channels * 2, true)
        view.setUint16(32, channels * 2, true); view.setUint16(34, 16, true)
        text(36, "data"); view.setUint32(40, length * channels * 2, true)
        let offset = 44
        for (let index = 0; index < length; index++) {
            for (let channel = 0; channel < channels; channel++) {
                const value = Math.max(-1, Math.min(1, frames[channel][index]))
                view.setInt16(offset, value < 0 ? value * 0x8000 : value * 0x7fff, true)
                offset += 2
            }
        }
        return bytes
    }

    // mono at half the sample rate (2-tap average): keeps a 3-minute WAV fallback under the 15 MB preview limit
    export const downmixHalf = (frames: ReadonlyArray<Float32Array>, length: number): Float32Array => {
        const out = new Float32Array(Math.floor(length / 2))
        const channels = Math.max(1, frames.length)
        for (let index = 0; index < out.length; index++) {
            let sum = 0
            for (const channel of frames) {sum += channel[index * 2] + channel[index * 2 + 1]}
            out[index] = sum / (2 * channels)
        }
        return out
    }

    export const format = (seconds: number): string => {
        const total = Math.max(0, Math.floor(seconds))
        return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`
    }

    // "1:23", "83", "1:23.5" → seconds (null when it is not a time)
    export const parseTime = (text: string): number | null => {
        const match = text.trim().match(/^(?:(\d+):)?(\d+(?:\.\d+)?)$/)
        if (match === null) {return null}
        const minutes = match[1] === undefined ? 0 : parseInt(match[1], 10)
        const seconds = parseFloat(match[2])
        if (match[1] !== undefined && seconds >= 60) {return null}
        return minutes * 60 + seconds
    }

    // comments close together share one pin: groups within `gap` pixels
    export const cluster = <T extends { x: number }>(items: ReadonlyArray<T>, gap: number): Array<Array<T>> => {
        const sorted = [...items].sort((a, b) => a.x - b.x)
        const groups: Array<Array<T>> = []
        for (const item of sorted) {
            const last = groups.at(-1)
            if (last !== undefined && item.x - last[0].x <= gap) {last.push(item)} else {groups.push([item])}
        }
        return groups
    }
}
