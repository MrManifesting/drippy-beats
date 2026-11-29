import {RuntimeNotifier} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {PanelType} from "@/ui/workspace/PanelType"
import {NoteRegionBoxAdapter} from "@opendaw/studio-adapters"
import {NoteClipBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {StepSequencerModel} from "@/ui/logic/step-sequencer/StepSequencerModel"

/**
 * Logic Pro-style view toggles (I, Y, E/P, X, B). They only touch the workspace layout, never the engine.
 */
export namespace LogicViews {
    const ArrangeScreen = "default"
    const MixerScreen = "mixer"

    export const isOpen = (service: StudioService, type: PanelType): boolean => {
        return service.panelLayout.getByType(type).isVisible
    }

    export const ensureArrange = (service: StudioService): boolean => {
        if (service.layout.screen.getValue() === ArrangeScreen) {return false}
        service.switchScreen(ArrangeScreen)
        return true
    }

    const toggle = (service: StudioService, type: PanelType): void => {
        if (!service.hasProfile) {return}
        const switched = ensureArrange(service)
        const content = service.panelLayout.getByType(type)
        if (switched) {
            // coming from another screen: always reveal, never hide
            service.panelLayout.showIfAvailable(type)
        } else {
            content.toggleMinimize()
        }
    }

    export const toggleInspector = (service: StudioService): void => toggle(service, PanelType.Inspector)
    export const toggleLibrary = (service: StudioService): void => {
        if (!service.hasProfile) {return}
        // the library exists on the arrange and the mixer screen, toggle it where we are
        const screen = service.layout.screen.getValue()
        if (screen === ArrangeScreen || screen === MixerScreen) {
            service.panelLayout.getByType(PanelType.BrowserPanel).toggleMinimize()
        } else {
            toggle(service, PanelType.BrowserPanel)
        }
    }
    // Logic shows one pane at the bottom of the arrange window: opening the editor closes the mixer pane and vice versa
    const closeIfOpen = (service: StudioService, type: PanelType): void => {
        const content = service.panelLayout.getByType(type)
        if (content.isVisible) {content.toggleMinimize()}
    }
    export const toggleEditor = (service: StudioService): void => {
        const opening = !isOpen(service, PanelType.ContentEditor) || service.layout.screen.getValue() !== ArrangeScreen
        toggle(service, PanelType.ContentEditor)
        if (opening && isOpen(service, PanelType.ContentEditor)) {closeIfOpen(service, PanelType.Mixer)}
    }
    // X: a mixer pane docked at the bottom of the arrange window, like Logic. The full mixer screen stays
    // reachable with Shift+2 or the screen selector; from there X returns to the arrange window with the pane open.
    export const toggleMixer = (service: StudioService): void => {
        if (!service.hasProfile) {return}
        if (service.layout.screen.getValue() === MixerScreen) {
            service.switchScreen(ArrangeScreen)
            service.panelLayout.showIfAvailable(PanelType.Mixer)
            closeIfOpen(service, PanelType.ContentEditor)
            return
        }
        toggle(service, PanelType.Mixer)
        if (isOpen(service, PanelType.Mixer)) {closeIfOpen(service, PanelType.ContentEditor)}
    }
    export const openMixerScreen = (service: StudioService): void => {
        if (!service.hasProfile) {return}
        service.switchScreen(MixerScreen)
    }
    export const isMixerPaneOpen = (service: StudioService): boolean =>
        service.layout.screen.getValue() === ArrangeScreen && isOpen(service, PanelType.Mixer)
    export const isMixer = (service: StudioService): boolean => service.layout.screen.getValue() === MixerScreen

    // Opens the editor area in the given mode for the edited (or selected) note region. Pressed again while that
    // view is showing, it switches back (⌘U / F6 → piano roll) or closes the editor (F7).
    const openNoteEditor = (service: StudioService, target: StepSequencerModel.EditorMode, again: "piano-roll" | "close"): void => {
        if (!service.hasProfile) {return}
        const {project} = service
        const {timeline} = project.userEditingManager
        const isNotes = timeline.get().mapOr(vertex =>
            vertex.box instanceof NoteRegionBox || vertex.box instanceof NoteClipBox, false)
        const mode = StepSequencerModel.editorMode
        const onArrange = service.layout.screen.getValue() === ArrangeScreen
        if (isNotes && onArrange && mode.getValue() === target && isOpen(service, PanelType.ContentEditor)) {
            if (again === "piano-roll") {mode.setValue("piano-roll")} else {closeIfOpen(service, PanelType.ContentEditor)}
            return
        }
        if (!isNotes) {
            const region = project.regionSelection.selected()
                .find((candidate): candidate is NoteRegionBoxAdapter => candidate instanceof NoteRegionBoxAdapter)
            if (region === undefined) {
                RuntimeNotifier.notify({
                    message: `Select a MIDI region to open the ${target === "step-sequencer" ? "Step Sequencer" : "Piano Roll"}.`,
                    icon: "Info"
                })
                return
            }
            project.editing.modify(() => timeline.edit(region.box))
        }
        mode.setValue(target)
        ensureArrange(service)
        service.panelLayout.showIfAvailable(PanelType.ContentEditor)
        closeIfOpen(service, PanelType.Mixer)
    }
    // Opens the Channel Rack (step sequencer) on a given note region, used by the Drippy templates
    export const openChannelRack = (service: StudioService, region: NoteRegionBox,
                                    mode: StepSequencerModel.EditorMode = "step-sequencer"): void => {
        if (!service.hasProfile) {return}
        const {project} = service
        project.editing.modify(() => project.userEditingManager.timeline.edit(region), false)
        StepSequencerModel.editorMode.setValue(mode)
        ensureArrange(service)
        service.panelLayout.showIfAvailable(PanelType.ContentEditor)
        closeIfOpen(service, PanelType.Mixer)
    }
    // ⌘U (Logic) and F6 (FL Channel Rack)
    export const toggleStepSequencer = (service: StudioService): void => openNoteEditor(service, "step-sequencer", "piano-roll")
    // F7 (FL Piano Roll)
    export const togglePianoRoll = (service: StudioService): void => openNoteEditor(service, "piano-roll", "close")
    // F5 (FL Playlist): back to the arrange window
    export const showArrange = (service: StudioService): void => {
        if (!service.hasProfile) {return}
        ensureArrange(service)
        service.panelLayout.showIfAvailable(PanelType.Timeline)
    }

    export const smartControls = (): void => RuntimeNotifier.notify({
        message: "Smart Controls are not available yet. Use the Devices panel below to tweak the instrument.",
        icon: "Info"
    })
}
