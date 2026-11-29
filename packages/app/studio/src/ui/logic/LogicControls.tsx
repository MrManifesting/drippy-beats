import {Lifecycle, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {PPQN} from "@opendaw/lib-dsp"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {Button} from "@/ui/components/Button"
import {Icon} from "@/ui/components/Icon"
import {ShortcutTooltip} from "@/ui/shortcuts/ShortcutTooltip"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {PanelType} from "@/ui/workspace/PanelType"
import {LogicViews} from "@/ui/logic/LogicViews"

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

type ViewButton = {
    key: string
    icon: IconSymbol
    label: string
    shortcut: keyof typeof GlobalShortcuts
    action: () => void
    isActive: () => boolean
}

/** Logic Pro's top-left view buttons: Library, Inspector, Smart Controls, Mixer, Editors. */
export const LogicViewButtons = ({lifecycle, service}: Construct) => {
    const buttons: ReadonlyArray<ViewButton> = [
        {
            key: "library", icon: IconSymbol.Browse, label: "Library", shortcut: "toggle-browser-panel",
            action: () => LogicViews.toggleLibrary(service),
            isActive: () => service.hasProfile && LogicViews.isOpen(service, PanelType.BrowserPanel)
        },
        {
            key: "inspector", icon: IconSymbol.Info, label: "Inspector", shortcut: "toggle-inspector-panel",
            action: () => LogicViews.toggleInspector(service),
            isActive: () => service.hasProfile && LogicViews.isOpen(service, PanelType.Inspector)
        },
        {
            key: "smart-controls", icon: IconSymbol.Dial, label: "Smart Controls", shortcut: "toggle-smart-controls",
            action: () => LogicViews.smartControls(),
            isActive: () => false
        },
        {
            key: "mixer", icon: IconSymbol.Mixing, label: "Mixer", shortcut: "toggle-mixer",
            action: () => LogicViews.toggleMixer(service),
            isActive: () => service.hasProfile && (LogicViews.isMixerPaneOpen(service) || LogicViews.isMixer(service))
        },
        {
            key: "editors", icon: IconSymbol.Pencil, label: "Editors", shortcut: "toggle-content-editor-panel",
            action: () => LogicViews.toggleEditor(service),
            isActive: () => service.hasProfile && LogicViews.isOpen(service, PanelType.ContentEditor)
        }
    ]
    const elements = buttons.map(button => {
        const element: HTMLElement = (
            <Button lifecycle={lifecycle}
                    onClick={() => {
                        button.action()
                        refresh()
                    }}
                    appearance={{
                        color: Colors.gray,
                        activeColor: Colors.blue,
                        cursor: "pointer",
                        tooltip: ShortcutTooltip.create(button.label, GlobalShortcuts[button.shortcut].shortcut)
                    }}><Icon symbol={button.icon}/></Button>
        )
        element.dataset.logicView = button.key
        return {button, element}
    })
    const refresh = () => elements.forEach(({button, element}) => element.classList.toggle("active", button.isActive()))
    // panels can also be opened and closed from their own headers, so keep the highlight in sync
    const timer = setInterval(refresh, 300)
    lifecycle.ownAll(
        Terminable.create(() => clearInterval(timer)),
        service.layout.screen.subscribe(() => refresh())
    )
    refresh()
    return (<div className="logic-view-buttons" data-logic="views">{elements.map(({element}) => element)}</div>)
}

/** Rewind / Forward by one bar (Logic's ◀◀ ▶▶). */
export const LogicLocateButtons = ({lifecycle, service}: Construct) => {
    const move = (delta: number) => service.runIfProject(({engine}) => {
        const bar = PPQN.Bar
        const position = engine.position.getValue()
        const target = delta < 0
            ? Math.max(0, (Math.ceil(position / bar) - 1) * bar)
            : (Math.floor(position / bar) + 1) * bar
        engine.setPosition(target)
    })
    return (
        <div className="logic-locate">
            <Button lifecycle={lifecycle} onClick={() => move(-1)}
                    appearance={{color: Colors.gray, activeColor: Colors.bright, tooltip: "Rewind (one bar)"}}>
                <Icon symbol={IconSymbol.Backward}/>
            </Button>
            <Button lifecycle={lifecycle} onClick={() => move(1)}
                    appearance={{color: Colors.gray, activeColor: Colors.bright, tooltip: "Forward (one bar)"}}>
                <Icon symbol={IconSymbol.Forward}/>
            </Button>
            <Button lifecycle={lifecycle} onClick={() => service.runIfProject(({engine}) => engine.setPosition(0))}
                    appearance={{
                        color: Colors.gray, activeColor: Colors.bright,
                        tooltip: ShortcutTooltip.create("Go to Beginning", GlobalShortcuts["go-to-start"].shortcut)
                    }}>
                <Icon symbol={IconSymbol.Start}/>
            </Button>
        </div>
    )
}

/** Musical Typing toggle (Logic: Caps Lock / ⌘K). */
export const LogicTypingButton = ({lifecycle, service}: Construct) => {
    const element: HTMLElement = (
        <Button lifecycle={lifecycle}
                onClick={() => {
                    if (service.hasProfile) {service.toggleSoftwareKeyboard()}
                    refresh()
                }}
                appearance={{
                    color: Colors.gray, activeColor: Colors.blue, cursor: "pointer",
                    tooltip: ShortcutTooltip.create("Musical Typing", GlobalShortcuts["toggle-software-keyboard"].shortcut)
                }}><Icon symbol={IconSymbol.Piano}/></Button>
    )
    const refresh = () => element.classList.toggle("active", service.isSoftwareKeyboardVisible())
    const timer = setInterval(refresh, 300)
    lifecycle.own(Terminable.create(() => clearInterval(timer)))
    return element
}
