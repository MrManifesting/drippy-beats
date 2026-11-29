import {SyncPlanner} from "./SyncPlanner"

// Cloud saves that could not be uploaded (offline, server away), kept in IndexedDB with their bundle so they
// survive a reload and go up when the connection is back. One entry per project (see SyncPlanner.enqueue).
export interface QueueStore {
    load(): Promise<ReadonlyArray<SyncPlanner.QueueEntry>>
    save(entries: ReadonlyArray<SyncPlanner.QueueEntry>): Promise<void>
}

export class MemoryQueueStore implements QueueStore {
    #entries: ReadonlyArray<SyncPlanner.QueueEntry> = []
    async load() {return this.#entries}
    async save(entries: ReadonlyArray<SyncPlanner.QueueEntry>) {this.#entries = entries}
}

export class IndexedDbQueueStore implements QueueStore {
    static readonly Database = "drippy-sync"
    static readonly Store = "queue"
    readonly #userId: string

    constructor(userId: string) {this.#userId = userId}

    #open(): Promise<IDBDatabase> {
        return new Promise((resolve, reject) => {
            const request = indexedDB.open(IndexedDbQueueStore.Database, 1)
            request.onupgradeneeded = () => request.result.createObjectStore(IndexedDbQueueStore.Store)
            request.onsuccess = () => resolve(request.result)
            request.onerror = () => reject(request.error)
        })
    }

    async load(): Promise<ReadonlyArray<SyncPlanner.QueueEntry>> {
        const db = await this.#open()
        try {
            return await new Promise((resolve, reject) => {
                const request = db.transaction(IndexedDbQueueStore.Store).objectStore(IndexedDbQueueStore.Store).get(this.#userId)
                request.onsuccess = () => resolve(Array.isArray(request.result) ? request.result : [])
                request.onerror = () => reject(request.error)
            })
        } finally {db.close()}
    }

    async save(entries: ReadonlyArray<SyncPlanner.QueueEntry>): Promise<void> {
        const db = await this.#open()
        try {
            await new Promise<void>((resolve, reject) => {
                const tx = db.transaction(IndexedDbQueueStore.Store, "readwrite")
                const store = tx.objectStore(IndexedDbQueueStore.Store)
                if (entries.length === 0) {store.delete(this.#userId)} else {store.put([...entries], this.#userId)}
                tx.oncomplete = () => resolve()
                tx.onerror = () => reject(tx.error)
            })
        } finally {db.close()}
    }
}

export class OfflineQueue {
    readonly #store: QueueStore
    #entries: ReadonlyArray<SyncPlanner.QueueEntry> = []
    #loaded: Promise<void> | null = null

    constructor(store: QueueStore) {this.#store = store}

    get entries(): ReadonlyArray<SyncPlanner.QueueEntry> {return this.#entries}

    async ready(): Promise<void> {
        await (this.#loaded ??= this.#store.load().then(entries => {this.#entries = entries}, () => {this.#entries = []}))
    }

    async add(entry: SyncPlanner.QueueEntry): Promise<void> {
        await this.ready()
        this.#entries = SyncPlanner.enqueue(this.#entries, entry)
        await this.#store.save(this.#entries)
    }

    async remove(projectUuid: string, id?: string): Promise<void> {
        await this.ready()
        // only drop the entry that was uploaded: a newer save may have replaced it meanwhile
        this.#entries = this.#entries.filter(entry => entry.projectUuid !== projectUuid || (id !== undefined && entry.id !== id))
        await this.#store.save(this.#entries)
    }

    async bump(projectUuid: string): Promise<void> {
        this.#entries = this.#entries.map(entry => entry.projectUuid === projectUuid ? {...entry, attempts: entry.attempts + 1} : entry)
        await this.#store.save(this.#entries)
    }

    find(projectUuid: string): SyncPlanner.QueueEntry | undefined {
        return this.#entries.find(entry => entry.projectUuid === projectUuid)
    }
}
