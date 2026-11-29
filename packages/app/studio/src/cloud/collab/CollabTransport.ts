import * as Y from "yjs"
import {applyAwarenessUpdate, Awareness, encodeAwarenessUpdate, removeAwarenessStates} from "y-protocols/awareness"

// A tiny message bus: Supabase Realtime broadcast in the app, an in-memory bus in the tests.
export interface CollabBus {
    send(event: string, payload: Record<string, unknown>): Promise<boolean>
    on(event: string, handler: (payload: Record<string, any>) => void): void
}

export type CollabStatus = "connecting" | "syncing" | "live" | "saving" | "reconnecting" | "offline" | "error"

export type CollabTransportOptions = {
    readonly peerId: string
    readonly chunkBytes?: number         // raw bytes per broadcast message (before base64)
    readonly paceMs?: number             // pause between chunks of one large update
    readonly syncTimeoutMs?: number      // how long a joiner waits for a peer to answer
    readonly replyJitterMs?: number      // peers wait up to this long so only one answers a sync request
    readonly retryMs?: number
    readonly onStatus?: (status: CollabStatus) => void
}

export const RemoteOrigin = "drippy-collab-remote"

export const toBase64 = (bytes: Uint8Array): string => {
    let binary = ""
    for (let i = 0; i < bytes.length; i += 0x8000) {binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))}
    return btoa(binary)
}
export const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), char => char.charCodeAt(0))

// Splits a payload into numbered parts and puts them back together on the other side.
export class Chunker {
    readonly #parts = new Map<string, { parts: Array<string | undefined>, received: number, at: number }>()

    constructor(readonly chunkBytes: number) {}

    split(bytes: Uint8Array): ReadonlyArray<{ id: string, i: number, n: number, d: string }> {
        const id = Math.random().toString(36).slice(2, 10) + Date.now().toString(36)
        const n = Math.max(1, Math.ceil(bytes.length / this.chunkBytes))
        const out: Array<{ id: string, i: number, n: number, d: string }> = []
        for (let i = 0; i < n; i++) {
            out.push({id, i, n, d: toBase64(bytes.subarray(i * this.chunkBytes, (i + 1) * this.chunkBytes))})
        }
        return out
    }

    // returns the whole payload when the last missing part arrives
    accept(part: { id: string, i: number, n: number, d: string }, now: number = Date.now()): Uint8Array | null {
        for (const [key, entry] of this.#parts) {if (now - entry.at > 60_000) {this.#parts.delete(key)}}
        if (part.n === 1) {return fromBase64(part.d)}
        let entry = this.#parts.get(part.id)
        if (entry === undefined) {
            entry = {parts: new Array(part.n).fill(undefined), received: 0, at: now}
            this.#parts.set(part.id, entry)
        }
        if (entry.parts[part.i] !== undefined) {return null}
        entry.parts[part.i] = part.d
        entry.received++
        entry.at = now
        if (entry.received < part.n) {return null}
        this.#parts.delete(part.id)
        const chunks = entry.parts.map(text => fromBase64(text!))
        const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
        const bytes = new Uint8Array(total)
        let offset = 0
        for (const chunk of chunks) {
            bytes.set(chunk, offset)
            offset += chunk.length
        }
        return bytes
    }

    get pending(): number {return this.#parts.size}
}

// Keeps a Y.Doc (the openDAW project) and its awareness in sync over a CollabBus:
//  - local updates are merged, chunked and sent; failed sends are kept and retried (merged with newer ones)
//  - a joiner sends its state vector ("sync-req"); one peer answers with exactly what is missing ("sync-res")
//  - awareness (names, panels, cursors) is relayed the same way
export class CollabTransport {
    readonly #doc: Y.Doc
    readonly #awareness: Awareness
    readonly #bus: CollabBus
    readonly #options: Required<Omit<CollabTransportOptions, "onStatus">> & Pick<CollabTransportOptions, "onStatus">
    readonly #chunker: Chunker
    readonly #replies = new Map<string, ReturnType<typeof setTimeout>>()
    readonly #syncWaiters = new Map<string, (peerVector: Uint8Array | null) => void>()
    #pending: Uint8Array | null = null
    #flushing = false
    #retryTimer: ReturnType<typeof setTimeout> | null = null
    #status: CollabStatus = "connecting"
    #terminated = false
    sentBytes = 0
    receivedBytes = 0

    constructor(doc: Y.Doc, awareness: Awareness, bus: CollabBus, options: CollabTransportOptions) {
        this.#doc = doc
        this.#awareness = awareness
        this.#bus = bus
        this.#options = {
            chunkBytes: 48 * 1024, paceMs: 40, syncTimeoutMs: 2500, replyJitterMs: 250, retryMs: 1500, ...options
        }
        this.#chunker = new Chunker(this.#options.chunkBytes)
        doc.on("update", this.#onDocUpdate)
        awareness.on("update", this.#onAwarenessUpdate)
        bus.on("y", payload => this.#receive(payload, update => Y.applyUpdate(this.#doc, update, RemoteOrigin)))
        bus.on("aw", payload => applyAwarenessUpdate(this.#awareness, fromBase64(payload.u), RemoteOrigin))
        bus.on("sync-req", payload => this.#onSyncRequest(payload))
        bus.on("sync-res", payload => this.#onSyncResponse(payload))
    }

    get status(): CollabStatus {return this.#status}
    get hasPending(): boolean {return this.#pending !== null}

    setStatus(status: CollabStatus): void {
        if (this.#status === status) {return}
        this.#status = status
        this.#options.onStatus?.(status)
    }

    // asks the room for everything this doc is missing; resolves true when a peer answered, false when alone
    async requestSync(): Promise<boolean> {
        this.setStatus("syncing")
        const req = `${this.#options.peerId}:${Date.now().toString(36)}`
        const answered = new Promise<Uint8Array | null>(resolve => {
            const timer = setTimeout(() => {
                this.#syncWaiters.delete(req)
                resolve(null)
            }, this.#options.syncTimeoutMs)
            this.#syncWaiters.set(req, peerVector => {
                clearTimeout(timer)
                this.#syncWaiters.delete(req)
                resolve(peerVector)
            })
        })
        await this.#bus.send("sync-req", {req, from: this.#options.peerId, sv: toBase64(Y.encodeStateVector(this.#doc))})
        const peerVector = await answered
        if (peerVector !== null) {
            // whatever this peer has that the room lacks (e.g. edits made while offline) goes back out
            const missing = Y.encodeStateAsUpdate(this.#doc, peerVector)
            if (missing.length > 2) {this.#queue(missing)}
        }
        this.setStatus(this.#pending === null ? "live" : this.#status)
        this.announceAwareness()
        return peerVector !== null
    }

    announceAwareness(): void {
        this.#bus.send("aw", {u: toBase64(encodeAwarenessUpdate(this.#awareness, [this.#awareness.clientID]))})
            .catch(() => false)
    }

    removePeers(clientIds: ReadonlyArray<number>): void {
        const others = clientIds.filter(id => id !== this.#awareness.clientID)
        if (others.length > 0) {removeAwarenessStates(this.#awareness, others, "left")}
    }

    // sends whatever is still queued (used before leaving)
    async flush(): Promise<boolean> {
        await this.#flush()
        return this.#pending === null
    }

    readonly #onDocUpdate = (update: Uint8Array, origin: unknown): void => {
        if (origin === RemoteOrigin || this.#terminated) {return}
        this.#queue(update)
    }

    readonly #onAwarenessUpdate = ({added, updated, removed}: { added: number[], updated: number[], removed: number[] },
                                   origin: unknown): void => {
        if (origin === RemoteOrigin || this.#terminated) {return}
        const changed = [...added, ...updated, ...removed]
        if (changed.length === 0) {return}
        this.#bus.send("aw", {u: toBase64(encodeAwarenessUpdate(this.#awareness, changed))}).catch(() => false)
    }

    #queue(update: Uint8Array): void {
        this.#pending = this.#pending === null ? update : Y.mergeUpdates([this.#pending, update])
        queueMicrotask(() => this.#flush())
    }

    async #flush(): Promise<void> {
        if (this.#flushing || this.#pending === null || this.#terminated) {return}
        this.#flushing = true
        const update = this.#pending
        this.#pending = null
        const ok = await this.#sendChunked("y", update, {})
        this.#flushing = false
        if (ok) {
            if (this.#status === "reconnecting" || this.#status === "offline") {this.setStatus("live")}
            if (this.#pending !== null) {queueMicrotask(() => this.#flush())}
            return
        }
        // keep it (merged with anything newer) and try again
        this.#pending = this.#pending === null ? update : Y.mergeUpdates([update, this.#pending])
        this.setStatus("reconnecting")
        if (this.#retryTimer === null && !this.#terminated) {
            this.#retryTimer = setTimeout(() => {
                this.#retryTimer = null
                this.#flush()
            }, this.#options.retryMs)
        }
    }

    async #sendChunked(event: string, bytes: Uint8Array, extra: Record<string, unknown>): Promise<boolean> {
        const parts = this.#chunker.split(bytes)
        for (const part of parts) {
            const ok = await this.#bus.send(event, {...extra, ...part}).catch(() => false)
            if (!ok) {return false}
            this.sentBytes += part.d.length
            if (parts.length > 1) {await new Promise(resolve => setTimeout(resolve, this.#options.paceMs))}
        }
        return true
    }

    #receive(payload: Record<string, any>, apply: (update: Uint8Array) => void): void {
        if (typeof payload.d !== "string") {return}
        this.receivedBytes += payload.d.length
        const bytes = this.#chunker.accept(payload as { id: string, i: number, n: number, d: string })
        if (bytes !== null) {apply(bytes)}
    }

    #onSyncRequest(payload: Record<string, any>): void {
        if (payload.from === this.#options.peerId || typeof payload.sv !== "string") {return}
        // wait a moment: if another peer answers first, stay quiet
        const delay = Math.random() * this.#options.replyJitterMs
        this.#replies.set(payload.req, setTimeout(() => {
            this.#replies.delete(payload.req)
            const diff = Y.encodeStateAsUpdate(this.#doc, fromBase64(payload.sv))
            this.#sendChunked("sync-res", diff, {
                req: payload.req, to: payload.from, by: this.#options.peerId, sv: toBase64(Y.encodeStateVector(this.#doc))
            })
            this.announceAwareness()
        }, delay))
    }

    #onSyncResponse(payload: Record<string, any>): void {
        const timer = this.#replies.get(payload.req)
        if (timer !== undefined && payload.by !== this.#options.peerId) {
            clearTimeout(timer)
            this.#replies.delete(payload.req)
        }
        if (payload.to !== this.#options.peerId) {return}
        this.#receive(payload, update => {
            Y.applyUpdate(this.#doc, update, RemoteOrigin)
            this.#syncWaiters.get(payload.req)?.(typeof payload.sv === "string" ? fromBase64(payload.sv) : null)
        })
    }

    terminate(): void {
        if (this.#terminated) {return}
        removeAwarenessStates(this.#awareness, [this.#awareness.clientID], "left") // tells the others
        this.#terminated = true
        this.#doc.off("update", this.#onDocUpdate)
        this.#awareness.off("update", this.#onAwarenessUpdate)
        this.#replies.forEach(timer => clearTimeout(timer))
        this.#replies.clear()
        if (this.#retryTimer !== null) {clearTimeout(this.#retryTimer)}
    }
}
