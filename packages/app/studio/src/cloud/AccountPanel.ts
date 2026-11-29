import css from "./AccountPanel.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Option, Subscription, UUID} from "@opendaw/lib-std"
import {ProjectBundle} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {CloudProject, CloudState, DrippyCloud} from "./DrippyCloud"
import {DrippyRoom, RoomMember, RoomNamePattern} from "./DrippyRoom"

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

    export const isOpen = (): boolean => active !== null
    export const open = (service: StudioService, section?: "rooms" | "projects", room?: string): void => {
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
            this.#cloud.init().finally(() => this.#render())
            this.#render()
        }

        focus(section: "rooms" | "projects"): void {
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
            this.#root.dataset.state = state.status
            Html.empty(this.#body)
            this.#body.append(this.#accountSection(state))
            if (state.status === "signed-in") {
                this.#body.append(this.#projectsSection(), this.#roomsSection())
                if (this.#projects === null) {this.#loadProjects().finally()}
                if (pendingRoom !== null && DrippyRoom.current.getValue() === null && !this.#busy) {
                    const room = pendingRoom
                    pendingRoom = null
                    setTimeout(() => this.#join(room), 0)
                }
            } else if (state.status === "signed-out") {
                this.#body.append(h("section", {className: "hint", "data-section": "rooms"},
                    h("h3", {}, "Rooms and cloud projects"),
                    h("p", {}, pendingRoom !== null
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
                            this.#projects = null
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
                            const saved = await this.#cloud.saveProject(current, value =>
                                this.#say(`Bundling "${current.meta.name || "Untitled"}"… ${Math.round(value * 100)}%`))
                            this.#projects = [saved, ...(this.#projects ?? []).filter(entry => entry.id !== saved.id)]
                            this.#say(`Saved "${saved.name}" to the cloud (${kb(saved.size_bytes)}).`)
                        }))}, profile.isEmpty() ? "Open a project to save it" : "☁ Save current project"),
                list)
        }

        #open(project: CloudProject): void {
            this.#run(`Downloading "${project.name}"…`, async () => {
                const projects = this.#service.projectProfileService
                if (!await projects.approveLosingChanges()) {return}
                const buffer = await this.#cloud.downloadProject(project)
                // opening the cloud copy of the project that is open right now replaces it (the user approved above)
                const current = projects.getValue().map(({uuid}) => UUID.toString(uuid)).unwrapOrUndefined()
                if (current === project.project_uuid) {projects.setValue(Option.None)}
                const exclude = projects.getValue().map(({uuid}) => uuid).unwrapOrUndefined()
                const profile = await ProjectBundle.decode(this.#service, buffer, exclude)
                projects.setValue(Option.wrap(profile))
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

        close(): void {
            this.#subscriptions.forEach(subscription => subscription.terminate())
            this.#membersSubscription?.terminate()
            this.#root.remove()
        }
    }
}
