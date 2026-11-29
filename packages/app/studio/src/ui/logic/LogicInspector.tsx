import css from "./LogicInspector.sass?inline"
import {isDefined, Lifecycle, Option, Terminable, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {PPQN} from "@opendaw/lib-dsp"
import {AnyRegionBoxAdapter, AudioUnitBoxAdapter, Devices} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {ChannelStrip} from "@/ui/mixer/ChannelStrip"

const className = Html.adoptStyleSheet(css, "LogicInspector")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

const deviceKind = (boxName: string): string => boxName.replace(/DeviceBox$/, "").replace(/Box$/, "")

/**
 * Logic Pro-style inspector: region parameters for the selected region and two channel strips
 * (the selected track and the main output), each with its instrument slot and audio-effect inserts.
 * Pure UI: everything is read from and written to the project model through the usual editing transactions.
 */
export const LogicInspector = ({lifecycle, service}: Construct) => {
    const {project} = service
    const {editing, regionSelection, userEditingManager, rootBoxAdapter, boxAdapters, timelineBoxAdapter} = project

    // ---------- Region section ----------
    const regionTitle: HTMLElement = <span className="title">No region selected</span>
    const regionRows: HTMLElement = <div className="rows"/>
    const regionSection: HTMLElement = (
        <section className="region">
            <header><span className="disclosure">▾</span>{regionTitle}</header>
            {regionRows}
        </section>
    )
    const formatPosition = (ppqn: number): string => {
        const {bars, beats, semiquavers, ticks} = timelineBoxAdapter.signatureTrack.toParts(ppqn)
        return `${bars + 1} ${beats + 1} ${semiquavers + 1} ${String(ticks + 1).padStart(3, " ")}`
    }
    const formatLength = (ppqn: number): string => {
        const {bars, beats, semiquavers, ticks} = PPQN.toParts(ppqn)
        return `${bars} ${beats} ${semiquavers} ${String(ticks).padStart(3, " ")}`
    }
    const row = (label: string, value: string | HTMLElement): HTMLElement => (
        <div className="row"><label>{label}</label><div className="value">{value}</div></div>
    )
    let lastRegionKey = ""
    const renderRegion = (): void => {
        const selected: ReadonlyArray<AnyRegionBoxAdapter> = regionSelection.selected()
        const region = selected.at(0)
        if (!isDefined(region)) {
            if (lastRegionKey !== "none") {
                lastRegionKey = "none"
                regionTitle.textContent = "Region: none selected"
                Html.empty(regionRows)
                regionRows.append(<div className="hint">Click a region in the tracks area to see its parameters.</div>)
            }
            return
        }
        const box = region.box as unknown as { name: string, mute?: { getValue(): boolean, setValue(v: boolean): void } }
        const kind = box.name.startsWith("Note") ? "MIDI" : box.name.startsWith("Audio") ? "Audio" : "Automation"
        const looped = region.loopDuration < region.duration
        const muted = box.mute?.getValue() ?? false
        const key = [selected.length, region.label, region.position, region.duration, region.loopDuration, muted, region.hue].join("|")
        if (key === lastRegionKey) {return}
        lastRegionKey = key
        regionTitle.textContent = `Region: ${region.label || kind}`
        regionSection.style.setProperty("--region-hue", String(region.hue))
        const muteToggle: HTMLElement = (
            <button className={muted ? "toggle on" : "toggle"}
                    onclick={() => editing.modify(() => box.mute?.setValue(!muted))}>{muted ? "On" : "Off"}</button>
        )
        Html.empty(regionRows)
        regionRows.append(
            row("Type", `${kind}${selected.length > 1 ? ` (+${selected.length - 1} more)` : ""}`),
            row("Position", formatPosition(region.position)),
            row("Length", formatLength(region.duration)),
            row("Loop", looped ? `On (${formatLength(region.loopDuration)})` : "Off"),
            row("Mute", isDefined(box.mute) ? muteToggle : "—"),
            row("Color", <span className="swatch"/>)
        )
    }

    // ---------- Track / channel strips ----------
    const trackTitle: HTMLElement = <span className="title">Track</span>
    const strips: HTMLElement = <div className="strips"/>
    const trackSection: HTMLElement = (
        <section className="track">
            <header><span className="disclosure">▾</span>{trackTitle}</header>
            {strips}
        </section>
    )
    const stripLifecycle = lifecycle.own(new Terminator())

    const slotColumn = (owner: Terminator, adapter: AudioUnitBoxAdapter): HTMLElement => {
        const instrument: HTMLElement = <div className="slot instrument"/>
        const inserts: HTMLElement = <div className="inserts"/>
        const updateInstrument = () => {
            const input = adapter.inputAdapter
            instrument.textContent = input.mapOr(input => input.type === "instrument"
                ? deviceKind(input.box.name)
                : input.type === "bus" ? "Bus Input" : "Input", adapter.isOutput ? "Stereo Out" : "No Input")
            instrument.classList.toggle("empty", input.isEmpty())
        }
        updateInstrument()
        let insertsKey = ""
        const renderInserts = () => {
            const effects = adapter.audioEffects.mapOr(collection => collection.adapters(), [])
            const key = effects.map(effect => `${effect.labelField.getValue()}:${effect.enabledField.getValue()}`).join("|")
            if (key === insertsKey && inserts.childElementCount > 0) {return}
            insertsKey = key
            Html.empty(inserts)
            effects.forEach(effect => {
                const enabled = effect.enabledField.getValue()
                inserts.append(
                    <div className={enabled ? "slot insert" : "slot insert bypassed"}
                         title={`${effect.labelField.getValue()} — click the dot to bypass`}>
                        <span className="power" onclick={(event: MouseEvent) => {
                            event.stopPropagation()
                            editing.modify(() => effect.enabledField.setValue(!effect.enabledField.getValue()))
                        }}/>
                        <span className="name">{effect.labelField.getValue() || deviceKind(effect.box.name)}</span>
                    </div>
                )
            })
            inserts.append(<div className="slot insert empty-slot">{effects.length === 0 ? "Audio FX" : ""}</div>)
        }
        renderInserts()
        adapter.audioEffects.ifSome(collection => owner.own(collection.subscribe({
            onAdd: () => renderInserts(), onRemove: () => renderInserts(), onReorder: () => renderInserts()
        })))
        // enabled flags and labels can change without collection events
        const timer = setInterval(() => {
            if (!strips.isConnected) {return}
            renderInserts()
            updateInstrument()
        }, 1000)
        owner.own(Terminable.create(() => clearInterval(timer)))
        return (
            <div className="slots">
                <div className="slot-label">Setting</div>
                <div className="slot setting">{adapter.label || (adapter.isOutput ? "Output" : "Track")}</div>
                <div className="slot-label">Instrument</div>
                {instrument}
                <div className="slot-label">Audio FX</div>
                {inserts}
            </div>
        )
    }

    const outputUnit = (): Option<AudioUnitBoxAdapter> =>
        Option.wrap(rootBoxAdapter.audioUnits.adapters().find(adapter => adapter.isOutput))
    const editedUnit = (): Option<AudioUnitBoxAdapter> => userEditingManager.audioUnit.get()
        .map(vertex => boxAdapters.adapterFor(vertex.box, Devices.isHost).audioUnitBoxAdapter())
        .match({
            some: adapter => Option.wrap(adapter),
            none: () => Option.wrap(rootBoxAdapter.audioUnits.adapters().find(adapter => !adapter.isOutput))
        })

    const renderStrips = (): void => {
        stripLifecycle.terminate()
        Html.empty(strips)
        const units: Array<AudioUnitBoxAdapter> = []
        editedUnit().ifSome(unit => units.push(unit))
        outputUnit().ifSome(unit => {if (!units.includes(unit)) {units.push(unit)}})
        trackTitle.textContent = `Track: ${units.at(0)?.label ?? "—"}`
        units.forEach((adapter, index) => {
            const owner = stripLifecycle.own(new Terminator())
            strips.append(
                <div className={index === 0 ? "column selected-track" : "column output"}>
                    {slotColumn(owner, adapter)}
                    <div className="strip-host">
                        <ChannelStrip lifecycle={owner} service={service} adapter={adapter} compact={false}/>
                    </div>
                </div>
            )
        })
    }

    const element: HTMLElement = (
        <div className={className} data-logic="inspector">
            {regionSection}
            {trackSection}
        </div>
    )
    renderRegion()
    const regionTimer = setInterval(renderRegion, 250)
    lifecycle.ownAll(
        Terminable.create(() => clearInterval(regionTimer)),
        regionSelection.subscribe({onSelected: renderRegion, onDeselected: renderRegion}),
        userEditingManager.audioUnit.catchupAndSubscribe(() => renderStrips()),
        rootBoxAdapter.audioUnits.subscribe({
            onAdd: () => renderStrips(), onRemove: () => renderStrips(), onReorder: () => {}
        })
    )
    return element
}
