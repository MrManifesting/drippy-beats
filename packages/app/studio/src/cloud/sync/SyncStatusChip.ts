import {Lifecycle} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {DrippyCloud} from "../DrippyCloud"
import {CloudSync} from "./CloudSync"
import {SyncPlanner} from "./SyncPlanner"

// The header's cloud status ("☁ Saved 2 min ago", "Offline · 1 waiting", "Conflict…"). Click: save now, upload what
// waits, or choose between two versions; right-click opens the version history.
export const SyncStatusChip = (lifecycle: Lifecycle, service: StudioService, openVersions: () => void): HTMLButtonElement => {
    const chip = document.createElement("button")
    chip.className = "drippy-sync-chip hidden"
    chip.dataset.logic = "sync-status"
    chip.dataset.tip = "Cloud sync"
    const sync = CloudSync.get(service)
    const render = () => {
        const status = sync.status.getValue()
        const {text, tone} = SyncPlanner.label(status, Date.now())
        chip.classList.toggle("hidden", status.kind === "off" || !DrippyCloud.get().signedIn)
        chip.textContent = text
        chip.dataset.tone = tone
        chip.dataset.kind = status.kind
    }
    chip.onclick = () => {
        const kind = sync.status.getValue().kind
        if (kind === "saved" || kind === "error" || kind === "saving") {
            openVersions()
            return
        }
        sync.act().catch(console.warn)
    }
    chip.oncontextmenu = event => {
        event.preventDefault()
        openVersions()
    }
    lifecycle.own(sync.status.catchupAndSubscribe(render))
    lifecycle.own(DrippyCloud.get().state.subscribe(render))
    return chip
}
