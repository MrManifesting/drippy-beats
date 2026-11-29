import {RuntimeNotifier} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {PanelType} from "@/ui/workspace/PanelType"

/**
 * Logic Pro-style view toggles (I, Y, E/P, X, B). They only touch the workspace layout, never the engine.
 */
export namespace LogicViews {
    const ArrangeScreen = "default"
    const MixerScreen = "mixer"

    export const isOpen = (service: StudioService, type: PanelType): boolean => {
        return service.panelLayout.getByType(type).isVisible
    }

    const ensureArrange = (service: StudioService): boolean => {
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
    export const toggleEditor = (service: StudioService): void => toggle(service, PanelType.ContentEditor)
    export const toggleMixer = (service: StudioService): void => {
        if (!service.hasProfile) {return}
        service.switchScreen(service.layout.screen.getValue() === MixerScreen ? ArrangeScreen : MixerScreen)
    }
    export const isMixer = (service: StudioService): boolean => service.layout.screen.getValue() === MixerScreen

    export const smartControls = (): void => RuntimeNotifier.notify({
        message: "Smart Controls are not available yet. Use the Devices panel below to tweak the instrument.",
        icon: "Info"
    })
}
