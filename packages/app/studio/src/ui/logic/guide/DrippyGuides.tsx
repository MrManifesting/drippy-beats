import {createElement, RouteLocation} from "@opendaw/lib-jsx"
import {Hosting} from "@/hosting"
import {EmptyExec} from "@opendaw/lib-std"
import {MenuItem} from "@opendaw/studio-core"
import {IconSymbol} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {PanelType} from "@/ui/workspace/PanelType"
import {LogicViews} from "@/ui/logic/LogicViews"
import {DrippyTemplate} from "@/ui/logic/drippy/DrippyTemplate"
import {DrippyTips} from "@/ui/logic/tips/DrippyTips"
import {FreestylePanel} from "@/ui/logic/freestyle/FreestylePanel"
import {SampleLab} from "@/ui/logic/sampling/SampleLab"
import {AccountPanel} from "@/cloud/AccountPanel"
import {SharePanel} from "@/cloud/share/SharePanel"
import {DrippyMidi} from "@/ui/logic/midi/DrippyMidi"
import {AiPanel} from "@/ui/logic/ai/AiPanel"
import {CoachStep, CoachTour, DrippyCoach} from "./DrippyCoach"

// Guided help: the first-launch welcome, the studio tour and the walkthroughs (Help menu)
export namespace DrippyGuides {
    const WelcomeKey = "drippy-beats.welcome"

    const q = (selector: string): Element | null => document.querySelector(selector)
    const panel = (title: string) => (): Element | null => {
        const header = Array.from(document.querySelectorAll("[class*=PanelPlaceholder] > header"))
            .find(element => element.textContent?.trim() === title)
        return header?.parentElement ?? null
    }
    const editorArea = (): Element | null => q("[data-logic=step-sequencer]")?.closest("[class*=ContentEditor]")
        ?? q("[data-logic=editor-tabs]")?.closest("[class*=ContentEditor]") ?? panel("Editor")()
    const menuButton = (): Element | null => q("[data-app-header] [class*=MenuButton]")

    const ensureBeat = async (service: StudioService): Promise<void> => {
        if (service.hasProfile && DrippyTemplate.findKitRegion(service) !== undefined) {return}
        await DrippyTemplate.create(service)
    }
    const openRack = async (service: StudioService): Promise<void> => {
        await ensureBeat(service)
        const region = DrippyTemplate.findKitRegion(service)
        if (region !== undefined) {LogicViews.openChannelRack(service, region)}
    }
    const openPianoRoll = async (service: StudioService, label?: string): Promise<void> => {
        await ensureBeat(service)
        const region = (label === undefined ? undefined : DrippyTemplate.findRegionByLabel(service, label))
            ?? DrippyTemplate.findKitRegion(service)
        if (region !== undefined) {LogicViews.openChannelRack(service, region, "piano-roll")}
    }
    const openMixer = async (service: StudioService): Promise<void> => {
        await ensureBeat(service)
        if (!LogicViews.isMixerPaneOpen(service)) {LogicViews.toggleMixer(service)}
    }
    const openLibrary = async (service: StudioService): Promise<void> => {
        await ensureBeat(service)
        LogicViews.ensureArrange(service)
        if (!LogicViews.isOpen(service, PanelType.BrowserPanel)) {LogicViews.toggleLibrary(service)}
    }
    const closeLibrary = (service: StudioService): void => {
        if (service.hasProfile && LogicViews.isOpen(service, PanelType.BrowserPanel)) {LogicViews.toggleLibrary(service)}
    }
    const openDevices = async (service: StudioService): Promise<void> => {
        if (service.hasProfile && !LogicViews.isOpen(service, PanelType.DevicePanel)) {
            service.panelLayout.showIfAvailable(PanelType.DevicePanel)
        }
    }

    const k = (label: string, fl?: boolean) => ({label, fl})

    export const StudioTour: CoachTour = {
        id: "studio-tour", name: "Studio tour", steps: [
            {
                title: "Welcome to Drippy Beats 💧",
                text: "A browser studio with Logic's arrange window and FL's Channel Rack. This tour shows the transport, the Channel Rack, the piano roll, the mixer, the library and export. Use ← → or the buttons, Esc to leave.",
                before: ensureBeat
            },
            {
                title: "Transport", target: () => q("[data-logic=transport]"),
                text: "Play, stop, record and loop. Space plays and stops just like in FL. The ← and → buttons move one bar.",
                keys: [k("Space play/stop"), k("Space", true), k("R record"), k("C cycle")]
            },
            {
                title: "LCD: where you are", target: () => q(".logic-lcd"),
                text: "Bar, beat and time of the playhead, the tempo (drag or double-click it) and the song key."
            },
            {
                title: "Channel Rack", target: () => q("[data-logic=step-sequencer]"), before: openRack,
                text: "One row per pad with its name, volume and pan knobs and a mute light. Left-click adds a step, right-click removes it, drag to paint. Pick patterns at the top.",
                keys: [k("⌘U"), k("F6", true)]
            },
            {
                title: "Piano roll", target: editorArea,
                before: service => openPianoRoll(service, "808"),
                text: "The same notes as the Channel Rack, as a piano roll. The tabs switch between both views. On the Drip 808, overlapping notes slide.",
                keys: [k("P / E"), k("F7", true)]
            },
            {
                title: "Mixer", target: panel("Mixer"), before: openMixer,
                text: "Docked under the arrange window like in Logic. Drag the divider to resize it. The full mixer screen is Shift+2.",
                keys: [k("X"), k("F9", true), k("Shift+2 full screen")]
            },
            {
                title: "Library", target: panel("Library"), before: openLibrary,
                text: "Instruments, effects, presets and samples. Look for the Drippy entries: Drip 808, Tri-Osc, Drip SuperSaw and the Drippy presets. Drag them onto a track.",
                keys: [k("Y"), k("Alt+F8", true)]
            },
            {
                title: "Export", target: menuButton,
                before: service => {closeLibrary(service)},
                text: "Open the Drippy Beats menu > Export to render a mix or stems as WAV. Ctrl+S saves the project in your browser.",
                keys: [k("Ctrl+S save"), k("Ctrl+S", true)]
            },
            {
                title: "Help is always here", target: () => q("[data-logic=help-button]") ?? menuButton(),
                text: "Hover any control for a tooltip with its keys (turn them off under Help). Help also has short walkthroughs: your first beat, the Channel Rack, piano roll & 808 glide, mixing & sidechain."
            }
        ]
    }

    const rackRow = (index: number) => () => document.querySelectorAll("[data-logic=step-sequencer] .row")[index] ?? null

    export const FirstBeat: CoachTour = {
        id: "first-beat", name: "Make your first beat", steps: [
            {
                title: "A fresh beat", before: openRack, target: () => q("[data-logic=step-sequencer]"),
                text: "This is the Drippy Trap Starter: the Drippy Trap Kit in the Channel Rack, an 808, a pad and a lead are already on the timeline."
            },
            {
                title: "Kick", target: rackRow(0),
                text: "Left-click a few steps on the Drip Kick row. Steps 1, 8 and 11 are a classic trap bounce. Right-click removes a step."
            },
            {
                title: "Hi-hats", target: () => rackRow(5)(),
                text: "Drag across the Closed Hat row to paint 16ths. Switch to Velocity mode and drag down on some steps to make them softer."
            },
            {
                title: "Hear it", target: () => q("[data-logic=transport]"),
                text: "Press Space to play. Everything loops over 4 bars, edit while it plays.",
                keys: [k("Space"), k("Space", true)]
            },
            {
                title: "Longer pattern", target: () => q("[data-logic=step-length]"),
                text: "Set the length to 32 steps for a two-bar pattern, or pick + New pattern in the pattern menu for a variation."
            },
            {
                title: "Save", target: menuButton,
                text: "Ctrl+S saves the project. Export a WAV from the Drippy Beats menu when it slaps.",
                keys: [k("Ctrl+S"), k("Ctrl+S", true)]
            }
        ]
    }

    export const ChannelRack: CoachTour = {
        id: "channel-rack", name: "Using the Channel Rack", steps: [
            {
                title: "Rows", before: openRack, target: rackRow(0),
                text: "Each row is a pad (drums) or a pitch (synths). The name is the pad's sample. Steps are 1/16 by default, 16 per pattern."
            },
            {
                title: "Mute light, knobs, solo", target: () => q("[data-logic=step-sequencer] .row-header"),
                text: "The green light mutes the row. The two knobs are pan and volume of the pad. S solos the row."
            },
            {
                title: "Patterns", target: () => q("[data-logic=step-pattern]"),
                text: "Patterns are the MIDI regions on the track. Pick one or make a new one; it is placed after the last pattern."
            },
            {
                title: "Length and resolution", target: () => q("[data-logic=step-length]")?.parentElement ?? null,
                text: "Length sets the number of steps (it also sets the region loop), resolution the size of a step, including triplets."
            },
            {
                title: "Velocity", target: () => q("[data-logic=step-mode-velocity]"),
                text: "In Velocity mode a click sets how hard a step hits. In Note mode Alt+drag or the mouse wheel does the same."
            },
            {
                title: "Same notes, two views", target: () => q("[data-logic=editor-tabs]"),
                text: "Piano Roll and Step Seq edit the same notes. Switch with the tabs, F6 / F7 or ⌘U.",
                keys: [k("⌘U"), k("F6", true), k("F7", true)]
            }
        ]
    }

    export const GraphPolymeter: CoachTour = {
        id: "graph-polymeter", name: "Graph editor, polymeter & ghost notes", steps: [
            {
                title: "Graph editor", before: openRack, target: () => q("[data-logic=step-graph]"),
                text: "Under the rack, the graph editor shows the selected channel step by step, like FL's. Drag up and down to draw, right-click to reset."
            },
            {
                title: "Pick a lane", target: () => q("[data-logic=step-graph-lane]")?.parentElement ?? null,
                text: "Velocity, Fine pitch (±50 cents), Release (note length), Chance (does the step play?) and Ratchet (rolls up to ×8, great for hi-hats)."
            },
            {
                title: "Pick a channel", target: () => q("[data-logic=step-sequencer] .row.selected .name") ?? rackRow(0)(),
                text: "Click a channel name to edit it in the graph; ↑ / ↓ move between channels. Right-click a name to fill each 2, 4 or 8 steps, rotate or clear. Ctrl+Shift+← / → rotates.",
                keys: [k("↑ ↓", true), k("Ctrl+Shift+← →", true)]
            },
            {
                title: "Polymeter", target: () => q("[data-logic=step-row-length]"),
                text: "Each channel can have its own step count. Set the hi-hat to 3 or 5 steps against a 16-step kick and it repeats across the pattern (orange = shorter row, striped steps are the repeats)."
            },
            {
                title: "Ghost notes", target: () => q("[data-logic=ghost-notes]"), before: service => openPianoRoll(service, "808"),
                text: "In the piano roll, 👻 Ghosts shows the other patterns playing at the same time, faintly, so the 808 lines up with the kick and the chords. Ctrl+B duplicates the selection, Alt+Q quantizes.",
                keys: [k("Ctrl+B", true), k("Alt+Q", true)]
            }
        ]
    }

    export const MidiPads: CoachTour = {
        id: "midi-pads", name: "MIDI pads & controller check", steps: [
            {
                title: "Plug in your pads", before: openRack, target: () => q("[data-logic=step-midi]"),
                text: "Click Pads to switch on Web MIDI (the browser asks once). The light blinks on every hit. Works in Chrome, Edge, Brave, Opera and Arc; Safari has no Web MIDI."
            },
            {
                title: "Pads play channels", target: () => rackRow(0)(),
                text: "Note 36 (C1, pad 1 on most controllers) plays the first channel, 37 the next and so on; rows that sit on a GM drum note (38 snare, 42 hat …) answer to that note. Hover a channel name to see its pad."
            },
            {
                title: "Learn pad", target: () => rackRow(0)(),
                text: "Right-click a channel name → Learn pad, then hit any pad. The mapping is saved in the project, so it travels with the beat."
            },
            {
                title: "Record pad hits", target: () => q("[data-logic=step-sequencer] .steps"),
                text: "Press Shift+R (record without count-in) or R and play: each hit is written into the pattern, snapped to the nearest step. Space stops; ⌘Z undoes a hit.",
                keys: [k("R"), k("Shift+R"), k("Space")]
            },
            {
                title: "MIDI check", target: menuButton,
                text: "Help → MIDI check lists the controllers the browser sees and lights up on every note, handy when a pad seems dead."
            }
        ]
    }

    export const AiProducer: CoachTour = {
        id: "ai-producer", name: "AI producer (bring your own key)", steps: [
            {
                title: "AI producer", before: ensureBeat, target: () => q("[data-logic=ai-button]"),
                text: "✨ AI (or Alt+A) opens a chat with an AI producer. It reads a small summary of the beat and proposes edits: drum patterns with hat rolls, 808 lines, chords, tempo, mix tips.",
                keys: [k("Alt+A")]
            },
            {
                title: "Your own key", before: service => {if (!AiPanel.isOpen()) {AiPanel.open(service)}},
                target: () => q("[data-logic=ai-settings-toggle]"),
                text: "⚙ settings: pick OpenAI, Anthropic, xAI, OpenRouter or Gemini, paste your API key and Save. It is kept in this browser only, never in projects or the cloud. Forget key removes it."
            },
            {
                title: "Ask", target: () => q("[data-logic=ai-prompt]"),
                text: "Type what you want (\"bouncy trap drums at 145\", \"808 that follows the kick\") or tap a suggestion. Enter sends."
            },
            {
                title: "Preview, then Apply", target: () => q("[data-logic=ai-log]"),
                text: "Nothing changes until you press Apply on the proposal card (Discard throws it away). One ⌘Z / Ctrl+Z undoes everything the AI applied.",
                keys: [k("⌘Z")]
            }
        ]
    }

    export const PianoGlide: CoachTour = {
        id: "piano-glide", name: "Piano roll & 808 glide", steps: [
            {
                title: "The 808 in the piano roll", target: editorArea, before: service => openPianoRoll(service, "808"),
                text: "This is the Drip 808 pattern. Draw notes with the pencil, drag them to move, drag the end to resize.",
                keys: [k("P"), k("F7", true)]
            },
            {
                title: "Slides", target: editorArea,
                text: "Make a note overlap the next one and the 808 glides to it without retriggering, like FL's slide notes. Look at the last two notes of each bar."
            },
            {
                title: "Slide time and punch", target: panel("Devices"), before: openDevices,
                text: "On the Drip 808 device, Slide sets the glide time and 'slide always' glides on every note. Punch, Decay, Drive and Tone shape the sound."
            },
            {
                title: "Another option", target: () => q("[data-logic=editor-tabs]"),
                text: "The Drippy preset 'Drip Sub 808 (mono glide)' does the same with the built-in synth. Load it from the library or the preset pager."
            }
        ]
    }

    export const MixingSidechain: CoachTour = {
        id: "mixing-sidechain", name: "Mixing & sidechain", steps: [
            {
                title: "The mixer", target: panel("Mixer"), before: openMixer,
                text: "Faders, pan, mute and solo per track, plus the Drip Reverb and Drip Delay sends. X or F9 toggles it.",
                keys: [k("X"), k("F9", true)]
            },
            {
                title: "Sidechain from the kick", target: panel("Mixer"),
                text: "The Drip Pad and the Drip 808 have a Compressor whose Side Chain is the Drip Kick pad, so they duck on every kick. Open a track's devices to see the Side Chain picker."
            },
            {
                title: "Devices", target: panel("Devices"),
                before: async service => {LogicViews.toggleMixer(service); await openDevices(service)},
                text: "Add EQ (Revamp), Compressor, Delay, Reverb or Maximizer from the library. The Drippy presets (Drip Sidechain Pump, Drip Hall, Drip Dotted Delay, Drip Limiter, Drip Clean Low End) are good starting points."
            },
            {
                title: "Master", target: menuButton,
                text: "The template puts a limiter on the master. Export the mix or stems from the Drippy Beats menu."
            }
        ]
    }

    const openFreestyle = async (service: StudioService): Promise<void> => {
        await ensureBeat(service)
        if (!FreestylePanel.isOpen()) {FreestylePanel.open(service)}
        await new Promise(resolve => setTimeout(resolve, 200))
    }
    const fs = (key: string) => (): Element | null => q(`[data-freestyle=${key}]`)
    const fsSection = (key: string) => (): Element | null => q(`[data-freestyle=${key}]`)?.closest("section") ?? null

    export const RecordFreestyle: CoachTour = {
        id: "record-freestyle", name: "Record a freestyle", steps: [
            {
                title: "Freestyle mode 🎤", target: () => q("[data-logic=freestyle-button]"), before: ensureBeat,
                text: "Make the beat, then let your friends spit over it. The Freestyle button opens a recording screen next to your arrangement."
            },
            {
                title: "Pick the beat and the loop", target: fsSection("bars"), before: openFreestyle,
                text: "Loop the current section or jump to a pattern, choose how many bars loop (4 is a good verse), and set a count-in."
            },
            {
                title: "Mic and level", target: fsSection("meter"),
                text: "Choose the mic. Sing your loudest line: the meter should sit in the green and never show CLIP. Turn the gain down if it does."
            },
            {
                title: "Monitoring and latency", target: fs("latency"),
                text: "Wear headphones. Monitoring lets you hear yourself (With FX = through the autotune). Latency shifts takes so they land on the beat; pick your headphones or press Measure."
            },
            {
                title: "The big red button", target: fs("record"),
                keys: [k("R"), k("R", true)],
                text: "Press it, wait for the count-in, and go. Every loop pass becomes a new take, so keep going until you nail it. Press again to stop."
            },
            {
                title: "Takes", target: fsSection("takes"),
                text: "Every pass is listed as Take 1, 2, 3… ▶ plays only that take over the beat, M mutes it, the bin deletes it (undo brings it back). Click the name to rename it."
            },
            {
                title: "Comp the best lines", target: fsSection("comp"),
                text: "Each row is a take, each box a beat. Click or swipe across a row to use that take there. The comp plays instead of the takes. Auto comp picks the best take per bar for you."
            },
            {
                title: "Drippy Vocal", target: fs("vocal-chain"),
                text: "Pick a preset and one click adds a high-pass and EQ, a compressor, a de-esser, tuning in the song's key, and reverb and delay sends."
            },
            {
                title: "Bounce the song", target: fsSection("bounce"),
                text: "Bounce song saves a zip with the song as WAV and MP3, plus Beat and Vocals stems. Invite a friend opens a live room; they join from the link and record on their own track."
            }
        ]
    }

    export const FreestyleToSong: CoachTour = {
        id: "freestyle-to-song", name: "Freestyle to song", steps: [
            {
                title: "From takes to a song", target: fsSection("comp"), before: openFreestyle,
                text: "Record a few passes over the loop first. Then three clicks turn them into a finished song: Auto comp, a vocal preset, Make it a song."
            },
            {
                title: "Auto comp, per bar", target: fs("auto-comp"),
                text: "Auto comp listens to every take and picks the best one for each bar: the most words, no clipping, a healthy level, and as few cuts as possible. Hover the grid to read why; swipe a row to overrule it."
            },
            {
                title: "Vocal chain presets", target: fs("vocal-preset"),
                text: "Drippy Vocal is the all-rounder, Hard Tune snaps like trap autotune, Smooth is gentle R&B, Ad-libs is a thin phone voice with the JS Drip Tune, Raw has no tuning. Apply it; apply another to swap."
            },
            {
                title: "Make it a song", target: fs("arrange"),
                text: "Copies the loop into Intro, Verse 1, Hook, Verse 2, Hook and Outro after your music. The intro is just the melody, verses add drums and 808, hooks add the comp, the outro strips down. Ctrl+Z undoes it in one step.",
                keys: [k("⌘Z")]
            },
            {
                title: "Your own structure", target: fs("song-plan"),
                text: "Double-click the marker lane to add markers and name them Intro, Verse, Hook, Bridge or Outro: Make it a song follows them instead. Note clips stay linked to the loop's pattern, so editing one edits every copy."
            }
        ]
    }

    const openAccount = async (service: StudioService): Promise<void> => {
        await ensureBeat(service)
        AccountPanel.open(service, "collab")
        await new Promise(resolve => setTimeout(resolve, 300))
    }

    export const CoProduce: CoachTour = {
        id: "co-produce", name: "Co-produce live", steps: [
            {
                title: "Make beats together", target: () => q("[data-logic=account-button]"), before: ensureBeat,
                text: "Sign in with 👤 (a magic link to your email). Co-producing needs an account so only people you invite can get in."
            },
            {
                title: "Start a room", target: () => q("[data-section=collab]"), before: openAccount,
                text: "Name the session and press Start: the beat you have open becomes the room's beat and the invite link is copied. Send it to a friend; they sign in and land in the same beat."
            },
            {
                title: "Everything syncs", target: () => q("[data-logic=collab-status]") ?? q("[data-section=collab]"),
                text: "Notes, patterns, the mixer, devices and recordings sync instantly. The pill at the top says Live, Syncing or Reconnecting (your edits are kept and sent when you're back) and shows who's here."
            },
            {
                title: "See each other", target: () => q("[data-logic=collab-status]") ?? q("[data-section=collab]"),
                text: "Coloured cursors show where the others point, and each panel header shows who's working in it. Chat and video are in the chat tab on the right edge."
            },
            {
                title: "Come back any time", target: () => q("[data-section=collab]"),
                text: "The room is saved in the cloud as you go, so anyone can open it later, even when nobody else is online. Recorded and imported samples are uploaded to the room too."
            }
        ]
    }

    const openShare = (tab: "share" | "comments" | "versions") => async (service: StudioService): Promise<void> => {
        await ensureBeat(service)
        SharePanel.open(service, tab)
        await new Promise(resolve => setTimeout(resolve, 350))
    }
    const visible = (selector: string): Element | null => {
        const element = q(selector)
        return element !== null && (element as HTMLElement).offsetWidth > 0 ? element : null
    }

    export const ShareVersions: CoachTour = {
        id: "share-versions", name: "Share, comments & versions", steps: [
            {
                title: "Share a beat as a link", target: () => q("[data-logic=share-button]"), before: ensureBeat,
                text: "🔗 Share bounces a preview of your song and gives you a link. Friends open it in any browser, no account needed, and press play. You need to be signed in (👤) to make one."
            },
            {
                title: "Make the link", target: () => q("[data-logic=share-panel] [data-logic=share-publish]") ?? q("[data-logic=share-panel]"), before: openShare("share"),
                text: "Give it a title and press Create. Changed the beat? Update preview re-bounces it and the link stays the same. Delete turns the link off right away."
            },
            {
                title: "Comments at the exact moment", target: () => q("[data-logic=share-panel]"), before: openShare("comments"),
                text: "Friends pause at a moment and write what they hear. Their comments show up here and as orange pins on the timeline ruler: click a pin to play from there or mark it done."
            },
            {
                title: "Every save is a version", target: () => q("[data-logic=share-panel]"), before: openShare("versions"),
                text: "Saves, autosaves and named versions are kept in the cloud. Restore opens an old one; unsaved changes are saved first, so nothing is lost. Name the ones you want to keep: they are pruned last."
            },
            {
                title: "Sync status", target: () => visible("[data-logic=sync-status]") ?? q("[data-logic=share-button]"),
                text: "The chip at the top says Saved, Unsaved, Saving or Offline. Offline saves wait on this computer and upload by themselves. If another device saved the same beat, you choose: keep yours or use theirs (the other stays in Versions)."
            }
        ]
    }

    const openLab = (tab: "stems" | "chop") => async (service: StudioService): Promise<void> => {
        await ensureBeat(service)
        SampleLab.open(service, tab)
        await new Promise(resolve => setTimeout(resolve, 400))
    }
    const lab = (logic: string) => (): Element | null => q(`[data-logic=sample-lab] [data-logic=${logic}]`)

    export const Sampling: CoachTour = {
        id: "sampling", name: "Sampling: chop, stretch, split stems", steps: [
            {
                title: "The Sample Lab", target: () => q("[data-logic=sample-lab-button]"), before: ensureBeat,
                text: "🎛 Samples opens the Sample Lab: split a song into stems, or chop and stretch a sample to fit your beat. Everything runs in your browser."
            },
            {
                title: "Split stems", target: () => q("[data-logic=sample-lab] [data-page=stems] .stems"), before: openLab("stems"),
                text: "Pick a region from your project (or choose a song file) and tick the stems you want: drums, bass, vocals, other. Vocals only gives you an acapella; everything but vocals an instrumental."
            },
            {
                title: "Know the cost first", target: lab("stem-estimate"),
                text: "Before anything starts you see the one-time model download (about 290 MB), the memory it needs and how long it takes. Red means it may run out of memory: trim the song or close tabs. The graphics card (WebGPU) is fastest; if it fails, the processor takes over by itself."
            },
            {
                title: "Progress and cancel", target: lab("stem-split"),
                text: "Split shows each stage with the time left, and Cancel stops it at any point without touching your project. The stems land on new tracks lined up with the original, which gets muted. Ctrl+Z undoes it all.",
                keys: [k("⌘Z")]
            },
            {
                title: "Chop & stretch", target: lab("chop-source"), before: openLab("chop"),
                text: "Pick any audio region, or import a sample. Its tempo, key and hits are read straight away. Importing anywhere else (drag and drop, Import → Audio Files) shows a small card with the same facts."
            },
            {
                title: "Tempo and key", target: lab("sample-bpm"),
                text: "The tempo openDAW measured and the key we hear. If the tempo reads double or half, press ½ or ×2. The line below says how much it needs stretching and how many semitones to fit your song key."
            },
            {
                title: "Stretch to the project tempo", target: lab("stretch"),
                text: "One click and the sample follows your tempo, even when you change it later. Tick \"Also move to the project key\" to transpose it too."
            },
            {
                title: "Chop into pads", target: lab("chop"),
                text: "Cut on the hits, on the beat grid or into equal parts (up to 16). Chop makes a drum-machine track with one pad per slice and a pattern that replays them in time, then opens the Channel Rack so you can flip it."
            }
        ]
    }

    export const Walkthroughs: ReadonlyArray<CoachTour> = [FirstBeat, ChannelRack, GraphPolymeter, MidiPads, AiProducer, PianoGlide, MixingSidechain, RecordFreestyle, FreestyleToSong, Sampling, CoProduce, ShareVersions]

    export const run = (service: StudioService, tour: CoachTour): void => {
        DrippyCoach.start(service, tour)
    }

    // first launch: offer the tour once and remember the answer
    export const welcomeAnswered = (): boolean => {
        try {return localStorage.getItem(WelcomeKey) !== null} catch {return true}
    }

    const remember = (answer: "tour" | "skip"): void => {
        try {localStorage.setItem(WelcomeKey, answer)} catch {/* private mode */}
    }

    export const offerWelcome = (service: StudioService): void => {
        Dialogs.show({
            headline: "Welcome to Drippy Beats 💧",
            okText: "Take the tour",
            buttons: [{text: "Skip", onClick: handler => {remember("skip"); handler.close()}}],
            content: (
                <div style={{margin: "0", maxWidth: "28em", lineHeight: "1.4"}}>
                    <p style={{margin: "0 0 0.5em"}}>Logic's arrange window, FL's Channel Rack and keys, right in your browser.</p>
                    <p style={{margin: "0"}}>Take a two-minute tour? It opens a starter beat and shows the transport, Channel Rack,
                        piano roll, mixer, library and export. You can start it again anytime from Help.</p>
                </div>
            )
        }).then(() => {
            remember("tour")
            run(service, StudioTour)
        }, EmptyExec)
    }

    export const installWelcome = (service: StudioService): void => {
        if (welcomeAnswered()) {return}
        // a friend opening a room link goes straight into the room, the welcome can wait
        if (RouteLocation.get().path.startsWith("/join")) {return}
        setTimeout(() => {if (!welcomeAnswered() && !DrippyCoach.isRunning()) {offerWelcome(service)}}, 1200)
    }

    const helpItems = (service: StudioService): MenuItem[] => [
        MenuItem.default({label: "Take the Studio Tour"}).setTriggerProcedure(() => run(service, StudioTour)),
        ...Walkthroughs.map((tour, index) => MenuItem.default({label: tour.name, separatorBefore: index === 0})
            .setTriggerProcedure(() => run(service, tour))),
        MenuItem.default({label: "MIDI check…", separatorBefore: true}).setTriggerProcedure(() => DrippyMidi.showCheck()),
        MenuItem.default({label: "Tooltips", checked: DrippyTips.enabled.getValue()})
            .setTriggerProcedure(() => DrippyTips.enabled.setValue(!DrippyTips.enabled.getValue())),
        MenuItem.default({label: "Show Welcome Again"}).setTriggerProcedure(() => offerWelcome(service)),
        MenuItem.default({label: "Keyboard Shortcuts (Logic + FL)"}).setTriggerProcedure(() =>
            window.open(`${Hosting.SourceCodeUrl}/blob/track-management/docs/drippy-beats/keyboard-shortcuts.md`, "_blank")),
        // AGPL-3.0: the running app links to its complete corresponding source
        MenuItem.default({label: "Source Code (AGPL-3.0) on GitHub", separatorBefore: true}).setTriggerProcedure(() =>
            window.open(Hosting.SourceCodeUrl, "_blank", "noopener")),
        MenuItem.default({label: "About Drippy Beats"}).setTriggerProcedure(() =>
            window.open(`${Hosting.SourceCodeUrl}#readme`, "_blank", "noopener"))
    ]

    // the Help submenu of the Drippy Beats menu
    export const helpMenu = (service: StudioService): MenuItem => MenuItem.default({label: "Help", icon: IconSymbol.Help})
        .setRuntimeChildrenProcedure(parent => parent.addMenuItem(...helpItems(service)))

    // the menu of the Help button in the header
    export const helpRoot = (service: StudioService): MenuItem => MenuItem.root()
        .setRuntimeChildrenProcedure(parent => parent.addMenuItem(...helpItems(service)))

    export type Step = CoachStep
}
