import css from "./AccountPanel.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Subscription} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {CloudProject, CloudState, DrippyCloud} from "./DrippyCloud"
import {DrippyRoom, RoomMember, RoomNamePattern} from "./DrippyRoom"
import {CollabRoomInfo, DrippyCollab, panelName} from "./collab/DrippyCollab"
import {StatusText} from "./collab/CollabOverlay"
import {CloudSync} from "./sync/CloudSync"
import {SharePanel} from "./share/SharePanel"

const className = Html.adoptStyleSheet(css, "drippy-account")

type Attrs = Record<string, string | number | boolean | undefined | ((event: any) => void)>
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {},
                                                    ...children: Array<Node | string | null | undefined>): HTMLElementTagNameMap[K] => {
    const element = document.createElement(tag)
    for (const [key, value] of Object.entries(attrs)) {
        if (value === undefined || value === false) {continue}
        if (typeof value === "function") {(element as any)[key] = value}
        else if (key === "className") {element.className = String(value)}
        else if (key === "value") {(element as any).value = value}
        else {element.setAttribute(key, value === true ? "" : String(value))}
    }
    for (const child of children) {if (child !== null && child !== undefined) {element.append(child)}}
    return element
}

const Colors = ["#59d38a", "#61afef", "#e06c75", "#e5c07b", "#c678dd", "#56b6c2", "#d19a66", "#ff79c6"]
const kb = (bytes: number): string => bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
const randomRoom = (): string => `drip-${Math.random().toString(36).slice(2, 8)}`
const errorText = (error: unknown): string => error instanceof Error ? error.message
    : typeof error === "object" && error !== null && "message" in error ? String((error as any).message) : String(error)

// Account drawer: sign in (magic link or Google), your display name, cloud projects and Drippy rooms.
export namespace AccountPanel {
    let active: Panel | null = null
    let pendingRoom: string | null = null
    let pendingInvite: { id: string, code: string } | null = null

    export const isOpen = (): boolean => active !== null
    export const open = (service: StudioService, section?: "rooms" | "projects" | "collab", room?: string): void => {
        if (room !== undefined) {pendingRoom = room}
        if (active === null) {active = new Panel(service)}
        if (section !== undefined) {active.focus(section)}
    }
    export const close = (): void => {
        active?.close()
        active = null
    }
    export const toggle = (service: StudioService): void => {isOpen() ? close() : open(service)}

    // ?room=<name> links: open the rooms section and join once signed in
    export const handleRoomLink = (service: StudioService): void => {
        const invite = DrippyCollab.parseLink()
        if (invite !== null) {
            pendingInvite = invite
            open(service, "collab")
            return
        }
        const params = new URLSearchParams(location.search)
        const room = params.get("room")
        if (room === null || !RoomNamePattern.test(room)) {return}
        open(service, "rooms", room)
    }

    class Panel {
        readonly #service: StudioService
        readonly #cloud = DrippyCloud.get()
        readonly #root: HTMLElement
        readonly #body: HTMLElement
        readonly #status: HTMLElement
        readonly #subscriptions: Array<Subscription> = []
        #projects: ReadonlyArray<CloudProject> | null = null
        #busy = false
        #roomInput: HTMLInputElement | null = null
        #membersSubscription: Subscription | null = null
        #collabSubscriptions: Array<Subscription> = []
        #collabRooms: ReadonlyArray<CollabRoomInfo> | null = null
        #collabInput: HTMLInputElement | null = null

        constructor(service: StudioService) {
            this.#service = service
            this.#body = h("div", {className: "body"})
            this.#status = h("div", {className: "status", "data-account": "status"})
            this.#root = h("div", {className, "data-logic": "account"},
                h("header", {},
                    h("div", {className: "title"}, "👤 Drippy Cloud"),
                    h("button", {className: "close", "data-account": "close", "data-tip": "Close", onclick: () => close()}, "✕")),
                this.#body, this.#status)
            document.body.appendChild(this.#root)
            this.#subscriptions.push(this.#cloud.state.subscribe(() => this.#render()))
            this.#subscriptions.push(DrippyRoom.current.subscribe(() => this.#render()))
            this.#subscriptions.push(DrippyCollab.current.subscribe(() => this.#render()))
            this.#cloud.init().finally(() => this.#render())
            this.#render()
        }

        focus(section: "rooms" | "projects" | "collab"): void {
            requestAnimationFrame(() => this.#root.querySelector(`[data-section=${section}]`)?.scrollIntoView({block: "start"}))
        }

        #say(message: string, error = false): void {
            this.#status.textContent = message
            this.#status.classList.toggle("error", error)
        }

        async #run(label: string, task: () => Promise<unknown>): Promise<void> {
            if (this.#busy) {return}
            this.#busy = true
            this.#root.classList.add("busy")
            this.#say(label)
            try {
                await task()
            } catch (error) {
                console.warn(error)
                this.#say(errorText(error), true)
            } finally {
                this.#busy = false
                this.#root.classList.remove("busy")
                this.#render()
            }
        }

        #render(): void {
            const state = this.#cloud.state.getValue()
            this.#membersSubscription?.terminate()
            this.#membersSubscription = null
            this.#collabSubscriptions.forEach(subscription => subscription.terminate())
            this.#collabSubscriptions = []
            this.#root.dataset.state = state.status
            Html.empty(this.#body)
            this.#body.append(this.#accountSection(state))
            if (state.status === "signed-in") {
                this.#body.append(this.#collabSection(), this.#projectsSection(), this.#roomsSection())
                if (this.#projects === null) {this.#loadProjects().finally()}
                if (this.#collabRooms === null) {this.#loadCollabRooms().finally()}
                if (pendingInvite !== null && DrippyCollab.current.getValue() === null && !this.#busy) {
                    const invite = pendingInvite
                    pendingInvite = null
                    setTimeout(() => this.#joinCollab(invite.id, invite.code), 0)
                }
                if (pendingRoom !== null && DrippyRoom.current.getValue() === null && !this.#busy) {
                    const room = pendingRoom
                    pendingRoom = null
                    setTimeout(() => this.#join(room), 0)
                }
            } else if (state.status === "signed-out") {
                this.#body.append(h("section", {className: "hint", "data-section": "rooms"},
                    h("h3", {}, "Rooms and cloud projects"),
                    h("p", {}, pendingInvite !== null
                        ? "Sign in to join the co-producing room you were invited to."
                        : pendingRoom !== null
                        ? `Sign in to join the room "${pendingRoom}".`
                        : "Sign in to save projects to the cloud and to video chat with friends in a room.")))
            }
        }

        #accountSection(state: CloudState): HTMLElement {
            const section = h("section", {"data-section": "account"}, h("h3", {}, "Account"))
            if (state.status === "loading") {
                section.append(h("p", {}, "Connecting…"))
            } else if (state.status === "off") {
                section.append(
                    h("p", {"data-account": "guest"}, "Guest mode. Everything you make is saved in this browser."),
                    h("p", {className: "small"}, "Accounts, cloud projects and video rooms appear once this site is connected to a " +
                        "Supabase project (see docs/drippy-beats/cloud-setup.md)."))
            } else if (state.status === "signed-out") {
                const email = h("input", {type: "email", placeholder: "you@example.com", "data-account": "email",
                    "data-tip": "Email", autocomplete: "email", onkeydown: (event: KeyboardEvent) => {
                        event.stopPropagation()
                        if (event.key === "Enter") {sendLink()}
                    }}) as HTMLInputElement
                const sendLink = () => {
                    const address = email.value.trim()
                    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address)) {
                        this.#say("Type your email address first.", true)
                        return
                    }
                    this.#run("Sending the sign-in link…", async () => {
                        await this.#cloud.signInWithEmail(address)
                        this.#say(`Check ${address}: open the link in this browser to sign in.`)
                    }).finally()
                }
                section.append(
                    h("p", {}, "Sign in with a link sent to your email (no password), or with Google."),
                    h("div", {className: "row"}, email,
                        h("button", {className: "primary", "data-account": "magic-link", "data-tip": "Email me a sign-in link",
                            onclick: sendLink}, "Email me a link")),
                    h("button", {className: "google", "data-account": "google", "data-tip": "Continue with Google",
                        onclick: () => this.#run("Opening Google…", () => this.#cloud.signInWithGoogle())}, "Continue with Google"))
            } else {
                const name = h("input", {value: state.profile.display_name, maxlength: 40, "data-account": "display-name",
                    "data-tip": "Display name", onkeydown: (event: KeyboardEvent) => event.stopPropagation()}) as HTMLInputElement
                let color = state.profile.color
                const swatches = h("div", {className: "swatches"}, ...Colors.map(value => h("button", {
                    className: value === color ? "swatch picked" : "swatch", style: `background:${value}`, "data-color": value,
                    "data-tip": "Room colour", onclick: (event: MouseEvent) => {
                        color = value
                        swatches.querySelectorAll(".swatch").forEach(element => element.classList.remove("picked"))
                        ;(event.currentTarget as HTMLElement).classList.add("picked")
                    }
                })))
                section.append(
                    h("p", {"data-account": "signed-in"}, `Signed in as ${state.email}`),
                    h("label", {className: "field"}, "Display name (shown in rooms)", name),
                    swatches,
                    h("div", {className: "row"},
                        h("button", {className: "primary", "data-account": "save-profile", "data-tip": "Save profile",
                            onclick: () => this.#run("Saving…", async () => {
                                await this.#cloud.updateProfile({display_name: name.value, color})
                                this.#say("Profile saved.")
                            })}, "Save profile"),
                        h("button", {"data-account": "sign-out", "data-tip": "Sign out", onclick: () => this.#run("Signing out…", async () => {
                            DrippyRoom.current.getValue()?.terminate()
                            await DrippyCollab.current.getValue()?.leave()
                            this.#projects = null
                            this.#collabRooms = null
                            await this.#cloud.signOut()
                            this.#say("Signed out.")
                        })}, "Sign out")))
            }
            return section
        }

        async #loadProjects(): Promise<void> {
            try {
                this.#projects = await this.#cloud.listProjects()
            } catch (error) {
                this.#projects = []
                this.#say(errorText(error), true)
            }
            this.#render()
        }

        #projectsSection(): HTMLElement {
            const profile = this.#service.projectProfileService.getValue()
            const list = h("div", {className: "projects", "data-account": "projects"})
            if (this.#projects === null) {
                list.append(h("p", {className: "small"}, "Loading…"))
            } else if (this.#projects.length === 0) {
                list.append(h("p", {className: "small"}, "No cloud projects yet."))
            } else {
                for (const project of this.#projects) {
                    list.append(h("div", {className: "project", "data-project": project.name},
                        h("div", {className: "meta"},
                            h("b", {}, project.name),
                            h("span", {className: "small"}, [project.bpm !== null ? `${Math.round(project.bpm)} bpm` : null,
                                kb(project.size_bytes), new Date(project.updated_at).toLocaleString()].filter(Boolean).join(" · "))),
                        h("button", {"data-act": "open", "data-tip": "Open cloud project", onclick: () => this.#open(project)}, "Open"),
                        h("button", {"data-act": "delete", "data-tip": "Delete cloud project", onclick: async () => {
                            const approved = await Dialogs.approve({headline: "Delete cloud project?", approveText: "Delete",
                                message: `Delete "${project.name}" from the cloud? The copy in this browser stays.`})
                            if (!approved) {return}
                            this.#run("Deleting…", async () => {
                                await this.#cloud.deleteProject(project)
                                this.#projects = (this.#projects ?? []).filter(entry => entry.id !== project.id)
                                this.#say(`Deleted "${project.name}" from the cloud.`)
                            }).finally()
                        }}, "✕")))
                }
            }
            return h("section", {"data-section": "projects"},
                h("h3", {}, "My cloud projects"),
                h("p", {className: "small"}, "Projects are saved with their samples, privately: only you can see them."),
                h("button", {className: "primary", "data-account": "save-project", "data-tip": "Save to cloud",
                    disabled: profile.isEmpty(), onclick: () => profile.ifSome(current => this.#run(
                        `Uploading "${current.meta.name || "Untitled"}"…`, async () => {
                            const sync = CloudSync.get(this.#service)
                            const outcome = await sync.save("manual")
                            if (outcome === null) {
                                const status = sync.status.getValue()
                                this.#say(status.kind === "queued" ? "You're offline: the save uploads when you're back."
                                    : status.kind === "error" ? status.message : "Not saved.", status.kind === "error")
                                return
                            }
                            if (outcome.status === "conflict") {
                                this.#say("This beat changed on another device: choose which version to keep.", true)
                                return
                            }
                            const saved = outcome.project
                            this.#projects = [saved, ...(this.#projects ?? []).filter(entry => entry.id !== saved.id)]
                            this.#say(`Saved "${saved.name}" to the cloud (${kb(saved.size_bytes)}).` +
                                (outcome.legacy ? "" : " Autosave is on for it; versions are under 🔗 Share → Versions."))
                        }))}, profile.isEmpty() ? "Open a project to save it" : "☁ Save current project"),
                profile.isEmpty() ? null : h("button", {"data-account": "versions", "data-tip": "Version History",
                    onclick: () => SharePanel.open(this.#service, "versions")}, "🕘 Versions of this beat"),
                list)
        }

        #open(project: CloudProject): void {
            this.#run(`Downloading "${project.name}"…`, async () => {
                const projects = this.#service.projectProfileService
                if (!await projects.approveLosingChanges()) {return}
                // opening the cloud copy of the project that is open right now replaces it (the user approved above);
                // sync remembers its revision, so later saves notice another device's changes
                await CloudSync.get(this.#service).openCloud(project, project.storage_path, true)
                this.#say(`Opened "${project.name}".`)
            }).finally()
        }

        #join(name: string): void {
            this.#run(`Joining room "${name}"…`, async () => {
                const room = await DrippyRoom.join(this.#service, name)
                await navigator.clipboard?.writeText(room.link).catch(() => {})
                this.#say(`In room "${name}". Open the chat tab (right edge) to talk or start video.`)
            }).finally()
        }

        #roomsSection(): HTMLElement {
            const room = DrippyRoom.current.getValue()
            const section = h("section", {"data-section": "rooms"}, h("h3", {}, "Rooms (video chat)"))
            if (room === null) {
                const input = h("input", {value: pendingRoom ?? this.#roomInput?.value ?? randomRoom(), "data-account": "room-name",
                    "data-tip": "Room name", maxlength: 48, onkeydown: (event: KeyboardEvent) => {
                        event.stopPropagation()
                        if (event.key === "Enter") {join()}
                    }}) as HTMLInputElement
                this.#roomInput = input
                const join = () => {
                    const name = input.value.trim().toLowerCase()
                    if (!RoomNamePattern.test(name)) {
                        this.#say("Room names use 3–48 lowercase letters, digits and dashes.", true)
                        return
                    }
                    this.#join(name)
                }
                section.append(
                    h("p", {className: "small"}, "Talk and see each other while you make beats or freestyle. Everyone in the room " +
                        "needs to be signed in. Share the room link with a friend."),
                    h("div", {className: "row"}, input,
                        h("button", {className: "primary", "data-account": "join-room", "data-tip": "Join room", onclick: join}, "Join")))
                return section
            }
            const members = h("ul", {className: "members", "data-account": "members"})
            const renderMembers = (list: ReadonlyArray<RoomMember>) => {
                Html.empty(members)
                list.forEach(member => members.append(h("li", {style: `--member:${member.color}`},
                    h("i", {}), `${member.name}${member.self ? " (you)" : ""}`, member.recording ? h("span", {className: "rec"}, "● REC") : null)))
            }
            renderMembers(room.members.getValue())
            this.#membersSubscription = room.members.subscribe(owner => renderMembers(owner.getValue()))
            section.append(
                h("p", {"data-account": "room"}, `In room "${room.roomName}"`),
                h("div", {className: "row"},
                    h("input", {value: room.link, readonly: true, "data-account": "room-link", "data-tip": "Room link"}),
                    h("button", {"data-account": "copy-room", "data-tip": "Copy room link", onclick: () => {
                        navigator.clipboard?.writeText(room.link).then(() => this.#say("Room link copied."), () => this.#say(room.link))
                    }}, "Copy")),
                h("p", {className: "small"}, "Who's here:"),
                members,
                h("p", {className: "small"}, "Video, mic and chat live in the chat tab on the right edge of the screen."),
                h("button", {"data-account": "leave-room", "data-tip": "Leave room", onclick: () => {
                    room.terminate()
                    this.#say("Left the room.")
                }}, "Leave room"))
            return section
        }

        async #loadCollabRooms(): Promise<void> {
            try {
                this.#collabRooms = await DrippyCollab.listRooms()
            } catch (error) {
                this.#collabRooms = []
                this.#say(errorText(error), true)
            }
            this.#render()
        }

        #joinCollab(id: string, code: string): void {
            this.#run("Joining the co-producing room…", async () => {
                const collab = await DrippyCollab.joinByInvite(this.#service, id, code)
                history.replaceState(null, "", location.pathname)
                this.#collabRooms = null
                this.#say(`Co-producing in "${collab.room.name}". Every edit syncs live.`)
            }).finally()
        }

        #startCollab(room: CollabRoomInfo): void {
            this.#run(`Opening "${room.name}"…`, async () => {
                const collab = await DrippyCollab.start(this.#service, room)
                this.#say(`Co-producing in "${collab.room.name}". Share the invite link.`)
            }).finally()
        }

        #collabSection(): HTMLElement {
            const collab = DrippyCollab.current.getValue()
            const section = h("section", {"data-section": "collab"}, h("h3", {}, "🎛 Co-produce live"))
            if (collab === null) {
                const input = h("input", {value: this.#collabInput?.value ?? "", placeholder: "Session name, e.g. Friday trap",
                    "data-account": "collab-name", "data-tip": "Session name", maxlength: 80, onkeydown: (event: KeyboardEvent) => {
                        event.stopPropagation()
                        if (event.key === "Enter") {create()}
                    }}) as HTMLInputElement
                this.#collabInput = input
                const create = () => this.#run("Creating the room…", async () => {
                    const created = await DrippyCollab.createRoom(this.#service, input.value || "Beat session")
                    input.value = ""
                    this.#collabRooms = null
                    await navigator.clipboard?.writeText(created.link).catch(() => {})
                    this.#say(`Room "${created.room.name}" is live. Invite link copied: send it to a friend.`)
                }).finally()
                const list = h("div", {className: "projects", "data-account": "collab-rooms"})
                if (this.#collabRooms === null) {
                    list.append(h("p", {className: "small"}, "Loading…"))
                } else {
                    this.#collabRooms.forEach(room => list.append(h("div", {className: "project", "data-collab-room": room.name},
                        h("div", {className: "meta"}, h("b", {}, room.name),
                            h("span", {className: "small"}, new Date(room.created_at).toLocaleString())),
                        h("button", {"data-act": "open", "data-tip": "Open co-producing room", onclick: () => this.#startCollab(room)}, "Open"))))
                }
                section.append(
                    h("p", {className: "small"}, "Make the beat together in real time: every note, pattern and mixer move syncs " +
                        "instantly. Your open project becomes the room's beat. Friends join with the invite link (signed in)."),
                    h("div", {className: "row"}, input,
                        h("button", {className: "primary", "data-account": "collab-create", "data-tip": "Start co-producing",
                            onclick: create}, "Start")),
                    list)
                return section
            }
            const status = h("p", {"data-account": "collab-room"})
            const peers = h("ul", {className: "members", "data-account": "collab-peers"})
            const render = () => {
                status.textContent = `In "${collab.room.name}" · ${StatusText[collab.status.getValue()]}`
                Html.empty(peers)
                collab.peers.getValue().forEach(peer => peers.append(h("li", {style: `--member:${peer.color}`}, h("i", {}),
                    `${peer.name}${peer.self ? " (you)" : ""}${peer.panel !== null ? ` · ${panelName(peer.panel)}` : ""}`,
                    peer.recording ? h("span", {className: "rec"}, "● REC") : null)))
            }
            render()
            this.#collabSubscriptions.push(collab.status.subscribe(render), collab.peers.subscribe(render))
            section.append(status,
                h("div", {className: "row"},
                    h("input", {value: collab.link, readonly: true, "data-account": "collab-link", "data-tip": "Invite link"}),
                    h("button", {"data-account": "copy-collab", "data-tip": "Copy invite link", onclick: () => {
                        navigator.clipboard?.writeText(collab.link).then(() => this.#say("Invite link copied."), () => this.#say(collab.link))
                    }}, "Copy")),
                h("p", {className: "small"}, "Who's here and what they're editing:"), peers,
                h("p", {className: "small"}, "The invite link lets any signed-in person join this room, so share it only with " +
                    "people you trust. Chat and video are in the chat tab on the right edge."),
                h("button", {"data-account": "collab-leave", "data-tip": "Leave co-producing room", onclick: () => this.#run(
                    "Saving and leaving…", async () => {
                        await collab.leave()
                        this.#say("Left the room. The beat stays open here as your own copy.")
                    }).finally()}, "Leave room"))
            return section
        }

        close(): void {
            this.#collabSubscriptions.forEach(subscription => subscription.terminate())
            this.#subscriptions.forEach(subscription => subscription.terminate())
            this.#membersSubscription?.terminate()
            this.#root.remove()
        }
    }
}
