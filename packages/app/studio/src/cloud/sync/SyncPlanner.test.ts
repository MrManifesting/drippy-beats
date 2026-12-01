import {describe, expect, it} from "vitest"
import {SyncPlanner} from "./SyncPlanner"
import {MemoryQueueStore, OfflineQueue} from "./OfflineQueue"

const entry = (patch: Partial<SyncPlanner.QueueEntry> = {}): SyncPlanner.QueueEntry => ({
    id: "a", projectUuid: "p1", name: "Beat", bpm: 140, kind: "auto", label: null, baseRevision: 3,
    queuedAt: 1000, bytes: new ArrayBuffer(4), attempts: 0, ...patch
})

describe("SyncPlanner.autosaveDelay", () => {
    const {Quiet, MaxWait, MinGap} = SyncPlanner
    it("waits for a quiet moment", () => {
        expect(SyncPlanner.autosaveDelay(10_000_000, 10_000_000, 10_000_000, 0)).toBe(Quiet)
    })
    it("never waits longer than MaxWait while editing goes on", () => {
        const first = 10_000_000
        const now = first + MaxWait - 1000
        expect(SyncPlanner.autosaveDelay(now, first, now, 0)).toBe(1000)
        expect(SyncPlanner.autosaveDelay(first + MaxWait + 5, first, first + MaxWait, 0)).toBe(0)
    })
    it("keeps the minimum gap between saves", () => {
        const now = 10_000_000
        expect(SyncPlanner.autosaveDelay(now, now - Quiet * 2, now - Quiet * 2, now - 1000)).toBe(MinGap - 1000)
    })
})

describe("SyncPlanner.classify", () => {
    it("sorts errors into kinds", () => {
        expect(SyncPlanner.classify(new Error("x"), false)).toBe("network")
        expect(SyncPlanner.classify(new TypeError("Failed to fetch"))).toBe("network")
        expect(SyncPlanner.classify({code: "PGRST202", message: "Could not find the function"})).toBe("schema")
        expect(SyncPlanner.classify({code: "42P01"})).toBe("schema")
        expect(SyncPlanner.classify({statusCode: "413"})).toBe("too-big")
        expect(SyncPlanner.classify({code: "54000", message: "limit"})).toBe("quota")
        expect(SyncPlanner.classify({message: "new row violates row-level security policy"})).toBe("auth")
        expect(SyncPlanner.classify({status: 503})).toBe("network")
        expect(SyncPlanner.classify({message: "something odd"})).toBe("other")
    })
})

describe("SyncPlanner.enqueue", () => {
    it("keeps one entry per project, the oldest base revision and a manual save's kind and label", () => {
        let queue = SyncPlanner.enqueue([], entry({kind: "manual", label: "Drop v2"}))
        queue = SyncPlanner.enqueue(queue, entry({id: "b", projectUuid: "p2"}))
        queue = SyncPlanner.enqueue(queue, entry({id: "c", baseRevision: 9, queuedAt: 5000, attempts: 3}))
        expect(queue).toHaveLength(2)
        const p1 = queue.find(e => e.projectUuid === "p1")!
        expect(p1).toMatchObject({id: "c", kind: "manual", label: "Drop v2", baseRevision: 3, queuedAt: 1000, attempts: 0})
    })
    it("backs off retries up to five minutes", () => {
        expect(SyncPlanner.retryDelay(0)).toBe(5000)
        expect(SyncPlanner.retryDelay(1)).toBe(15000)
        expect(SyncPlanner.retryDelay(20)).toBe(300000)
    })
})

describe("SyncPlanner labels", () => {
    it("describes each status", () => {
        const now = 1_000_000
        expect(SyncPlanner.label({kind: "saved", at: now - 3000, revision: 2}, now)).toEqual({text: "☁ Saved just now", tone: "ok"})
        expect(SyncPlanner.label({kind: "saved", at: now - 120_000, revision: 2}, now).text).toBe("☁ Saved 2 min ago")
        expect(SyncPlanner.label({kind: "queued", count: 2, retryAt: 0}, now)).toEqual({text: "☁ Offline · 2 waiting", tone: "warn"})
        expect(SyncPlanner.label({kind: "conflict", device: null, at: null}, now).tone).toBe("bad")
        expect(SyncPlanner.label({kind: "off"}, now).text).toBe("")
    })
    it("names devices and version files", () => {
        expect(SyncPlanner.deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36")).toBe("Chrome on Mac")
        expect(SyncPlanner.deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) AppleWebKit/605.1 Version/17.0 Mobile Safari/604.1")).toBe("Safari on iOS")
        expect(SyncPlanner.versionPath("u", "p", 7, 36)).toBe("u/p/v/00007-10.odb")
    })
})

describe("OfflineQueue", () => {
    it("persists, replaces and removes only the uploaded entry", async () => {
        const store = new MemoryQueueStore()
        const queue = new OfflineQueue(store)
        await queue.add(entry({id: "a"}))
        await queue.add(entry({id: "b"}))           // replaces a
        expect(queue.entries.map(e => e.id)).toEqual(["b"])
        await queue.remove("p1", "a")               // a stale upload finishing must not drop b
        expect(queue.find("p1")?.id).toBe("b")
        await queue.bump("p1")
        expect(queue.find("p1")?.attempts).toBe(1)
        const reloaded = new OfflineQueue(store)
        await reloaded.ready()
        expect(reloaded.entries).toHaveLength(1)
        await reloaded.remove("p1", "b")
        expect(reloaded.entries).toHaveLength(0)
    })
})
