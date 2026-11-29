import type {RealtimeChannel} from "@supabase/supabase-js"
import * as Y from "yjs"
import {Awareness, removeAwarenessStates} from "y-protocols/awareness"
import {DefaultObservableValue, Errors, Option, Progress, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
import {RouteLocation} from "@opendaw/lib-jsx"
import {Events} from "@opendaw/lib-dom"
import {AudioFileBox, BoxIO, UserInterfaceBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {Project, ProjectMigration, SampleStorage, Workers, YSync} from "@opendaw/studio-core"
import {AssetZip} from "@opendaw/studio-p2p"
import {StudioService} from "@/service/StudioService"
import {RoomAwareness} from "@/service/RoomAwareness"
import {ChatService} from "@/chat/ChatService"
import {CallService, CallSignalingChannel} from "@/call/CallService"
import {asCallSignal, CallSignal} from "@/call/CallTypes"
import {Dialogs} from "@/ui/components/dialogs"
import {DrippyCloud} from "../DrippyCloud"
import {DrippyRoom} from "../DrippyRoom"
import {CollabBus, CollabStatus, CollabTransport, RemoteOrigin} from "./CollabTransport"

export const CollabBucket = "collab"

export type CollabRoomInfo = {
    readonly id: string
    readonly name: string
    readonly owner: string
    readonly invite_code: string
    readonly created_at: string
}

export type CollabPeer = {
    readonly clientId: number
    readonly name: string
    readonly color: string
    readonly panel: string | null
    readonly recording: boolean
    readonly self: boolean
    readonly cursor: CollabCursor | null
}

// where a pointer is, relative to the panel under it, so it lands in the same spot on a different screen size
export type CollabCursor = { readonly panel: string, readonly x: number, readonly y: number }

type PresencePayload = { userId: string, clientId: number, joinedAt: number }

const UuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SnapshotDelayMs = 8_000

// panels carry their display name in data-panel-type ("Timeline", "Mixer", "Editor", …)
export const panelName = (panel: string | null): string => panel ?? ""

// Live co-producing over Supabase: openDAW's Yjs project sync (the same YSync the openDAW live server uses), sent as
// broadcast messages on a private Realtime channel per room (`collab:<room id>`, members only, see
// supabase/migrations/20261129120000_drippy_collab.sql). A snapshot of the room's Y.Doc in Storage lets people join
// when nobody else is online; samples go through Storage too, so no WebRTC is needed for the project itself.
export class DrippyCollab implements Terminable {
    static readonly current = new DefaultObservableValue<DrippyCollab | null>(null)

    static linkFor(room: Pick<CollabRoomInfo, "id" | "invite_code">): string {
        return `${RouteLocation.toUrl("/")}?collab=${room.id}&invite=${room.invite_code}`
    }

    static parseLink(search: string = location.search): { id: string, code: string } | null {
        const params = new URLSearchParams(search)
        // (not "code": Supabase auth reads ?code= as a sign-in code and strips it)
        const id = params.get("collab"), code = params.get("invite")
        if (id === null || code === null || !UuidPattern.test(id) || !/^[0-9a-f]{16,64}$/.test(code)) {return null}
        return {id, code}
    }

    static #client() {
        const cloud = DrippyCloud.get()
        const client = cloud.client
        const state = cloud.state.getValue()
        if (client === null || state.status !== "signed-in") {throw new Error("Sign in to co-produce")}
        return {client, state, cloud}
    }

    static async listRooms(): Promise<ReadonlyArray<CollabRoomInfo>> {
        const {client} = DrippyCollab.#client()
        const {data, error} = await client.from("collab_rooms").select("id,name,owner,invite_code,created_at")
            .order("created_at", {ascending: false}).limit(20)
        if (error !== null) {throw DrippyCollab.#explain(error)}
        return data as ReadonlyArray<CollabRoomInfo>
    }

    static async createRoom(service: StudioService, name: string): Promise<DrippyCollab> {
        const {client} = DrippyCollab.#client()
        const {data, error} = await client.rpc("create_collab_room", {room_name: name.trim().slice(0, 80) || "Beat session"})
        if (error !== null) {throw DrippyCollab.#explain(error)}
        const room = (Array.isArray(data) ? data[0] : data) as CollabRoomInfo | undefined
        if (room === undefined) {throw new Error("Could not create the room")}
        return DrippyCollab.start(service, room)
    }

    static async joinByInvite(service: StudioService, id: string, code: string): Promise<DrippyCollab> {
        const {client} = DrippyCollab.#client()
        const {error} = await client.rpc("join_collab_room", {room: id, code})
        if (error !== null) {throw DrippyCollab.#explain(error)}
        const {data, error: readError} = await client.from("collab_rooms").select("id,name,owner,invite_code,created_at")
            .eq("id", id).single()
        if (readError !== null) {throw DrippyCollab.#explain(readError)}
        return DrippyCollab.start(service, data as CollabRoomInfo)
    }

    static #explain(error: { message?: string, code?: string }): Error {
        const message = error.message ?? String(error)
        if (["PGRST202", "PGRST205", "42P01", "42883"].includes(error.code ?? "")
            || /schema cache|could not find the (function|table)|does not exist/i.test(message)) {
            return new Error("Co-producing isn't set up on this site's Supabase project yet " +
                "(run supabase/migrations/20261129120000_drippy_collab.sql in the SQL Editor).")
        }
        if (/invalid or expired invite/i.test(message)) {return new Error("That invite link is not valid (ask for a new one).")}
        return new Error(message)
    }

    static async start(service: StudioService, room: CollabRoomInfo): Promise<DrippyCollab> {
        const {client, state} = DrippyCollab.#client()
        if (service.callService.nonEmpty() || service.chatService.nonEmpty()) {
            if (DrippyRoom.current.getValue() !== null) {DrippyRoom.current.getValue()!.terminate()}
            else {throw new Error("You are already in an openDAW live room. Leave it first.")}
        }
        DrippyCollab.current.getValue()?.terminate()
        const {data} = await client.auth.getSession()
        await client.realtime.setAuth(data.session?.access_token ?? null)
        const collab = new DrippyCollab(service, room, state.userId, state.profile.display_name, state.profile.color)
        DrippyCollab.current.setValue(collab)
        try {
            await collab.#connect(client.channel(`collab:${room.id}`, {
                config: {private: true, broadcast: {self: false, ack: true}, presence: {key: collab.#presenceKey}}
            }))
        } catch (error) {
            collab.terminate()
            throw error
        }
        return collab
    }

    readonly #terminator = new Terminator()
    readonly #service: StudioService
    readonly #doc = new Y.Doc()
    readonly #awareness: Awareness
    readonly #roomAwareness: RoomAwareness
    readonly #presenceKey = crypto.randomUUID()
    readonly #joinedAt = Date.now()
    readonly #userId: string
    readonly #signalHandlers = new Set<(signal: CallSignal) => void>()
    readonly #uploaded = new Set<string>()
    readonly status = new DefaultObservableValue<CollabStatus>("connecting")
    readonly peers = new DefaultObservableValue<ReadonlyArray<CollabPeer>>([])
    readonly detail = new DefaultObservableValue<string>("Connecting…")
    #transport: CollabTransport | null = null
    #channel: RealtimeChannel | null = null
    #presence: ReadonlyArray<PresencePayload & { key: string }> = []
    #snapshotTimer: ReturnType<typeof setTimeout> | null = null
    #snapshotDirty = false
    #project: Project | null = null
    #terminated = false

    private constructor(service: StudioService, readonly room: CollabRoomInfo, userId: string, name: string, color: string) {
        this.#service = service
        this.#userId = userId
        this.#awareness = new Awareness(this.#doc)
        this.#roomAwareness = this.#terminator.own(new RoomAwareness(this.#awareness, room.name, name, color))
        const updatePeers = () => this.#updatePeers()
        this.#awareness.on("change", updatePeers)
        this.#terminator.own({terminate: () => this.#awareness.off("change", updatePeers)})
    }

    get link(): string {return DrippyCollab.linkFor(this.room)}
    get isOwner(): boolean {return this.room.owner === this.#userId}
    get project(): Project | null {return this.#project}
    get transport(): CollabTransport | null {return this.#transport}
    get awareness(): Awareness {return this.#awareness}

    // the peer that joined first keeps the Storage snapshot fresh
    get isLeader(): boolean {
        const first = [...this.#presence].sort((a, b) => a.joinedAt - b.joinedAt || a.key.localeCompare(b.key)).at(0)
        return first === undefined || first.key === this.#presenceKey
    }

    async #connect(channel: RealtimeChannel): Promise<void> {
        this.#channel = channel
        const bus: CollabBus = {
            send: async (event, payload) => {
                if (this.#terminated) {return false}
                const result = await channel.send({type: "broadcast", event, payload}).catch(() => "error")
                return result === "ok"
            },
            on: (event, handler) => {channel.on("broadcast", {event}, ({payload}) => handler(payload))}
        }
        const transport = new CollabTransport(this.#doc, this.#awareness, bus, {
            peerId: this.#presenceKey,
            onStatus: status => this.#setStatus(status)
        })
        this.#transport = transport
        this.#terminator.own(transport)
        channel.on("broadcast", {event: "signal"}, ({payload}) => {
            const signal = asCallSignal(payload.data)
            if (signal !== null && signal !== undefined) {this.#signalHandlers.forEach(handler => handler(signal))}
        })
        channel.on("presence", {event: "sync"}, () => {
            const state = channel.presenceState<PresencePayload>()
            this.#presence = Object.entries(state).flatMap(([key, list]) => {
                const last = list.at(-1)
                return last === undefined ? [] : [{...last, key}]
            })
        })
        channel.on("presence", {event: "leave"}, ({leftPresences}) => {
            const gone = (leftPresences as unknown as ReadonlyArray<PresencePayload>).map(presence => presence.clientId)
                .filter(id => typeof id === "number")
            transport.removePeers(gone)
        })
        this.#detail("Connecting to the room…")
        await new Promise<void>((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error("Could not reach the room (timeout)")), 15_000)
            channel.subscribe((status, error) => {
                if (status === "SUBSCRIBED") {
                    clearTimeout(timeout)
                    resolve()
                    if (this.#project !== null) {
                        // came back after a drop: catch up both ways
                        this.#setStatus("syncing")
                        transport.requestSync().catch(console.warn)
                    }
                } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
                    clearTimeout(timeout)
                    if (this.#project === null) {
                        const message = String((error as Error | undefined)?.message ?? "")
                        reject(new Error(/unauthori[sz]ed|denied|permission/i.test(message)
                            ? "You are not a member of this room (or co-producing isn't set up on this site yet)."
                            : `Could not join the room channel (${message || status}).`))
                    } else {
                        this.#setStatus("reconnecting")
                    }
                } else if (status === "CLOSED" && !this.#terminated) {
                    this.#setStatus("offline")
                }
            })
        })
        const presence: PresencePayload = {userId: this.#userId, clientId: this.#awareness.clientID, joinedAt: this.#joinedAt}
        await channel.track(presence).catch(() => {})
        this.#setStatus("syncing")
        this.#detail("Loading the room snapshot…")
        const snapshot = await this.#loadSnapshot()
        if (snapshot !== null) {Y.applyUpdate(this.#doc, snapshot, RemoteOrigin)}
        this.#detail("Syncing with who's online…")
        await transport.requestSync()
        const project = await this.#openProject()
        this.#project = project
        this.#attach(project)
        this.#setStatus(transport.hasPending ? "reconnecting" : "live")
        this.#detail("")
    }

    async #openProject(): Promise<Project> {
        const service = this.#service
        const boxes = this.#doc.getMap("boxes")
        if (boxes.size === 0) {
            if (!this.isOwner) {
                this.#detail("Waiting for the host to open the room…")
                const arrived = await new Promise<boolean>(resolve => {
                    const timer = setTimeout(() => {
                        boxes.unobserve(observer)
                        resolve(false)
                    }, 30_000)
                    const observer = () => {
                        clearTimeout(timer)
                        boxes.unobserve(observer)
                        resolve(true)
                    }
                    boxes.observe(observer)
                })
                if (!arrived) {throw new Error("The room is empty. Ask the host to open it first.")}
                await new Promise(resolve => setTimeout(resolve, 600)) // let the rest of the burst land
                return this.#openProject()
            }
            // the host's current beat becomes the room's project
            const project = service.projectProfileService.getValue().match({
                none: () => Project.new(service),
                some: profile => profile.project.copy()
            })
            const sync = await YSync.populateRoom({boxGraph: project.boxGraph, boxes})
            project.own(sync)
            project.attachLiveSync(sync)
            return project
        }
        const current = service.projectProfileService.getValue()
        if (current.nonEmpty() && current.mapOr(profile => profile.hasUnsavedChanges(), false)) {
            const approved = await Dialogs.approve({
                headline: "Join the co-producing room?",
                message: "The room's beat replaces the project you have open. Unsaved changes in it will be lost.",
                approveText: "Join"
            }).catch(() => false)
            if (!approved) {throw Errors.AbortError}
        }
        const boxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        const sync = await YSync.joinRoom({boxGraph, boxes})
        const mandatoryBoxes = ProjectSkeleton.findMandatoryBoxes(boxGraph)
        const skeleton: ProjectSkeleton = {boxGraph, mandatoryBoxes}
        await ProjectMigration.migrate(service, skeleton)
        const project = Project.fromSkeleton(service, skeleton, false)
        boxGraph.beginTransaction()
        const userInterfaceBox = UserInterfaceBox.create(boxGraph, UUID.generate(),
            box => box.root.refer(mandatoryBoxes.rootBox.users))
        boxGraph.endTransaction()
        project.follow(userInterfaceBox)
        project.own(sync)
        project.attachLiveSync(sync)
        return project
    }

    #attach(project: Project): void {
        const service = this.#service
        const terminator = this.#terminator
        service.projectProfileService.setProject(project, this.room.name)
        // closing or switching the project leaves the room
        project.own({terminate: () => {if (!this.#terminated) {this.terminate()}}})
        service.setRoomAwareness(this.#roomAwareness)
        terminator.own({terminate: () => service.setRoomAwareness(null)})
        terminator.own(project.engine.isRecording.catchupAndSubscribe(owner =>
            this.#roomAwareness.recording.setValue(owner.getValue())))
        // who is editing where, and a cursor relative to that panel (10 updates a second at most)
        let lastCursor = 0
        terminator.own(Events.subscribe(window, "pointermove", (event: PointerEvent) => {
            const target = event.target instanceof Element ? event.target.closest("[data-panel-type]") : null
            const panel = target?.getAttribute("data-panel-type") ?? null
            if (this.#roomAwareness.panel.getValue() !== panel) {this.#roomAwareness.panel.setValue(panel)}
            const now = performance.now()
            if (now - lastCursor < 100) {return}
            lastCursor = now
            if (target === null || panel === null) {
                if (this.#awareness.getLocalState()?.cursor !== null) {this.#awareness.setLocalStateField("cursor", null)}
                return
            }
            const rect = target.getBoundingClientRect()
            this.#awareness.setLocalStateField("cursor", {
                panel, x: (event.clientX - rect.left) / Math.max(1, rect.width), y: (event.clientY - rect.top) / Math.max(1, rect.height)
            } satisfies CollabCursor)
        }))
        // keep the awareness entry fresh (y-protocols drops states not renewed within 30 s)
        const renew = setInterval(() => this.#awareness.setLocalState(this.#awareness.getLocalState()), 15_000)
        terminator.own({terminate: () => clearInterval(renew)})
        // chat and the video call, like an openDAW live room
        const name = this.#roomAwareness.name.getValue(), color = this.#roomAwareness.color.getValue()
        const chat = terminator.own(new ChatService(this.#doc, name, color))
        service.chatService.wrap(chat)
        const call = terminator.own(new CallService(service, this.#awareness, `collab-${this.room.id}`, "", {
            signaling: (_topic, onSignal) => this.#signaling(onSignal),
            rtcConfig: {iceServers: [...(DrippyCloud.get().settings?.iceServers ?? [])]}
        }))
        service.callService.wrap(call)
        terminator.own({terminate: () => {
            if (service.callService.unwrapOrNull() === call) {service.callService.clear()}
            if (service.chatService.unwrapOrNull() === chat) {service.chatService.clear()}
        }})
        // samples: download what others recorded or imported, upload ours
        service.chainedSampleProvider.attachPeer({fetch: (uuid, progress) => this.#downloadSample(uuid, progress)})
        terminator.own({terminate: () => service.chainedSampleProvider.detachPeer()})
        this.#listUploaded().finally(() => this.#uploadSamples())
        const scan = setInterval(() => this.#uploadSamples(), 6_000)
        terminator.own({terminate: () => clearInterval(scan)})
        // snapshot for late joiners: whoever joined first saves it a few seconds after the last change
        const onUpdate = () => this.#scheduleSnapshot()
        this.#doc.on("update", onUpdate)
        terminator.own({terminate: () => this.#doc.off("update", onUpdate)})
        if (this.isOwner && this.isLeader) {this.#scheduleSnapshot(500)}
        const pagehide = () => removeAwarenessStates(this.#awareness, [this.#awareness.clientID], "pagehide")
        window.addEventListener("pagehide", pagehide)
        terminator.own({terminate: () => window.removeEventListener("pagehide", pagehide)})
    }

    #signaling(onSignal: (signal: CallSignal) => void): CallSignalingChannel {
        this.#signalHandlers.add(onSignal)
        return {
            ready: () => Promise.resolve(),
            publish: (signal: CallSignal) => {
                this.#channel?.send({type: "broadcast", event: "signal", payload: {data: signal}}).catch(console.warn)
            },
            terminate: () => {this.#signalHandlers.delete(onSignal)}
        }
    }

    #setStatus(status: CollabStatus): void {
        if (this.#terminated) {return}
        this.status.setValue(status)
    }

    #detail(text: string): void {this.detail.setValue(text)}

    #updatePeers(): void {
        const peers: Array<CollabPeer> = []
        this.#awareness.getStates().forEach((state, clientId) => {
            const user = (state as any)?.user
            if (user === undefined) {return}
            peers.push({
                clientId, name: String(user.name || "Producer"), color: String(user.color || "#59d38a"),
                panel: user.panel ?? null, recording: user.recording === true, self: clientId === this.#awareness.clientID,
                cursor: (state as any).cursor ?? null
            })
        })
        peers.sort((a, b) => a.self === b.self ? a.name.localeCompare(b.name) : a.self ? -1 : 1)
        this.peers.setValue(peers)
    }

    // ---- Storage: snapshot

    #storage() {return DrippyCloud.get().client!.storage.from(CollabBucket)}

    async #loadSnapshot(): Promise<Uint8Array | null> {
        const {data, error} = await this.#storage().download(`${this.room.id}/snapshot.bin`)
        if (error !== null || data === null) {return null}
        return new Uint8Array(await data.arrayBuffer())
    }

    #scheduleSnapshot(delay: number = SnapshotDelayMs): void {
        this.#snapshotDirty = true
        if (this.#snapshotTimer !== null || this.#terminated) {return}
        this.#snapshotTimer = setTimeout(() => {
            this.#snapshotTimer = null
            if (this.isLeader) {this.saveSnapshot().catch(console.warn)}
        }, delay)
    }

    async saveSnapshot(): Promise<boolean> {
        if (!this.#snapshotDirty || DrippyCloud.get().client === null) {return true}
        this.#snapshotDirty = false
        const previous = this.status.getValue()
        if (previous === "live") {this.#setStatus("saving")}
        const bytes = Y.encodeStateAsUpdate(this.#doc)
        const {error} = await this.#storage().upload(`${this.room.id}/snapshot.bin`,
            new Blob([bytes as BlobPart], {type: "application/octet-stream"}), {upsert: true, cacheControl: "0"})
        if (this.status.getValue() === "saving") {this.#setStatus("live")}
        if (error !== null) {
            this.#snapshotDirty = true
            console.warn("[Collab] snapshot", error.message)
            return false
        }
        return true
    }

    // ---- Storage: samples

    async #listUploaded(): Promise<void> {
        const {data} = await this.#storage().list(`${this.room.id}/samples`, {limit: 1000})
        data?.forEach(entry => this.#uploaded.add(entry.name.replace(/\.zip$/, "")))
    }

    async #uploadSamples(): Promise<void> {
        const project = this.#project
        if (project === null || this.#terminated) {return}
        const uuids = project.boxGraph.boxes().filter(box => box instanceof AudioFileBox)
            .map(box => UUID.toString(box.address.uuid)).filter(uuid => !this.#uploaded.has(uuid))
        for (const uuid of uuids) {
            const path = `${SampleStorage.Folder}/${uuid}`
            const [hasAudio, hasMeta] = await Promise.all([
                Workers.Opfs.exists(`${path}/audio.wav`), Workers.Opfs.exists(`${path}/meta.json`)])
            if (!hasAudio || !hasMeta) {continue} // not ours, or still recording
            const [wav, meta] = await Promise.all([Workers.Opfs.read(`${path}/audio.wav`), Workers.Opfs.read(`${path}/meta.json`)])
            const zip = await AssetZip.packSample(wav.buffer as ArrayBuffer, JSON.parse(new TextDecoder().decode(meta)))
            const {error} = await this.#storage().upload(`${this.room.id}/samples/${uuid}.zip`,
                new Blob([zip], {type: "application/zip"}), {upsert: false})
            if (error === null || /exists|duplicate/i.test(error.message)) {this.#uploaded.add(uuid)}
            else {console.warn("[Collab] sample upload", error.message)}
        }
    }

    async #downloadSample(uuid: UUID.Bytes, progress: Progress.Handler) {
        const id = UUID.toString(uuid)
        // a sample still being uploaded by its owner: try a few times
        for (let attempt = 0; attempt < 6; attempt++) {
            const {data} = await this.#storage().download(`${this.room.id}/samples/${id}.zip`)
            if (data !== null) {
                progress(1)
                this.#uploaded.add(id)
                return AssetZip.unpackSample(await data.arrayBuffer())
            }
            await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1)))
        }
        throw new Error(`Sample ${id} is not in the room yet`)
    }

    async leave(): Promise<void> {
        if (this.#terminated) {return}
        this.#detail("Saving the room before leaving…")
        await this.#transport?.flush()
        await this.saveSnapshot().catch(() => false)
        this.terminate()
    }

    terminate(): void {
        if (this.#terminated) {return}
        if (this.#snapshotDirty && this.#project !== null) {this.saveSnapshot().catch(() => false)}
        this.#terminated = true
        if (this.#snapshotTimer !== null) {clearTimeout(this.#snapshotTimer)}
        this.#terminator.terminate()
        const channel = this.#channel
        this.#channel = null
        if (channel !== null) {
            channel.untrack().catch(() => {})
            DrippyCloud.get().client?.removeChannel(channel).catch(() => {})
        }
        this.status.setValue("offline")
        this.#awareness.destroy()
        if (DrippyCollab.current.getValue() === this) {DrippyCollab.current.setValue(null)}
    }
}
