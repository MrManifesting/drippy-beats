import {DefaultObservableValue, Option, Progress, UUID} from "@opendaw/lib-std"
import {AudioData, WavFile} from "@opendaw/lib-dsp"
import {MixdownSection, ProjectProfile} from "@opendaw/studio-core"
import {Promises} from "@opendaw/lib-runtime"
import {Mixdowns} from "@/service/Mixdowns"
import {DrippyCloud} from "../DrippyCloud"
import {ShareMath} from "./ShareMath"

export type Share = {
    readonly id: string
    readonly token: string
    readonly project_id: string | null
    readonly project_uuid: string | null
    readonly title: string
    readonly artist: string | null
    readonly bpm: number | null
    readonly duration: number
    readonly audio_path: string
    readonly audio_type: string
    readonly audio_bytes: number
    readonly allow_comments: boolean
    readonly revision: number | null
    readonly created_at: string
    readonly updated_at: string
}

export type ShareComment = {
    readonly id: string
    readonly share_id: string
    readonly author_name: string
    readonly body: string
    readonly at_seconds: number
    readonly resolved: boolean
    readonly created_at: string
}

export type Preview = { readonly bytes: ArrayBuffer, readonly type: string, readonly duration: number, readonly peaks: ReadonlyArray<number> }

const Bucket = "shares"
const Columns = "id, token, project_id, project_uuid, title, artist, bpm, duration, audio_path, audio_type, audio_bytes, " +
    "allow_comments, revision, created_at, updated_at"

// Share links: a bounced MP3 preview in the public `shares` bucket plus a row in public.shares; friends open
// listen.html?s=<token>, play it and leave comments pinned to times (supabase/migrations/20261129200000_drippy_share.sql).
export namespace DrippyShare {
    export const MaxSeconds = 1800
    export const MaxBytes = 15 * 1024 * 1024

    export const link = (token: string): string =>
        new URL(`${import.meta.env.BASE_URL}listen.html?s=${token}`, location.origin).toString()

    const client = () => {
        const value = DrippyCloud.get().client
        if (value === null) {throw new Error("Drippy Cloud is not configured")}
        return value
    }
    const userId = (): string => {
        const state = DrippyCloud.get().state.getValue()
        if (state.status !== "signed-in") {throw new Error("Sign in first")}
        return state.userId
    }

    // renders the whole song (from bar 1) and encodes a 128 kbps MP3; Opus or WAV when FFmpeg cannot load
    export const renderPreview = async (profile: ProjectProfile, progress: Progress.Handler, signal: AbortSignal): Promise<Preview> => {
        const [renderProgress, encodeProgress] = Progress.splitWithWeights(progress, [0.7, 0.3])
        const project = profile.project.copy()
        const section = MixdownSection.find(MixdownSection.collect(project), "song")
        const value = new DefaultObservableValue(0)
        const subscription = value.subscribe(owner => renderProgress(owner.getValue()))
        let audio: AudioData
        try {
            audio = await Mixdowns.render(project, Option.None, section, value, signal, 44_100)
        } finally {
            subscription.terminate()
        }
        const duration = audio.numberOfFrames / audio.sampleRate
        if (duration > MaxSeconds) {throw new Error("Previews can be up to 30 minutes long.")}
        if (duration < 0.25) {throw new Error("The beat is silent or empty, add something first.")}
        const peaks = ShareMath.peaks(audio.frames, audio.numberOfFrames, 600)
        const wav = WavFile.encodeFloats(audio)
        const mp3 = await Promises.tryCatch((async () => {
            const {FFmpegWorker} = await Promises.guardedRetry(() => import("@opendaw/studio-core/FFmpegWorker"), (_, count) => count < 3)
            const ffmpeg = await FFmpegWorker.load()
            return ffmpeg.mp3Converter().convert(new Blob([wav]), encodeProgress, {bitrate: "128k"})
        })())
        if (mp3.status === "resolved") {return {bytes: mp3.value, type: "audio/mpeg", duration, peaks}}
        console.warn("Share preview: MP3 encoder unavailable, sending WAV", mp3.error)
        const mono = ShareMath.downmixHalf(audio.frames, audio.numberOfFrames)
        const small = ShareMath.toWav16([mono], mono.length, audio.sampleRate / 2)
        return {bytes: small, type: "audio/wav", duration, peaks}
    }

    export const forProject = async (projectUuid: string): Promise<Share | null> => {
        const {data, error} = await client().from("shares").select(Columns).eq("owner", userId()).eq("project_uuid", projectUuid)
            .order("created_at", {ascending: false}).limit(1).maybeSingle()
        if (error !== null) {throw error}
        return data as unknown as Share | null
    }

    export const list = async (): Promise<ReadonlyArray<Share>> => {
        const {data, error} = await client().from("shares").select(Columns).eq("owner", userId()).order("updated_at", {ascending: false})
        if (error !== null) {throw error}
        return data as unknown as ReadonlyArray<Share>
    }

    // creates the share link for the project, or puts a fresh preview behind the existing one (same link)
    export const publish = async (profile: ProjectProfile, preview: Preview, options: {
        title: string, artist: string | null, allowComments: boolean, projectId: string | null, revision: number | null
    }): Promise<Share> => {
        if (preview.bytes.byteLength > MaxBytes) {throw new Error("The preview is over 15 MB. Shorten the song first.")}
        const owner = userId()
        const projectUuid = UUID.toString(profile.uuid)
        const extension = preview.type === "audio/mpeg" ? "mp3" : preview.type === "audio/wav" ? "wav" : "ogg"
        const fields = {
            project_id: options.projectId, project_uuid: projectUuid, title: options.title.trim().slice(0, 120) || "Untitled",
            artist: options.artist?.slice(0, 40) ?? null, bpm: profile.project.timelineBox.bpm.getValue(),
            duration: Math.min(MaxSeconds, preview.duration), audio_type: preview.type, audio_bytes: preview.bytes.byteLength,
            peaks: preview.peaks.map(value => Math.round(value * 1000) / 1000), allow_comments: options.allowComments,
            revision: options.revision
        }
        let share = await forProject(projectUuid)
        if (share === null) {
            const {data, error} = await client().from("shares")
                .insert({...fields, audio_path: `${owner}/pending/preview.${extension}`}).select(Columns).single()
            if (error !== null) {throw error}
            share = data as unknown as Share
        }
        // a new file name each time: the public CDN caches previews
        const path = `${owner}/${share.token}/preview-${Date.now().toString(36)}.${extension}`
        const upload = await client().storage.from(Bucket).upload(path, new Blob([preview.bytes], {type: preview.type}),
            {contentType: preview.type, upsert: false, cacheControl: "3600"})
        if (upload.error !== null) {throw upload.error}
        const previous = share.audio_path
        const {data, error} = await client().from("shares").update({...fields, audio_path: path}).eq("id", share.id).select(Columns).single()
        if (error !== null) {throw error}
        if (previous !== path && !previous.includes("/pending/")) {client().storage.from(Bucket).remove([previous]).then(() => {}, () => {})}
        return data as unknown as Share
    }

    export const update = async (share: Share, changes: Partial<Pick<Share, "title" | "allow_comments">>): Promise<Share> => {
        const {data, error} = await client().from("shares").update(changes).eq("id", share.id).select(Columns).single()
        if (error !== null) {throw error}
        return data as unknown as Share
    }

    export const remove = async (share: Share): Promise<void> => {
        const owner = userId()
        const {data: files} = await client().storage.from(Bucket).list(`${owner}/${share.token}`)
        const paths = (files ?? []).map(file => `${owner}/${share.token}/${file.name}`)
        if (!paths.includes(share.audio_path)) {paths.push(share.audio_path)}
        await client().storage.from(Bucket).remove(paths)
        const {error} = await client().from("shares").delete().eq("id", share.id)
        if (error !== null) {throw error}
    }

    export const comments = async (shareId: string): Promise<ReadonlyArray<ShareComment>> => {
        const {data, error} = await client().from("share_comments")
            .select("id, share_id, author_name, body, at_seconds, resolved, created_at").eq("share_id", shareId)
            .order("at_seconds", {ascending: true})
        if (error !== null) {throw error}
        return data as ReadonlyArray<ShareComment>
    }

    export const resolve = async (comment: ShareComment, resolved: boolean): Promise<void> => {
        const {error} = await client().from("share_comments").update({resolved}).eq("id", comment.id)
        if (error !== null) {throw error}
    }

    export const deleteComment = async (comment: ShareComment): Promise<void> => {
        const {error} = await client().from("share_comments").delete().eq("id", comment.id)
        if (error !== null) {throw error}
    }

    // the owner answers on the listen page too (as a regular comment with their name)
    export const reply = async (share: Share, name: string, body: string, atSeconds: number): Promise<void> => {
        const {error} = await client().rpc("add_share_comment", {share_token: share.token, author_name: name, body, at_seconds: atSeconds})
        if (error !== null) {throw error}
    }
}
