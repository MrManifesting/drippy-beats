import {UUID} from "@opendaw/lib-std"
import {ClassicWaveform} from "@opendaw/lib-dsp"
import {Box} from "@opendaw/lib-box"
import {
    DelayDeviceBoxAdapter, InstrumentFactories, PresetEncoder, PresetHeader, ProjectSkeleton
} from "@opendaw/studio-adapters"
import {
    AudioUnitBox, CaptureMidiBox, CompressorDeviceBox, DelayDeviceBox, MaximizerDeviceBox, RevampDeviceBox,
    ReverbDeviceBox, VaporisateurDeviceBox
} from "@opendaw/studio-boxes"
import {AudioUnitType, IconSymbol, VoicingMode} from "@opendaw/studio-enums"
import {EffectFactories, PresetMeta, Project} from "@opendaw/studio-core"

// The "Drippy" preset pack: stock presets for the built-in devices, built in memory (no download needed).
// They appear next to the cloud presets in the device browser and in each device's preset pager.
export namespace DrippyPresets {
    type Entry = { readonly meta: PresetMeta, readonly build: () => ArrayBufferLike }

    const created = Date.UTC(2026, 10, 28)
    const tags = ["drippy"]

    const scratch = () => {
        const skeleton = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} = skeleton
        boxGraph.beginTransaction()
        // Create the boxes in sequence and wire them after: constructing a box
        // inside another box's create callback throws ("Cannot construct box
        // while other box is constructing").
        const capture = CaptureMidiBox.create(boxGraph, UUID.generate())
        const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(0)
            box.type.setValue(AudioUnitType.Instrument)
            box.capture.refer(capture)
        })
        return {boxGraph, unit, project: {boxGraph} as unknown as Project}
    }

    const vaporisateur = (name: string, configure: (box: VaporisateurDeviceBox) => void) => (): ArrayBufferLike => {
        const {boxGraph, unit} = scratch()
        const box = InstrumentFactories.Vaporisateur.create(boxGraph, unit.input, name, IconSymbol.Vaporisateur)
        configure(box)
        boxGraph.endTransaction()
        return PresetEncoder.encodeLayerInstrument(box)
    }

    const effect = <B extends Box>(key: keyof typeof EffectFactories.AudioNamed, name: string, configure: (box: B) => void) =>
        (): ArrayBufferLike => {
            const {boxGraph, unit, project} = scratch()
            const box = EffectFactories.AudioNamed[key].create(project, unit.audioEffects, 0) as unknown as B
            ;(box as unknown as { label: { setValue(value: string): void } }).label.setValue(name)
            configure(box)
            boxGraph.endTransaction()
            return PresetEncoder.encodeEffects([box], PresetHeader.ChainKind.Audio)
        }

    const instrumentMeta = (uuid: string, name: string, description: string): PresetMeta =>
        ({uuid: uuid as UUID.String, name, description, created, modified: created, tags, category: "instrument", device: "Vaporisateur"})

    const effectMeta = (uuid: string, name: string, description: string,
                        device: EffectFactories.AudioEffectKeys): PresetMeta =>
        ({uuid: uuid as UUID.String, name, description, created, modified: created, tags, category: "audio-effect", device})

    const delayIndex = (n: number, d: number): number =>
        Math.max(0, DelayDeviceBoxAdapter.Fractions.findIndex(([a, b]) => a === n && b === d))

    const Entries: ReadonlyArray<Entry> = [
        {
            meta: instrumentMeta("d1a0b808-0001-4000-8000-000000000001", "Drip Supersaw Lead",
                "Wide five-voice unison saw lead with a second saw a fifth up."),
            build: vaporisateur("Drip Supersaw Lead", box => {
                const [osc1, osc2] = box.oscillators.fields()
                osc1.waveform.setValue(ClassicWaveform.saw); osc1.volume.setValue(-3)
                osc2.waveform.setValue(ClassicWaveform.saw); osc2.volume.setValue(-9); osc2.tune.setValue(700)
                box.unisonCount.setValue(5); box.unisonDetune.setValue(28); box.unisonStereo.setValue(1)
                box.cutoff.setValue(6500); box.resonance.setValue(0.4); box.filterEnvelope.setValue(0.25)
                box.attack.setValue(0.003); box.decay.setValue(0.35); box.sustain.setValue(0.7); box.release.setValue(0.35)
            })
        },
        {
            meta: instrumentMeta("d1a0b808-0001-4000-8000-000000000002", "Drip Super Pad",
                "Slow, wide unison pad with a breathing filter LFO."),
            build: vaporisateur("Drip Super Pad", box => {
                const [osc1, osc2] = box.oscillators.fields()
                osc1.waveform.setValue(ClassicWaveform.saw); osc1.volume.setValue(-4)
                osc2.waveform.setValue(ClassicWaveform.triangle); osc2.volume.setValue(-8); osc2.octave.setValue(-1)
                box.unisonCount.setValue(5); box.unisonDetune.setValue(18); box.unisonStereo.setValue(1)
                box.cutoff.setValue(2200); box.resonance.setValue(0.3)
                box.attack.setValue(0.8); box.decay.setValue(1.0); box.sustain.setValue(0.9); box.release.setValue(1.8)
                box.lfo.rate.setValue(0.25); box.lfo.targetCutoff.setValue(0.3)
            })
        },
        {
            meta: instrumentMeta("d1a0b808-0001-4000-8000-000000000003", "Drip Pluck",
                "Short filtered pluck for melodies and arps."),
            build: vaporisateur("Drip Pluck", box => {
                const [osc1, osc2] = box.oscillators.fields()
                osc1.waveform.setValue(ClassicWaveform.square); osc1.volume.setValue(-4)
                osc2.waveform.setValue(ClassicWaveform.saw); osc2.volume.setValue(-10); osc2.octave.setValue(1)
                box.cutoff.setValue(900); box.resonance.setValue(0.8); box.filterEnvelope.setValue(0.7)
                box.attack.setValue(0.001); box.decay.setValue(0.22); box.sustain.setValue(0.0); box.release.setValue(0.25)
            })
        },
        {
            meta: instrumentMeta("d1a0b808-0001-4000-8000-000000000004", "Drip Sub 808 (mono glide)",
                "Monophonic sine sub with glide: overlapping notes slide. A lighter alternative to the Drip 808 script."),
            build: vaporisateur("Drip Sub 808", box => {
                const [osc1, osc2] = box.oscillators.fields()
                osc1.waveform.setValue(ClassicWaveform.sine); osc1.volume.setValue(0); osc1.octave.setValue(-1)
                osc2.volume.setValue(Number.NEGATIVE_INFINITY)
                box.voicingMode.setValue(VoicingMode.Monophonic); box.glideTime.setValue(0.25)
                box.cutoff.setValue(1800); box.resonance.setValue(0.1)
                box.attack.setValue(0.002); box.decay.setValue(1.6); box.sustain.setValue(0.3); box.release.setValue(0.2)
            })
        },
        {
            meta: effectMeta("d1a0b808-0002-4000-8000-000000000001", "Drip Sidechain Pump",
                "Hard ducking for the classic pump. Pick the kick as Side Chain source on the device.", "Compressor"),
            build: effect<CompressorDeviceBox>("Compressor", "Drip Sidechain Pump", box => {
                box.threshold.setValue(-32); box.ratio.setValue(10); box.attack.setValue(0.5); box.release.setValue(160)
                box.automakeup.setValue(false); box.makeup.setValue(3)
            })
        },
        {
            meta: effectMeta("d1a0b808-0002-4000-8000-000000000002", "Drip Hall",
                "Big, darkish hall for pads and claps (use on a send).", "Reverb"),
            build: effect<ReverbDeviceBox>("Reverb", "Drip Hall", box => {
                box.decay.setValue(0.8); box.preDelay.setValue(0.03); box.damp.setValue(0.45); box.wet.setValue(-6)
            })
        },
        {
            meta: effectMeta("d1a0b808-0002-4000-8000-000000000003", "Drip Dotted Delay",
                "3/16 ping-pong delay with a darker feedback path.", "Delay"),
            build: effect<DelayDeviceBox>("Delay", "Drip Dotted Delay", box => {
                box.delayMusical.setValue(delayIndex(3, 16)); box.feedback.setValue(0.38); box.filter.setValue(-0.35)
                box.wet.setValue(-10)
            })
        },
        {
            meta: effectMeta("d1a0b808-0002-4000-8000-000000000004", "Drip Limiter",
                "Master limiter, -3 dB drive into the ceiling.", "Maximizer"),
            build: effect<MaximizerDeviceBox>("Maximizer", "Drip Limiter", box => {box.threshold.setValue(-3)})
        },
        {
            meta: effectMeta("d1a0b808-0002-4000-8000-000000000005", "Drip Clean Low End",
                "Parametric EQ: low cut at 30 Hz, a little air on top.", "Revamp"),
            build: effect<RevampDeviceBox>("Revamp", "Drip Clean Low End", box => {
                box.highPass.enabled.setValue(true); box.highPass.frequency.setValue(30)
                box.highShelf.enabled.setValue(true); box.highShelf.frequency.setValue(9000); box.highShelf.gain.setValue(2)
            })
        },
        {
            meta: effectMeta("d1a0b808-0002-4000-8000-000000000006", "Drip Drum Glue",
                "Gluey bus compression for drums: gentle ratio, slow-ish attack, firm release.", "Compressor"),
            build: effect<CompressorDeviceBox>("Compressor", "Drip Drum Glue", box => {
                box.threshold.setValue(-18); box.ratio.setValue(4); box.attack.setValue(10); box.release.setValue(120)
                box.automakeup.setValue(false); box.makeup.setValue(2)
            })
        },
        {
            meta: effectMeta("d1a0b808-0002-4000-8000-000000000007", "Drip Vocal Air",
                "Gentle air shelf on top with a low cut underneath, for vocals that sit forward.", "Revamp"),
            build: effect<RevampDeviceBox>("Revamp", "Drip Vocal Air", box => {
                box.highPass.enabled.setValue(true); box.highPass.frequency.setValue(80)
                box.highShelf.enabled.setValue(true); box.highShelf.frequency.setValue(12000); box.highShelf.gain.setValue(3)
            })
        }
    ]

    export const list = (): ReadonlyArray<PresetMeta> => Entries.map(entry => entry.meta)

    export const has = (uuid: UUID.Bytes): boolean => Entries.some(entry => entry.meta.uuid === UUID.toString(uuid))

    export const load = (uuid: UUID.Bytes): ArrayBuffer => {
        const entry = Entries.find(candidate => candidate.meta.uuid === UUID.toString(uuid))
        if (entry === undefined) {throw new Error(`Unknown Drippy preset ${UUID.toString(uuid)}`)}
        return entry.build() as ArrayBuffer
    }
}
