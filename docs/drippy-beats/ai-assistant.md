# AI producer (bring your own key)

Drippy Beats is based on openDAW by André Michelle.

A chat panel that programs drums, writes 808 lines, chords and melodies, sets the tempo and gives mix tips. You
**preview every change** and nothing lands until you press **Apply**. One undo takes the whole answer back.

![AI producer](../../assets/drippy-beats/ai-proposal.png)

## Open it

**✨ AI** in the header, **Alt+A**, or *Drippy Beats menu → AI Producer*. *Help → AI producer (bring your own key)*
walks through it. Escape closes it.

## Your key, your provider

Open **⚙** in the panel, pick a provider, paste your API key and press **Save key**:

| Provider | Default model (editable) | From the browser |
|---|---|---|
| OpenAI | `gpt-4.1-mini` | yes |
| Anthropic (Claude) | `claude-sonnet-4-5` | yes (sends Anthropic's direct-browser-access header) |
| xAI (Grok) | `grok-4-fast-non-reasoning` | yes |
| OpenRouter | `openai/gpt-4.1-mini` | yes, one key for many models |
| Google Gemini | `gemini-2.5-flash` | yes (OpenAI-compatible endpoint) |

All five answered browser CORS preflights from the Pages origin when this was built (November 2026). If a provider
changes that, the panel shows "Could not reach …". Change the **Model** field to use any model your key can access.

**Privacy.**
- The key is stored **only in this browser's localStorage** (`drippy:ai:key:<provider>`) and is sent only to the
  provider you picked, straight from your browser.
- It is never written into projects, bundles, cloud saves or rooms, and never goes to the Drippy Cloud backend. The
  tests check that the project file doesn't contain it.
- **Forget key** deletes it from this browser. The settings show only a masked preview (`sk-…1234`).
- Anyone using this browser profile can use the saved key, so forget it on shared computers.
- Each request sends your prompt and a compact project summary: tempo, key, track names and instruments, pattern
  names and lengths, the Channel Rack channel names, and the selected pattern's notes (up to 256).

## What it can do

The model answers in a strict JSON format. Each action is validated before it is shown, and invalid ones are dropped:

| Action | Effect |
|---|---|
| `set_tempo` | Project tempo (30–300 BPM) |
| `drum_pattern` | Steps per channel, velocity, **ratchets** (hi-hat rolls ×2–×8) in the selected drum pattern or a new one after the last. Listed channels are replaced; others stay. Channel names are matched loosely ("hat" → *Drip Closed Hat*) |
| `notes` | Notes on a named track (`808`, `Pad`, `Lead`) in the selected pattern or a new one: chords, melodies, 808 lines. Pitches as numbers or names (C3 = 60) |
| `mix_tip` | Text only; nothing changes |

The proposal card lists every change, draws drum rows as a step string (`x··x|·x··`, `r` = ratchet) and flags
anything it can't do ("cowbell: no such channel, skipped"). **Apply** writes everything in **one undo step** and
opens the result in the Channel Rack or piano roll. **Discard** throws the proposal away.

## Errors

| Problem | What you see |
|---|---|
| Wrong or revoked key (401/403) | "The provider rejected the API key …" |
| Rate limit or no credits (429) | "Rate limit or quota reached …" |
| Unknown model (404) | "The model was not found …" |
| Network, ad blocker, CORS | "Could not reach <provider> …" |
| Not JSON | The text is shown as a normal reply, with no changes |

**Stop** cancels a running request. Error texts never contain the key.

## Limits

- Answers depend on the model; small models sometimes ignore channel names or the key. Everything is previewed, so
  nothing bad lands without you.
- No streaming, and no memory between requests beyond what is in the project summary.
- It can't add instruments, effects or automation yet, and it doesn't change mixer levels (mix tips are text).
- It only uses the browser's `fetch`; no server proxy exists, so providers without browser CORS can't be added
  without one.

## Code

| File | Role |
|---|---|
| `ui/logic/ai/AiModel.ts` (+ `.test.ts`) | Providers, the system prompt, JSON extraction, action validation, channel matching, error texts |
| `ui/logic/ai/AiClient.ts` | `AiKeys` (localStorage only) and the provider calls |
| `ui/logic/ai/AiProject.ts` | Project summary, preview, apply in one `editing.modify` |
| `ui/logic/ai/AiPanel.tsx` / `.sass` | The panel |
