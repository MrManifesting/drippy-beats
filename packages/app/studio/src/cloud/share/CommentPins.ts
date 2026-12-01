import css from "./CommentPins.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Subscription, Terminable} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {ShareComment} from "./DrippyShare"
import {ShareComments} from "./ShareComments"
import {ShareMath} from "./ShareMath"
import {DrippyShare} from "./DrippyShare"

const className = Html.adoptStyleSheet(css, "drippy-pins")

// Friends' comments from the listen page, as pins on the timeline ruler at the time they were written.
// Click a pin: read it, jump there and play, or mark it done.
export namespace CommentPins {
    let layer: HTMLElement | null = null
    let popover: HTMLElement | null = null
    let subscriptions: Array<Subscription | Terminable> = []
    let showResolved = false

    export const setShowResolved = (value: boolean): void => {
        showResolved = value
        render()
    }

    let service: StudioService | null = null

    export const install = (studio: StudioService): void => {
        service = studio
        ShareComments.get(studio).state.subscribe(() => render())
        // the timeline is rebuilt with each project: re-attach to whatever ruler is on screen
        setInterval(() => attach(), 1000)
        document.addEventListener("pointerdown", event => {
            if (popover !== null && !popover.contains(event.target as Node)
                && !(event.target as HTMLElement).closest?.("[data-logic=comment-pin]")) {closePopover()}
        }, true)
    }

    const findAxis = (): HTMLElement | null =>
        document.querySelector<HTMLElement>("[class^='Timeline'] [class^='time-axis']")

    const attach = (): void => {
        const axis = findAxis()
        if (axis === null || service === null || !service.hasProfile) {
            return
        }
        if (layer !== null && layer.parentElement === axis) {return}
        subscriptions.forEach(subscription => subscription.terminate())
        subscriptions = []
        layer?.remove()
        layer = document.createElement("div")
        layer.className = className
        layer.dataset.logic = "comment-pins"
        axis.appendChild(layer)
        const range = service.timeline.range
        subscriptions.push(range.subscribe(() => render()))
        subscriptions.push(service.project.tempoMap.subscribe(() => render()))
        render()
    }

    type Placed = { x: number, comment: ShareComment, ppqn: number }

    const render = (): void => {
        if (layer === null || service === null || !service.hasProfile || !layer.isConnected) {return}
        const {share, comments} = ShareComments.get(service).state.getValue()
        Html.empty(layer)
        if (share === null) {return}
        const range = service.timeline.range
        const tempo = service.project.tempoMap
        const placed: Array<Placed> = comments.filter(comment => showResolved || !comment.resolved).map(comment => {
            const ppqn = tempo.secondsToPPQN(comment.at_seconds)
            return {x: range.unitToX(ppqn), comment, ppqn}
        }).filter(({x}) => x >= -8 && x <= range.width + 8)
        for (const group of ShareMath.cluster(placed, 14)) {
            const pin = document.createElement("button")
            pin.className = group.every(item => item.comment.resolved) ? "pin resolved" : "pin"
            pin.dataset.logic = "comment-pin"
            pin.dataset.count = String(group.length)
            pin.dataset.at = group[0].comment.at_seconds.toFixed(2)
            pin.style.left = `${Math.round(group[0].x)}px`
            pin.textContent = group.length > 1 ? String(group.length) : ""
            pin.dataset.tip = group.length > 1 ? `${group.length} comments at ${ShareMath.format(group[0].comment.at_seconds)}`
                : `${group[0].comment.author_name} at ${ShareMath.format(group[0].comment.at_seconds)}: ${group[0].comment.body}`
            pin.onclick = event => {
                event.stopPropagation()
                openPopover(pin, group)
            }
            pin.onpointerdown = event => event.stopPropagation()
            layer.appendChild(pin)
        }
        if (popover !== null && popover.dataset.share !== share.id) {closePopover()}
    }

    const closePopover = (): void => {
        popover?.remove()
        popover = null
    }

    const openPopover = (pin: HTMLElement, group: ReadonlyArray<Placed>): void => {
        closePopover()
        if (service === null) {return}
        const studio = service
        const store = ShareComments.get(studio)
        const share = store.state.getValue().share
        if (share === null) {return}
        const box = document.createElement("div")
        box.className = `${className}-popover`
        box.dataset.logic = "comment-popover"
        box.dataset.share = share.id
        for (const {comment, ppqn} of group) {
            const item = document.createElement("div")
            item.className = comment.resolved ? "comment resolved" : "comment"
            const head = document.createElement("div")
            head.className = "head"
            const who = document.createElement("b")
            who.textContent = comment.author_name
            const when = document.createElement("span")
            when.textContent = `at ${ShareMath.format(comment.at_seconds)} · ${new Date(comment.created_at).toLocaleDateString()}`
            head.append(who, when)
            const body = document.createElement("p")
            body.textContent = comment.body
            const actions = document.createElement("div")
            actions.className = "actions"
            const play = button("▶ Play from here", "comment-play", "Jump here and play", () => {
                studio.engine.setPosition(Math.max(0, ppqn - 960 * 2))
                studio.engine.play()
            })
            const done = button(comment.resolved ? "↺ Reopen" : "✓ Done", "comment-resolve",
                comment.resolved ? "Show this comment again" : "Mark as done (hides the pin)", async () => {
                    await DrippyShare.resolve(comment, !comment.resolved)
                    await store.refresh()
                    closePopover()
                })
            const remove = button("✕", "comment-delete", "Delete comment", async () => {
                await DrippyShare.deleteComment(comment)
                await store.refresh()
                closePopover()
            })
            actions.append(play, done, remove)
            item.append(head, body, actions)
            box.append(item)
        }
        document.body.appendChild(box)
        const rect = pin.getBoundingClientRect()
        box.style.left = `${Math.max(8, Math.min(innerWidth - 300, rect.left - 12))}px`
        box.style.top = `${rect.bottom + 6}px`
        box.addEventListener("keydown", event => event.stopPropagation())
        popover = box
    }

    const button = (text: string, logic: string, tip: string, onclick: () => unknown): HTMLButtonElement => {
        const element = document.createElement("button")
        element.textContent = text
        element.dataset.logic = logic
        element.dataset.tip = tip
        element.onclick = event => {
            event.stopPropagation()
            Promise.resolve(onclick()).catch(console.warn)
        }
        return element
    }
}
