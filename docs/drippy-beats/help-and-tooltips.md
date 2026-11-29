# Help, tour and tooltips

Drippy Beats is based on openDAW by André Michelle. It explains itself as you go: every control has a tooltip,
first-time users get a short tour, and the Help menu has walkthroughs for the main tasks.

![Tooltip](../../assets/drippy-beats/tooltip.png)

## Tooltips

- **What a tooltip shows.** Hover any button, knob, fader, tab or panel header. After about 0.4 s a card shows:
  - the control's **name**;
  - a **one-line description**;
  - its keys, as **Logic** and **FL** chips (for example *Logic X · FL F9* on the mixer button).
- **Knobs and faders** show the parameter's name next to its value.
- **Turning them off.** Use *Help → Tooltips*. The choice is remembered in the browser (`localStorage`, key
  `drippy-beats.tooltips`).
- **How it works.**
  - Controls that already had a tooltip in openDAW now show the richer card.
  - Plain `title` attributes, untitled buttons (named from their icon or text), panel headers and the Channel Rack
    controls are picked up by one hover handler, `DrippyTips.install`.
  - Descriptions and keys come from `ui/logic/tips/TipCatalog.ts`. The Logic key is read from the live shortcut
    table, so it is always the current one.

## First-launch welcome

The first time the studio opens, a dialog offers **Take the tour** or **Skip**. Either answer is remembered (key
`drippy-beats.welcome`). To get the dialog back, use *Help → Show Welcome Again*.

![Welcome](../../assets/drippy-beats/welcome.png)

## Studio tour

The tour uses coach marks: a green highlight ring and a card with **Back / Next / Skip** and the step number. You can
also use `←` / `→` / `Enter`, and `Esc` to leave. Each step prepares the studio first: it opens the Channel Rack, the
mixer or the library, so you see the real thing. If no project is open, the tour opens the Drippy Trap Starter.

![Tour](../../assets/drippy-beats/tour.png)

The tour has nine steps:

1. Welcome
2. Transport
3. LCD
4. Channel Rack
5. Piano roll (on the 808)
6. Mixer
7. Library
8. Export
9. Help

## Walkthroughs (Help menu)

| Walkthrough | What it shows |
|---|---|
| Make your first beat | Add kicks in the Channel Rack, paint hi-hats, set velocity, play, make a longer pattern, save |
| Using the Channel Rack | Rows, mute light and knobs, solo, patterns, length and resolution, velocity, the Piano Roll and Step Seq tabs |
| Graph editor, polymeter & ghost notes | The graph editor and its lanes, selecting a channel and the channel menu, per-channel step counts, ghost notes, Ctrl+B and Alt+Q |
| MIDI pads & controller check | The Pads button and permission, which pad plays which channel, Learn pad, recording pad hits, Help → MIDI check |
| AI producer (bring your own key) | The ✨ AI button and Alt+A, provider and key settings (kept in this browser), asking, preview and Apply, one-step undo |
| Piano roll & 808 glide | The 808 pattern, slides by overlapping notes, the Slide and Punch knobs, the mono-glide preset |
| Record a freestyle | The 🎤 Freestyle button, beat and loop, mic and level, monitoring and latency, the big record button, takes, comping, Drippy Vocal, bounce and invite (9 steps) |
| Mixing & sidechain | The mixer pane, the kick sidechain on the pad and 808, devices and the Drippy presets, the master limiter, export |
| Freestyle to song | Auto comp per bar, vocal chain presets, Make it a song, your own structure with markers (5 steps) |
| Sampling: chop, stretch, split stems | The 🎛 Samples button, picking stems, the download/memory/time estimate, progress and cancel, chop & stretch source, tempo and key, stretch to project tempo, chop into pads (8 steps) |
| Co-produce live | Signing in, starting a room and the invite link, what syncs and the sync pill, cursors and who's editing, coming back later (5 steps) |
| Share, comments & versions | The 🔗 Share button, making and updating a link, timed comments and timeline pins, versions and restore, the sync chip and conflicts (5 steps) |

You can start them from the **Help** button in the header (next to the Drippy Beats menu) or from *Drippy Beats menu →
Help*. The same menus have *Take the Studio Tour*, *MIDI check…*, *Tooltips* (on/off), *Show Welcome Again* and *Keyboard Shortcuts*.

Every Freestyle control has a tooltip too (beat, loop length, count-in, microphone, input level, mic gain,
monitoring, headphone latency, measure latency, record take, play beat, the take buttons, the comp grid and buttons,
Drippy Vocal, bounce, bounce range and invite a friend). *Record take* and *Play beat* show the Logic/FL keys (`R`,
`Space`).

## Files

| File | What it does |
|---|---|
| `ui/logic/tips/DrippyTips.ts`, `TipCatalog.ts` | The tooltip card, the setting and the global hover handler |
| `ui/surface/TextTooltip.tsx/.sass`, `ValueTooltip.tsx/.sass` | Styled card, 0.4 s delay, parameter names on knobs and faders |
| `ui/logic/guide/DrippyCoach.tsx/.sass` | The coach-mark engine (ring, card, keyboard) |
| `ui/logic/guide/DrippyGuides.tsx` | Welcome, studio tour, walkthroughs and the Help menu |

openDAW's own studio tour (`ui/tour`) is still in the code. Its welcome offer is replaced by the Drippy Beats welcome.
