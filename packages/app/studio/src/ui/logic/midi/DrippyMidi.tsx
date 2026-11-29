import {createElement} from "@opendaw/lib-jsx"
import {EmptyExec, Notifier, Observer, Subscription, Terminator} from "@opendaw/lib-std"
import {MidiDevices} from "@opendaw/studio-core"
import {Dialogs} from "@/ui/components/dialogs"
import {DrippyPadsModel} from "./DrippyPadsModel"

// Web MIDI helpers shared by the Channel Rack pads and the MIDI check (Help menu)
export namespace DrippyMidi {
    export type Hit = { input: string, note: number, velocity: number }

    export const supported = (): boolean => MidiDevices.canRequestMidiAccess()
    export const granted = (): boolean => MidiDevices.get().nonEmpty()
    export const inputs = (): ReadonlyArray<MIDIInput> => MidiDevices.externalInputDevices().unwrapOrElse([])
    // asks the browser (shows its permission prompt the first time)
    export const enable = (): Promise<void> => MidiDevices.requestPermission().then(EmptyExec, EmptyExec)

    const hits = new Notifier<Hit>()
    let listening: Subscription | null = null
    // note-ons from every external input, with the input name (for the activity lights)
    export const subscribeHits = (observer: Observer<Hit>): Subscription => {
        if (listening === null) {
            listening = MidiDevices.subscribeMessageEvents(event => {
                const message = DrippyPadsModel.parse(event.data)
                if (message === null || message.type !== "on") {return}
                const input = event.target instanceof EventTarget && "name" in event.target
                    ? String((event.target as MIDIInput).name ?? "MIDI") : "MIDI"
                hits.notify({input, note: message.note, velocity: message.velocity})
            })
        }
        return hits.subscribe(observer)
    }

    export const showCheck = (): void => {
        const lifecycle = new Terminator()
        const list: HTMLElement = <ul data-logic="midi-check-inputs" style={{margin: "0.25em 0 0.75em", paddingLeft: "1.25em"}}/>
        const light: HTMLElement = <span data-logic="midi-check-light" title="Lights up on every note"
                                          style={{display: "inline-block", width: "0.8em", height: "0.8em", borderRadius: "50%",
                                              background: "#444", marginRight: "0.5em", transition: "background 120ms"}}/>
        const last: HTMLElement = <span data-logic="midi-check-last">Play a pad or key…</span>
        const status: HTMLElement = <p data-logic="midi-check-status" style={{margin: "0 0 0.5em"}}/>
        const allow: HTMLButtonElement = <button data-logic="midi-check-allow" data-tip="Allow MIDI"
                                                 style={{marginBottom: "0.75em"}}>Allow MIDI</button>
        const render = () => {
            if (!supported()) {
                status.textContent = "This browser has no Web MIDI. Use Chrome, Edge, Brave, Opera or Arc (desktop); Safari and iOS browsers don't support it."
                allow.style.display = "none"
                list.replaceChildren()
                return
            }
            if (!granted()) {
                status.textContent = "MIDI is off. Click Allow MIDI; the browser asks once for permission."
                allow.style.display = ""
                list.replaceChildren()
                return
            }
            allow.style.display = "none"
            const found = inputs()
            status.textContent = found.length === 0
                ? "MIDI is on, but no controller is connected. Plug it in (it shows up here without a reload)."
                : `MIDI is on: ${found.length} input${found.length === 1 ? "" : "s"} found.`
            list.replaceChildren(...found.map(input =>
                <li data-midi-input={input.id}>{input.name ?? "MIDI input"}{input.manufacturer ? ` (${input.manufacturer})` : ""}</li>))
        }
        allow.onclick = () => enable().then(render)
        let fade: ReturnType<typeof setTimeout> | undefined
        lifecycle.ownAll(
            MidiDevices.available().subscribe(() => render()),
            subscribeHits(hit => {
                light.style.background = "#3ddc84"
                last.textContent = `${hit.input}: ${DrippyPadsModel.noteName(hit.note)} (${hit.note}), velocity ${Math.round(hit.velocity * 127)}`
                clearTimeout(fade)
                fade = setTimeout(() => light.style.background = "#444", 180)
            })
        )
        const access = MidiDevices.get().unwrapOrNull()
        if (access !== null) {
            const onState = () => render()
            access.addEventListener("statechange", onState)
            lifecycle.own({terminate: () => access.removeEventListener("statechange", onState)})
        }
        render()
        Dialogs.show({
            headline: "MIDI check",
            okText: "Done",
            content: (
                <div data-logic="midi-check" style={{maxWidth: "30em", lineHeight: "1.4"}}>
                    {status}
                    {allow}
                    {list}
                    <p style={{margin: "0 0 0.75em", display: "flex", alignItems: "center"}}>{light}{last}</p>
                    <p style={{margin: "0", fontSize: "0.9em", opacity: "0.8"}}>
                        Pads play the Channel Rack: note 36 is the first channel (kick), then one note per channel, or
                        right-click a channel and pick Learn pad. While recording, pad hits are written into the pattern,
                        snapped to the steps. Web MIDI works in Chromium browsers only (Chrome, Edge, Brave, Opera, Arc) over
                        https; Safari doesn't support it.
                    </p>
                </div>
            )
        }).catch(EmptyExec).finally(() => {
            clearTimeout(fade)
            lifecycle.terminate()
        })
    }
}
