// Per-bar auto-comp: scores every take in every bar and picks the best line per bar, preferring fewer cuts.
// Pure functions on measured numbers (see FreestyleSession.barStats for the measuring), so it is easy to test.

export type BarStats = {
    readonly rms: number        // loudness of the bar (linear, 0..1)
    readonly peak: number       // highest sample (linear)
    readonly clipped: number    // share of samples at or above 0.98 (0..1)
    readonly active: number     // share of short blocks with a voice in them (0..1)
    readonly covered: boolean   // the take was recording during this bar
}

export type BarChoice = {
    readonly bar: number
    readonly take: number | null   // index into the takes, null when nobody sang there
    readonly score: number
    readonly reason: string
}

export const SilenceDb = -48
export const SwitchPenalty = 0.12

export const toDb = (value: number): number => value <= 1e-9 ? -180 : 20 * Math.log10(value)

// how good one take is in one bar, given the loudest take in that bar
export const scoreBar = (stats: BarStats, loudestDb: number, takeIndex: number, takeCount: number): number => {
    if (!stats.covered) {return -Infinity}
    const db = toDb(stats.rms)
    if (db < SilenceDb) {return -1}
    const words = stats.active                                   // a full bar of words beats a half-sung one
    const level = Math.max(-1, (db - loudestDb) / 18)             // much quieter than the others: probably off-mic
    const clipping = stats.clipped > 0.0005 ? 1.5 + Math.min(2, stats.clipped * 200) : 0
    const recency = takeCount > 1 ? 0.04 * takeIndex / (takeCount - 1) : 0 // later takes are usually tighter
    return words + 0.6 * level - clipping + recency
}

const why = (stats: BarStats, others: ReadonlyArray<BarStats>): string => {
    if (stats.clipped > 0.0005) {return "least bad (others clip too)"}
    const parts: Array<string> = []
    if (others.some(other => other.covered && other.clipped > 0.0005)) {parts.push("no clipping")}
    if (stats.active >= Math.max(...others.map(other => other.covered ? other.active : 0))) {parts.push("most words")}
    if (parts.length === 0) {parts.push("cleanest level")}
    return parts.join(", ")
}

// stats[take][bar] → one choice per bar (Viterbi: best total score with a small cost for every switch)
export const autoComp = (stats: ReadonlyArray<ReadonlyArray<BarStats>>, switchPenalty: number = SwitchPenalty): ReadonlyArray<BarChoice> => {
    const takes = stats.length
    if (takes === 0) {return []}
    const bars = stats[0].length
    const scores: Array<Array<number>> = stats.map(() => new Array(bars).fill(-Infinity))
    for (let bar = 0; bar < bars; bar++) {
        const loudest = Math.max(...stats.map(take => take[bar].covered ? toDb(take[bar].rms) : -180))
        for (let take = 0; take < takes; take++) {scores[take][bar] = scoreBar(stats[take][bar], loudest, take, takes)}
    }
    // states: one per take plus "silence" (index = takes)
    const states = takes + 1
    const value = (state: number, bar: number) => state === takes
        ? (scores.every(row => row[bar] <= -1) ? 0 : -0.5)
        : scores[state][bar]
    const total: Array<Array<number>> = [], from: Array<Array<number>> = []
    for (let bar = 0; bar < bars; bar++) {
        total.push(new Array(states).fill(-Infinity))
        from.push(new Array(states).fill(-1))
        for (let state = 0; state < states; state++) {
            const here = value(state, bar)
            if (here === -Infinity) {continue}
            if (bar === 0) {
                total[bar][state] = here
                continue
            }
            for (let previous = 0; previous < states; previous++) {
                const before = total[bar - 1][previous]
                if (before === -Infinity) {continue}
                const candidate = before + here - (previous === state ? 0 : switchPenalty)
                if (candidate > total[bar][state]) {
                    total[bar][state] = candidate
                    from[bar][state] = previous
                }
            }
        }
    }
    let state = total[bars - 1].indexOf(Math.max(...total[bars - 1]))
    const path: Array<number> = new Array(bars)
    for (let bar = bars - 1; bar >= 0; bar--) {
        path[bar] = state
        state = from[bar][state]
    }
    return path.map((pick, bar) => pick === takes || pick < 0
        ? {bar, take: null, score: 0, reason: "nobody sang here"}
        : {bar, take: pick, score: scores[pick][bar],
            reason: why(stats[pick][bar], stats.filter((_, index) => index !== pick).map(take => take[bar]))})
}

// spreads bar choices over the comp grid's cells (cells per bar = cells / bars)
export const choicesToCells = <T>(choices: ReadonlyArray<BarChoice>, takes: ReadonlyArray<T>, cellCount: number): Array<T | null> => {
    const bars = Math.max(1, choices.length)
    return new Array(cellCount).fill(null).map((_, cell) => {
        const choice = choices[Math.min(bars - 1, Math.floor(cell * bars / cellCount))]
        return choice?.take === null || choice === undefined ? null : takes[choice.take] ?? null
    })
}
