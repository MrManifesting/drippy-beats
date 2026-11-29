# Drippy Trap Kit: license

The nine drum sounds in this folder (`Drip-Kick.wav`, `Drip-808.wav`, `Drip-Snare.wav`, `Drip-Clap.wav`,
`Drip-Rim.wav`, `Drip-Closed-Hat.wav`, `Drip-Open-Hat.wav`, `Drip-Perc.wav`, `Drip-Crash.wav`) were synthesized
from scratch for Drippy Beats. They are made with sine and square oscillators, seeded noise and biquad filters by the
code in `packages/app/studio/src/ui/logic/drippy/kit-dsp.js`, and rendered with `node scripts/render-drippy-kit.mjs`.
No recordings, samples or presets from any other product, including FL Studio, were used.

They are dedicated to the public domain under **CC0 1.0 Universal**:
https://creativecommons.org/publicdomain/zero/1.0/

To the extent possible under law, the Drippy Beats authors have waived all copyright and related or neighbouring
rights to these sounds. You can copy, modify, distribute and use them, even commercially, without asking permission.

The synthesis code itself (`kit-dsp.js`) is part of Drippy Beats and is licensed AGPL-3.0-or-later, like the rest of
the studio. The studio also builds the same sounds at runtime with that code when you open the Drippy Trap Starter
template, and adds them to your sample library as "Drip Kick", "Drip 808" and so on.
