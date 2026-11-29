import type {Session, SupabaseClient} from "@supabase/supabase-js"
import {DefaultObservableValue, Progress, UUID} from "@opendaw/lib-std"
import {ProjectBundle, ProjectProfile} from "@opendaw/studio-core"
import {RouteLocation} from "@opendaw/lib-jsx"
import {CloudConfig, CloudSettings} from "./CloudConfig"
import {SyncPlanner} from "./sync/SyncPlanner"

export type CloudProfile = {
    readonly id: string
    readonly display_name: string
    readonly color: string
}

export type CloudProject = {
    readonly id: string
    readonly project_uuid: string
    readonly name: string
    readonly bpm: number | null
    readonly size_bytes: number
    readonly storage_path: string
    readonly updated_at: string
    readonly revision?: number                 // missing before the share/versions migration
    readonly saved_by_device?: string | null
}

export type CloudVersion = {
    readonly id: string
    readonly project_id: string
    readonly revision: number
    readonly kind: SyncPlanner.SaveKind
    readonly label: string | null
    readonly name: string
    readonly bpm: number | null
    readonly size_bytes: number
    readonly storage_path: string
    readonly device: string | null
    readonly created_at: string
}

export type SaveOutcome =
    | { readonly status: "saved", readonly project: CloudProject, readonly versionId: string | null, readonly legacy: boolean }
    | { readonly status: "conflict", readonly revision: number, readonly device: string | null, readonly at: string | null }

export type SaveRequest = {
    readonly projectUuid: string
    readonly name: string
    readonly bpm: number | null
    readonly bytes: ArrayBuffer
    readonly kind: SyncPlanner.SaveKind
    readonly label: string | null
    readonly baseRevision: number | null
    readonly force?: boolean
    readonly device?: string
}

export type CloudState =
    | { readonly status: "loading" }
    | { readonly status: "off" }                       // no Supabase configured: guest mode
    | { readonly status: "signed-out" }
    | { readonly status: "signed-in", readonly userId: string, readonly email: string, readonly profile: CloudProfile }

const ProfileColors = ["#59d38a", "#61afef", "#e06c75", "#e5c07b", "#c678dd", "#56b6c2", "#d19a66", "#ff79c6"]
export const Bucket = "projects"

// Accounts, display names and cloud projects on Supabase. Everything goes through the anon key plus the
// signed-in user's JWT, so row-level security decides what a user can touch.
export class DrippyCloud {
    static #instance: DrippyCloud | null = null
    static get(): DrippyCloud {return DrippyCloud.#instance ??= new DrippyCloud()}

    readonly state = new DefaultObservableValue<CloudState>({status: "loading"})
    #client: SupabaseClient | null = null
    #settings: CloudSettings | null = null
    #ready: Promise<void> | null = null

    private constructor() {}

    get settings(): CloudSettings | null {return this.#settings}
    get client(): SupabaseClient | null {return this.#client}
    get signedIn(): boolean {return this.state.getValue().status === "signed-in"}

    // where magic links and Google send the browser back to: the app root on this origin (keeping a ?room= invite)
    static redirectUrl(): string {
        const room = new URLSearchParams(location.search).get("room")
        return room === null ? RouteLocation.toUrl("/") : `${RouteLocation.toUrl("/")}?room=${encodeURIComponent(room)}`
    }

    init(): Promise<void> {
        return this.#ready ??= (async () => {
            const settings = await CloudConfig.load()
            this.#settings = settings
            if (settings === null) {
                this.state.setValue({status: "off"})
                return
            }
            const {createClient} = await import("@supabase/supabase-js")
            const client = createClient(settings.supabaseUrl, settings.supabaseAnonKey, {
                auth: {flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true,
                    storageKey: "drippy-beats-auth"}
            })
            this.#client = client
            client.auth.onAuthStateChange((_event, session) => {
                // never await Supabase calls inside this callback (it holds the auth lock)
                setTimeout(() => this.#applySession(session), 0)
            })
            const {data} = await client.auth.getSession()
            DrippyCloud.#cleanAuthParams()
            await this.#applySession(data.session)
        })()
    }

    // after a magic link or Google sign-in, drop ?code= / error params from the address bar (keeps ?room=)
    static #cleanAuthParams(): void {
        const url = new URL(location.href)
        const keys = ["code", "error", "error_code", "error_description"]
        if (!keys.some(key => url.searchParams.has(key))) {return}
        keys.forEach(key => url.searchParams.delete(key))
        history.replaceState(history.state, "", url.toString())
    }

    async #applySession(session: Session | null): Promise<void> {
        const client = this.#client
        if (client === null) {return}
        if (session === null) {
            this.state.setValue({status: "signed-out"})
            return
        }
        const current = this.state.getValue()
        if (current.status === "signed-in" && current.userId === session.user.id) {return}
        const profile = await this.#loadProfile(session.user.id, session.user.email ?? "")
        this.state.setValue({status: "signed-in", userId: session.user.id, email: session.user.email ?? "", profile})
        // the openDAW room dialog and Freestyle use this name too
        localStorage.setItem("opendaw:user:name", profile.display_name)
        localStorage.setItem("opendaw:user:color", profile.color)
    }

    async #loadProfile(userId: string, email: string): Promise<CloudProfile> {
        const client = this.#client!
        const {data} = await client.from("profiles").select("id, display_name, color").eq("id", userId).maybeSingle()
        if (data !== null) {return data as CloudProfile}
        // the sign-up trigger normally creates it; this covers accounts made before the migration
        const fallback = {id: userId, display_name: (email.split("@")[0] || "Drippy friend").slice(0, 40),
            color: ProfileColors[Math.floor(Math.random() * ProfileColors.length)]}
        const {data: created} = await client.from("profiles").upsert(fallback).select("id, display_name, color").maybeSingle()
        return (created ?? fallback) as CloudProfile
    }

    #require(): SupabaseClient {
        if (this.#client === null) {throw new Error("Drippy Cloud is not configured")}
        return this.#client
    }

    #user(): { userId: string, profile: CloudProfile } {
        const state = this.state.getValue()
        if (state.status !== "signed-in") {throw new Error("Sign in first")}
        return state
    }

    async signInWithEmail(email: string): Promise<void> {
        const {error} = await this.#require().auth.signInWithOtp({
            email: email.trim(), options: {emailRedirectTo: DrippyCloud.redirectUrl(), shouldCreateUser: true}
        })
        if (error !== null) {throw error}
    }

    async signInWithGoogle(): Promise<void> {
        const {error} = await this.#require().auth.signInWithOAuth({
            provider: "google", options: {redirectTo: DrippyCloud.redirectUrl()}
        })
        if (error !== null) {throw error}
    }

    async signOut(): Promise<void> {
        await this.#require().auth.signOut()
        this.state.setValue({status: "signed-out"})
    }

    async updateProfile(changes: { display_name?: string, color?: string }): Promise<CloudProfile> {
        const {userId} = this.#user()
        const update: Record<string, string> = {}
        if (changes.display_name !== undefined) {update.display_name = changes.display_name.trim().slice(0, 40)}
        if (changes.color !== undefined) {update.color = changes.color}
        const {data, error} = await this.#require().from("profiles").update(update).eq("id", userId)
            .select("id, display_name, color").single()
        if (error !== null) {throw error}
        const state = this.state.getValue()
        if (state.status === "signed-in") {this.state.setValue({...state, profile: data as CloudProfile})}
        localStorage.setItem("opendaw:user:name", (data as CloudProfile).display_name)
        localStorage.setItem("opendaw:user:color", (data as CloudProfile).color)
        return data as CloudProfile
    }

    // false once the database answers that version history (20261129200000_drippy_share.sql) is not there
    #hasHistory: boolean | null = null
    get hasHistory(): boolean | null {return this.#hasHistory}

    async listProjects(): Promise<ReadonlyArray<CloudProject>> {
        const base = "id, project_uuid, name, bpm, size_bytes, storage_path, updated_at"
        const query = (columns: string) => this.#require().from("projects").select(columns).order("updated_at", {ascending: false})
        if (this.#hasHistory !== false) {
            const {data, error} = await query(`${base}, revision, saved_by_device`)
            if (error === null) {
                this.#hasHistory = true
                return data as unknown as ReadonlyArray<CloudProject>
            }
            if (SyncPlanner.classify(error) !== "schema") {throw error}
            this.#hasHistory = false
        }
        const {data, error} = await query(base)
        if (error !== null) {throw error}
        return data as unknown as ReadonlyArray<CloudProject>
    }

    // the cloud's current revision of one project (null when it is not in the cloud)
    async remoteProject(projectUuid: string): Promise<CloudProject | null> {
        const {userId} = this.#user()
        const columns = this.#hasHistory === false ? "id, project_uuid, name, bpm, size_bytes, storage_path, updated_at"
            : "id, project_uuid, name, bpm, size_bytes, storage_path, updated_at, revision, saved_by_device"
        const {data, error} = await this.#require().from("projects").select(columns)
            .eq("owner", userId).eq("project_uuid", projectUuid).maybeSingle()
        if (error !== null) {
            if (SyncPlanner.classify(error) === "schema" && this.#hasHistory !== false) {
                this.#hasHistory = false
                return this.remoteProject(projectUuid)
            }
            throw error
        }
        return data as unknown as CloudProject | null
    }

    // A save with history: upload the bundle as a new version file, then commit it as the next revision, unless
    // another device saved in between (conflict: the upload is removed again). Without the migration it falls back
    // to the old single-file save.
    async commitSave(request: SaveRequest, progress: Progress.Handler = Progress.Empty): Promise<SaveOutcome> {
        const {userId} = this.#user()
        const client = this.#require()
        if (this.#hasHistory === false) {return this.#legacySave(request)}
        const path = SyncPlanner.versionPath(userId, request.projectUuid, (request.baseRevision ?? 0) + 1, Date.now())
        progress(0.1)
        const upload = await client.storage.from(Bucket).upload(path, new Blob([request.bytes], {type: "application/zip"}),
            {upsert: false, contentType: "application/zip", cacheControl: "0"})
        if (upload.error !== null) {throw upload.error}
        progress(0.85)
        const {data, error} = await client.rpc("commit_project_save", {
            project_uuid: request.projectUuid, name: request.name || "Untitled", bpm: request.bpm, size_bytes: request.bytes.byteLength,
            path, base_revision: request.baseRevision, kind: request.kind, label: request.label, device: request.device ?? null,
            force: request.force ?? false
        })
        if (error !== null) {
            await client.storage.from(Bucket).remove([path]).catch(() => {})
            if (SyncPlanner.classify(error) === "schema") {
                this.#hasHistory = false
                return this.#legacySave(request)
            }
            throw error
        }
        this.#hasHistory = true
        progress(1)
        const result = data as { conflict: boolean, revision?: number, device?: string | null, updated_at?: string | null,
            version?: string, pruned?: ReadonlyArray<string>, project?: CloudProject }
        if (result.conflict) {
            await client.storage.from(Bucket).remove([path]).catch(() => {})
            return {status: "conflict", revision: result.revision ?? 0, device: result.device ?? null, at: result.updated_at ?? null}
        }
        this.#removeFiles(result.pruned ?? [])
        return {status: "saved", project: result.project!, versionId: result.version ?? null, legacy: false}
    }

    async #legacySave(request: SaveRequest): Promise<SaveOutcome> {
        const {userId} = this.#user()
        const client = this.#require()
        const path = `${userId}/${request.projectUuid}.odb`
        const upload = await client.storage.from(Bucket).upload(path, new Blob([request.bytes], {type: "application/zip"}),
            {upsert: true, contentType: "application/zip", cacheControl: "0"})
        if (upload.error !== null) {throw upload.error}
        const {data, error} = await client.from("projects").upsert({
            owner: userId, project_uuid: request.projectUuid, name: request.name || "Untitled", bpm: request.bpm,
            size_bytes: request.bytes.byteLength, storage_path: path
        }, {onConflict: "owner,project_uuid"}).select("id, project_uuid, name, bpm, size_bytes, storage_path, updated_at").single()
        if (error !== null) {throw error}
        return {status: "saved", project: data as CloudProject, versionId: null, legacy: true}
    }

    #removeFiles(paths: ReadonlyArray<string>): void {
        if (paths.length === 0) {return}
        this.#require().storage.from(Bucket).remove([...paths]).then(({error}) => {
            if (error !== null) {console.warn("Drippy Cloud: could not remove pruned versions", error.message)}
        }, () => {})
    }

    async listVersions(projectId: string): Promise<ReadonlyArray<CloudVersion>> {
        const {data, error} = await this.#require().from("project_versions")
            .select("id, project_id, revision, kind, label, name, bpm, size_bytes, storage_path, device, created_at")
            .eq("project_id", projectId).order("revision", {ascending: false})
        if (error !== null) {
            if (SyncPlanner.classify(error) === "schema") {this.#hasHistory = false}
            throw error
        }
        return data as ReadonlyArray<CloudVersion>
    }

    async restoreVersion(versionId: string, baseRevision: number | null, force: boolean, device?: string): Promise<SaveOutcome> {
        const client = this.#require()
        const {data, error} = await client.rpc("restore_project_version", {version: versionId, base_revision: baseRevision,
            device: device ?? null, force})
        if (error !== null) {throw error}
        const result = data as { conflict: boolean, revision?: number, device?: string | null, updated_at?: string | null,
            version?: string, pruned?: ReadonlyArray<string>, project?: CloudProject }
        if (result.conflict) {return {status: "conflict", revision: result.revision ?? 0, device: result.device ?? null, at: result.updated_at ?? null}}
        this.#removeFiles(result.pruned ?? [])
        return {status: "saved", project: result.project!, versionId: result.version ?? null, legacy: false}
    }

    async labelVersion(versionId: string, label: string | null): Promise<void> {
        const {error} = await this.#require().from("project_versions").update({label: label?.trim() || null}).eq("id", versionId)
        if (error !== null) {throw error}
    }

    async downloadPath(path: string): Promise<ArrayBuffer> {
        const {data, error} = await this.#require().storage.from(Bucket).download(path)
        if (error !== null) {throw error}
        return data.arrayBuffer()
    }

    // Saves the open project (with its samples, as an .odb bundle) to <user>/<project uuid>.odb and records it.
    // Saving the same project again replaces the cloud copy.
    async saveProject(profile: ProjectProfile, progress: Progress.Handler = Progress.Empty): Promise<CloudProject> {
        const {userId} = this.#user()
        const client = this.#require()
        const projectUuid = UUID.toString(profile.uuid)
        const bundle = await ProjectBundle.encode(profile, progress)
        const path = `${userId}/${projectUuid}.odb`
        const upload = await client.storage.from(Bucket).upload(path, new Blob([bundle], {type: "application/zip"}),
            {upsert: true, contentType: "application/zip", cacheControl: "0"})
        if (upload.error !== null) {throw upload.error}
        const {data, error} = await client.from("projects").upsert({
            owner: userId, project_uuid: projectUuid, name: profile.meta.name || "Untitled",
            bpm: profile.project.timelineBox.bpm.getValue(), size_bytes: bundle.byteLength, storage_path: path
        }, {onConflict: "owner,project_uuid"}).select("id, project_uuid, name, bpm, size_bytes, storage_path, updated_at").single()
        if (error !== null) {throw error}
        return data as CloudProject
    }

    async downloadProject(project: CloudProject): Promise<ArrayBuffer> {
        const {data, error} = await this.#require().storage.from(Bucket).download(project.storage_path)
        if (error !== null) {throw error}
        return data.arrayBuffer()
    }

    async deleteProject(project: CloudProject): Promise<void> {
        const client = this.#require()
        const paths = new Set([project.storage_path])
        if (this.#hasHistory !== false) {
            const {data} = await client.from("project_versions").select("storage_path").eq("project_id", project.id)
            for (const version of (data ?? []) as ReadonlyArray<{ storage_path: string }>) {paths.add(version.storage_path)}
        }
        const removed = await client.storage.from(Bucket).remove([...paths])
        if (removed.error !== null) {throw removed.error}
        const {error} = await client.from("projects").delete().eq("id", project.id)
        if (error !== null) {throw error}
    }
}
