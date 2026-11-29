import {createElement} from "@opendaw/lib-jsx"
import {EmptyExec} from "@opendaw/lib-std"
import {MenuItem} from "@opendaw/studio-core"
import {IconSymbol} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {PanelType} from "@/ui/workspace/PanelType"
import {LogicViews} from "@/ui/logic/LogicViews"
import {DrippyTemplate} from "@/ui/logic/drippy/DrippyTemplate"
import {DrippyTips} from "@/ui/logic/tips/DrippyTips"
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

    export const Walkthroughs: ReadonlyArray<CoachTour> = [FirstBeat, ChannelRack, PianoGlide, MixingSidechain]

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
        setTimeout(() => {if (!welcomeAnswered() && !DrippyCoach.isRunning()) {offerWelcome(service)}}, 1200)
    }

    const helpItems = (service: StudioService): MenuItem[] => [
        MenuItem.default({label: "Take the Studio Tour"}).setTriggerProcedure(() => run(service, StudioTour)),
        ...Walkthroughs.map((tour, index) => MenuItem.default({label: tour.name, separatorBefore: index === 0})
            .setTriggerProcedure(() => run(service, tour))),
        MenuItem.default({label: "Tooltips", checked: DrippyTips.enabled.getValue(), separatorBefore: true})
            .setTriggerProcedure(() => DrippyTips.enabled.setValue(!DrippyTips.enabled.getValue())),
        MenuItem.default({label: "Show Welcome Again"}).setTriggerProcedure(() => offerWelcome(service)),
        MenuItem.default({label: "Keyboard Shortcuts (Logic + FL)"}).setTriggerProcedure(() =>
            window.open("https://github.com/MrManifesting/drippy-beats/blob/track-management/docs/drippy-beats/keyboard-shortcuts.md", "_blank"))
    ]

    // the Help submenu of the Drippy Beats menu
    export const helpMenu = (service: StudioService): MenuItem => MenuItem.default({label: "Help", icon: IconSymbol.Help})
        .setRuntimeChildrenProcedure(parent => parent.addMenuItem(...helpItems(service)))

    // the menu of the Help button in the header
    export const helpRoot = (service: StudioService): MenuItem => MenuItem.root()
        .setRuntimeChildrenProcedure(parent => parent.addMenuItem(...helpItems(service)))

    export type Step = CoachStep
}
