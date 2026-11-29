import {DefaultObservableValue, Option, RuntimeNotifier, Terminable, UUID} from "@opendaw/lib-std"
import {ProjectBundle, ProjectProfile} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {CloudProject, CloudVersion, DrippyCloud, SaveOutcome} from "../DrippyCloud"
import {DrippyCollab} from "../collab/DrippyCollab"
import {IndexedDbQueueStore, OfflineQueue} from "./OfflineQueue"
import {SyncPlanner} from "./SyncPlanner"

// What this browser knows about a project's cloud copy
export type SyncMeta = {
    readonly revision: number | null    // the cloud revision our copy is based on (null: never saved from here)
    readonly cloudId: string | null
    readonly autosave: boolean
    readonly savedAt: number | null
}

const DefaultMeta: SyncMeta = {revision: null, cloudId: null, autosave: true, savedAt: null}
const errorText = (error: unknown): string => error instanceof Error ? error.message
    : typeof error === "object" && error !== null && "message" in error ? String((error as any).message) : String(error)

// Cloud sync for the open project: autosave after edits, conflict detection against other devices (revisions),
// an offline queue that uploads when the connection is back, and a status the header shows.
export class CloudSync {
    static #instance: CloudSync | null = null
    static get(service: StudioService): CloudSync {return CloudSync.#instance ??= new CloudSync(service)}
    static current(): CloudSync | null {return CloudSync.#instance}

    readonly status = new DefaultObservableValue<SyncPlanner.Status>({kind: "off"})
    readonly #service: StudioService
    readonly #cloud = DrippyCloud.get()
    readonly #device = SyncPlanner.deviceName(navigator.userAgent)
    #queue: OfflineQueue | null = null
    #queueUser: string | null = null
    #projectSubscription: Terminable | null = null
    #edits: { first: number, last: number, seq: number } | null = null
    #editSeq = 0
    #timer: ReturnType<typeof setTimeout> | null = null
    #retryTimer: ReturnType<typeof setTimeout> | null = null
    #saving: Promise<SaveOutcome | null> | null = null
    #flushing: Promise<void> | null = null
    #lastCheck = 0
    #conflictBytes: { projectUuid: string, bytes: ArrayBuffer, kind: SyncPlanner.SaveKind, label: string | null } | null = null
    #installed = false

    private constructor(service: StudioService) {this.#service = service}

    // test builds shrink the waits (localStorage drippy-sync-fast = 1)
    static get fast(): boolean {return localStorage.getItem("drippy-sync-fast") === "1"}
    #delay(now: number, edits: { first: number, last: number }, lastSave: number): number {
        if (CloudSync.fast) {return Math.max(0, Math.max(Math.min(edits.last + 1500, edits.first + 6000), lastSave + 3000) - now)}
        return SyncPlanner.autosaveDelay(now, edits.first, edits.last, lastSave)
    }

    install(): void {
        if (this.#installed) {return}
        this.#installed = true
        // saves that waited offline in an earlier session go up as soon as we know who is signed in
        this.#cloud.state.subscribe(() => {
            this.#refresh()
            this.flush().finally()
        })
        setTimeout(() => this.flush().finally(), 3000)
        this.#service.projectProfileService.catchupAndSubscribe(() => this.#onProject())
        window.addEventListener("online", () => {
            this.flush().finally()
            this.checkRemote(true).finally()
        })
        window.addEventListener("offline", () => this.#refresh())
        window.addEventListener("focus", () => this.checkRemote().finally())
        document.addEventListener("visibilitychange", () => {
            if (document.visibilityState === "visible") {this.checkRemote().finally()}
        })
        // re-render "saved 2 min ago" and retry what is waiting
        setInterval(() => {
            const status = this.status.getValue()
            if (status.kind === "saved") {this.status.setValue({...status})}
        }, 30_000)
        Object.defineProperty(window, "drippySync", {configurable: true, get: () => ({
            status: this.status.getValue(), meta: this.#projectUuid() === null ? null : this.meta(this.#projectUuid()!),
            queued: this.#queue?.entries.map(({projectUuid, kind, label, baseRevision, attempts, bytes}) =>
                ({projectUuid, kind, label, baseRevision, attempts, bytes: bytes.byteLength})) ?? [],
            hasHistory: this.#cloud.hasHistory, device: this.#device, dirty: this.#edits !== null
        })})
    }

    get device(): string {return this.#device}

    #userId(): string | null {
        const state = this.#cloud.state.getValue()
        return state.status === "signed-in" ? state.userId : null
    }

    #profile(): ProjectProfile | null {return this.#service.projectProfileService.getValue().unwrapOrNull()}
    #projectUuid(): string | null {
        const profile = this.#profile()
        return profile === null ? null : UUID.toString(profile.uuid)
    }

    #metaKey(projectUuid: string): string | null {
        const user = this.#userId()
        return user === null ? null : `drippy-sync:${user}:${projectUuid}`
    }

    meta(projectUuid: string): SyncMeta {
        const key = this.#metaKey(projectUuid)
        if (key === null) {return DefaultMeta}
        try {return {...DefaultMeta, ...JSON.parse(localStorage.getItem(key) ?? "{}")}} catch {return DefaultMeta}
    }

    #setMeta(projectUuid: string, changes: Partial<SyncMeta>): SyncMeta {
        const key = this.#metaKey(projectUuid)
        const next = {...this.meta(projectUuid), ...changes}
        if (key !== null) {localStorage.setItem(key, JSON.stringify(next))}
        return next
    }

    // remember the cloud revision of a project that was just opened from the cloud (or restored)
    adopt(project: CloudProject): void {
        this.#setMeta(project.project_uuid, {revision: project.revision ?? 0, cloudId: project.id, savedAt: Date.now()})
        this.#edits = null
        this.#refresh()
    }

    setAutosave(on: boolean): void {
        const uuid = this.#projectUuid()
        if (uuid === null) {return}
        this.#setMeta(uuid, {autosave: on})
        if (on && this.#edits !== null) {this.#schedule()}
        this.#refresh()
    }

    #queueFor(user: string): OfflineQueue {
        if (this.#queue === null || this.#queueUser !== user) {
            this.#queue = new OfflineQueue(new IndexedDbQueueStore(user))
            this.#queueUser = user
        }
        return this.#queue
    }

    #onProject(): void {
        this.#projectSubscription?.terminate()
        this.#projectSubscription = null
        this.#edits = null
        this.#conflictBytes = null
        if (this.#timer !== null) {clearTimeout(this.#timer)}
        const profile = this.#profile()
        if (profile !== null) {
            this.#projectSubscription = profile.project.editing.subscribe(() => this.#onEdit())
        }
        this.#refresh()
        this.checkRemote(true).finally()
    }

    #onEdit(): void {
        if (this.#userId() === null) {return}
        const now = Date.now()
        this.#editSeq++
        this.#edits = this.#edits === null ? {first: now, last: now, seq: this.#editSeq} : {...this.#edits, last: now, seq: this.#editSeq}
        this.#schedule()
        const status = this.status.getValue()
        if (status.kind === "saved" || status.kind === "local" || status.kind === "remote-newer" || status.kind === "error") {this.#refresh()}
    }

    #schedule(): void {
        if (this.#timer !== null) {clearTimeout(this.#timer)}
        const uuid = this.#projectUuid()
        if (uuid === null || this.#edits === null) {return}
        const meta = this.meta(uuid)
        // autosave only for projects that are in the cloud (after the first save) and have it on
        if (!meta.autosave || meta.revision === null) {return}
        this.#timer = setTimeout(() => {
            this.#timer = null
            this.#autosave().finally()
        }, this.#delay(Date.now(), this.#edits, meta.savedAt ?? 0))
    }

    async #autosave(): Promise<void> {
        const status = this.status.getValue()
        if (this.#edits === null) {return} // a manual save got there first
        if (status.kind === "conflict" || status.kind === "saving") {return}
        if (DrippyCollab.current.getValue() !== null) {return} // a live room saves its own snapshot
        if (this.#service.hasProfile && this.#service.project.engine.isRecording.getValue()) {
            this.#schedule()
            return
        }
        await this.save("auto")
    }

    #refresh(): void {
        const user = this.#userId()
        const uuid = this.#projectUuid()
        if (user === null || uuid === null) {
            this.status.setValue({kind: "off"})
            return
        }
        const current = this.status.getValue()
        if (current.kind === "saving") {return}
        const queued = this.#queueFor(user).entries
        if (this.#conflictBytes !== null && this.#conflictBytes.projectUuid === uuid) {return}
        if (current.kind === "conflict" && this.#edits !== null) {return}
        if (queued.length > 0) {
            this.status.setValue({kind: "queued", count: queued.length,
                retryAt: Date.now() + SyncPlanner.retryDelay(Math.min(...queued.map(entry => entry.attempts)))})
            return
        }
        const meta = this.meta(uuid)
        if (meta.revision === null && current.kind !== "error") {
            // never saved to the cloud from here: edits don't matter yet
            this.status.setValue({kind: "local"})
        } else if (this.#edits !== null) {
            this.status.setValue({kind: "dirty", since: this.#edits.first, autosave: meta.autosave && meta.revision !== null})
        } else if (current.kind === "remote-newer" || current.kind === "error") {
            // stays until the user acts or the next save
        } else if (meta.revision === null) {
            this.status.setValue({kind: "local"})
        } else {
            this.status.setValue({kind: "saved", at: meta.savedAt ?? Date.now(), revision: meta.revision})
        }
    }

    // Save the open project to the cloud now (a manual save, autosave or named version)
    save(kind: SyncPlanner.SaveKind = "manual", label: string | null = null, force = false): Promise<SaveOutcome | null> {
        if (this.#saving !== null) {return this.#saving}
        const run = this.#save(kind, label, force).finally(() => {this.#saving = null})
        this.#saving = run
        return run
    }

    async #save(kind: SyncPlanner.SaveKind, label: string | null, force: boolean): Promise<SaveOutcome | null> {
        const user = this.#userId()
        const profile = this.#profile()
        if (user === null || profile === null) {return null}
        const uuid = UUID.toString(profile.uuid)
        const seq = this.#editSeq
        const name = profile.meta.name || "Untitled"
        const bpm = profile.project.timelineBox.bpm.getValue()
        let meta = this.meta(uuid)
        this.status.setValue({kind: "saving", progress: 0})
        let bytes: ArrayBuffer
        try {
            const reuse = this.#conflictBytes !== null && this.#conflictBytes.projectUuid === uuid && force
            bytes = reuse ? this.#conflictBytes!.bytes
                : await ProjectBundle.encode(profile, value => this.status.setValue({kind: "saving", progress: value * 0.5}))
        } catch (error) {
            console.warn(error)
            this.status.setValue({kind: "error", message: `Could not bundle the project: ${errorText(error)}`})
            return null
        }
        if (kind === "auto" && bytes.byteLength > SyncPlanner.MaxAutosaveBytes) {
            this.#setMeta(uuid, {autosave: false})
            this.status.setValue({kind: "error", message: "This project is too big to autosave (over 45 MB). Save it by hand."})
            RuntimeNotifier.notify({message: "Autosave is off for this project: it is over 45 MB with its samples.", icon: "Warning"})
            return null
        }
        // first save from this browser: a project that is already in the cloud (old single-file save) is not a conflict
        if (meta.revision === null && !force) {
            try {
                const remote = await this.#cloud.remoteProject(uuid)
                if (remote !== null && (remote.revision ?? 0) === 0) {meta = this.#setMeta(uuid, {revision: 0, cloudId: remote.id})}
            } catch (error) {
                if (SyncPlanner.classify(error, navigator.onLine) !== "network") {console.warn(error)}
            }
        }
        const request = {projectUuid: uuid, name, bpm, bytes, kind, label, baseRevision: meta.revision, force, device: this.#device}
        if (!navigator.onLine) {return this.#enqueue(user, request)}
        try {
            const outcome = await this.#cloud.commitSave(request,
                value => this.status.setValue({kind: "saving", progress: 0.5 + value * 0.5}))
            return this.#settle(uuid, outcome, seq, {bytes, kind, label})
        } catch (error) {
            const kindOf = SyncPlanner.classify(error, navigator.onLine)
            if (kindOf === "network") {return this.#enqueue(user, request)}
            console.warn(error)
            const message = kindOf === "too-big" ? "The project is bigger than the 50 MB the free plan allows per file."
                : kindOf === "auth" ? "Sign in again to save to the cloud." : errorText(error)
            this.status.setValue({kind: "error", message})
            if (kind !== "auto") {RuntimeNotifier.notify({message: `Cloud save failed: ${message}`, icon: "Warning"})}
            return null
        }
    }

    #settle(uuid: string, outcome: SaveOutcome, seq: number,
            pending: { bytes: ArrayBuffer, kind: SyncPlanner.SaveKind, label: string | null }): SaveOutcome {
        if (outcome.status === "conflict") {
            this.#conflictBytes = {projectUuid: uuid, ...pending}
            this.status.setValue({kind: "conflict", device: outcome.device, at: outcome.at})
            if (pending.kind !== "auto") {this.resolveConflict().finally()}
            else {RuntimeNotifier.notify({message: "This beat was changed on another device. Click the cloud status to choose.", icon: "Warning"})}
            return outcome
        }
        this.#conflictBytes = null
        this.#setMeta(uuid, {revision: outcome.project.revision ?? 0, cloudId: outcome.project.id, savedAt: Date.now()})
        // edits made while uploading still need a save
        if (this.#edits !== null && this.#edits.seq <= seq) {
            this.#edits = null
            if (this.#timer !== null) {clearTimeout(this.#timer); this.#timer = null}
        }
        this.status.setValue({kind: "saved", at: Date.now(), revision: outcome.project.revision ?? 0})
        this.#refresh()
        if (this.#edits !== null) {this.#schedule()}
        return outcome
    }

    async #enqueue(user: string, request: { projectUuid: string, name: string, bpm: number | null, bytes: ArrayBuffer,
        kind: SyncPlanner.SaveKind, label: string | null, baseRevision: number | null }): Promise<null> {
        const queue = this.#queueFor(user)
        await queue.add({id: crypto.randomUUID(), projectUuid: request.projectUuid, name: request.name, bpm: request.bpm,
            kind: request.kind, label: request.label, baseRevision: request.baseRevision, queuedAt: Date.now(),
            bytes: request.bytes, attempts: 0})
        this.#edits = null
        this.status.setValue({kind: "queued", count: queue.entries.length, retryAt: Date.now() + SyncPlanner.retryDelay(0)})
        this.#retry(0)
        return null
    }

    #retry(attempts: number): void {
        if (this.#retryTimer !== null) {clearTimeout(this.#retryTimer)}
        this.#retryTimer = setTimeout(() => {
            this.#retryTimer = null
            this.flush().finally()
        }, CloudSync.fast ? 2000 : SyncPlanner.retryDelay(attempts))
    }

    // upload what waited offline (one run at a time: start-up, the online event and the retry timer can overlap,
    // and two runs would upload the same entry twice and make the second look like a conflict)
    flush(): Promise<void> {
        if (this.#flushing !== null) {return this.#flushing}
        const run = this.#flush().finally(() => {this.#flushing = null})
        this.#flushing = run
        return run
    }

    async #flush(): Promise<void> {
        const user = this.#userId()
        if (user === null) {return}
        const queue = this.#queueFor(user)
        await queue.ready()
        if (queue.entries.length === 0) {
            this.#refresh()
            return
        }
        if (!navigator.onLine) {
            this.#refresh()
            return
        }
        for (const entry of [...queue.entries]) {
            try {
                const outcome = await this.#cloud.commitSave({...entry, device: this.#device})
                await queue.remove(entry.projectUuid, entry.id)
                if (entry.projectUuid === this.#projectUuid()) {
                    this.#settle(entry.projectUuid, outcome, this.#editSeq, {bytes: entry.bytes, kind: entry.kind, label: entry.label})
                } else if (outcome.status === "saved") {
                    this.#setMetaFor(user, entry.projectUuid, {revision: outcome.project.revision ?? 0, cloudId: outcome.project.id, savedAt: Date.now()})
                } else {
                    // another project's offline edits clash: keep them as a named version, the cloud copy stays current
                    RuntimeNotifier.notify({message: `"${entry.name}" was changed on another device while you were offline. ` +
                        "Open it to choose which version to keep.", icon: "Warning"})
                    await queue.add({...entry, id: crypto.randomUUID(), attempts: 99})
                }
            } catch (error) {
                if (SyncPlanner.classify(error, navigator.onLine) !== "network") {
                    console.warn(error)
                    await queue.remove(entry.projectUuid, entry.id)
                    this.status.setValue({kind: "error", message: errorText(error)})
                    continue
                }
                await queue.bump(entry.projectUuid)
                this.#refresh()
                this.#retry(entry.attempts + 1)
                return
            }
        }
        if (this.status.getValue().kind !== "conflict") {this.#refresh()}
        if (queue.entries.some(entry => entry.attempts < 99)) {this.#retry(1)}
    }

    #setMetaFor(user: string, projectUuid: string, changes: Partial<SyncMeta>): void {
        const key = `drippy-sync:${user}:${projectUuid}`
        let current: SyncMeta = DefaultMeta
        try {current = {...DefaultMeta, ...JSON.parse(localStorage.getItem(key) ?? "{}")}} catch {/* keep default */}
        localStorage.setItem(key, JSON.stringify({...current, ...changes}))
    }

    // has another device saved this project since our copy? (on focus, reconnect and project open; throttled)
    async checkRemote(now = false): Promise<void> {
        const uuid = this.#projectUuid()
        const user = this.#userId()
        if (uuid === null || user === null || !navigator.onLine) {return}
        if (!now && Date.now() - this.#lastCheck < (CloudSync.fast ? 1000 : 30_000)) {return}
        this.#lastCheck = Date.now()
        const queue = this.#queueFor(user)
        await queue.ready()
        const waiting = queue.find(uuid)
        if (waiting !== undefined && waiting.attempts >= 99) {
            this.#conflictBytes = {projectUuid: uuid, bytes: waiting.bytes, kind: waiting.kind, label: waiting.label}
            await queue.remove(uuid, waiting.id)
            this.status.setValue({kind: "conflict", device: null, at: null})
            return
        }
        if (queue.entries.length > 0) {this.flush().finally()}
        const meta = this.meta(uuid)
        if (meta.revision === null) {return}
        try {
            const remote = await this.#cloud.remoteProject(uuid)
            if (remote === null || remote.revision === undefined || remote.revision <= meta.revision) {return}
            if (this.status.getValue().kind === "saving") {return}
            this.status.setValue(this.#edits === null
                ? {kind: "remote-newer", device: remote.saved_by_device ?? null, revision: remote.revision}
                : {kind: "conflict", device: remote.saved_by_device ?? null, at: remote.updated_at})
        } catch (error) {
            if (SyncPlanner.classify(error, navigator.onLine) !== "network") {console.warn(error)}
        }
    }

    // the header chip: what clicking it does depends on the state
    async act(): Promise<void> {
        const status = this.status.getValue()
        if (status.kind === "conflict") {return this.resolveConflict()}
        if (status.kind === "remote-newer") {return this.openNewer()}
        if (status.kind === "queued") {return this.flush()}
        if (status.kind === "local" || status.kind === "dirty") {await this.save("manual")}
    }

    async openNewer(): Promise<void> {
        const uuid = this.#projectUuid()
        if (uuid === null) {return}
        const remote = await this.#cloud.remoteProject(uuid)
        if (remote === null) {return}
        const approved = await Dialogs.approve({headline: "Newer copy in the cloud",
            message: `This beat was saved${remote.saved_by_device ? ` on ${remote.saved_by_device}` : " on another device"} ` +
                `(${new Date(remote.updated_at).toLocaleString()}). Open that copy here?`, approveText: "Open newer copy"})
        if (!approved) {return}
        await this.openCloud(remote, remote.storage_path)
    }

    async resolveConflict(): Promise<void> {
        const uuid = this.#projectUuid()
        if (uuid === null) {return}
        const remote = await this.#cloud.remoteProject(uuid).catch(() => null)
        const where = remote?.saved_by_device ? `on ${remote.saved_by_device}` : "on another device"
        const when = remote !== null ? ` (${new Date(remote.updated_at).toLocaleString()})` : ""
        const choice = await Dialogs.choose<"cancel" | "theirs" | "mine">({
            headline: "This beat changed in two places",
            message: `It was saved ${where}${when} after the copy you are editing.\n\n` +
                "Keep mine: your version becomes the cloud copy. Theirs stays in Versions.\n" +
                "Use the cloud copy: opens theirs here. Yours is kept in Versions first.",
            choices: [{text: "Decide later", value: "cancel"}, {text: "Use the cloud copy", value: "theirs"},
                {text: "Keep mine", value: "mine"}]
        })
        const value = choice.unwrapOrNull()
        if (value === null || value === "cancel") {return}
        if (value === "mine") {
            await this.save(this.#conflictBytes?.kind === "auto" ? "manual" : this.#conflictBytes?.kind ?? "manual",
                this.#conflictBytes?.label ?? null, true)
            return
        }
        // keep ours as a named version, then make theirs current again and open it
        const saved = await this.save("manual", `My copy (${this.#device})`, true)
        if (saved === null || saved.status !== "saved" || remote === null || saved.legacy) {
            if (remote !== null) {await this.openCloud(remote, remote.storage_path)}
            return
        }
        const versions = await this.#cloud.listVersions(saved.project.id)
        const theirs = versions.find(version => version.revision === remote.revision)
        if (theirs === undefined) {return}
        await this.restore(theirs, saved.project.revision ?? null)
    }

    // make an old version current again and open it
    async restore(version: CloudVersion, baseRevision?: number | null): Promise<boolean> {
        const uuid = this.#projectUuid()
        const base = baseRevision !== undefined ? baseRevision : uuid === null ? null : this.meta(uuid).revision
        let outcome = await this.#cloud.restoreVersion(version.id, base, false, this.#device)
        if (outcome.status === "conflict") {
            const approved = await Dialogs.approve({headline: "Restore anyway?",
                message: "Someone saved this beat on another device a moment ago. Restoring keeps their save in Versions.",
                approveText: "Restore"})
            if (!approved) {return false}
            outcome = await this.#cloud.restoreVersion(version.id, null, true, this.#device)
        }
        if (outcome.status !== "saved") {return false}
        await this.openCloud(outcome.project, version.storage_path, true)
        return true
    }

    // open a cloud copy (current or a version) in place of the open project
    async openCloud(project: CloudProject, path: string, skipApproval = false): Promise<boolean> {
        const projects = this.#service.projectProfileService
        if (!skipApproval && this.#edits !== null && !await projects.approveLosingChanges()) {return false}
        this.status.setValue({kind: "saving", progress: 0.5})
        try {
            const buffer = await this.#cloud.downloadPath(path)
            const current = projects.getValue().map(({uuid}) => UUID.toString(uuid)).unwrapOrUndefined()
            if (current === project.project_uuid) {projects.setValue(Option.None)}
            const exclude = projects.getValue().map(({uuid}) => uuid).unwrapOrUndefined()
            const profile = await ProjectBundle.decode(this.#service, buffer, exclude)
            this.#conflictBytes = null
            this.status.setValue({kind: "off"})
            projects.setValue(Option.wrap(profile))
            this.adopt(project)
            return true
        } catch (error) {
            this.status.setValue({kind: "error", message: errorText(error)})
            throw error
        }
    }
}
