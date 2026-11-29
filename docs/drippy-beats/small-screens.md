# Small screens (laptops at 100% zoom)

The studio fits the browser window with nothing cut off at 1024x560 and up. We test it at 1024x560, 1024x640,
1280x700, 1280x720, 1366x768, 1440x780 and 1440x900 (Chrome at 100% zoom on a MacBook).

## What happens on a small window

- **Panel heights follow the window height.** Below 900 px the Devices, Editor, Mixer and Timeline panels use
  smaller minimum sizes, so the timeline always keeps at least about 140 px. The **Devices** panel scrolls when a
  device is taller than the panel.
- **Side panels collapse.** The Inspector collapses below 1180 px wide and opens again when the window gets wider
  (unless you opened or closed it yourself). The Library starts collapsed below 1500 px. Open either one from its
  title bar.
- **The header compacts in steps** until it fits in one row: tighter gaps → the Drippy buttons show only their
  icons (hover for the tooltip) → the small time unit display is hidden → smaller text, and the peak meter and base
  frequency are hidden → as a last resort the controls wrap onto a second row. No control is ever cut off.
- **Fit to Window** (*Drippy Beats menu → Fit to Window*, or Spotlight `Fit to Window`) applies the sizes again and
  also collapses the Library. Use it after you drag dividers around and lose track.

You can still drag every divider; the sizes above are only the defaults.

## Files

| File | What it does |
|---|---|
| `ui/layout/LayoutProfile.ts` (+ test) | Pure rules: panel sizes for a window height, which side panels collapse |
| `ui/layout/ResponsiveLayout.ts/.sass` | Applies them on resize, the header compaction levels, Fit to Window |

The Playwright check (`responsive-check.mjs`) loads the studio at each size, fails if any element is outside the
window, and saves screenshots. Pass `SIZES='[[1280,700]]'` to check one size.
