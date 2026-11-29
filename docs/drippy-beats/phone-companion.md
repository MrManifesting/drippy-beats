# Phone companion

Hum a melody or record a freestyle on your phone, and it lands in the project — as a take on
the Freestyle Vocals track, ready to comp and bounce, or (for a hummed melody) as notes on a
"Phone Melody" track. See also [Freestyle](freestyle.md).

## How to use it

1. **In the studio**, open Freestyle (🎤 in the header) and scroll to **6 · Phone companion**.
   Tap **📱 Record from your phone**.
   - The studio needs Drippy Cloud sign-in first — the phone and the studio must be signed in
     to the **same account**, because the recording travels through your own private cloud
     storage. If you are not signed in, the button tells you so.
   - The studio shows a 6-character code (e.g. `K7M2QX`) and copies a link to the clipboard:
     `https://mrmanifesting.github.io/drippy-beats/companion.html?c=K7M2QX`.
2. **On your phone**, open that link (paste it, or type the code at
   `…/companion.html` and tap **Join**). Sign in with the same Google account or email
   magic-link you use in the studio. There is no QR code — the code and the copied link are
   the pairing.
3. **Record.** Tap the big red button. You get a live level meter, a timer, and a clip
   indicator. Tap again to stop. (iOS/Safari: the first tap asks for mic permission — allow
   it; the page only records after you tap.)
4. **Listen back, re-record if you like, name it, pick a kind, and send:**
   - **Freestyle take** — the recording lands as a take on the Freestyle Vocals track.
   - **Hum a melody** — the page runs pitch detection on the hum, turns it into notes in the
     project's key and scale, and sends those notes too. The melody lands as notes, and the
     hum itself lands as a muted reference take so you can still hear what you sang.
5. **Back in the studio**, the take appears in the Freestyle takes list (section 3) as
   `Take N` — the next number after your existing takes — at the loop start, selected, with
   the older takes muted so only the new one plays. A melody appears on a **Phone Melody**
   (Vaporisateur) track after the last region, and its hum as a muted `Hum · <name>` take.
   The panel's status line lists what has landed.

## Where a take lands, exactly

- **Freestyle take:** the Freestyle Vocals unit (the one the Freestyle panel records onto),
  a new lane, `TimeBase.Seconds`, label `Take N`, region at the loop start, duration = the
  recording length. Older takes are muted, exactly as when you record a take in the studio.
  From there it is an ordinary take: comp it (section 4), add the vocal chain, bounce it.
- **Hum-to-melody:** notes go to a `Phone Melody` Vaporisateur track (created on first use),
  after the last region on that track, quantized to 16ths at the project BPM and snapped to
  the project's key/scale. The hum audio goes to the Freestyle Vocals track as a muted take
  named `Hum · <name>`, so the reference is always there.
- **Undo:** a phone take is one undo step; a melody is two (the notes, then the hum take).

## How it works

- **Pairing:** the studio generates a random 6-character code (alphabet
  `23456789ABCDEFGHJKMNPQRSTUVWXYZ` — no `0/O/1/I/L`) and both sides join a private Supabase
  Realtime channel `room:companion-<CODE>`. No new auth system, no new secrets, no schema
  change: the channel uses the same `room:%` policy as live rooms, and the upload uses the
  existing private `projects` bucket.
- **Transport:** the phone uploads a 16-bit PCM mono WAV to
  `<your-user-id>/companion/<CODE>/<take-id>.wav` plus a `<take-id>.json` sidecar with the
  name, kind, duration, and (for melodies) the notes. The bucket's per-user policy means the
  phone can only write under its own user id, and the studio only accepts a path that is
  exactly this session's file — anything else is rejected. The phone then broadcasts
  `take-ready` on the channel; the studio downloads the WAV, imports it as a sample, and
  inserts it. If the broadcast never arrives, the studio sweeps the session folder every
  30 seconds and picks up any sidecar it finds.
- **Hum-to-melody:** the phone runs YIN pitch detection offline over the take (the same
  approach as the Drip Tune Werkstatt script: CMNDF, 0.15 threshold, 70–900 Hz), segments
  the pitch track into notes, snaps each note to the project's key/scale (sent by the studio
  when the phone joins), and quantizes to 16ths at the project BPM. Notes are capped at 256.
- **Companion page:** `packages/app/studio/public/companion.html` (+ `companion.js`,
  `companion.css`, `companion-core.js`) — a standalone page that ships to the site root on
  every deploy, like `landing.html`. It is a plain ES module page, no build step, and reads
  `./drippy-config.json` for the Supabase URL and anon key, like the studio's cloud config.
- **Studio side:** `packages/app/studio/src/ui/logic/freestyle/PhoneCompanion.ts`
  (`PhoneCompanion.Session` — pairing, channel, download, insert) wired into
  `FreestylePanel.ts` (section 6, the button and status). Tests:
  `PhoneCompanion.test.ts` (vitest) and `companion-core.test.mjs`
  (`node --test packages/app/studio/public/companion-core.test.mjs`).

## Limits

- **Same account only.** The phone must sign in with the same Drippy Cloud account as the
  studio. A friend's phone cannot send takes into your project — use a live room or
  co-producing for that (see [Freestyle](freestyle.md)).
- **One session at a time.** The code is single-use per studio session: stopping the
  companion (tap the button again, or close Freestyle) ends it; start it again for a new code.
- **The studio must be open.** Takes only land while the studio tab is open with Freestyle
  open and the companion running. A take sent while the studio is away is picked up by the
  30-second sweep the next time the companion is running — but if the session has ended,
  the file just sits in your cloud storage under `companion/<CODE>/` and is never inserted.
- **Recording is mono, 16-bit PCM WAV.** Whatever the phone's mic gives is captured raw
  (echo cancellation, noise suppression, and auto-gain all off, so what you hum is what lands).
  Long takes are fine, but a melody is capped at 256 notes.
- **No QR code.** The link is copied to the clipboard when you start the companion; share it
  to your phone however you like (message it to yourself, AirDrop it, type the short code).
- **The phone needs network and HTTPS.** Mic access requires a secure context and a user
  gesture — open the link from a normal browser tab, not an in-app web view that blocks the mic.
- **The melody is a starting point.** Pitch detection works best on a clean, single hummed
  line in a quiet room. Noisy rooms, chords, or speech give messy notes — send it as a
  freestyle take instead and keep the audio.
