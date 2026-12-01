import KitDsp from "./kit-dsp.js?raw"
import Drip808 from "./drip-808.js?raw"
import DripSuperSaw from "./drip-supersaw.js?raw"
import TriOsc from "./tri-osc.js?raw"
import TrapTemplate from "./trap-template.js?raw"
import DripDeEsser from "./drip-deesser.js?raw"
import DripPluck from "./drip-pluck.js?raw"
import DripChorus from "./drip-chorus.js?raw"
import DripSaturator from "./drip-saturator.js?raw"
import DripBitcrusher from "./drip-bitcrusher.js?raw"
import DripTune from "./drip-tune.js?raw"
import DripPhaser from "./drip-phaser.js?raw"
import DripTremolo from "./drip-tremolo.js?raw"
import DripAutoWah from "./drip-autowah.js?raw"
import DripWidener from "./drip-widener.js?raw"
import DripKeys from "./drip-keys.js?raw"
import {VocalPreset, VocalPresets} from "@/ui/logic/freestyle/VocalPresets"
import VocalChain from "./vocal-chain.js?raw"
import {CommunityScript} from "@/opendaw-api/CommunityIndex"

// Drippy Beats' own instruments and template, all original code (AGPL-3.0-or-later like the rest of the studio).
// They are listed next to the community scripts, so they show up in the device browser, the Spotlight and the
// script browsers of Apparat and the code editor, and they work offline.
export namespace DrippyContent {
    export const Author = {name: "Drippy Beats", url: "https://github.com/MrManifesting/drippy-beats"}
    export const Repository = "https://github.com/MrManifesting/drippy-beats/tree/track-management/packages/app/studio/src/ui/logic/drippy"

    export const templateSource = (): string => [
        KitDsp,
        `const DRIP_808_CODE = ${JSON.stringify(Drip808)}`,
        `const DRIP_SUPERSAW_CODE = ${JSON.stringify(DripSuperSaw)}`,
        `const TRI_OSC_CODE = ${JSON.stringify(TriOsc)}`,
        TrapTemplate
    ].join("\n")

    // the "Drippy Vocal" chain for a vocal track (see vocal-chain.js)
    export const vocalChainSource = (vocalLabel: string, preset: VocalPreset = VocalPresets[0]): string => [
        `const VOCAL_LABEL = ${JSON.stringify(vocalLabel)}`,
        `const DEESSER_CODE = ${JSON.stringify(DripDeEsser)}`,
        `const TUNE_CODE = ${JSON.stringify(DripTune)}`,
        `const PRESET = ${JSON.stringify(preset)}`,
        VocalChain
    ].join("\n")

    const created = Date.UTC(2026, 10, 28)

    const entry = (uuid: string, slug: string, name: string, description: string,
                   target: CommunityScript["target"], tags: ReadonlyArray<string>): CommunityScript => ({
        uuid, slug, name, description, author: Author, tags: ["drippy", ...tags], license: "AGPL-3.0-or-later",
        url: `${slug}.js`, size: 0, created, modified: created, source: Repository, minApi: 1, target,
        language: "js"
    })

    const sources = new Map<string, () => string>()

    const register = (script: CommunityScript, source: () => string): CommunityScript => {
        sources.set(script.uuid, source)
        return {...script, size: source().length}
    }

    export const Scripts: ReadonlyArray<CommunityScript> = [
        register(entry("d1a0b808-0000-4000-8000-000000000808", "drippy-808", "Drip 808",
            "Punchy 808 bass with drive and FL-style slides: overlapping notes glide without retriggering.",
            "apparat", ["bass", "808", "trap", "glide"]), () => Drip808),
        register(entry("d1a0b808-0000-4000-8000-0000000003c5", "drippy-tri-osc", "Tri-Osc",
            "Three-oscillator synth (sine, triangle, saw, square, noise) with coarse/fine tune, filter and ADSR.",
            "apparat", ["synth", "lead", "bass"]), () => TriOsc),
        register(entry("d1a0b808-0000-4000-8000-000000005a55", "drippy-supersaw", "Drip SuperSaw",
            "Seven-voice supersaw lead and pad with stereo spread, a saw-to-square wave morph and a resonant filter.",
            "apparat", ["synth", "lead", "pad", "supersaw"]), () => DripSuperSaw),
        register(entry("d1a0b808-0000-4000-8000-00000000bea7", "drippy-trap-starter", "Drippy Trap Starter",
            "New 140 bpm trap project: Drippy Trap Kit, Drip 808 with slides, sidechained SuperSaw pad, Tri-Osc lead, sends and a limiter.",
            "project", ["template", "trap"]), templateSource),
        register(entry("d1a0b808-0000-4000-8000-0000000de55e", "drippy-de-esser", "Drip De-Esser",
            "Split-band de-esser for vocals: turns down only the hiss band when an 's' gets loud.",
            "werkstatt", ["vocal", "de-esser", "dynamics"]), () => DripDeEsser),
        register(entry("d1a0b808-0000-4000-8000-00000000b1a5", "drippy-pluck", "Drip Pluck",
            "Plucked-string synth (Karplus-Strong): bright trap plucks, kalimba-like tones and mellow keys.",
            "apparat", ["pluck", "keys", "string", "trap"]), () => DripPluck),
        register(entry("d1a0b808-0000-4000-8000-00000000c0f5", "drippy-chorus", "Drip Chorus",
            "Classic modulated-delay chorus: two delay lines wobble in opposite phase for width without losing centre.",
            "werkstatt", ["chorus", "modulation", "width"]), () => DripChorus),
        register(entry("d1a0b808-0000-4000-8000-00000000a7a7", "drippy-saturator", "Drip Saturator",
            "Tape-style tanh saturator: fattens 808s, drums and vocals, with a normalised output.",
            "werkstatt", ["saturation", "drive", "distortion"]), () => DripSaturator),
        register(entry("d1a0b808-0000-4000-8000-00000000b17c", "drippy-bitcrusher", "Drip Bitcrusher",
            "Lo-fi bitcrusher: holds samples and quantizes levels for crunchy drums and dusty melodies.",
            "werkstatt", ["bitcrusher", "lo-fi", "crush"]), () => DripBitcrusher),
        register(entry("d1a0b808-0000-4000-8000-000000007e00", "drippy-tune", "Drip Tune",
            "Basic pitch correction (YIN): snaps sung notes to the scale with a two-tap delay-line pitch shifter.",
            "werkstatt", ["vocal", "tune", "pitch"]), () => DripTune),
        register(entry("d1a0b808-0000-4000-8000-00000000f147", "drippy-phaser", "Drip Phaser",
            "Four-stage phaser: an LFO sweeps the notches for a slow whoosh over pads, keys and guitars.",
            "werkstatt", ["phaser", "modulation"]), () => DripPhaser),
        register(entry("d1a0b808-0000-4000-8000-00000000be10", "drippy-tremolo", "Drip Tremolo",
            "Amplitude tremolo: an LFO rides the volume, from a smooth pulse to a choppy near-square chop.",
            "werkstatt", ["tremolo", "modulation", "amplitude"]), () => DripTremolo),
        register(entry("d1a0b808-0000-4000-8000-00000000a0a7", "drippy-autowah", "Drip Auto-Wah",
            "Envelope-follower auto-wah: the louder you play, the higher a resonant band-pass sweeps.",
            "werkstatt", ["auto-wah", "wah", "filter", "funk"]), () => DripAutoWah),
        register(entry("d1a0b808-0000-4000-8000-000000007d3d", "drippy-widener", "Drip Stereo Widener",
            "Mid/side stereo widener: turns up the sides against the middle; 0 collapses to mono.",
            "werkstatt", ["stereo", "width", "widener"]), () => DripWidener),
        register(entry("d1a0b808-0000-4000-8000-00000000e1e5", "drippy-keys", "Drip Keys",
            "Rhodes-style electric piano: a sine fundamental with a fast-decaying tine partial that rings more the harder you play.",
            "apparat", ["keys", "electric-piano", "rhodes", "epiano"]), () => DripKeys)
    ]

    export const isDrippy = (script: CommunityScript): boolean => sources.has(script.uuid)

    export const sourceOf = (script: CommunityScript): string | undefined => sources.get(script.uuid)?.()
}
