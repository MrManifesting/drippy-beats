// One-click vocal chains for a freestyle track. Each preset sets the same chain (EQ → compressor → JS de-esser →
// tuning → reverb and delay sends, see drippy/vocal-chain.js) with different settings.
export type VocalPreset = {
    readonly id: string
    readonly name: string
    readonly emoji: string
    readonly description: string
    readonly eq: { highPass: number, mud: number, presence: number, air: number, lowPass: number }
    readonly comp: { threshold: number, ratio: number, attack: number, release: number }
    readonly deesser: { freq: number, threshold: number, range: number, speed: number }
    readonly tune: { engine: "autotune" | "drip-tune" | "off", amount: number, speed: number, smooth: number }
    readonly reverb: number  // send in dB
    readonly delay: number   // send in dB
}

export const VocalPresets: ReadonlyArray<VocalPreset> = [
    {
        id: "drippy", name: "Drippy Vocal", emoji: "✨",
        description: "The all-rounder: clean EQ, firm compression, de-essing, Autotune in the project key, reverb and delay.",
        eq: {highPass: 90, mud: -2.5, presence: 2, air: 2.5, lowPass: 0},
        comp: {threshold: -20, ratio: 4, attack: 3, release: 80},
        deesser: {freq: 6500, threshold: -30, range: 10, speed: 0.5},
        tune: {engine: "autotune", amount: 1, speed: 0.8, smooth: 0.4},
        reverb: -10, delay: -16
    },
    {
        id: "hard-tune", name: "Hard Tune (trap)", emoji: "🤖",
        description: "The robotic snap: fastest Autotune, harder compression, brighter top and a louder delay throw.",
        eq: {highPass: 110, mud: -3, presence: 3, air: 4, lowPass: 0},
        comp: {threshold: -24, ratio: 6, attack: 2, release: 60},
        deesser: {freq: 7000, threshold: -34, range: 12, speed: 0.7},
        tune: {engine: "autotune", amount: 1, speed: 1, smooth: 0},
        reverb: -14, delay: -11
    },
    {
        id: "smooth", name: "Smooth (R&B)", emoji: "🌙",
        description: "Natural and wide: gentle tuning, softer compression, more reverb, less delay.",
        eq: {highPass: 80, mud: -2, presence: 1.5, air: 3, lowPass: 0},
        comp: {threshold: -18, ratio: 3, attack: 8, release: 120},
        deesser: {freq: 6200, threshold: -28, range: 8, speed: 0.4},
        tune: {engine: "autotune", amount: 0.55, speed: 0.35, smooth: 0.7},
        reverb: -7, delay: -20
    },
    {
        id: "ad-libs", name: "Ad-libs (phone)", emoji: "📞",
        description: "Thin, crunchy ad-lib voice: band-limited like a phone, squashed, hard-tuned with the small JS Drip Tune.",
        eq: {highPass: 450, mud: -4, presence: 5, air: -6, lowPass: 4200},
        comp: {threshold: -28, ratio: 8, attack: 1, release: 50},
        deesser: {freq: 5500, threshold: -30, range: 8, speed: 0.6},
        tune: {engine: "drip-tune", amount: 1, speed: 0.95, smooth: 0},
        reverb: -16, delay: -10
    },
    {
        id: "raw", name: "Raw (no tune)", emoji: "🎙",
        description: "Your real voice: EQ, compression and de-essing, a touch of room, no pitch correction.",
        eq: {highPass: 80, mud: -2, presence: 1.5, air: 2, lowPass: 0},
        comp: {threshold: -18, ratio: 3, attack: 5, release: 90},
        deesser: {freq: 6500, threshold: -30, range: 9, speed: 0.5},
        tune: {engine: "off", amount: 0, speed: 0, smooth: 0},
        reverb: -14, delay: -24
    }
]

export const vocalPreset = (id: string): VocalPreset => VocalPresets.find(preset => preset.id === id) ?? VocalPresets[0]

// the chain labels a preset leaves on the track (to tell it is there)
export const chainLabels = (preset: VocalPreset): ReadonlyArray<string> => [
    "Drip Vocal EQ", "Drip Vocal Comp", "Drip De-Esser",
    ...(preset.tune.engine === "autotune" ? ["Drip Autotune"] : preset.tune.engine === "drip-tune" ? ["Drip Tune"] : [])
]
