import css from "./CollabOverlay.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Subscription} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {CollabStatus} from "./CollabTransport"
import {CollabPeer, DrippyCollab, panelName} from "./DrippyCollab"

const className = Html.adoptStyleSheet(css, "drippy-collab")

export const StatusText: Record<CollabStatus, string> = {
    connecting: "Connecting…",
    syncing: "Syncing…",
    live: "Live",
    saving: "Live · saving",
    reconnecting: "Reconnecting… your edits are kept",
    offline: "Offline",
    error: "Sync error"
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, string> = {},
                                                     ...children: Array<Node | string | null>): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag)
    for (const [key, value] of Object.entries(props)) {
        if (key === "className") {element.className = value} else {element.setAttribute(key, value)}
    }
    children.forEach(child => {if (child !== null) {element.append(child)}})
    return element
}

const initial = (name: string): string => (name.trim()[0] ?? "?").toUpperCase()

// The sync pill at the top of the screen (status, who's here, where they are) and the other producers' cursors.
export namespace CollabOverlay {
    export const install = (service: StudioService, openPanel: () => void): void => {
        let root: HTMLElement | null = null
        let subscriptions: Array<Subscription> = []
        let menuOpen = false
        const teardown = () => {
            subscriptions.forEach(subscription => subscription.terminate())
            subscriptions = []
            root?.remove()
            root = null
            menuOpen = false
        }
        DrippyCollab.current.catchupAndSubscribe(owner => {
            teardown()
            const collab = owner.getValue()
            if (collab === null) {return}
            const pill = el("div", {className: "pill", "data-logic": "collab-status", "data-tip": "Co-producing status"})
            const menu = el("div", {className: "menu", "data-logic": "collab-menu"})
            const layer = el("div", {className})
            layer.append(pill)
            root = layer
            document.body.appendChild(layer)
            const render = () => {
                const status = collab.status.getValue()
                const peers = collab.peers.getValue()
                layer.dataset.status = status
                const others = peers.filter(peer => !peer.self)
                const detail = collab.detail.getValue()
                Html.empty(pill)
                pill.append(el("i"), el("span", {}, `${detail !== "" && status !== "live" ? detail : StatusText[status]}`),
                    el("span", {className: "faces"}, ...peers.slice(0, 5).map(peer =>
                        el("b", {style: `--c:${peer.color}`, title: peer.name}, initial(peer.name)))),
                    el("span", {}, others.length === 0 ? "· just you" : `· ${others.length + 1} here`))
                pill.title = `${collab.room.name}: ${StatusText[status]}`
                renderMenu(peers, status)
                renderCursors(others)
            }
            const renderMenu = (peers: ReadonlyArray<CollabPeer>, status: CollabStatus) => {
                if (!menuOpen) {
                    menu.remove()
                    return
                }
                Html.empty(menu)
                const list = el("ul", {"data-logic": "collab-peers"})
                peers.forEach(peer => list.append(el("li", {style: `--c:${peer.color}`},
                    el("i"), `${peer.name}${peer.self ? " (you)" : ""}`,
                    el("span", {}, peer.panel === null ? "" : `in ${panelName(peer.panel)}`),
                    peer.recording ? el("span", {className: "rec"}, "● REC") : null)))
                const copy = el("button", {"data-tip": "Copy invite link"}, "Copy invite link")
                copy.onclick = () => navigator.clipboard?.writeText(collab.link).catch(() => {})
                const more = el("button", {"data-tip": "Co-produce settings"}, "Room…")
                more.onclick = () => openPanel()
                const leave = el("button", {"data-logic": "collab-leave", "data-tip": "Leave co-producing room"}, "Leave")
                leave.onclick = () => collab.leave()
                menu.append(el("h4", {}, `🎛 ${collab.room.name}`),
                    el("p", {}, `${StatusText[status]}. Every edit syncs instantly; the room is saved for late joiners.`),
                    list, el("div", {className: "row"}, copy, more, leave))
                layer.append(menu)
            }
            const cursors = new Map<number, HTMLElement>()
            const renderCursors = (others: ReadonlyArray<CollabPeer>) => {
                const seen = new Set<number>()
                for (const peer of others) {
                    const cursor = peer.cursor
                    if (cursor === null) {continue}
                    const panel = document.querySelector(`[data-panel-type="${CSS.escape(cursor.panel)}"]`)
                    if (panel === null) {continue}
                    const rect = panel.getBoundingClientRect()
                    let node = cursors.get(peer.clientId)
                    if (node === undefined) {
                        node = el("div", {className: "cursor", "data-logic": "collab-cursor"})
                        node.innerHTML = `<svg width="14" height="18" viewBox="0 0 14 18"><path d="M1 1 L1 15 L5 11 L8 17 L10 16 L7 10 L13 10 Z" stroke="#111" stroke-width="1"/></svg>`
                        node.append(el("span"))
                        cursors.set(peer.clientId, node)
                        layer.append(node)
                    }
                    node.style.setProperty("--c", peer.color)
                    node.querySelector("path")!.setAttribute("fill", peer.color)
                    node.querySelector("span")!.textContent = peer.name
                    node.style.left = `${rect.left + cursor.x * rect.width}px`
                    node.style.top = `${rect.top + cursor.y * rect.height}px`
                    seen.add(peer.clientId)
                }
                cursors.forEach((node, id) => {
                    if (!seen.has(id)) {
                        node.remove()
                        cursors.delete(id)
                    }
                })
            }
            pill.onclick = () => {
                menuOpen = !menuOpen
                render()
            }
            subscriptions.push(collab.status.subscribe(render), collab.peers.subscribe(render), collab.detail.subscribe(render))
            render()
            void service
        })
    }
}
