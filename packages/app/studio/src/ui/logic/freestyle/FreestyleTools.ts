import {DefaultObservableValue, Errors, Option, RuntimeNotifier} from "@opendaw/lib-std"
import {AudioData, WavFile} from "@opendaw/lib-dsp"
import {Files} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {ExternalLib, MixdownSection, Project} from "@opendaw/studio-core"
import {AudioUnitType} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {createStudioScriptHost} from "@/service/StudioScriptHost"
import {Mixdowns} from "@/service/Mixdowns"
import {AudioFormats} from "@/audio/AudioFormats"
import {DrippyContent} from "@/ui/logic/drippy/DrippyContent"
import {FreestyleSession} from "./FreestyleSession"
import {chainLabels, VocalPreset, VocalPresets} from "./VocalPresets"

export namespace FreestyleTools {
    // ---- Drippy Vocal

    export const ChainLabels = chainLabels(VocalPresets[0])

    export const effectLabels = (project: Project, vocalLabel: string): ReadonlyArray<string> => {
        const unit = FreestyleSession.findVocal(project, vocalLabel)
        if (unit === undefined) {return []}
        return unit.audioEffects.pointerHub.incoming()
            .map(({box}) => (box as unknown as { label?: { getValue(): string } }).label?.getValue() ?? "")
    }

    export const hasChain = (project: Project, vocalLabel: string, preset: VocalPreset = VocalPresets[0]): boolean => {
        const labels = effectLabels(project, vocalLabel)
        return chainLabels(preset).every(label => labels.includes(label))
    }

    // high-pass + EQ, compressor, de-esser, tuning in the project key, reverb and delay sends (settings per preset)
    export const applyVocalChain = async (service: StudioService, vocalLabel: string,
                                          preset: VocalPreset = VocalPresets[0]): Promise<boolean> => {
        const {status, error} = await Promises.tryCatch(createStudioScriptHost(service)
            .executeScript(DrippyContent.vocalChainSource(vocalLabel, preset), {
                sampleRate: service.audioContext.sampleRate,
                baseFrequency: 440.0
            }))
        if (status === "rejected") {
            console.warn("[Freestyle] vocal chain failed", error)
            RuntimeNotifier.notify({message: "Could not add the Drippy Vocal chain.", icon: "Warning"})
            return false
        }
        for (let attempt = 0; attempt < 40; attempt++) {
            if (service.hasProfile && hasChain(service.project, vocalLabel, preset)) {return true}
            await new Promise(resolve => setTimeout(resolve, 50))
        }
        return service.hasProfile && hasChain(service.project, vocalLabel, preset)
    }

    // ---- Bounce song

    export type BounceRange = "song" | "loop"

    export type BounceResult = {
        files: Array<{ name: string, bytes: number }>
        mp3: "ok" | "failed"
        zip: ArrayBuffer
        name: string
    }

    const render = async (project: Project, section: MixdownSection, mute: (unitLabel: string, vocal: boolean) => boolean,
                          progress: DefaultObservableValue<number>, signal: AbortSignal): Promise<AudioData> => {
        const copy = project.copy()
        copy.editing.modify(() => {
            for (const unit of FreestyleSession.audioUnits(copy)) {
                if (unit.type.getValue() === AudioUnitType.Output) {continue} // the master carries both
                if (mute(FreestyleSession.unitLabel(unit), FreestyleSession.isVocalSide(unit))) {unit.mute.setValue(true)}
            }
        }, false)
        return Mixdowns.render(copy, Option.None, section, progress, signal, 48_000)
    }

    const peak = (audio: AudioData): number => {
        let max = 0
        for (const channel of audio.frames) {
            for (let index = 0; index < channel.length; index += 7) {max = Math.max(max, Math.abs(channel[index]))}
        }
        return max
    }

    // renders the song (or the loop), the beat without vocals and the vocals without the beat, and zips them
    // with an MP3 of the song when FFmpeg can load
    export const bounce = async (project: Project, songName: string, range: BounceRange): Promise<Option<BounceResult>> => {
        const sections = MixdownSection.collect(project)
        const section = MixdownSection.find(sections, range)
        const abort = new AbortController()
        const progress = new DefaultObservableValue(0.0)
        const parts: Array<[string, (label: string, vocal: boolean) => boolean]> = [
            ["Song", () => false],
            ["Beat", (_label, vocal) => vocal],
            ["Vocals", (_label, vocal) => !vocal]
        ]
        const rendered: Array<[string, AudioData]> = []
        for (let index = 0; index < parts.length; index++) {
            const [name, mute] = parts[index]
            const dialog = RuntimeNotifier.progress({
                headline: `Bouncing ${name.toLowerCase()} (${index + 1}/${parts.length})...`,
                progress, cancel: () => abort.abort()
            })
            progress.setValue(0)
            const result = await Promises.tryCatch(render(project, section, mute, progress, abort.signal))
            dialog.terminate()
            if (result.status === "rejected") {
                if (!Errors.isAbort(result.error)) {
                    console.warn("[Freestyle] bounce failed", result.error)
                    RuntimeNotifier.notify({message: "Bounce failed.", icon: "Warning"})
                }
                return Option.None
            }
            rendered.push([name, result.value])
        }
        const lib = await ExternalLib.JSZip()
        if (lib.status === "rejected") {
            RuntimeNotifier.notify({message: "Could not load the zip library.", icon: "Warning"})
            return Option.None
        }
        const zip = new lib.value()
        const files: Array<{ name: string, bytes: number }> = []
        const add = (name: string, data: ArrayBuffer) => {
            zip.file(name, data, {binary: true})
            files.push({name, bytes: data.byteLength})
        }
        const base = songName.replace(/[\\/:*?"<>|]+/g, "-").trim() || "Freestyle"
        for (const [name, audio] of rendered) {
            add(name === "Song" ? `${base}.wav` : `Stems/${base} - ${name}.wav`, WavFile.encodeFloats(audio))
        }
        let mp3: "ok" | "failed" = "failed"
        const format = AudioFormats.All.find(format => format.extension === "mp3")
        if (format !== undefined) {
            const encoded = await Promises.tryCatch(format.encode(rendered[0][1]))
            if (encoded.status === "resolved") {
                add(`${base}.mp3`, encoded.value)
                mp3 = "ok"
            } else {
                console.warn("[Freestyle] mp3 failed", encoded.error)
            }
        }
        const levels = rendered.map(([name, audio]) => `${name}: peak ${peak(audio).toFixed(3)}`).join(", ")
        zip.file("README.txt", [
            `${base}, bounced with Drippy Beats (${section.label}, 48 kHz, 32-bit float WAV).`,
            `${base}.wav is the full song${mp3 === "ok" ? ` and ${base}.mp3 the same mix as a 320 kbps MP3` : ""}.`,
            `Stems/: the beat without the vocals, and the vocals (with their effects and sends) without the beat.`,
            mp3 === "ok" ? "" : "The MP3 is missing: the encoder (FFmpeg) could not load. Export it later with File > Export > Mixdown.",
            `Levels: ${levels}`
        ].filter(line => line.length > 0).join("\n"))
        const archive = await zip.generateAsync({type: "arraybuffer", compression: "DEFLATE", compressionOptions: {level: 6}})
        return Option.wrap({files, mp3, zip: archive, name: `${base} - Bounce.zip`})
    }

    export const save = (result: BounceResult): Promise<void> => Files.saveWithApproval({
        buffer: result.zip,
        headline: "Save your song",
        message: result.files.map(file => file.name).join(", "),
        suggestedName: result.name
    })
}
