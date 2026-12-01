import css from "./Header.sass?inline"
import {AccountPanel} from "@/cloud/AccountPanel"
import {SharePanel} from "@/cloud/share/SharePanel"
import {SyncStatusChip} from "@/cloud/sync/SyncStatusChip"
import {DrippyCloud} from "@/cloud/DrippyCloud"
import {Icon} from "@/ui/components/Icon.tsx"
import {Lifecycle, Nullable, ObservableValue, Observer, Subscription, Terminator} from "@opendaw/lib-std"
import {TransportGroup} from "@/ui/header/TransportGroup.tsx"
import {TimeStateDisplay} from "@/ui/header/TimeStateDisplay.tsx"
import {RadioGroup} from "@/ui/components/RadioGroup.tsx"
import {createElement, Group, LocalLink} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService"
import {MenuButton} from "@/ui/components/MenuButton.tsx"
import {Workspace} from "@/ui/workspace/Workspace.ts"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Events, Html} from "@opendaw/lib-dom"
import {StudioPreferences} from "@opendaw/studio-core"
import {HorizontalPeakMeter} from "@/ui/components/HorizontalPeakMeter"
import {gainToDb} from "@opendaw/lib-dsp"
import {EngineAddresses} from "@opendaw/studio-adapters"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {ShortcutTooltip} from "@/ui/shortcuts/ShortcutTooltip"
import {UndoRedoButtons} from "@/ui/header/UndoRedoButtons"
import {MetronomeControl} from "@/ui/header/MetronomeControl"
import {PerformanceStats} from "@/ui/header/PerformanceStats"
import {BaseFrequencyControl} from "@/ui/header/BaseFrequencyControl"
import {CaptureMidiButton} from "@/ui/header/CaptureMidiButton"
import {MidiAccessButton} from "@/ui/header/MidiAccessButton"
import {TourAnchors} from "@/ui/tour/TourAnchors"
import {Checkbox} from "@/ui/components/Checkbox"
import {DrippyGuides} from "@/ui/logic/guide/DrippyGuides"
import {FreestylePanel} from "@/ui/logic/freestyle/FreestylePanel"
import {SampleLab} from "@/ui/logic/sampling/SampleLab"
import {AiPanel} from "@/ui/logic/ai/AiPanel"
import {LogicLocateButtons, LogicTypingButton, LogicViewButtons} from "@/ui/logic/LogicControls"

const className = Html.adoptStyleSheet(css, "Header")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

const ScreenShortcutKeys: Record<Workspace.ScreenKeys, keyof typeof GlobalShortcuts> = {
    "dashboard": "workspace-screen-dashboard",
    "default": "workspace-screen-default",
    "mixer": "workspace-screen-mixer",
    "modulation": "workspace-screen-modulation",
    "piano": "workspace-screen-piano",
    "project": "workspace-screen-project",
    "shadertoy": "workspace-screen-shadertoy",
    "code": "workspace-screen-default",
    "tap": "workspace-screen-tap"
}

export const Header = ({lifecycle, service}: Construct) => {
    const peaksInDb = new Float32Array(2)
    const runtime = lifecycle.own(new Terminator())
    lifecycle.own(service.projectProfileService.catchupAndSubscribe((optProfile) => {
        runtime.terminate()
        optProfile.match<unknown>({
            none: () => peaksInDb.fill(Number.NEGATIVE_INFINITY),
            some: ({project: {liveStreamReceiver}}) =>
                runtime.own(liveStreamReceiver
                    .subscribeFloats(EngineAddresses.PEAKS, ([l, r]) => {
                        peaksInDb[0] = gainToDb(l)
                        peaksInDb[1] = gainToDb(r)
                    }))
        })
    }))
    // Drippy Cloud: hidden in guest mode (no Supabase configured)
    const accountButton: HTMLButtonElement = (
        <button className="drippy-account-button hidden" data-logic="account-button" data-tip="Account"
                onclick={() => AccountPanel.toggle(service)}>👤 Sign in</button>
    )
    lifecycle.own(DrippyCloud.get().state.catchupAndSubscribe(owner => {
        const state = owner.getValue()
        accountButton.classList.toggle("hidden", state.status === "off" || state.status === "loading")
        accountButton.textContent = state.status === "signed-in" ? `👤 ${state.profile.display_name}` : "👤 Sign in"
        accountButton.style.setProperty("--account-color", state.status === "signed-in" ? state.profile.color : "#888")
    }))
    // share links, comments and version history (hidden in guest mode, like the account button)
    const shareButton: HTMLButtonElement = (
        <button className="drippy-share-button hidden" data-logic="share-button" data-tip="Share"
                onclick={() => service.hasProfile ? SharePanel.toggle(service) : undefined}>🔗 Share</button>
    )
    lifecycle.own(DrippyCloud.get().state.catchupAndSubscribe(owner => {
        const status = owner.getValue().status
        shareButton.classList.toggle("hidden", status === "off" || status === "loading")
    }))
    const syncChip = SyncStatusChip(lifecycle, service, () => SharePanel.open(service, "versions"))
    const {preferences} = service.engine
    const transport: HTMLElement = <TransportGroup lifecycle={lifecycle} service={service}/>
    const timecodes: HTMLElement = <TimeStateDisplay lifecycle={lifecycle} service={service}/>
    const manuals: HTMLAnchorElement = (
        <a className="manuals" href="/manuals/" target="manuals" title="Manuals"><Icon symbol={IconSymbol.Help}/></a>
    )
    const spotlight: HTMLElement = (
        <Checkbox lifecycle={lifecycle}
                  model={service.spotlight.isOpen}
                  onInit={element => lifecycle.own(
                      Events.subscribe(element, "mousedown", event => event.preventDefault()))}
                  appearance={{
                      color: Colors.gray,
                      activeColor: Colors.orange,
                      cursor: "pointer",
                      tooltip: ShortcutTooltip.create("Spotlight", GlobalShortcuts["open-spotlight"].shortcut)
                  }}>
            <Icon symbol={IconSymbol.Search}/>
        </Checkbox>
    )
    TourAnchors.register(lifecycle, manuals, "manuals")
    TourAnchors.register(lifecycle, transport, "transport")
    TourAnchors.register(lifecycle, timecodes, "timecodes")
    // Logic Pro LCD shows bars/beats/divisions/ticks and the clock together; turn them on once for this skin
    const timeDisplay = StudioPreferences.settings["time-display"]
    if (localStorage.getItem("logic-skin-lcd-defaults") === null) {
        timeDisplay.musical = true
        timeDisplay.absolute = true
        timeDisplay.details = true
        localStorage.setItem("logic-skin-lcd-defaults", "1")
    }
    return (
        <header className={className} data-app-header data-skin="logic">
            <MenuButton root={service.menu}
                        onInit={element => TourAnchors.register(lifecycle, element, "menu")}
                        appearance={{color: Colors.gray, activeColor: Colors.bright, tinyTriangle: true}}>
                <h5 title="Drippy Beats is based on openDAW by André Michelle">Drippy Beats</h5>
            </MenuButton>
            <MenuButton root={DrippyGuides.helpRoot(service)}
                        onInit={element => element.setAttribute("data-logic", "help-button")}
                        appearance={{color: Colors.gray, activeColor: Colors.bright, tinyTriangle: true,
                            tooltip: "Help\nTour, walkthroughs and tooltip settings."}}>
                <h5>Help</h5>
            </MenuButton>
            <button className="drippy-freestyle-button" data-logic="freestyle-button" data-tip="Freestyle"
                    onclick={() => service.hasProfile ? FreestylePanel.toggle(service) : undefined}>🎤 Freestyle</button>
            <button className="drippy-ai-button" data-logic="ai-button" data-tip="AI producer"
                    onclick={() => service.hasProfile ? AiPanel.toggle(service) : undefined}>✨ AI</button>
            <button className="drippy-samples-button" data-logic="sample-lab-button" data-tip="Sample Lab"
                    onclick={() => service.hasProfile ? SampleLab.toggle(service) : undefined}>🎛 Samples</button>
            {accountButton}
            {shareButton}
            {syncChip}
            <LogicViewButtons lifecycle={lifecycle} service={service}/>
            <Group onInit={element => StudioPreferences.catchupAndSubscribe(enabled =>
                element.classList.toggle("hidden", !enabled), "visibility", "enable-history-buttons")}>
                <UndoRedoButtons lifecycle={lifecycle} service={service}/>
            </Group>
            <div className="spacer"/>
            <div className="logic-transport" data-logic="transport">
                <LogicLocateButtons lifecycle={lifecycle} service={service}/>
                {transport}
            </div>
            <div className="logic-lcd" data-logic="lcd">
                {timecodes}
            </div>
            <div className="logic-modes">
                <div data-logic="metronome">
                    <MetronomeControl lifecycle={lifecycle}
                                      service={service}
                                      preferences={preferences}/>
                </div>
                <LogicTypingButton lifecycle={lifecycle} service={service}/>
                <div style={{display: "flex", columnGap: "4px"}}
                     onInit={element => TourAnchors.register(lifecycle, element, "midi")}>
                    <MidiAccessButton lifecycle={lifecycle}/>
                    <CaptureMidiButton lifecycle={lifecycle} service={service}/>
                </div>
                <BaseFrequencyControl lifecycle={lifecycle} service={service}/>
            </div>
            <div className="spacer"/>
            {
                location.origin.includes("dev.opendaw.studio")
                && (<h5 style={{color: Colors.cream.toString()}}>DEV VERSION (UNSTABLE)</h5>)}
            <div style={{display: "flex", alignItems: "center", columnGap: "4px"}}>
                {manuals}
                {spotlight}
            </div>
            <LocalLink href="/contests/2026" className="contest">Contest 2026</LocalLink>
            <HorizontalPeakMeter lifecycle={lifecycle} peaksInDb={peaksInDb} width="4em"/>
            <div className="panel-selector" onInit={element => TourAnchors.register(lifecycle, element, "screens")}>
                <RadioGroup lifecycle={lifecycle}
                            model={new class implements ObservableValue<Nullable<Workspace.ScreenKeys>> {
                                setValue(value: Nullable<Workspace.ScreenKeys>): void {
                                    if (service.hasProfile) {service.switchScreen(value)}
                                }
                                getValue(): Nullable<Workspace.ScreenKeys> {
                                    return service.layout.screen.getValue()
                                }
                                subscribe(observer: Observer<ObservableValue<Nullable<Workspace.ScreenKeys>>>): Subscription {
                                    return service.layout.screen.subscribe(observer)
                                }
                                catchupAndSubscribe(observer: Observer<ObservableValue<Nullable<Workspace.ScreenKeys>>>): Subscription {
                                    observer(this)
                                    return this.subscribe(observer)
                                }
                            }}
                            elements={Object.entries(Workspace.Default)
                                .filter(([_, {hidden}]: [string, Workspace.Screen]) => hidden !== true)
                                .map(([key, {icon: iconSymbol, name}]) => ({
                                    value: key,
                                    element: <Icon symbol={iconSymbol}/>,
                                    tooltip: ShortcutTooltip.create(name,
                                        GlobalShortcuts[ScreenShortcutKeys[key as Workspace.ScreenKeys]].shortcut)
                                }))}
                            appearance={{framed: true, landscape: true}}/>
            </div>
            <PerformanceStats lifecycle={lifecycle} service={service}/>
        </header>
    )
}