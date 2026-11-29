// Integration test for the Drippy Cloud schema against a Supabase stack (local: `supabase start`).
//   SUPABASE_URL=… SUPABASE_ANON_KEY=… SUPABASE_SERVICE_ROLE_KEY=… node supabase/tests/cloud.test.mjs
// The service-role key is only used here to create two throwaway test users; the checks themselves run with
// the anon key + each user's session, exactly like the app.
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
const makeUser = async (label, meta) => {
    const email = `${label}-${stamp}@drippy.test`
    const password = `pw-${crypto.randomUUID()}`
    const {data, error} = await admin.auth.admin.createUser({email, password, email_confirm: true, user_metadata: meta})
    if (error) {throw error}
    const client = createClient(url, anonKey, {auth: {persistSession: false}})
    const signIn = await client.auth.signInWithPassword({email, password})
    if (signIn.error) {throw signIn.error}
    return {id: data.user.id, email, client}
}
const a = await makeUser("alice", {full_name: "Jeremiah Beats"})
const b = await makeUser("bob", {})
const anon = createClient(url, anonKey, {auth: {persistSession: false}})
const projectUuid = crypto.randomUUID()

await check("sign-up trigger creates profiles (Google name / email prefix)", async () => {
    const {data, error} = await a.client.from("profiles").select("id, display_name, color").eq("id", a.id).single()
    assert.equal(error, null)
    assert.equal(data.display_name, "Jeremiah Beats")
    const {data: other} = await b.client.from("profiles").select("display_name").eq("id", b.id).single()
    assert.equal(other.display_name, `bob-${stamp}`)
})
await check("signed-in users can read other profiles (room names)", async () => {
    const {data} = await a.client.from("profiles").select("display_name").eq("id", b.id)
    assert.equal(data.length, 1)
})
await check("guests (anon key only) cannot read profiles", async () => {
    const {data} = await anon.from("profiles").select("id")
    assert.equal(data.length, 0)
})
await check("users rename themselves but not others", async () => {
    const own = await a.client.from("profiles").update({display_name: "Lil J"}).eq("id", a.id).select().single()
    assert.equal(own.error, null)
    assert.equal(own.data.display_name, "Lil J")
    const other = await a.client.from("profiles").update({display_name: "hacked"}).eq("id", b.id).select()
    assert.equal(other.data.length, 0)
    const {data} = await b.client.from("profiles").select("display_name").eq("id", b.id).single()
    assert.notEqual(data.display_name, "hacked")
})
await check("display names are 1–40 characters", async () => {
    const {error} = await a.client.from("profiles").update({display_name: "   "}).eq("id", a.id)
    assert.notEqual(error, null)
})
const bundle = new Blob([new Uint8Array(4096).fill(7)], {type: "application/zip"})
await check("owner uploads a bundle into their own folder", async () => {
    const {error} = await a.client.storage.from("projects").upload(`${a.id}/${projectUuid}.odb`, bundle, {upsert: true})
    assert.equal(error, null)
})
await check("nobody can upload into someone else's folder", async () => {
    const {error} = await b.client.storage.from("projects").upload(`${a.id}/${crypto.randomUUID()}.odb`, bundle)
    assert.notEqual(error, null)
})
await check("owner records the project; path must match owner/uuid", async () => {
    const good = await a.client.from("projects").upsert({owner: a.id, project_uuid: projectUuid, name: "Trap Freestyle",
        bpm: 140, size_bytes: 4096, storage_path: `${a.id}/${projectUuid}.odb`}, {onConflict: "owner,project_uuid"}).select().single()
    assert.equal(good.error, null)
    const bad = await a.client.from("projects").insert({owner: a.id, project_uuid: crypto.randomUUID(), name: "x",
        storage_path: `${b.id}/whatever.odb`})
    assert.notEqual(bad.error, null)
    const spoof = await a.client.from("projects").insert({owner: b.id, project_uuid: crypto.randomUUID(), name: "x",
        storage_path: `${b.id}/x.odb`})
    assert.notEqual(spoof.error, null)
})
await check("saving again replaces the row (upsert)", async () => {
    const again = await a.client.from("projects").upsert({owner: a.id, project_uuid: projectUuid, name: "Trap Freestyle v2",
        bpm: 141, size_bytes: 5000, storage_path: `${a.id}/${projectUuid}.odb`}, {onConflict: "owner,project_uuid"}).select()
    assert.equal(again.error, null)
    const {data} = await a.client.from("projects").select("name")
    assert.deepEqual(data.map(row => row.name), ["Trap Freestyle v2"])
})
await check("other users and guests see no rows and cannot download the bundle", async () => {
    assert.equal((await b.client.from("projects").select("id")).data.length, 0)
    assert.equal((await anon.from("projects").select("id")).data.length, 0)
    assert.notEqual((await b.client.storage.from("projects").download(`${a.id}/${projectUuid}.odb`)).error, null)
    assert.notEqual((await anon.storage.from("projects").download(`${a.id}/${projectUuid}.odb`)).error, null)
})
await check("owner downloads the bundle", async () => {
    const {data, error} = await a.client.storage.from("projects").download(`${a.id}/${projectUuid}.odb`)
    assert.equal(error, null)
    assert.equal(data.size, 4096)
})
await check("others cannot delete; owner can", async () => {
    await b.client.from("projects").delete().eq("project_uuid", projectUuid)
    await b.client.storage.from("projects").remove([`${a.id}/${projectUuid}.odb`])
    assert.equal((await a.client.from("projects").select("id")).data.length, 1)
    assert.equal((await a.client.storage.from("projects").list(a.id)).data.length, 1)
    await a.client.storage.from("projects").remove([`${a.id}/${projectUuid}.odb`])
    await a.client.from("projects").delete().eq("project_uuid", projectUuid)
    assert.equal((await a.client.from("projects").select("id")).data.length, 0)
})

const subscribe = (client, topic, presenceKey) => new Promise((resolve, reject) => {
    const channel = client.channel(topic, {config: {private: true, broadcast: {self: false}, presence: {key: presenceKey}}})
    const timer = setTimeout(() => reject(new Error("timeout")), 10000)
    channel.subscribe((status, error) => {
        if (status === "SUBSCRIBED") {clearTimeout(timer); resolve(channel)}
        else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {clearTimeout(timer); reject(error ?? new Error(status))}
    })
    return channel
})
const room = `room:test-${stamp}`
await check("guests cannot join a private room channel", async () => {
    await assert.rejects(subscribe(anon, room, "guest"))
})
await check("signed-in users join, see each other's presence and exchange signals", async () => {
    await a.client.realtime.setAuth((await a.client.auth.getSession()).data.session.access_token)
    await b.client.realtime.setAuth((await b.client.auth.getSession()).data.session.access_token)
    const ca = await subscribe(a.client, room, "peer-a")
    const received = new Promise((resolve, reject) => {
        setTimeout(() => reject(new Error("no signal")), 10000)
        ca.on("broadcast", {event: "signal"}, ({payload}) => resolve(payload))
    })
    const cb = await subscribe(b.client, room, "peer-b")
    await ca.track({name: "Lil J"})
    await cb.track({name: "Bob"})
    await new Promise(resolve => setTimeout(resolve, 1500))
    assert.deepEqual(Object.keys(ca.presenceState()).sort(), ["peer-a", "peer-b"])
    await cb.send({type: "broadcast", event: "signal", payload: {data: {type: "offer", sdp: "v=0"}}})
    assert.equal((await received).data.type, "offer")
    await a.client.removeChannel(ca)
    await b.client.removeChannel(cb)
})
await check("other topics are closed even to signed-in users", async () => {
    await assert.rejects(subscribe(a.client, `secret:${stamp}`, "peer-a"))
})

await admin.auth.admin.deleteUser(a.id)
await admin.auth.admin.deleteUser(b.id)
for (const [status, name, detail] of results) {console.log(`${status.padEnd(4)} ${name}${detail ? `: ${detail}` : ""}`)}
const failed = results.filter(([status]) => status !== "ok").length
console.log(`${results.length - failed}/${results.length} passed`)
process.exit(failed === 0 ? 0 : 1)
