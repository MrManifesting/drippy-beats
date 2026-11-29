import css from "./LogicLibrary.sass?inline"
import {isDefined, Lifecycle, Option, Terminable} from "@opendaw/lib-std"
import {Runtime} from "@opendaw/lib-runtime"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {AudioUnitBoxAdapter, Devices} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {DeviceCatalog, DeviceEntry} from "@/ui/browse/DeviceCatalog"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"
import {DeviceAudition} from "@/ui/browse/DeviceAudition"
import {SpotlightCreate} from "@/ui/spotlight/SpotlightCreate"
import {Icon} from "@/ui/components/Icon"

const className = Html.adoptStyleSheet(css, "LogicLibrary")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

type Group = { readonly title: string, readonly accept: (entry: DeviceEntry) => boolean }

const Groups: ReadonlyArray<Group> = [
    {title: "Instruments", accept: entry => entry.kind === "device"},
    {title: "Patches", accept: entry => entry.kind === "stock-preset" || entry.kind === "user-preset"},
    {title: "Soundfonts", accept: entry => entry.kind === "soundfont"}
]

/**
 * Logic Pro-style Library: instrument and patch browser for the selected track. Clicking an entry loads it
 * onto that track (undoable). With no instrument track selected it creates a new instrument track.
 * Reuses openDAW's device catalog and audition pipeline, so no new engine code is involved.
 */
export const LogicLibrary = ({lifecycle, service}: Construct) => {
    const {project} = service
    const {userEditingManager, boxAdapters} = project
    const sources: { value: DeviceCatalog.Sources } = {value: {presets: [], scripts: [], wclaps: [], soundfonts: []}}
    let ready = false
    let query = ""
    let lastKey = ""
    const target: HTMLElement = <div className="target"/>
    const search: HTMLInputElement = <input type="search" placeholder="Search Library" spellcheck={false}/>
    const list: HTMLElement = <div className="list"/>

    const editedUnit = (): Option<AudioUnitBoxAdapter> => userEditingManager.audioUnit.get()
        .map(vertex => boxAdapters.adapterFor(vertex.box, Devices.isHost).audioUnitBoxAdapter())
    const slotOf = (): DeviceSlot => editedUnit()
        .flatMap(unit => unit.isInstrument ? Option.wrap(unit) : Option.None)
        .match<DeviceSlot>({
            some: unit => ({type: "replace-instrument", host: unit.deviceHost()}),
            none: () => ({type: "new-instrument", insertion: SpotlightCreate.insertionAfterEditing(project)})
        })

    const load = async (entry: DeviceEntry, element: HTMLElement): Promise<void> => {
        const audition = new DeviceAudition(service, slotOf())
        element.classList.add("loading")
        try {
            const cancelled = await audition.pick(entry)
            if (!cancelled && audition.applied.nonEmpty()) {await audition.approve()}
        } finally {
            element.classList.remove("loading")
            render()
        }
    }

    const matches = (entry: DeviceEntry): boolean => {
        const words = query.toLowerCase().split(/\s+/).filter(word => word.length > 0)
        if (words.length === 0) {return true}
        const text = [entry.name, entry.brief, ...entry.tags].join(" ").toLowerCase()
        return words.every(word => text.includes(word))
    }

    const render = (): void => {
        const unit = editedUnit().flatMap(unit => unit.isInstrument ? Option.wrap(unit) : Option.None)
        target.textContent = unit.match({
            some: unit => `Patches for: ${unit.label}`,
            none: () => "No instrument track selected (click loads a new track)"
        })
        Html.empty(list)
        if (!ready) {
            list.append(<div className="message">Loading library…</div>)
            return
        }
        const slot = slotOf()
        const current = DeviceSlot.currentDeviceKey(slot).unwrapOrNull()
        const entries = DeviceCatalog.entriesFor(slot, sources.value).filter(matches)
        Groups.forEach(group => {
            const members = entries.filter(group.accept)
            if (members.length === 0) {return}
            const items: HTMLElement = <div className="items"/>
            members.forEach(entry => {
                const element: HTMLElement = (
                    <div className="item" title={entry.brief || entry.name}>
                        <Icon symbol={entry.icon}/>
                        <span className="name">{entry.name}</span>
                    </div>
                )
                element.classList.toggle("current", entry.kind === "device" && isDefined(current) && entry.deviceKey === current)
                element.onclick = () => load(entry, element).catch(console.warn)
                items.append(element)
            })
            const header: HTMLElement = <div className="group-title"><span>▾</span>{group.title}<span className="count">{members.length}</span></div>
            header.onclick = () => items.classList.toggle("hidden")
            list.append(header, items)
        })
        if (list.childElementCount === 0) {list.append(<div className="message">Nothing matches.</div>)}
    }

    search.oninput = () => {
        query = search.value
        render()
    }
    // keep shortcuts (Space, C, K …) from firing while typing in the search field
    search.onkeydown = (event: KeyboardEvent) => event.stopPropagation()

    lifecycle.ownAll(
        userEditingManager.audioUnit.catchupAndSubscribe(() => render()),
        service.presets.cloudIndex.subscribe(() => {
            sources.value = {...sources.value, presets: service.presets.presets()}
            render()
        }),
        service.presets.userIndex.subscribe(() => {
            sources.value = {...sources.value, presets: service.presets.presets()}
            render()
        }),
        Terminable.create(() => ready = false),
        // re-render when the track's instrument changes elsewhere (undo, device panel, collaborators)
        Runtime.scheduleInterval(() => {
            const key = `${editedUnit().mapOr(unit => unit.label, "")}|${DeviceSlot.currentDeviceKey(slotOf()).unwrapOrElse("")}`
            if (key !== lastKey) {
                lastKey = key
                render()
            }
        }, 1000)
    )
    Promise.all([service.presets.cloudReady, DeviceCatalog.loadSoundfonts().catch(() => [])])
        .then(([_, soundfonts]) => {
            sources.value = {presets: service.presets.presets(), scripts: [], wclaps: [], soundfonts}
            ready = true
            render()
        })
    render()
    return (
        <div className={className} data-logic="library">
            {target}
            <div className="search">{search}</div>
            {list}
        </div>
    )
}
