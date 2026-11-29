import {describe, expect, it} from "vitest"
import * as Y from "yjs"
import {Awareness} from "y-protocols/awareness"
import {Chunker, CollabBus, CollabTransport, fromBase64, toBase64} from "./CollabTransport"

// an in-memory broadcast bus: like Supabase broadcast with self: false
class FakeRoom {
    readonly peers: Array<FakeBus> = []
    sent = 0
    join(): FakeBus {
        const bus = new FakeBus(this)
        this.peers.push(bus)
        return bus
    }
}

class FakeBus implements CollabBus {
    readonly handlers = new Map<string, Array<(payload: Record<string, any>) => void>>()
    failing = false
    shuffle = false
    constructor(readonly room: FakeRoom) {}
    async send(event: string, payload: Record<string, unknown>): Promise<boolean> {
        if (this.failing) {return false}
        this.room.sent++
        const copy = JSON.parse(JSON.stringify(payload))
        for (const peer of this.room.peers) {
            if (peer === this) {continue}
            const deliver = () => peer.handlers.get(event)?.forEach(handler => handler(copy))
            if (peer.shuffle) {setTimeout(deliver, Math.random() * 20)} else {queueMicrotask(deliver)}
        }
        return true
    }
    on(event: string, handler: (payload: Record<string, any>) => void): void {
        const list = this.handlers.get(event) ?? []
        list.push(handler)
        this.handlers.set(event, list)
    }
}

const settle = (ms = 60) => new Promise(resolve => setTimeout(resolve, ms))

const peer = (room: FakeRoom, id: string, options: Partial<{ chunkBytes: number }> = {}) => {
    const doc = new Y.Doc()
    const awareness = new Awareness(doc)
    const bus = room.join()
    const statuses: Array<string> = []
    const transport = new CollabTransport(doc, awareness, bus, {
        peerId: id, syncTimeoutMs: 150, replyJitterMs: 30, retryMs: 40, paceMs: 1,
        onStatus: status => statuses.push(status), ...options
    })
    return {doc, awareness, bus, transport, statuses, boxes: doc.getMap<unknown>("boxes")}
}

describe("Chunker", () => {
    it("splits and reassembles out of order", () => {
        const chunker = new Chunker(1000)
        const bytes = new Uint8Array(4500).map((_, i) => (i * 31) % 256)
        const parts = chunker.split(bytes)
        expect(parts.length).toBe(5)
        const shuffled = [parts[3], parts[0], parts[4], parts[1], parts[1], parts[2]]
        const results = shuffled.map(part => chunker.accept(part))
        expect(results.slice(0, 5).every(result => result === null)).toBe(true)
        expect(Array.from(results[5]!)).toEqual(Array.from(bytes))
        expect(chunker.pending).toBe(0)
    })
    it("round-trips base64", () => {
        const bytes = new Uint8Array(70000).map((_, i) => i % 251)
        expect(Array.from(fromBase64(toBase64(bytes)))).toEqual(Array.from(bytes))
    })
})

describe("CollabTransport", () => {
    it("keeps two docs in sync both ways", async () => {
        const room = new FakeRoom()
        const a = peer(room, "a"), b = peer(room, "b")
        a.boxes.set("x", 1)
        b.boxes.set("y", 2)
        await settle()
        expect(a.boxes.toJSON()).toEqual({x: 1, y: 2})
        expect(b.boxes.toJSON()).toEqual({x: 1, y: 2})
    })

    it("sends large updates in chunks and they arrive whole", async () => {
        const room = new FakeRoom()
        const a = peer(room, "a", {chunkBytes: 4096}), b = peer(room, "b", {chunkBytes: 4096})
        b.bus.shuffle = true
        const big = "drip".repeat(40_000)
        a.doc.getText("t").insert(0, big)
        await settle(400)
        expect(room.sent).toBeGreaterThan(20)
        expect(b.doc.getText("t").toString()).toBe(big)
    })

    it("a late joiner gets everything and only one peer answers", async () => {
        const room = new FakeRoom()
        const a = peer(room, "a"), b = peer(room, "b")
        a.boxes.set("kick", "x---x---")
        b.boxes.set("snare", "----x---")
        await settle()
        const c = peer(room, "c")
        c.boxes.set("offline", true) // made before joining
        const before = room.sent
        const answered = await c.transport.requestSync()
        await settle()
        expect(answered).toBe(true)
        expect(c.boxes.toJSON()).toEqual({kick: "x---x---", snare: "----x---", offline: true})
        expect(a.boxes.get("offline")).toBe(true)
        expect(b.boxes.get("offline")).toBe(true)
        const syncResponses = room.sent - before
        expect(syncResponses).toBeLessThan(8) // one sync-res, not two
        expect(c.statuses.at(-1)).toBe("live")
    })

    it("a joiner alone in the room goes live after the timeout", async () => {
        const room = new FakeRoom()
        const a = peer(room, "a")
        expect(await a.transport.requestSync()).toBe(false)
        expect(a.transport.status).toBe("live")
    })

    it("retries failed sends and merges what piled up", async () => {
        const room = new FakeRoom()
        const a = peer(room, "a"), b = peer(room, "b")
        a.bus.failing = true
        a.boxes.set("one", 1)
        await settle(10)
        a.boxes.set("two", 2)
        await settle(20)
        expect(a.transport.status).toBe("reconnecting")
        expect(b.boxes.size).toBe(0)
        a.bus.failing = false
        await settle(150)
        expect(b.boxes.toJSON()).toEqual({one: 1, two: 2})
        expect(a.transport.status).toBe("live")
        expect(a.transport.hasPending).toBe(false)
    })

    it("relays awareness (names, panels, cursors) and removes peers that leave", async () => {
        const room = new FakeRoom()
        const a = peer(room, "a"), b = peer(room, "b")
        a.awareness.setLocalStateField("user", {name: "Jeremiah"})
        a.awareness.setLocalStateField("cursor", {x: 0.5, y: 0.25})
        await settle()
        const seen = b.awareness.getStates().get(a.awareness.clientID) as Record<string, any>
        expect(seen.user.name).toBe("Jeremiah")
        expect(seen.cursor).toEqual({x: 0.5, y: 0.25})
        a.transport.terminate()
        await settle()
        expect(b.awareness.getStates().has(a.awareness.clientID)).toBe(false)
    })
})
