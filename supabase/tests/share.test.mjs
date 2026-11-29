// Integration test for version history, sync revisions and share links (20261129200000_drippy_share.sql).
//   SUPABASE_URL=… SUPABASE_ANON_KEY=… SUPABASE_SERVICE_ROLE_KEY=… node supabase/tests/collab.test.mjs
// The service-role key only creates three throwaway users; every check runs with the anon key + a user session.
import {createClient} from "@supabase/supabase-js"
import assert from "node:assert/strict"

const {SUPABASE_URL: url, SUPABASE_ANON_KEY: anonKey, SUPABASE_SERVICE_ROLE_KEY: serviceKey} = process.env
if (!url || !anonKey || !serviceKey) {throw new Error("Set SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY")}
const admin = createClient(url, serviceKey, {auth: {persistSession: false}})
const results = []
const check = async (name, fn) => {
    try {
        await fn()
        results.push(["ok", name])
    } catch (error) {
        results.push(["FAIL", name, error.message])
    }
}
const stamp = Date.now()
const makeUser = async label => {
    const email = `${label}-${stamp}@drippy.test`
    const password = `pw-${crypto.randomUUID()}`
    const {data, error} = await admin.auth.admin.createUser({email, password, email_confirm: true})
    if (error) {throw error}
    const client = createClient(url, anonKey, {auth: {persistSession: false}})
    const signIn = await client.auth.signInWithPassword({email, password})
    if (signIn.error) {throw signIn.error}
    return {id: data.user.id, client, token: signIn.data.session.access_token}
}
const owner = await makeUser("owner"), friend = await makeUser("friend")
const anon = createClient(url, anonKey, {auth: {persistSession: false}})
const uuid = crypto.randomUUID()
const bundle = n => new Blob([new Uint8Array(1024).fill(n)], {type: "application/zip"})
let stamp2 = 0
const upload = async (who, n = 1) => {
    const path = `${who.id}/${uuid}/v/${++stamp2}-${Date.now()}.odb`
    const {error} = await who.client.storage.from("projects").upload(path, bundle(n), {contentType: "application/zip"})
    if (error) {throw error}
    return path
}
const save = async (who, base, extra = {}) => {
    const path = extra.path ?? await upload(who)
    const {data, error} = await who.client.rpc("commit_project_save", {project_uuid: uuid, name: "Night Drive", bpm: 140,
        size_bytes: extra.size ?? 1024, path, base_revision: base, kind: extra.kind ?? "manual", label: extra.label ?? null,
        device: "test", force: extra.force ?? false})
    if (error) {throw error}
    return {...data, path}
}
const exists = async (who, path) => {
    const folder = path.split("/").slice(0, -1).join("/"), file = path.split("/").pop()
    const {data} = await who.client.storage.from("projects").list(folder, {search: file})
    return (data ?? []).some(entry => entry.name === file)
}
let first, project
await check("first cloud save is revision 1 with a version", async () => {
    first = await save(owner, null)
    assert.equal(first.conflict, false)
    assert.equal(first.project.revision, 1)
    project = first.project
    const {data} = await owner.client.from("project_versions").select("revision, kind").eq("project_id", project.id)
    assert.deepEqual(data, [{revision: 1, kind: "manual"}])
})
await check("saving on top of the latest revision moves it on", async () => {
    const second = await save(owner, 1)
    assert.equal(second.project.revision, 2)
})
await check("a stale save is a conflict and changes nothing", async () => {
    const stale = await save(owner, 1)
    assert.equal(stale.conflict, true)
    assert.equal(stale.revision, 2)
    assert.equal(stale.device, "test")
    const {data} = await owner.client.from("projects").select("revision").eq("id", project.id).single()
    assert.equal(data.revision, 2)
})
await check("force (keep mine) saves over a conflict as a new revision", async () => {
    const forced = await save(owner, 1, {force: true})
    assert.equal(forced.project.revision, 3)
})
await check("bundle paths must be in your own folder, under that project", async () => {
    const theirs = await owner.client.rpc("commit_project_save", {project_uuid: uuid, name: "x", bpm: 1, size_bytes: 1,
        path: `${friend.id}/${uuid}/v/x.odb`, base_revision: 3})
    assert.match(theirs.error?.message ?? "", /bundle path/)
    const other = await owner.client.rpc("commit_project_save", {project_uuid: uuid, name: "x", bpm: 1, size_bytes: 1,
        path: `${owner.id}/${crypto.randomUUID()}/v/x.odb`, base_revision: 3})
    assert.match(other.error?.message ?? "", /bundle path/)
})
await check("guests cannot save; others cannot see, restore or rename your versions", async () => {
    const guest = await anon.rpc("commit_project_save", {project_uuid: uuid, name: "x", bpm: 1, size_bytes: 1, path: "a/b", base_revision: null})
    assert.notEqual(guest.error, null)
    const {data} = await friend.client.from("project_versions").select("id")
    assert.equal(data.length, 0)
    const {data: mine} = await owner.client.from("project_versions").select("id").eq("revision", 1).single()
    const restore = await friend.client.rpc("restore_project_version", {version: mine.id, base_revision: 3})
    assert.match(restore.error?.message ?? "", /not found/)
    const rename = await friend.client.from("project_versions").update({label: "pwned"}).eq("id", mine.id).select()
    assert.equal(rename.data?.length ?? 0, 0)
})
await check("owners name a version; nothing else about it can change", async () => {
    const {data: v} = await owner.client.from("project_versions").select("id").eq("revision", 2).single()
    const named = await owner.client.from("project_versions").update({label: "Hook idea"}).eq("id", v.id).select("label").single()
    assert.equal(named.data.label, "Hook idea")
    const moved = await owner.client.from("project_versions").update({storage_path: `${owner.id}/evil.odb`}).eq("id", v.id)
    assert.notEqual(moved.error, null)
})
await check("restore makes an old version the newest revision (shares its file)", async () => {
    const {data: v1} = await owner.client.from("project_versions").select("id, storage_path").eq("revision", 1).single()
    const stale = await owner.client.rpc("restore_project_version", {version: v1.id, base_revision: 2})
    assert.equal(stale.data.conflict, true)
    const {data, error} = await owner.client.rpc("restore_project_version", {version: v1.id, base_revision: 3, device: "test"})
    assert.equal(error, null)
    assert.equal(data.project.revision, 4)
    assert.equal(data.project.storage_path, v1.storage_path)
    assert.equal(data.restored_revision, 1)
})
await check("pruning keeps the newest 5 autosaves and deletes only unreferenced files", async () => {
    let revision = 4
    const autos = []
    for (let i = 0; i < 8; i++) {
        const result = await save(owner, revision, {kind: "auto"})
        revision = result.project.revision
        autos.push(result)
        for (const path of result.pruned) {await owner.client.storage.from("projects").remove([path])}
    }
    const {data} = await owner.client.from("project_versions").select("revision, kind").eq("project_id", project.id).eq("kind", "auto")
    assert.equal(data.length, 5)
    const pruned = autos.flatMap(result => result.pruned)
    assert.equal(pruned.length, 3)
    assert.ok(pruned.every(path => autos.slice(0, 3).some(result => result.path === path)))
    // version 1's file is still used by the restore (revision 4)
    const {data: v1} = await owner.client.from("project_versions").select("storage_path").eq("revision", 1).single()
    assert.ok(await exists(owner, v1.storage_path))
    project = autos.at(-1).project
})
await check("the storage budget drops the oldest versions, never the current one", async () => {
    const big = await save(owner, project.revision, {size: 200 * 1024 * 1024})
    const bigger = await save(owner, big.project.revision, {size: 200 * 1024 * 1024})
    assert.ok(bigger.pruned.length >= 1, JSON.stringify(bigger.pruned))
    const {data} = await owner.client.from("project_versions").select("revision, size_bytes").eq("project_id", project.id)
    const total = data.reduce((sum, v) => sum + v.size_bytes, 0)
    assert.ok(total <= 300 * 1024 * 1024 + 1024 * 20, `total ${total}`)
    assert.ok(data.some(v => v.revision === bigger.project.revision))
    project = bigger.project
})
await check("the pre-history bundle (<owner>/<uuid>.odb) is pruned on the first versioned save", async () => {
    const legacyUuid = crypto.randomUUID(), legacyPath = `${owner.id}/${legacyUuid}.odb`
    await owner.client.storage.from("projects").upload(legacyPath, bundle(9))
    const row = await owner.client.from("projects").insert({owner: owner.id, project_uuid: legacyUuid, name: "Old",
        size_bytes: 1024, storage_path: legacyPath}).select("revision").single()
    assert.equal(row.error, null)
    const path = `${owner.id}/${legacyUuid}/v/1.odb`
    await owner.client.storage.from("projects").upload(path, bundle(1))
    const {data, error} = await owner.client.rpc("commit_project_save", {project_uuid: legacyUuid, name: "Old", bpm: 90,
        size_bytes: 1024, path, base_revision: 0})
    assert.equal(error, null)
    assert.deepEqual(data.pruned, [legacyPath])
})

// ── shares and comments ─────────────────────────────────────────────────────────────────────────────
let share
const preview = new Blob([new Uint8Array(2048).fill(3)], {type: "audio/mpeg"})
await check("owner uploads a preview and creates a share; the token is minted", async () => {
    const tmp = crypto.randomUUID().replaceAll("-", "")
    const path = `${owner.id}/${tmp}/preview.mp3`
    const up = await owner.client.storage.from("shares").upload(path, preview, {contentType: "audio/mpeg"})
    assert.equal(up.error, null)
    const {data, error} = await owner.client.from("shares").insert({project_id: project.id, project_uuid: uuid,
        title: "Night Drive", artist: "Owner", bpm: 140, duration: 92.5, audio_path: path, audio_type: "audio/mpeg",
        audio_bytes: 2048, peaks: [0.1, 0.5, 0.9], revision: project.revision}).select().single()
    assert.equal(error, null)
    assert.match(data.token, /^[0-9a-f]{32}$/)
    share = data
})
await check("the token cannot be changed", async () => {
    const {error} = await owner.client.from("shares").update({token: "f".repeat(32)}).eq("id", share.id)
    assert.notEqual(error, null)
})
await check("nobody else can list shares; the listen page reads one by its token, without ids", async () => {
    const {data: listed} = await friend.client.from("shares").select("id")
    assert.equal(listed.length, 0)
    const {data: anonListed} = await anon.from("shares").select("id")
    assert.equal(anonListed?.length ?? 0, 0)
    const {data} = await anon.rpc("get_share", {share_token: share.token})
    assert.equal(data.title, "Night Drive")
    assert.equal(data.duration, 92.5)
    assert.equal(data.owner, undefined)
    assert.equal(data.project_id, undefined)
    const {data: wrong} = await anon.rpc("get_share", {share_token: "0".repeat(32)})
    assert.equal(wrong, null)
})
await check("anyone with the link plays the preview; nobody else can upload there", async () => {
    const {data} = anon.storage.from("shares").getPublicUrl(share.audio_path)
    const response = await fetch(data.publicUrl)
    assert.equal(response.status, 200)
    assert.equal((await response.arrayBuffer()).byteLength, 2048)
    const intrude = await friend.client.storage.from("shares").upload(`${owner.id}/x/preview.mp3`, preview, {contentType: "audio/mpeg"})
    assert.notEqual(intrude.error, null)
    const guest = await anon.storage.from("shares").upload(`${owner.id}/y/preview.mp3`, preview, {contentType: "audio/mpeg"})
    assert.notEqual(guest.error, null)
})
let friendComment
await check("friends (signed in or not) comment at a time; it is clamped to the song", async () => {
    const a = await anon.rpc("add_share_comment", {share_token: share.token, author_name: "Maya", body: "this drop 🔥", at_seconds: 31.2})
    assert.equal(a.error, null)
    assert.equal(a.data.mine, false)
    const b = await friend.client.rpc("add_share_comment", {share_token: share.token, author_name: "Jay", body: "kick too loud", at_seconds: 999})
    assert.equal(b.error, null)
    assert.equal(b.data.at_seconds, 92.5)
    friendComment = b.data
    const empty = await anon.rpc("add_share_comment", {share_token: share.token, author_name: "x", body: "   ", at_seconds: 1})
    assert.notEqual(empty.error, null)
    const {data} = await friend.client.rpc("get_share", {share_token: share.token})
    assert.deepEqual(data.comments.map(c => [c.author_name, c.mine]), [["Maya", false], ["Jay", true]])
})
await check("the owner reads all comments and resolves; authors see only their own", async () => {
    const {data} = await owner.client.from("share_comments").select("body, at_seconds").eq("share_id", share.id).order("at_seconds")
    assert.equal(data.length, 2)
    const {data: theirs} = await friend.client.from("share_comments").select("id")
    assert.deepEqual(theirs.map(c => c.id), [friendComment.id]) // their own only
    const byFriend = await friend.client.from("share_comments").update({resolved: true}).eq("id", friendComment.id).select()
    assert.equal(byFriend.data?.length ?? 0, 0)
    const resolved = await owner.client.from("share_comments").update({resolved: true}).eq("id", friendComment.id).select("resolved").single()
    assert.equal(resolved.data.resolved, true)
    const edit = await owner.client.from("share_comments").update({body: "edited"}).eq("id", friendComment.id)
    assert.notEqual(edit.error, null)
})
await check("signed-in authors delete their own comment; guests cannot delete", async () => {
    const {data: all} = await owner.client.from("share_comments").select("id, author_name").eq("share_id", share.id)
    const maya = all.find(c => c.author_name === "Maya")
    const byAnon = await anon.from("share_comments").delete().eq("id", maya.id).select()
    assert.equal(byAnon.data?.length ?? 0, 0)
    const own = await friend.client.from("share_comments").delete().eq("id", friendComment.id).select()
    assert.equal(own.data.length, 1)
})
await check("comments can be turned off; the burst limit holds", async () => {
    await owner.client.from("shares").update({allow_comments: false}).eq("id", share.id)
    const off = await anon.rpc("add_share_comment", {share_token: share.token, author_name: "x", body: "y", at_seconds: 1})
    assert.match(off.error?.message ?? "", /turned off/)
    await owner.client.from("shares").update({allow_comments: true}).eq("id", share.id)
    let limited = null
    for (let i = 0; i < 22 && limited === null; i++) {
        const r = await anon.rpc("add_share_comment", {share_token: share.token, author_name: "spam", body: `#${i}`, at_seconds: i})
        if (r.error) {limited = r.error.message}
    }
    assert.match(limited ?? "", /try again in a minute/)
})
await check("at most 20 share links per user", async () => {
    let refused = null
    for (let i = 0; i < 21 && refused === null; i++) {
        const r = await owner.client.from("shares").insert({title: `t${i}`, duration: 1, audio_path: `${owner.id}/z${i}/p.mp3`,
            audio_type: "audio/mpeg"})
        if (r.error) {refused = r.error.message}
    }
    assert.match(refused ?? "", /20 share links/)
})
await check("deleting the cloud project keeps the share (preview stays playable) but drops its versions", async () => {
    await owner.client.from("projects").delete().eq("id", project.id)
    const {data} = await owner.client.from("project_versions").select("id").eq("project_id", project.id)
    assert.equal(data.length, 0)
    const {data: still} = await anon.rpc("get_share", {share_token: share.token})
    assert.equal(still.title, "Night Drive")
})

for (const who of [owner, friend]) {
    for (const bucket of ["projects", "shares"]) {
        const {data: folders} = await admin.storage.from(bucket).list(who.id, {limit: 1000})
        for (const folder of folders ?? []) {
            const {data: files} = await admin.storage.from(bucket).list(`${who.id}/${folder.name}`, {limit: 1000})
            await admin.storage.from(bucket).remove((files ?? []).map(f => `${who.id}/${folder.name}/${f.name}`))
        }
    }
}
for (const id of [owner.id, friend.id]) {await admin.auth.admin.deleteUser(id)}
for (const [status, name, detail] of results) {console.log(`${status === "ok" ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`)}
const failed = results.filter(([status]) => status !== "ok").length
console.log(failed === 0 ? `ALL ${results.length} SHARE SCHEMA CHECKS PASSED` : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
