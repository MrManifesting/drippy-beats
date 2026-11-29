// Drippy Beats phone companion: hum a melody or record a freestyle on your phone; it lands in the project.
// Plain module script (no build step), loaded by companion.html. Supabase comes from the CDN (same major
// version the studio bundles, 2.119.x); the phone signs in with the same account as the studio, so the
// private `projects` bucket (first path segment = your user id) accepts the upload and the studio can
// download it. No new auth system, no new secrets, no schema changes.
//
// Protocol (see docs/drippy-beats/phone-companion.md):
//   studio -> phone  `companion-hello`: {project, bpm, keyRoot, scaleMask, loopBars, nextTake}
//   phone  -> studio `take-ready`: {id, name, kind: "take"|"melody", path, durationSec, sampleRate, notes?}
//   studio -> phone  `take-received` / `take-failed`: {id, name?, reason?}
// Audio travels as a WAV in the bucket at <uid>/companion/<code>/<uuid>.wav, with a <uuid>.json sidecar
// carrying the same metadata, so the studio can also pick takes up by listing the folder.
import {createClient} from "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.2/+esm"
import {encodeWavPCM16, isValidCode, notesFromPitch, pitchTrack} from "./companion-core.js"

const $ = (name) => document.querySelector(`[data-companion="${name}"]`)
const params = new URLSearchParams(location.search)
const Bucket = "projects"

let client = null, userId = null, channel = null
let code = (params.get("c") || "").toUpperCase()
let hello = null
let mode = "take"
let stream = null, audioCtx = null, workletNode = null, processor = null, analyser = null
let chunks = [], recording = false, recordStart = 0, meterRaf = 0
let samples = null, sampleRate = 48000
let sending = false
const ackWaiters = new Map()

const setStatus = (text) => {$("status").textContent = text}
const show = (name, visible) => {const el = $(name); if (el) {el.hidden = !visible}}

const formatTime = (seconds) => {
    const s = Math.max(0, Math.floor(seconds || 0))
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
}

const waitForAck = (id, millis = 30000) => new Promise((resolve) => {
    const timer = setTimeout(() => {ackWaiters.delete(id); resolve(false)}, millis)
    ackWaiters.set(id, () => {clearTimeout(timer); ackWaiters.delete(id); resolve(true)})
})

// ── config + auth ────────────────────────────────────────────────────────────────────────────────────

const loadConfig = async () => {
    const response = await fetch("./drippy-config.json", {cache: "no-cache"})
    if (!response.ok) {throw new Error("Drippy Cloud is not set up on this site (no drippy-config.json).")}
    const config = await response.json()
    if (!config.supabaseUrl || !config.supabaseAnonKey) {
        throw new Error("Drippy Cloud is not set up on this site.")
    }
    return config
}

const refreshAuth = async () => {
    const {data} = await client.auth.getSession()
    const session = data.session ?? null
    userId = session?.user?.id ?? null
    const email = session?.user?.email ?? ""
    $("who").textContent = email
    show("signed-in", userId !== null)
    show("auth", userId === null)
    if (userId !== null) {setStatus("Signed in. Join with the code from the studio to connect.")}
}

// ── pairing ────────────────────────────────────────────────────────────────────────────────────────

const join = async () => {
    code = ($("code").value || "").trim().toUpperCase()
    if (!isValidCode(code)) {
        setStatus("That code doesn't look right — 6 characters, no 0, O, 1, I or L.")
        return
    }
    if (userId === null) {setStatus("Sign in first — the companion uses the same account as the studio."); return}
    setStatus("Joining…")
    try {
        const {data} = await client.auth.getSession()
        await client.realtime.setAuth(data.session?.access_token ?? null)
        channel = client.channel(`room:companion-${code}`, {config: {private: true, broadcast: {self: false}}})
        channel.on("broadcast", {event: "companion-hello"}, ({payload}) => {hello = payload; onHello()})
        channel.on("broadcast", {event: "take-received"}, ({payload}) => {
            ackWaiters.get(payload?.id)?.()
            if (payload?.id) {setStatus(`✓ "${payload.name ?? "Take"}" landed in the project.`)}
        })
        channel.on("broadcast", {event: "take-failed"}, ({payload}) => {
            ackWaiters.delete(payload?.id)
            setStatus(`The studio couldn't use that take: ${payload?.reason ?? "unknown error"}. Try again.`)
        })
        const status = await new Promise((resolve) => {channel.subscribe(resolve)})
        if (status !== "SUBSCRIBED") {throw new Error(`Could not join the companion channel (${status}).`)}
        await channel.send({type: "broadcast", event: "companion-join",
            payload: {device: /iPhone/.test(navigator.userAgent) ? "iPhone" : "phone"}})
        show("pair", false)
        show("record", true)
        setStatus("Connected — waiting for the studio to say hello…")
    } catch (error) {
        setStatus(`Couldn't join: ${error.message}`)
    }
}

const onHello = () => {
    if (!hello) {return}
    $("project").textContent = `${hello.project} · ${hello.bpm} bpm`
    show("session", true)
    setStatus(`Connected to "${hello.project}". Hum a melody or record a freestyle — it lands as a take.`)
}

// ── recording ──────────────────────────────────────────────────────────────────────────────────────

const WorkletCode = `class DrippyCapture extends AudioWorkletProcessor {
    process(inputs) {
        const input = inputs[0]
        if (input && input[0] && input[0].length > 0) {this.port.postMessage(input[0].slice(0))}
        return true
    }
}
registerProcessor("drippy-capture", DrippyCapture)`

const meterLoop = () => {
    if (!recording) {return}
    const data = new Uint8Array(analyser.fftSize)
    analyser.getByteTimeDomainData(data)
    let peak = 0
    for (let i = 0; i < data.length; i++) {peak = Math.max(peak, Math.abs(data[i] - 128) / 128)}
    $("meter-fill").style.width = `${Math.min(100, peak * 130)}%`
    $("db").textContent = peak <= 0.001 ? "-∞ dB" : `${(20 * Math.log10(peak)).toFixed(0)} dB`
    $("clip").classList.toggle("on", peak >= 0.98)
    $("timer").textContent = formatTime((Date.now() - recordStart) / 1000)
    meterRaf = requestAnimationFrame(meterLoop)
}

const startRecording = async () => {
    if (recording || !channel) {return}
    let mic
    try {
        mic = await navigator.mediaDevices.getUserMedia({
            audio: {echoCancellation: false, noiseSuppression: false, autoGainControl: false}
        })
    } catch {
        setStatus("Microphone blocked — allow microphone access for this site in your browser settings, then try again.")
        return
    }
    stream = mic
    audioCtx = new AudioContext()
    await audioCtx.resume()
    sampleRate = audioCtx.sampleRate
    const source = audioCtx.createMediaStreamSource(stream)
    analyser = audioCtx.createAnalyser()
    analyser.fftSize = 2048
    source.connect(analyser)
    chunks = []
    try {
        const url = URL.createObjectURL(new Blob([WorkletCode], {type: "application/javascript"}))
        await audioCtx.audioWorklet.addModule(url)
        workletNode = new AudioWorkletNode(audioCtx, "drippy-capture")
        workletNode.port.onmessage = (event) => {chunks.push(event.data)}
        source.connect(workletNode)
    } catch {
        // older browsers: ScriptProcessor fallback (deprecated but universal). Output goes through a
        // zero-gain node so the callback runs without feeding the speakers.
        processor = audioCtx.createScriptProcessor(4096, 1, 1)
        processor.onaudioprocess = (event) => {chunks.push(new Float32Array(event.inputBuffer.getChannelData(0)))}
        const silent = audioCtx.createGain()
        silent.gain.value = 0
        source.connect(processor)
        processor.connect(silent)
        silent.connect(audioCtx.destination)
    }
    recording = true
    recordStart = Date.now()
    $("rec").classList.add("on")
    $("rec").textContent = "■ Stop"
    setStatus(mode === "melody" ? "Humming… one clear note at a time." : "Recording…")
    meterLoop()
}

const stopRecording = () => {
    if (!recording) {return}
    recording = false
    cancelAnimationFrame(meterRaf)
    stream?.getTracks().forEach(track => track.stop())
    stream = null
    workletNode?.disconnect(); workletNode = null
    processor?.disconnect(); processor = null
    audioCtx?.close().catch(() => {})
    audioCtx = null
    const length = chunks.reduce((sum, chunk) => sum + chunk.length, 0)
    samples = new Float32Array(length)
    let offset = 0
    for (const chunk of chunks) {samples.set(chunk, offset); offset += chunk.length}
    chunks = []
    const wav = new Blob([encodeWavPCM16(samples, sampleRate)], {type: "audio/wav"})
    $("audio").src = URL.createObjectURL(wav)
    $("name").value = `Take ${hello?.nextTake ?? 1}`
    $("rec").classList.remove("on")
    $("rec").textContent = "● Record"
    show("review", true)
    setStatus("Listen back, rename it if you like, then send it to the project.")
}

// ── sending ────────────────────────────────────────────────────────────────────────────────────────

const sendTake = async () => {
    if (sending || !samples || !channel) {return}
    sending = true
    const id = crypto.randomUUID()
    const name = ($("name").value || "").trim().slice(0, 80) || `Take ${hello?.nextTake ?? 1}`
    const durationSec = samples.length / sampleRate
    let notes = null
    if (mode === "melody") {
        setStatus("Listening to the hum…")
        // let the UI breathe before the (sometimes seconds-long) pitch analysis
        await new Promise(resolve => setTimeout(resolve, 50))
        notes = notesFromPitch(pitchTrack(samples, sampleRate),
            {bpm: hello?.bpm ?? 120, keyRoot: hello?.keyRoot ?? 0, scaleMask: hello?.scaleMask ?? 4095})
        if (notes.length === 0) {
            setStatus("Couldn't hear a melody in that take — try humming one clear note at a time, then send again.")
            sending = false
            return
        }
    }
    setStatus("Sending…")
    const wav = new Blob([encodeWavPCM16(samples, sampleRate)], {type: "audio/wav"})
    const base = `${userId}/companion/${code}/${id}`
    const wavUpload = await client.storage.from(Bucket)
        .upload(`${base}.wav`, wav, {contentType: "audio/wav", upsert: false})
    if (wavUpload.error) {setStatus(`Upload failed: ${wavUpload.error.message}`); sending = false; return}
    const sidecar = {version: 1, id, name, kind: mode, durationSec, sampleRate, notes}
    const jsonUpload = await client.storage.from(Bucket)
        .upload(`${base}.json`, new Blob([JSON.stringify(sidecar)], {type: "application/json"}),
            {contentType: "application/json", upsert: false})
    if (jsonUpload.error) {setStatus(`Upload failed: ${jsonUpload.error.message}`); sending = false; return}
    const payload = {id, name, kind: mode, path: `${base}.wav`, durationSec, sampleRate, notes}
    const ack = waitForAck(id)
    await channel.send({type: "broadcast", event: "take-ready", payload}).catch(() => {})
    if (!(await ack)) {
        // one retry: the files are already in the bucket, so only the signal needs resending
        await channel.send({type: "broadcast", event: "take-ready", payload}).catch(() => {})
        if (!(await waitForAck(id, 15000))) {
            setStatus("Sent — the take is saved, but the studio hasn't confirmed yet. It will pick it up when it checks; if it doesn't appear, tap Send again.")
            sending = false
            return
        }
    }
    show("review", false)
    samples = null
    setStatus(`✓ "${name}" landed in the project${mode === "melody" ? " as notes" : ""}. Record another whenever you're ready.`)
    sending = false
}

// ── wire up ────────────────────────────────────────────────────────────────────────────────────────

const init = async () => {
    if (code) {$("code").value = code}
    try {
        const config = await loadConfig()
        client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
            auth: {flowType: "pkce", persistSession: true, autoRefreshToken: true, detectSessionInUrl: true,
                storageKey: "drippy-beats-companion-auth"}
        })
    } catch (error) {
        setStatus(error.message)
        return
    }
    client.auth.onAuthStateChange(() => {refreshAuth().catch(() => {})})
    await refreshAuth()
    $("join").addEventListener("click", () => {join().catch(() => {})})
    $("google").addEventListener("click", async () => {
        await client.auth.signInWithOAuth({provider: "google", options: {redirectTo: location.href}})
    })
    $("magic").addEventListener("click", async () => {
        const email = ($("email").value || "").trim()
        if (!email.includes("@")) {setStatus("Type your email address first."); return}
        const {error} = await client.auth.signInWithOtp({email, options: {emailRedirectTo: location.href}})
        setStatus(error ? `Couldn't send the link: ${error.message}` : `Magic link sent to ${email} — open it on this phone.`)
    })
    $("signout").addEventListener("click", async () => {
        await client.auth.signOut()
        userId = null
        await refreshAuth()
    })
    document.querySelectorAll("[data-mode]").forEach(button => {
        button.addEventListener("click", () => {
            mode = button.dataset.mode
            document.querySelectorAll("[data-mode]").forEach(other =>
                other.classList.toggle("active", other === button))
            $("mode-hint").textContent = mode === "melody"
                ? "Hum one clear melody — it lands as notes on a Phone Melody track."
                : "Record a freestyle — it lands as a take on the Freestyle Vocals track."
        })
    })
    $("rec").addEventListener("click", () => {
        if (recording) {stopRecording()} else {startRecording().catch(() => {})}
    })
    $("send").addEventListener("click", () => {sendTake().catch(() => {})})
    $("again").addEventListener("click", () => {
        show("review", false)
        samples = null
        setStatus("Ready — hit Record when you are.")
    })
    // deep link from the studio: code in the URL and already signed in means join straight away
    if (code && userId !== null) {join().catch(() => {})}
    setStatus(userId !== null ? "Signed in. Join with the code from the studio to connect." : "Sign in with the same account as the studio.")
}

init().catch((error) => {setStatus(error.message ?? String(error))})
