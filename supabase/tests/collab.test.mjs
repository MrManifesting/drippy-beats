// Integration test for live co-producing (supabase/migrations/20261129120000_drippy_collab.sql), local stack:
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
const host = await makeUser("host"), guest = await makeUser("guest"), outsider = await makeUser("outsider")
const anon = createClient(url, anonKey, {auth: {persistSession: false}})
let room = null

await check("host creates a room and is its owner member", async () => {
    const {data, error} = await host.client.rpc("create_collab_room", {room_name: "Friday trap"})
    assert.equal(error, null)
    room = data[0]
    assert.equal(room.owner, host.id)
    assert.match(room.invite_code, /^[0-9a-f]{32}$/)
    const {data: members} = await host.client.from("collab_members").select("user_id, role")
    assert.deepEqual(members.map(m => m.role), ["owner"])
})
await check("guests (anon) cannot create rooms", async () => {
    const {error} = await anon.rpc("create_collab_room", {room_name: "x"})
    assert.notEqual(error, null)
})
await check("outsiders cannot see the room, its members or its invite code", async () => {
    const {data} = await outsider.client.from("collab_rooms").select("id")
    assert.equal(data.length, 0)
    const {data: members} = await outsider.client.from("collab_members").select("user_id").eq("room_id", room.id)
    assert.equal(members.length, 0)
})
await check("a wrong invite code is refused", async () => {
    const {error} = await outsider.client.rpc("join_collab_room", {room: room.id, code: "0".repeat(32)})
    assert.match(error?.message ?? "", /invalid or expired invite/)
})
await check("outsiders cannot add themselves as members directly", async () => {
    const {error} = await outsider.client.from("collab_members").insert({room_id: room.id, user_id: outsider.id})
    assert.notEqual(error, null)
})
await check("the invite code lets a signed-in guest join", async () => {
    const {error} = await guest.client.rpc("join_collab_room", {room: room.id, code: room.invite_code})
    assert.equal(error, null)
    const {data} = await guest.client.from("collab_rooms").select("name").eq("id", room.id).single()
    assert.equal(data.name, "Friday trap")
    const {data: members} = await guest.client.from("collab_members").select("user_id").eq("room_id", room.id)
    assert.equal(members.length, 2)
})
await check("members can write and read room files; outsiders cannot", async () => {
    const path = `${room.id}/snapshot.bin`
    const up = await guest.client.storage.from("collab").upload(path, new Blob([new Uint8Array([1, 2, 3])]), {upsert: true})
    assert.equal(up.error, null)
    const down = await host.client.storage.from("collab").download(path)
    assert.equal(down.error, null)
    assert.equal((await down.data.arrayBuffer()).byteLength, 3)
    const spy = await outsider.client.storage.from("collab").download(path)
    assert.notEqual(spy.error, null)
    const write = await outsider.client.storage.from("collab").upload(`${room.id}/evil.bin`, new Blob([new Uint8Array([9])]))
    assert.notEqual(write.error, null)
})
await check("only the owner deletes room files", async () => {
    const path = `${room.id}/samples/x.zip`
    await guest.client.storage.from("collab").upload(path, new Blob([new Uint8Array([1])]))
    const {data: guestDel} = await guest.client.storage.from("collab").remove([path])
    assert.equal(guestDel.length, 0)
    const {data: hostDel} = await host.client.storage.from("collab").remove([path])
    assert.equal(hostDel.length, 1)
})
const subscribe = async (user, topic) => {
    const client = createClient(url, anonKey, {auth: {persistSession: false}})
    await client.realtime.setAuth(user.token)
    const channel = client.channel(topic, {config: {private: true, broadcast: {self: false, ack: true}}})
    const status = await new Promise(resolve => {
        const timer = setTimeout(() => resolve("TIMEOUT"), 8000)
        channel.subscribe(s => {if (s !== "CLOSED") {clearTimeout(timer); resolve(s)}})
    })
    return {client, channel, status}
}
await check("members join the private room channel and broadcast; outsiders are refused", async () => {
    const h = await subscribe(host, `collab:${room.id}`)
    const g = await subscribe(guest, `collab:${room.id}`)
    const o = await subscribe(outsider, `collab:${room.id}`)
    assert.equal(h.status, "SUBSCRIBED")
    assert.equal(g.status, "SUBSCRIBED")
    assert.notEqual(o.status, "SUBSCRIBED")
    const got = new Promise(resolve => g.channel.on("broadcast", {event: "y"}, ({payload}) => resolve(payload)))
    assert.equal(await h.channel.send({type: "broadcast", event: "y", payload: {d: "AQID"}}), "ok")
    assert.deepEqual(await Promise.race([got, new Promise(r => setTimeout(() => r(null), 5000))]), {d: "AQID"})
    for (const c of [h, g, o]) {await c.client.removeAllChannels()}
})
await check("leaving removes membership (and access)", async () => {
    await guest.client.from("collab_members").delete().eq("room_id", room.id).eq("user_id", guest.id)
    const {data} = await guest.client.from("collab_rooms").select("id").eq("id", room.id)
    assert.equal(data.length, 0)
})

for (const id of [host.id, guest.id, outsider.id]) {await admin.auth.admin.deleteUser(id)}
for (const [status, name, detail] of results) {console.log(`${status === "ok" ? "✓" : "✗"} ${name}${detail ? ` (${detail})` : ""}`)}
const failed = results.filter(([status]) => status !== "ok").length
console.log(failed === 0 ? `ALL ${results.length} COLLAB SCHEMA CHECKS PASSED` : `${failed} FAILED`)
process.exit(failed === 0 ? 0 : 1)
