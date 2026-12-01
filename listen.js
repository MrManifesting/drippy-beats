// Drippy Beats listen page: plays a shared beat preview and lets anyone with the link leave comments pinned to a
// moment. Plain script (no build step); talks to Supabase through two public RPCs (get_share, add_share_comment).
"use strict";
(() => {
    const $ = name => document.querySelector(`[data-listen="${name}"]`)
    const wrap = document.querySelector("main.wrap")
    const token = (new URLSearchParams(location.search).get("s") || "").toLowerCase()
    const NameKey = "drippy-listen-name", MineKey = "drippy-listen-mine"
    const PollMs = Number(new URLSearchParams(location.search).get("poll")) || 20000
    const audio = $("audio"), canvas = $("canvas"), wave = $("wave"), pins = $("pins"), tooltip = $("tooltip")
    let config = null, share = null, duration = 0, comments = [], typingTime = false, pickedAt = false

    const format = seconds => {
        const s = Math.max(0, Math.floor(seconds || 0))
        return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`
    }
    const parseTime = text => {
        const t = String(text).trim()
        let m = t.match(/^(\d+):([0-5]?\d(?:\.\d+)?)$/)
        if (m) {return Number(m[1]) * 60 + Number(m[2])}
        m = t.match(/^\d+(?:\.\d+)?$/)
        return m ? Number(t) : null
    }
    const mine = () => {try {return new Set(JSON.parse(localStorage.getItem(MineKey) || "[]"))} catch {return new Set()}}
    const remember = id => {
        const set = mine(); set.add(id)
        localStorage.setItem(MineKey, JSON.stringify([...set].slice(-200)))
    }
    // the studio's own sign-in on this site (same origin), so signed-in friends are named as the author
    const session = () => {
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const key = localStorage.key(i)
                if (!/^sb-.+-auth-token$/.test(key)) {continue}
                const value = JSON.parse(localStorage.getItem(key))
                if (value && value.access_token && (!value.expires_at || value.expires_at * 1000 > Date.now() + 30000)) {return value.access_token}
            }
        } catch {}
        return null
    }
    const rpc = async (name, body) => {
        const headers = {"Content-Type": "application/json", apikey: config.supabaseAnonKey,
            Authorization: `Bearer ${session() || config.supabaseAnonKey}`}
        let response = await fetch(`${config.supabaseUrl}/rest/v1/rpc/${name}`, {method: "POST", headers, body: JSON.stringify(body)})
        if (response.status === 401 && headers.Authorization !== `Bearer ${config.supabaseAnonKey}`) {
            headers.Authorization = `Bearer ${config.supabaseAnonKey}` // expired sign-in: comment as a guest
            response = await fetch(`${config.supabaseUrl}/rest/v1/rpc/${name}`, {method: "POST", headers, body: JSON.stringify(body)})
        }
        const json = await response.json().catch(() => null)
        if (!response.ok) {throw new Error((json && (json.message || json.hint)) || `Request failed (${response.status})`)}
        return json
    }
    const show = state => {
        wrap.dataset.state = state
        $("loading").hidden = state !== "loading"
        $("missing").hidden = state !== "missing"
        $("ready").hidden = state !== "ready"
        $("comments-box").hidden = state !== "ready"
    }

    // ── waveform ────────────────────────────────────────────────────────────────────────────────────────────
    const draw = () => {
        const ratio = devicePixelRatio || 1
        const width = canvas.clientWidth, height = canvas.clientHeight
        if (width === 0) {return}
        canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio)
        const g = canvas.getContext("2d")
        g.scale(ratio, ratio)
        const peaks = (share && share.peaks) || []
        const progress = duration > 0 ? audio.currentTime / duration : 0
        const bars = Math.max(1, Math.floor(width / 3))
        const mid = height / 2
        for (let i = 0; i < bars; i++) {
            const peak = peaks.length ? peaks[Math.floor(i / bars * peaks.length)] || 0 : 0.05
            const h = Math.max(1.5, peak * (height - 10))
            g.fillStyle = i / bars < progress ? "#3ddc97" : "rgba(255,255,255,0.32)"
            g.fillRect(i * 3, mid - h / 2, 2, h)
        }
    }

    // ── comments ────────────────────────────────────────────────────────────────────────────────────────────
    const seek = seconds => {
        if (!isFinite(seconds)) {return}
        audio.currentTime = Math.min(Math.max(0, seconds), duration || seconds)
        updateTime()
    }
    const showTip = (pin, list) => {
        tooltip.replaceChildren(...list.map(c => {
            const p = document.createElement("p")
            const b = document.createElement("b"); b.textContent = `${c.author_name} · ${format(c.at_seconds)}`
            p.append(b, document.createElement("br"), c.body)
            return p
        }))
        tooltip.style.left = pin.style.left
        tooltip.hidden = false
    }
    const renderPins = () => {
        pins.replaceChildren()
        if (duration <= 0) {return}
        // comments close together share one pin (about 2% of the width)
        const groups = []
        for (const c of comments) {
            const last = groups[groups.length - 1]
            if (last && (c.at_seconds - last[0].at_seconds) / duration < 0.02) {last.push(c)} else {groups.push([c])}
        }
        for (const group of groups) {
            const pin = document.createElement("button")
            pin.type = "button"
            pin.className = "pin" + (group.every(c => c.resolved) ? " resolved" : "")
            pin.dataset.listen = "pin"
            pin.style.left = `${Math.min(100, group[0].at_seconds / duration * 100)}%`
            pin.style.pointerEvents = "auto"
            pin.setAttribute("aria-label", `${group.length} comment${group.length > 1 ? "s" : ""} at ${format(group[0].at_seconds)}`)
            if (group.length > 1) {pin.textContent = String(group.length)}
            pin.addEventListener("mouseenter", () => showTip(pin, group))
            pin.addEventListener("focus", () => showTip(pin, group))
            pin.addEventListener("mouseleave", () => {tooltip.hidden = true})
            pin.addEventListener("blur", () => {tooltip.hidden = true})
            pin.addEventListener("pointerdown", event => event.stopPropagation())
            pin.addEventListener("click", event => {
                event.stopPropagation()
                seek(group[0].at_seconds)
                document.getElementById(`c-${group[0].id}`)?.scrollIntoView({block: "nearest", behavior: "smooth"})
            })
            pins.append(pin)
        }
    }
    const renderList = () => {
        const own = mine()
        $("count").textContent = comments.length ? `(${comments.length})` : ""
        $("list").replaceChildren(...comments.map(c => {
            const li = document.createElement("li")
            li.id = `c-${c.id}`
            li.className = (c.resolved ? "resolved " : "") + (c.mine || own.has(c.id) ? "mine" : "")
            const time = document.createElement("button")
            time.type = "button"; time.className = "time"; time.textContent = format(c.at_seconds)
            time.title = "Play from here"
            time.addEventListener("click", () => {seek(c.at_seconds); audio.play().catch(() => {})})
            const text = document.createElement("div")
            const who = document.createElement("b"); who.textContent = c.author_name
            text.append(who)
            if (c.resolved) {
                const done = document.createElement("span"); done.className = "done"; done.textContent = "✓ done"
                done.title = "The producer marked this as handled"
                text.append(done)
            }
            const body = document.createElement("p"); body.textContent = c.body
            text.append(body)
            li.append(time, text)
            return li
        }))
        renderPins()
    }

    // ── playback ────────────────────────────────────────────────────────────────────────────────────────────
    const updateTime = () => {
        $("time").textContent = format(audio.currentTime)
        if (!typingTime && !pickedAt && document.activeElement !== $("at")) {$("at").value = format(audio.currentTime)}
        draw()
    }
    const toggle = () => audio.paused ? audio.play().catch(error => note(error.message, "error")) : audio.pause()
    const note = (text, kind) => {
        const element = $("note")
        element.textContent = text
        element.className = "note" + (kind ? ` ${kind}` : "")
    }
    let frame = 0
    const tick = () => {updateTime(); if (!audio.paused) {frame = requestAnimationFrame(tick)}}
    audio.addEventListener("play", () => {pickedAt = false; $("play").textContent = "❚❚"; $("play").classList.add("playing"); $("play").setAttribute("aria-label", "Pause"); tick()})
    audio.addEventListener("pause", () => {$("play").textContent = "▶"; $("play").classList.remove("playing"); $("play").setAttribute("aria-label", "Play"); cancelAnimationFrame(frame); updateTime()})
    audio.addEventListener("ended", () => audio.pause())
    audio.addEventListener("loadedmetadata", () => {
        if (isFinite(audio.duration) && audio.duration > 0) {duration = audio.duration; $("duration").textContent = format(duration); renderPins()}
    })
    audio.addEventListener("error", () => note("The audio couldn't be loaded. Try again later.", "error"))
    $("play").addEventListener("click", toggle)
    addEventListener("keydown", event => {
        if (event.code !== "Space" || /^(INPUT|TEXTAREA|BUTTON)$/.test(document.activeElement?.tagName || "")) {return}
        event.preventDefault(); toggle()
    })
    const seekAt = event => {
        const rect = wave.getBoundingClientRect()
        seek((event.clientX - rect.left) / rect.width * duration)
    }
    wave.addEventListener("pointerdown", event => {
        wave.setPointerCapture(event.pointerId); seekAt(event)
        const move = e => seekAt(e)
        wave.addEventListener("pointermove", move)
        wave.addEventListener("pointerup", () => wave.removeEventListener("pointermove", move), {once: true})
    })
    addEventListener("resize", draw)

    // ── posting ─────────────────────────────────────────────────────────────────────────────────────────────
    $("name").value = localStorage.getItem(NameKey) || ""
    $("at").addEventListener("focus", () => {typingTime = true; audio.pause()})
    $("at").addEventListener("blur", () => {typingTime = false})
    $("at").addEventListener("input", () => {pickedAt = true}) // a typed time stays until playback moves on
    audio.addEventListener("seeked", () => {if (!typingTime) {pickedAt = false; updateTime()}})
    $("body").addEventListener("focus", () => {if (!audio.paused) {audio.pause()}})
    $("form").addEventListener("submit", async event => {
        event.preventDefault()
        const at = parseTime($("at").value)
        const name = $("name").value.trim(), body = $("body").value.trim()
        if (at === null) {note("Write the time like 1:05.", "error"); $("at").focus(); return}
        if (!name || !body) {note("Add your name and a comment.", "error"); return}
        $("post").disabled = true
        try {
            const created = await rpc("add_share_comment", {share_token: token, author_name: name, body, at_seconds: at})
            localStorage.setItem(NameKey, name)
            remember(created.id)
            comments = [...comments.filter(c => c.id !== created.id), created]
                .sort((a, b) => a.at_seconds - b.at_seconds || String(a.created_at).localeCompare(String(b.created_at)))
            renderList()
            $("body").value = ""
            pickedAt = false
            note(`Posted at ${format(created.at_seconds)}. Thanks! 🙌`, "ok")
        } catch (error) {
            note(error.message || "Couldn't post the comment. Try again.", "error")
        } finally {
            $("post").disabled = false
        }
    })

    // ── loading ─────────────────────────────────────────────────────────────────────────────────────────────
    const apply = data => {
        share = data
        comments = data.comments || []
        if (!duration) {duration = data.duration || 0}
        $("title").textContent = data.title || "Untitled beat"
        document.title = `💧 ${data.title || "A beat"} · Drippy Beats`
        $("sub").textContent = [data.artist && `by ${data.artist}`, data.bpm && `${Math.round(data.bpm)} BPM`, duration && format(duration)].filter(Boolean).join(" · ")
        $("duration").textContent = format(duration)
        $("form").hidden = !data.allow_comments
        $("closed").hidden = !!data.allow_comments
        renderList()
        draw()
    }
    const refresh = async () => {
        if (document.hidden) {return}
        try {
            const data = await rpc("get_share", {share_token: token})
            if (data === null) {show("missing"); audio.pause(); return}
            const changed = !share || data.audio_path !== share.audio_path
            apply(data)
            if (changed) {audio.src = `${config.supabaseUrl}/storage/v1/object/public/shares/${data.audio_path.split("/").map(encodeURIComponent).join("/")}`}
        } catch (error) {console.warn("Drippy listen: refresh failed", error)}
    }
    const start = async () => {
        if (!/^[0-9a-f]{32}$/.test(token)) {show("missing"); return}
        try {
            const response = await fetch("./drippy-config.json", {cache: "no-cache"})
            config = response.ok ? await response.json() : null
        } catch {config = null}
        if (!config || !config.supabaseUrl || !config.supabaseAnonKey) {show("missing"); $("missing").querySelector("p").textContent = "This copy of Drippy Beats has no cloud set up, so shared links can't be opened here."; return}
        config.supabaseUrl = String(config.supabaseUrl).replace(/\/+$/, "")
        try {
            const data = await rpc("get_share", {share_token: token})
            if (data === null) {show("missing"); return}
            show("ready")
            apply(data)
            audio.src = `${config.supabaseUrl}/storage/v1/object/public/shares/${data.audio_path.split("/").map(encodeURIComponent).join("/")}`
            updateTime()
            setInterval(refresh, PollMs)
            document.addEventListener("visibilitychange", refresh)
        } catch (error) {
            show("missing")
            $("missing").querySelector("p").textContent = `The beat couldn't be loaded (${error.message}). Try again in a moment.`
        }
    }
    start()
})()
