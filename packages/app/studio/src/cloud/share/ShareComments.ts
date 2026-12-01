import {DefaultObservableValue, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {DrippyCloud} from "../DrippyCloud"
import {SyncPlanner} from "../sync/SyncPlanner"
import {DrippyShare, Share, ShareComment} from "./DrippyShare"

export type ShareState = {
    readonly share: Share | null
    readonly comments: ReadonlyArray<ShareComment>
    readonly loadedAt: number
    readonly available: boolean            // false before the share migration ran
}

// The open project's share link and its comments, polled while the project is open (every minute, or on demand).
export class ShareComments {
    static #instance: ShareComments | null = null
    static get(service: StudioService): ShareComments {return ShareComments.#instance ??= new ShareComments(service)}
    static current(): ShareComments | null {return ShareComments.#instance}

    readonly state = new DefaultObservableValue<ShareState>({share: null, comments: [], loadedAt: 0, available: true})
    readonly #service: StudioService
    #timer: ReturnType<typeof setInterval> | null = null
    #loading: Promise<void> | null = null
    #seen = new Set<string>()

    private constructor(service: StudioService) {this.#service = service}

    install(): void {
        DrippyCloud.get().state.subscribe(() => this.refresh().finally())
        this.#service.projectProfileService.catchupAndSubscribe(() => {
            this.#seen.clear()
            this.state.setValue({share: null, comments: [], loadedAt: 0, available: this.state.getValue().available})
            this.refresh().finally()
        })
        const every = localStorage.getItem("drippy-sync-fast") === "1" ? 3000 : 60_000
        this.#timer = setInterval(() => {
            if (document.visibilityState === "visible" && this.state.getValue().share !== null) {this.refresh().finally()}
        }, every)
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {this.refresh().finally()}
        })
    }

    #projectUuid(): string | null {
        return this.#service.projectProfileService.getValue().map(profile => UUID.toString(profile.uuid)).unwrapOrNull()
    }

    refresh(): Promise<void> {
        return this.#loading ??= this.#load().finally(() => {this.#loading = null})
    }

    async #load(): Promise<void> {
        const uuid = this.#projectUuid()
        if (!DrippyCloud.get().signedIn || uuid === null || !navigator.onLine) {
            if (!DrippyCloud.get().signedIn || uuid === null) {this.state.setValue({share: null, comments: [], loadedAt: Date.now(), available: true})}
            return
        }
        try {
            const share = await DrippyShare.forProject(uuid)
            if (uuid !== this.#projectUuid()) {return}
            const comments = share === null ? [] : await DrippyShare.comments(share.id)
            if (uuid !== this.#projectUuid()) {return}
            const fresh = comments.filter(comment => !this.#seen.has(comment.id))
            const first = this.state.getValue().loadedAt === 0 || this.state.getValue().share?.id !== share?.id
            comments.forEach(comment => this.#seen.add(comment.id))
            this.state.setValue({share, comments, loadedAt: Date.now(), available: true})
            if (!first && fresh.length > 0) {
                RuntimeNotifier.notify({message: fresh.length === 1
                    ? `💬 ${fresh[0].author_name}: "${fresh[0].body.slice(0, 60)}"` : `💬 ${fresh.length} new comments on your beat`})
            }
        } catch (error) {
            if (SyncPlanner.classify(error) === "schema") {
                this.state.setValue({share: null, comments: [], loadedAt: Date.now(), available: false})
                return
            }
            if (SyncPlanner.classify(error, navigator.onLine) !== "network") {console.warn(error)}
        }
    }

    set(share: Share | null, comments?: ReadonlyArray<ShareComment>): void {
        comments?.forEach(comment => this.#seen.add(comment.id))
        this.state.setValue({share, comments: comments ?? this.state.getValue().comments, loadedAt: Date.now(), available: true})
    }

    terminate(): void {
        if (this.#timer !== null) {clearInterval(this.#timer)}
    }
}
