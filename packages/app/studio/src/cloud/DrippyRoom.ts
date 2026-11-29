import type {RealtimeChannel} from "@supabase/supabase-js"
import * as Y from "yjs"
import {applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates} from "y-protocols/awareness"
import {DefaultObservableValue, Terminable, Terminator} from "@opendaw/lib-std"
import {RouteLocation} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService"
import {RoomAwareness} from "@/service/RoomAwareness"
import {ChatService} from "@/chat/ChatService"
import {CallService, CallSignalingChannel} from "@/call/CallService"
import {asCallSignal, CallSignal} from "@/call/CallTypes"
import {DrippyCloud} from "./DrippyCloud"

export type RoomMember = {
    readonly key: string
    readonly userId: string
    readonly name: string
    readonly color: string
    readonly recording: boolean
    readonly self: boolean
}

type PresencePayload = { userId: string, clientId: number, name: string, color: string, recording: boolean, joinedAt: number }

const toBase64 = (bytes: Uint8Array): string => {
    let binary = ""
    for (let i = 0; i < bytes.length; i += 0x8000) {binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))}
    return btoa(binary)
}
const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), char => char.charCodeAt(0))

export const RoomNamePattern = /^[a-z0-9][a-z0-9-]{2,47}$/

// A Drippy room: presence, chat and the video/voice call, all over one private Supabase Realtime channel
// (`room:<name>`, only signed-in users, see supabase/migrations). The room's small Y.Doc (chat) and the
// y-protocols awareness (names, call state) travel as broadcast messages, so openDAW's own ChatService,
// CallService and call UI work unchanged. Project collaboration still needs openDAW's live server.
export class DrippyRoom implements Terminable {
    static readonly current = new DefaultObservableValue<DrippyRoom | null>(null)

    static linkFor(roomName: string): string {return `${RouteLocation.toUrl("/")}?room=${encodeURIComponent(roomName)}`}

    static async join(service: StudioService, roomName: string): Promise<DrippyRoom> {
        const cloud = DrippyCloud.get()
        const client = cloud.client
        const state = cloud.state.getValue()
        if (client === null || state.status !== "signed-in") {throw new Error("Sign in to join a room")}
        if (!RoomNamePattern.test(roomName)) {throw new Error("Room names use 3–48 lowercase letters, digits and dashes")}
        if (service.callService.nonEmpty() || service.chatService.nonEmpty()) {
            throw new Error("You are already in a live room. Leave it first.")
        }
        DrippyRoom.current.getValue()?.terminate()
        const {data} = await client.auth.getSession()
        await client.realtime.setAuth(data.session?.access_token ?? null)
        const room = new DrippyRoom(service, roomName, state.userId, state.profile.display_name, state.profile.color,
            cloud.settings?.iceServers ?? [])
        await room.#connect(client.channel(`room:${roomName}`, {
            config: {private: true, broadcast: {self: false, ack: false}, presence: {key: room.#presenceKey}}
        }))
        DrippyRoom.current.setValue(room)
        return room
    }

    readonly #terminator = new Terminator()
    readonly #service: StudioService
    readonly #doc = new Y.Doc()
    readonly #awareness: Awareness
    readonly #roomAwareness: RoomAwareness
    readonly #presenceKey = crypto.randomUUID()
    readonly #signalHandlers = new Set<(signal: CallSignal) => void>()
    readonly #userId: string
    readonly #joinedAt = Date.now()
    readonly #iceServers: ReadonlyArray<RTCIceServer>
    readonly members = new DefaultObservableValue<ReadonlyArray<RoomMember>>([])
    #channel: RealtimeChannel | null = null
    #terminated = false

    private constructor(service: StudioService, readonly roomName: string, userId: string, name: string, color: string,
                        iceServers: ReadonlyArray<RTCIceServer>) {
        this.#service = service
        this.#userId = userId
        this.#iceServers = iceServers
        this.#awareness = new Awareness(this.#doc)
        this.#roomAwareness = this.#terminator.own(new RoomAwareness(this.#awareness, roomName, name, color))
        this.#terminator.own(service.engine.isRecording.catchupAndSubscribe(owner => {
            this.#roomAwareness.recording.setValue(owner.getValue())
            this.#track()
        }))
    }

    get link(): string {return DrippyRoom.linkFor(this.roomName)}
    get awareness(): Awareness {return this.#awareness}

    async #connect(channel: RealtimeChannel): Promise<void> {
        this.#channel = channel
        const send = (event: string, payload: Record<string, unknown>) => {
            if (!this.#terminated) {channel.send({type: "broadcast", event, payload}).catch(console.warn)}
        }
        channel.on("broadcast", {event: "y"}, ({payload}) => Y.applyUpdate(this.#doc, fromBase64(payload.u), "remote"))
        channel.on("broadcast", {event: "y-hello"}, ({payload}) => {
            send("y", {u: toBase64(Y.encodeStateAsUpdate(this.#doc, fromBase64(payload.sv)))})
            send("aw", {u: toBase64(encodeAwarenessUpdate(this.#awareness, [this.#awareness.clientID]))})
        })
        channel.on("broadcast", {event: "aw"}, ({payload}) => applyAwarenessUpdate(this.#awareness, fromBase64(payload.u), "remote"))
        channel.on("broadcast", {event: "signal"}, ({payload}) => {
            const signal = asCallSignal(payload.data)
            if (signal !== null && signal !== undefined) {this.#signalHandlers.forEach(handler => handler(signal))}
        })
        channel.on("presence", {event: "sync"}, () => this.#onPresence())
        channel.on("presence", {event: "leave"}, ({leftPresences}) => {
            const gone = (leftPresences as unknown as ReadonlyArray<PresencePayload>).map(presence => presence.clientId)
                .filter(id => typeof id === "number" && id !== this.#awareness.clientID)
            if (gone.length > 0) {removeAwarenessStates(this.#awareness, gone, "left")}
        })
        const onDoc = (update: Uint8Array, origin: unknown) => {if (origin !== "remote") {send("y", {u: toBase64(update)})}}
        this.#doc.on("update", onDoc)
        const onAwareness = ({added, updated, removed}: { added: number[], updated: number[], removed: number[] }, origin: unknown) => {
            if (origin === "remote") {return}
            const changed = [...added, ...updated, ...removed]
            send("aw", {u: toBase64(encodeAwarenessUpdate(this.#awareness, changed))})
        }
        this.#awareness.on("update", onAwareness)
        // keep the awareness entry fresh (y-protocols drops states not renewed within 30 s)
        const renew = setInterval(() => this.#awareness.setLocalState(this.#awareness.getLocalState()), 15_000)
        this.#terminator.own({terminate: () => {
            clearInterval(renew)
            this.#doc.off("update", onDoc)
            this.#awareness.off("update", onAwareness)
        }})
        await new Promise<void>((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error("Could not reach the room (timeout)")), 12_000)
            channel.subscribe((status, error) => {
                if (status === "SUBSCRIBED") {
                    clearTimeout(timeout)
                    resolve()
                } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
                    clearTimeout(timeout)
                    reject(error ?? new Error(`Room channel: ${status}`))
                }
            })
        }).catch(error => {
            this.terminate()
            throw error
        })
        this.#track()
        send("y-hello", {sv: toBase64(Y.encodeStateVector(this.#doc))})
        const name = this.#roomAwareness.name.getValue()
        const color = this.#roomAwareness.color.getValue()
        const chat = new ChatService(this.#doc, name, color)
        this.#terminator.own(chat)
        this.#service.chatService.wrap(chat)
        const call = new CallService(this.#service, this.#awareness, this.roomName, "", {
            signaling: (_topic, onSignal) => this.#signaling(onSignal),
            rtcConfig: {iceServers: [...this.#iceServers]}
        })
        this.#terminator.own(call)
        this.#service.callService.wrap(call)
        this.#terminator.own({terminate: () => {
            if (this.#service.callService.unwrapOrNull() === call) {this.#service.callService.clear()}
            if (this.#service.chatService.unwrapOrNull() === chat) {this.#service.chatService.clear()}
        }})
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

    #track(): void {
        const channel = this.#channel
        if (channel === null || this.#terminated) {return}
        channel.track({
            userId: this.#userId, clientId: this.#awareness.clientID,
            name: this.#roomAwareness.name.getValue(), color: this.#roomAwareness.color.getValue(),
            recording: this.#roomAwareness.recording.getValue(), joinedAt: this.#joinedAt
        } satisfies PresencePayload).catch(() => {})
    }

    #onPresence(): void {
        const channel = this.#channel
        if (channel === null) {return}
        const state = channel.presenceState<PresencePayload>()
        const members: Array<RoomMember> = []
        for (const [key, presences] of Object.entries(state)) {
            const presence = presences.at(-1)
            if (presence === undefined) {continue}
            members.push({key, userId: presence.userId, name: presence.name, color: presence.color,
                recording: presence.recording, self: key === this.#presenceKey})
        }
        members.sort((a, b) => a.self === b.self ? a.name.localeCompare(b.name) : a.self ? -1 : 1)
        this.members.setValue(members)
    }

    terminate(): void {
        if (this.#terminated) {return}
        this.#terminated = true
        this.#terminator.terminate()
        removeAwarenessStates(this.#awareness, [this.#awareness.clientID], "left")
        const channel = this.#channel
        this.#channel = null
        if (channel !== null) {
            channel.untrack().catch(() => {})
            DrippyCloud.get().client?.removeChannel(channel).catch(() => {})
        }
        this.#awareness.destroy()
        this.#doc.destroy()
        if (DrippyRoom.current.getValue() === this) {DrippyRoom.current.setValue(null)}
    }
}
