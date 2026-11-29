import css from "./SharePanel.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Subscription, UUID} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {CloudVersion, DrippyCloud} from "../DrippyCloud"
import {CloudSync} from "../sync/CloudSync"
import {SyncPlanner} from "../sync/SyncPlanner"
import {DrippyShare, Share} from "./DrippyShare"
import {ShareComments} from "./ShareComments"
import {ShareMath} from "./ShareMath"
import {CommentPins} from "./CommentPins"

const className = Html.adoptStyleSheet(css, "drippy-share")

type Attrs = Record<string, string | number | boolean | undefined | ((event: any) => void)>
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {},
                                                    ...children: Array<Node | string | null | undefined>): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs)) {
        if (value === undefined || value === false) {continue}
        if (typeof value === "function") {(element as any)[key] = value}
        else if (key === "className") {element.className = String(value)}
        else if (key === "value") {(element as any).value = value}
        else if (key === "checked") {(element as any).checked = Boolean(value)}
        else {element.setAttribute(key, value === true ? "" : String(value))}
    }
    for (const child of children) {if (child !== null && child !== undefined) {element.append(child)}}
    return element
}
const errorText = (error: unknown): string => error instanceof Error ? error.message
    : typeof error === "object" && error !== null && "message" in error ? String((error as any).message) : String(error)
const size = (bytes: number): string => bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
const KindIcon: Record<SyncPlanner.SaveKind, string> = {auto: "⟳", manual: "💾", restore: "↺"}
const KindText: Record<SyncPlanner.SaveKind, string> = {auto: "Autosave", manual: "Saved", restore: "Restored"}

export type ShareTab = "share" | "comments" | "versions"

// 🔗 Share: a listen link with a bounced preview, friends' comments pinned to times, and version history with restore.
export namespace SharePanel {
    let active: Panel | null = null

    export const isOpen = (): boolean => active !== null
    export const open = (service: StudioService, tab: ShareTab = "share"): void => {
        if (active === null) {active = new Panel(service)}
        active.show(tab)
    }
    export const close = (): void => {
        active?.close()
        active = null
        document.querySelector("[data-logic=share-button]")?.classList.remove("active")
    }
    export const toggle = (service: StudioService, tab?: ShareTab): void => {isOpen() ? close() : open(service, tab)}
    export const state = () => active?.state() ?? null

    class Panel {
        readonly #service: StudioService
        readonly #root: HTMLElement
        readonly #body: HTMLElement
        readonly #status: HTMLElement
        readonly #tabs: Record<ShareTab, HTMLButtonElement>
        readonly #subscriptions: Array<Subscription> = []
        #tab: ShareTab = "share"
        #busy: AbortController | null = null
        #progress = ""
        #versions: ReadonlyArray<CloudVersion> | null = null
        #versionsFor: string | null = null
        #otherShares: ReadonlyArray<Share> | null = null
        #showResolved = false

        constructor(service: StudioService) {
            this.#service = service
            const tab = (id: ShareTab, text: string, tip: string) => h("button", {className: "tab", "data-logic": `share-tab-${id}`,
                "data-tip": tip, onclick: () => this.show(id)}, text)
            this.#tabs = {share: tab("share", "🔗 Share link", "Share link"), comments: tab("comments", "💬 Comments", "Comments"),
                versions: tab("versions", "🕘 Versions", "Versions")}
            this.#body = h("div", {className: "body"})
            this.#status = h("div", {className: "status", "data-logic": "share-status"})
            this.#root = h("div", {className, "data-logic": "share-panel"},
                h("header", {}, h("span", {className: "title"}, "🔗 Share & versions"),
                    h("button", {className: "close", "data-logic": "share-close", "data-tip": "Close", onclick: () => close()}, "✕")),
                h("nav", {}, this.#tabs.share, this.#tabs.comments, this.#tabs.versions),
                this.#body, this.#status)
            this.#root.addEventListener("keydown", event => {
                event.stopPropagation()
                if (event.key === "Escape") {close()}
            })
            this.#root.addEventListener("keyup", event => event.stopPropagation())
            document.body.appendChild(this.#root)
            document.querySelector("[data-logic=share-button]")?.classList.add("active")
            const comments = ShareComments.get(service)
            this.#subscriptions.push(comments.state.subscribe(() => {
                // new comments arrived: re-render, unless that would wipe a reply being typed (the next check shows them)
                const reply = this.#root.querySelector<HTMLInputElement>("input[data-tip='Reply']")
                if (reply !== null && (reply.value !== "" || document.activeElement === reply)) {return}
                this.#render()
            }))
            this.#subscriptions.push(DrippyCloud.get().state.subscribe(() => this.#render()))
            let shownRevision: number | null = null
            this.#subscriptions.push(CloudSync.get(service).status.subscribe(owner => {
                const status = owner.getValue()
                // a new save (autosave, another tab's restore): reload the list so it shows the new version
                if (status.kind === "saved" && status.revision !== shownRevision) {
                    shownRevision = status.revision
                    if (this.#versions !== null && this.#busy === null) {
                        this.#versions = null
                        const typing = this.#root.querySelector<HTMLInputElement>("[data-logic=versions-label]")?.value ?? ""
                        if (this.#tab === "versions" && typing === "") {this.#render()} // don't wipe a name being typed
                        return
                    }
                }
                if (this.#tab === "versions") {this.#renderSyncLine()}
            }))
            this.#subscriptions.push(service.projectProfileService.subscribe(() => {
                this.#versions = null
                this.#render()
            }))
            comments.refresh().finally()
        }

        state() {
            const {share, comments} = ShareComments.get(this.#service).state.getValue()
            return {tab: this.#tab, busy: this.#busy !== null, progress: this.#progress, status: this.#status.textContent,
                share: share === null ? null : {token: share.token, title: share.title, duration: share.duration,
                    type: share.audio_type, bytes: share.audio_bytes, revision: share.revision, link: DrippyShare.link(share.token)},
                comments: comments.map(({author_name, body, at_seconds, resolved}) => ({author_name, body, at_seconds, resolved})),
                versions: this.#versions?.map(({revision, kind, label, device}) => ({revision, kind, label, device})) ?? null,
                sync: CloudSync.get(this.#service).status.getValue()}
        }

        show(tab: ShareTab): void {
            this.#tab = tab
            Object.entries(this.#tabs).forEach(([id, button]) => button.classList.toggle("active", id === tab))
            this.#render()
        }

        #say(message: string, error = false): void {
            this.#status.textContent = message
            this.#status.classList.toggle("error", error)
        }

        async #run(label: string, task: (signal: AbortSignal) => Promise<unknown>): Promise<void> {
            if (this.#busy !== null) {return}
            const abort = new AbortController()
            this.#busy = abort
            this.#root.classList.add("busy")
            this.#say(label)
            this.#render()
            try {
                await task(abort.signal)
            } catch (error) {
                if (abort.signal.aborted) {this.#say("Cancelled.")} else {
                    console.warn(error)
                    const kind = SyncPlanner.classify(error, navigator.onLine)
                    this.#say(kind === "schema" ? "Sharing needs the database update (see docs/drippy-beats/sharing.md)."
                        : kind === "network" ? "No connection. Try again when you are online." : errorText(error), true)
                }
            } finally {
                this.#busy = null
                this.#progress = ""
                this.#root.classList.remove("busy")
                this.#render()
            }
        }

        #render(): void {
            Html.empty(this.#body)
            const cloud = DrippyCloud.get()
            const state = cloud.state.getValue()
            if (state.status !== "signed-in") {
                this.#body.append(h("section", {className: "hint"},
                    h("p", {}, state.status === "off"
                        ? "Sharing, comments and version history need Drippy Cloud (see docs/drippy-beats/cloud-setup.md)."
                        : "Sign in to share beats, read friends' comments and keep a version history."),
                    state.status === "signed-out" ? h("button", {className: "primary", "data-logic": "share-sign-in",
                        "data-tip": "Sign in to share", onclick: () => {
                            close()
                            document.querySelector<HTMLButtonElement>("[data-logic=account-button]")?.click()
                        }}, "👤 Sign in") : null))
                return
            }
            if (!this.#service.hasProfile) {
                this.#body.append(h("p", {className: "hint"}, "Open or start a beat first."))
                return
            }
            if (this.#tab === "share") {this.#renderShare()}
            else if (this.#tab === "comments") {this.#renderComments()}
            else {this.#renderVersions()}
        }

        // ── share link ──────────────────────────────────────────────────────────────────────────────────
        #renderShare(): void {
            const service = this.#service
            const profile = service.projectProfileService.getValue().unwrap()
            const {share, available} = ShareComments.get(service).state.getValue()
            if (!available) {
                this.#body.append(h("section", {className: "hint", "data-logic": "share-unavailable"},
                    h("p", {}, "Share links need a one-time database update on this site's Supabase project."),
                    h("p", {className: "small"}, "Run supabase/migrations/20261129200000_drippy_share.sql in the SQL editor " +
                        "(docs/drippy-beats/sharing.md).")))
                return
            }
            const sync = CloudSync.get(service)
            const meta = sync.meta(UUID.toString(profile.uuid))
            const title = h("input", {value: share?.title ?? profile.meta.name ?? "Untitled", maxlength: 120,
                "data-logic": "share-title", "data-tip": "Share title"}) as HTMLInputElement
            const allow = h("input", {type: "checkbox", checked: share?.allow_comments ?? true, "data-logic": "share-allow-comments",
                "data-tip": "Allow comments"}) as HTMLInputElement
            const busy = this.#busy !== null
            const publish = h("button", {className: "primary", "data-logic": "share-publish", disabled: busy,
                "data-tip": share === null ? "Create share link" : "Update preview",
                onclick: () => this.#publish(title.value, allow.checked)},
                share === null ? "🔗 Create share link" : "↻ Update preview")
            const section = h("section", {"data-section": "share"},
                h("p", {className: "small"}, "Friends open the link, play a bounced preview of your beat and leave comments " +
                    "pinned to the exact moment. They don't need an account. Your project files stay private."),
                h("label", {className: "field"}, "Title", title),
                h("label", {className: "check"}, allow, " Let listeners comment"),
                h("div", {className: "row"}, publish,
                    busy ? h("button", {"data-logic": "share-cancel", "data-tip": "Cancel", onclick: () => this.#busy?.abort()}, "Cancel") : null),
                busy && this.#progress !== "" ? h("div", {className: "progress", "data-logic": "share-progress"},
                    h("div", {className: "bar", style: `width:${this.#progress}`})) : null)
            if (share !== null) {
                const link = DrippyShare.link(share.token)
                const stale = (meta.revision !== null && share.revision !== null && meta.revision > share.revision)
                    || CloudSync.get(service).status.getValue().kind === "dirty"
                section.append(
                    h("div", {className: "row link"},
                        h("input", {value: link, readonly: true, "data-logic": "share-link", "data-tip": "Share link"}),
                        h("button", {"data-logic": "share-copy", "data-tip": "Copy link", onclick: () => {
                            navigator.clipboard?.writeText(link).then(() => this.#say("Link copied. Send it to your friends."),
                                () => this.#say(link))
                        }}, "Copy"),
                        h("a", {href: link, target: "_blank", rel: "noopener", className: "button", "data-logic": "share-open",
                            "data-tip": "Open listen page"}, "Open")),
                    h("p", {className: "small", "data-logic": "share-facts"},
                        `${ShareMath.format(share.duration)} · ${share.audio_type === "audio/mpeg" ? "MP3" : "WAV"} ${size(share.audio_bytes)} · ` +
                        `updated ${new Date(share.updated_at).toLocaleString()}`),
                    stale ? h("p", {className: "small warn", "data-logic": "share-stale"},
                        "You changed the beat since this preview. Update it so friends hear the new version (same link).") : "",
                    h("div", {className: "row"},
                        h("button", {"data-logic": "share-comments-jump", "data-tip": "Comments",
                            onclick: () => this.show("comments")}, `💬 ${ShareComments.get(service).state.getValue().comments.length} comments`),
                        h("button", {className: "danger", "data-logic": "share-delete", "data-tip": "Delete share link",
                            onclick: () => this.#deleteShare(share)}, "Delete link")))
            }
            this.#body.append(section)
            // the user's other links
            const others = h("section", {"data-section": "my-shares"}, h("h3", {}, "My share links"))
            if (this.#otherShares === null) {
                others.append(h("p", {className: "small"}, "Loading…"))
                DrippyShare.list().then(list => {
                    this.#otherShares = list
                    if (this.#tab === "share") {this.#render()}
                }, () => {this.#otherShares = []})
            } else if (this.#otherShares.length === 0) {
                others.append(h("p", {className: "small"}, "None yet. Up to 20 links, one preview each."))
            } else {
                for (const entry of this.#otherShares) {
                    const link = DrippyShare.link(entry.token)
                    others.append(h("div", {className: "item", "data-logic": "share-item"},
                        h("div", {className: "meta"}, h("b", {}, entry.title),
                            h("span", {className: "small"}, `${ShareMath.format(entry.duration)} · ${new Date(entry.updated_at).toLocaleDateString()}`)),
                        h("button", {"data-tip": "Copy link", onclick: () => navigator.clipboard?.writeText(link)
                            .then(() => this.#say(`Copied the link to "${entry.title}".`), () => this.#say(link))}, "Copy"),
                        h("button", {className: "danger", "data-tip": "Delete share link", onclick: () => this.#deleteShare(entry)}, "✕")))
                }
            }
            this.#body.append(others)
        }

        #publish(title: string, allowComments: boolean): void {
            const service = this.#service
            const profile = service.projectProfileService.getValue().unwrap()
            const sync = CloudSync.get(service)
            this.#run("Bouncing a preview of the whole song…", async signal => {
                const preview = await DrippyShare.renderPreview(profile, value => {
                    const percent = `${Math.round(value * 100)}%`
                    if (percent !== this.#progress) {
                        this.#progress = percent
                        const bar = this.#body.querySelector<HTMLElement>("[data-logic=share-progress] .bar")
                        if (bar !== null) {bar.style.width = percent}
                        this.#say(value < 0.7 ? `Bouncing the song… ${percent}` : `Encoding MP3… ${percent}`)
                    }
                }, signal)
                if (signal.aborted) {return}
                this.#say("Uploading the preview…")
                const meta = sync.meta(UUID.toString(profile.uuid))
                const state = DrippyCloud.get().state.getValue()
                const share = await DrippyShare.publish(profile, preview, {title, allowComments,
                    artist: state.status === "signed-in" ? state.profile.display_name : null,
                    projectId: meta.cloudId, revision: meta.revision})
                ShareComments.get(service).set(share)
                await ShareComments.get(service).refresh()
                this.#otherShares = null
                await navigator.clipboard?.writeText(DrippyShare.link(share.token)).catch(() => {})
                this.#say(`Share link ready (${ShareMath.format(preview.duration)}, ${size(preview.bytes.byteLength)}). It's copied: send it to your friends.`)
            }).finally()
        }

        async #deleteShare(share: Share): Promise<void> {
            const approved = await Dialogs.approve({headline: "Delete share link?", approveText: "Delete",
                message: `"${share.title}": the link stops working and its comments are deleted. Your project stays.`})
            if (!approved) {return}
            this.#run("Deleting the link…", async () => {
                await DrippyShare.remove(share)
                this.#otherShares = null
                await ShareComments.get(this.#service).refresh()
                this.#say("Share link deleted.")
            }).finally()
        }

        // ── comments ────────────────────────────────────────────────────────────────────────────────────
        #renderComments(): void {
            const service = this.#service
            const store = ShareComments.get(service)
            const {share, comments} = store.state.getValue()
            if (share === null) {
                this.#body.append(h("section", {className: "hint"},
                    h("p", {}, "No share link for this beat yet. Create one and send it: friends' comments show up here and as " +
                        "pins on the timeline ruler."),
                    h("button", {className: "primary", "data-tip": "Share link", onclick: () => this.show("share")}, "🔗 Create a share link")))
                return
            }
            const visible = comments.filter(comment => this.#showResolved || !comment.resolved)
            const toggle = h("input", {type: "checkbox", checked: this.#showResolved, "data-logic": "comments-show-done",
                "data-tip": "Show done comments", onchange: (event: Event) => {
                    this.#showResolved = (event.target as HTMLInputElement).checked
                    CommentPins.setShowResolved(this.#showResolved)
                    this.#render()
                }})
            const list = h("div", {className: "comments", "data-logic": "comments-list"})
            if (visible.length === 0) {
                list.append(h("p", {className: "small"}, comments.length === 0 ? "No comments yet. Send the link around!" : "All done ✓"))
            }
            const tempo = service.project.tempoMap
            for (const comment of visible) {
                const jump = () => {
                    service.engine.setPosition(Math.max(0, tempo.secondsToPPQN(comment.at_seconds)))
                }
                list.append(h("div", {className: comment.resolved ? "comment resolved" : "comment", "data-logic": "comment-item"},
                    h("button", {className: "time", "data-logic": "comment-time", "data-tip": "Jump to comment", onclick: jump},
                        ShareMath.format(comment.at_seconds)),
                    h("div", {className: "text"}, h("b", {}, comment.author_name), h("p", {}, comment.body)),
                    h("button", {"data-logic": "comment-done", "data-tip": comment.resolved ? "Reopen comment" : "Mark comment done",
                        onclick: () => this.#run("Saving…", async () => {
                            await DrippyShare.resolve(comment, !comment.resolved)
                            await store.refresh()
                            this.#say(comment.resolved ? "Reopened." : "Marked done: its pin is hidden.")
                        })}, comment.resolved ? "↺" : "✓"),
                    h("button", {className: "danger", "data-tip": "Delete comment", onclick: () => this.#run("Deleting…", async () => {
                        await DrippyShare.deleteComment(comment)
                        await store.refresh()
                        this.#say("Comment deleted.")
                    })}, "✕")))
            }
            const seconds = () => service.project.tempoMap.ppqnToSeconds(service.engine.position.getValue())
            const at = h("input", {className: "at", value: ShareMath.format(seconds()), "data-logic": "reply-at",
                "data-tip": "Comment time"}) as HTMLInputElement
            const body = h("input", {placeholder: "Reply or note to listeners…", maxlength: 500, "data-logic": "reply-body",
                "data-tip": "Reply"}) as HTMLInputElement
            const send = () => {
                const time = ShareMath.parseTime(at.value)
                if (time === null || body.value.trim() === "") {
                    this.#say("Type a time like 1:05 and a message.", true)
                    return
                }
                const state = DrippyCloud.get().state.getValue()
                const name = state.status === "signed-in" ? state.profile.display_name : "Producer"
                this.#run("Posting…", async () => {
                    await DrippyShare.reply(share, name, body.value.trim(), time)
                    await store.refresh()
                    this.#say("Posted. Listeners see it on the listen page.")
                }).finally()
            }
            this.#body.append(h("section", {"data-section": "comments"},
                h("div", {className: "row spread"},
                    h("label", {className: "check"}, toggle, " Show done"),
                    h("button", {"data-logic": "comments-refresh", "data-tip": "Refresh comments",
                        onclick: () => store.refresh().then(() => this.#say("Up to date."))}, "↻ Refresh")),
                list,
                h("p", {className: "small"}, "The orange pins on the timeline ruler are these comments: click one to read it and play from there."),
                h("div", {className: "row reply"}, at, body, h("button", {className: "primary", "data-logic": "reply-send",
                    "data-tip": "Post reply", onclick: send}, "Post"))))
        }

        // ── versions and sync ───────────────────────────────────────────────────────────────────────────
        #syncLine: HTMLElement | null = null

        #renderSyncLine(): void {
            if (this.#syncLine === null) {return}
            const status = CloudSync.get(this.#service).status.getValue()
            const {text, tone} = SyncPlanner.label(status, Date.now())
            this.#syncLine.textContent = status.kind === "error" ? `${text}: ${status.message}` : text || "☁ Cloud sync is off"
            this.#syncLine.dataset.tone = tone
        }

        #renderVersions(): void {
            const service = this.#service
            const sync = CloudSync.get(service)
            const profile = service.projectProfileService.getValue().unwrap()
            const uuid = UUID.toString(profile.uuid)
            const meta = sync.meta(uuid)
            this.#syncLine = h("div", {className: "sync-line", "data-logic": "versions-sync"})
            this.#renderSyncLine()
            const autosave = h("input", {type: "checkbox", checked: meta.autosave, "data-logic": "versions-autosave",
                "data-tip": "Autosave to cloud", onchange: (event: Event) => {
                    sync.setAutosave((event.target as HTMLInputElement).checked)
                    this.#say((event.target as HTMLInputElement).checked ? "Autosave on: a pause in editing saves to the cloud."
                        : "Autosave off. Use Save now.")
                }}) as HTMLInputElement
            const label = h("input", {placeholder: "Name this version (e.g. hook idea)", maxlength: 80, "data-logic": "versions-label",
                "data-tip": "Version name"}) as HTMLInputElement
            const saveNow = (named: boolean) => this.#run(named ? "Saving a named version…" : "Saving to the cloud…", async () => {
                const outcome = await sync.save("manual", named ? label.value.trim() || null : null)
                this.#versions = null
                if (outcome?.status === "saved") {
                    this.#say(outcome.legacy ? "Saved (version history needs the database update)." :
                        `Saved revision ${outcome.project.revision}.`)
                } else if (outcome === null && sync.status.getValue().kind === "queued") {
                    this.#say("You're offline: the save waits and uploads when you're back.")
                }
            }).finally()
            const section = h("section", {"data-section": "sync"},
                this.#syncLine,
                h("label", {className: "check"}, autosave, " Autosave to the cloud after you pause editing"),
                h("div", {className: "row"},
                    h("button", {className: "primary", "data-logic": "versions-save", "data-tip": "Save now",
                        onclick: () => saveNow(false)}, "☁ Save now"),
                    h("button", {"data-logic": "versions-sync-act", "data-tip": "Sync status", onclick: () => sync.act()}, "Check")),
                h("div", {className: "row"}, label,
                    h("button", {"data-logic": "versions-save-named", "data-tip": "Save named version",
                        onclick: () => saveNow(true)}, "Save version")))
            this.#body.append(section)
            const list = h("div", {className: "versions", "data-logic": "versions-list"})
            const history = h("section", {"data-section": "versions"}, h("h3", {}, "History"), list,
                h("p", {className: "small"}, "Kept: the 5 newest autosaves, 10 newest saves and 10 named versions per beat, " +
                    "up to 300 MB in all (the free plan has 1 GB). Older ones are removed automatically."))
            this.#body.append(history)
            const cloud = DrippyCloud.get()
            if (meta.cloudId === null) {
                list.append(h("p", {className: "small"}, "Not in the cloud yet: Save now starts the history."))
                return
            }
            if (cloud.hasHistory === false) {
                list.append(h("p", {className: "small", "data-logic": "versions-unavailable"},
                    "Version history needs the database update (supabase/migrations/20261129200000_drippy_share.sql)."))
                return
            }
            if (this.#versions === null || this.#versionsFor !== meta.cloudId) {
                list.append(h("p", {className: "small"}, "Loading…"))
                const cloudId = meta.cloudId
                cloud.listVersions(cloudId).then(versions => {
                    this.#versions = versions
                    this.#versionsFor = cloudId
                    if (this.#tab === "versions") {this.#render()}
                }, error => {
                    this.#versions = []
                    this.#versionsFor = cloudId
                    this.#say(SyncPlanner.classify(error) === "schema" ? "Version history needs the database update." : errorText(error), true)
                    if (this.#tab === "versions") {this.#render()}
                })
                return
            }
            for (const version of this.#versions) {
                const current = version.revision === meta.revision
                list.append(h("div", {className: current ? "version current" : "version", "data-logic": "version-item",
                    "data-revision": version.revision},
                    h("span", {className: "icon", title: KindText[version.kind]}, KindIcon[version.kind]),
                    h("div", {className: "meta"},
                        h("b", {}, version.label ?? `${KindText[version.kind]} #${version.revision}`),
                        h("span", {className: "small"}, [new Date(version.created_at).toLocaleString(), version.device,
                            size(version.size_bytes), current ? "open now" : null].filter(Boolean).join(" · "))),
                    h("button", {"data-logic": "version-name", "data-tip": "Name version", onclick: async () => {
                        const name = prompt("Name this version", version.label ?? "")
                        if (name === null) {return}
                        this.#run("Naming…", async () => {
                            await cloud.labelVersion(version.id, name)
                            this.#versions = null
                            this.#say(name.trim() === "" ? "Name removed." : `Named "${name.trim()}". Named versions are kept longer.`)
                        }).finally()
                    }}, "✎"),
                    current ? null : h("button", {"data-logic": "version-restore", "data-tip": "Restore version", onclick: async () => {
                        const approved = await Dialogs.approve({headline: `Restore ${version.label ?? `#${version.revision}`}?`,
                            approveText: "Restore", message: "Opens this version and makes it the newest cloud copy. " +
                                "Nothing is lost: the version you have now stays in the history."})
                        if (!approved) {return}
                        this.#run("Restoring…", async () => {
                            if (sync.status.getValue().kind === "dirty") {await sync.save("manual", "Before restore")}
                            const done = await sync.restore(version)
                            this.#versions = null
                            this.#say(done ? `Restored ${version.label ?? `revision ${version.revision}`}.` : "Restore cancelled.")
                        }).finally()
                    }}, "Restore")))
            }
        }

        close(): void {
            this.#busy?.abort()
            this.#subscriptions.forEach(subscription => subscription.terminate())
            this.#root.remove()
        }
    }
}
