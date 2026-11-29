import css from "./AiPanel.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Subscription} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {AiModel} from "./AiModel"
import {AiClient, AiKeys} from "./AiClient"
import {AiProject} from "./AiProject"

const className = Html.adoptStyleSheet(css, "DrippyAi")

const QuickPrompts: ReadonlyArray<string> = [
    "Trap drums: kick, snare on 3, hats with rolls",
    "Write an 808 line that follows the kick",
    "A dark 4-chord progression for the pad",
    "Balance the mix: set the levels and tame the highs"
]

// The AI producer panel: bring-your-own-key chat that proposes edits, previewed, applied in one undo step
export namespace AiPanel {
    let active: Panel | null = null
    export const isOpen = (): boolean => active !== null
    export const open = (service: StudioService): void => {
        if (active !== null || !service.hasProfile) {return}
        active = new Panel(service)
    }
    export const close = (): void => {
        active?.dispose()
        active = null
        document.querySelector("[data-logic=ai-button]")?.classList.remove("active")
    }
    export const toggle = (service: StudioService): void => {isOpen() ? close() : open(service)}

    class Panel {
        readonly #service: StudioService
        readonly #root: HTMLElement
        readonly #log: HTMLElement
        readonly #prompt: HTMLTextAreaElement
        readonly #send: HTMLButtonElement
        readonly #settings: HTMLElement
        readonly #keyState: HTMLElement
        readonly #subscriptions: Array<Subscription> = []
        #abort: AbortController | null = null
        #pending: HTMLElement | null = null

        constructor(service: StudioService) {
            this.#service = service
            this.#log = <div className="log" data-logic="ai-log"/>
            this.#prompt = <textarea data-logic="ai-prompt" rows={3} placeholder="Ask for drums, an 808 line, chords, a mix or a master…"/>
            this.#send = <button className="send" data-logic="ai-send" data-tip="Send to AI">Send</button>
            this.#keyState = <span className="key-state" data-logic="ai-key-state"/>
            this.#settings = this.#buildSettings()
            const settingsToggle: HTMLButtonElement = <button className="icon" data-logic="ai-settings-toggle" data-tip="AI settings" title="AI settings (API key)">⚙</button>
            settingsToggle.onclick = () => this.#settings.classList.toggle("hidden")
            const closeButton: HTMLButtonElement = <button className="icon" title="Close (Alt+A)">✕</button>
            closeButton.onclick = () => close()
            this.#root = (
                <div className={className} data-logic="ai-panel">
                    <header>
                        <span className="title">✨ AI Producer</span>
                        {this.#keyState}
                        {settingsToggle}
                        {closeButton}
                    </header>
                    {this.#settings}
                    {this.#log}
                    <div className="quick">{QuickPrompts.map(text => {
                        const chip: HTMLButtonElement = <button className="chip">{text}</button>
                        chip.onclick = () => {this.#prompt.value = text; this.#prompt.focus()}
                        return chip
                    })}</div>
                    <footer>{this.#prompt}{this.#send}</footer>
                </div>
            )
            // typing in the panel must not trigger studio shortcuts
            this.#root.addEventListener("keydown", event => {
                event.stopPropagation()
                if (event.target === this.#prompt && event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault()
                    this.#ask()
                } else if (event.key === "Escape") {close()}
            })
            this.#root.addEventListener("keyup", event => event.stopPropagation())
            this.#send.onclick = () => this.#busy() ? this.#abort?.abort() : this.#ask()
            document.body.appendChild(this.#root)
            document.querySelector("[data-logic=ai-button]")?.classList.add("active")
            this.#subscriptions.push(service.projectProfileService.subscribe(() => close()))
            this.#refreshKeyState()
            if (!AiKeys.hasKey(AiKeys.settings().provider)) {
                this.#settings.classList.remove("hidden")
                this.#say("assistant", "Hi! Paste your own API key in the settings above (OpenAI, Anthropic, xAI, OpenRouter or Gemini). It stays in this browser only.")
            } else {
                this.#say("assistant", "What should we make? I can program drums, write 808s, chords and melodies, set the tempo, balance the mix or set the master. You preview every change before it lands.")
            }
            setTimeout(() => this.#prompt.focus(), 50)
            // read-only state for the headless tests (never exposes the key)
            ;(window as any).drippyAI = {
                bpm: () => service.hasProfile ? service.project.timelineBox.bpm.getValue() : null,
                summary: () => AiProject.summary(service),
                hasKey: () => AiKeys.hasKey(AiKeys.settings().provider)
            }
        }

        dispose(): void {
            this.#abort?.abort()
            this.#subscriptions.forEach(subscription => subscription.terminate())
            this.#root.remove()
        }

        #busy(): boolean {return this.#abort !== null}

        #buildSettings(): HTMLElement {
            const current = AiKeys.settings()
            const provider: HTMLSelectElement = <select data-logic="ai-provider" data-tip="AI provider"/>
            AiModel.Providers.forEach(entry => provider.appendChild(<option value={entry.id}>{entry.label}</option>))
            provider.value = current.provider
            const model: HTMLInputElement = <input type="text" data-logic="ai-model" spellcheck={false}/>
            const key: HTMLInputElement = <input type="password" data-logic="ai-key" autocomplete="off" spellcheck={false} data-tip="API key"/>
            const note: HTMLElement = <p className="note"/>
            const link: HTMLAnchorElement = <a target="_blank" rel="noopener">Get a key</a>
            const save: HTMLButtonElement = <button data-logic="ai-save-key">Save key</button>
            const forget: HTMLButtonElement = <button className="danger" data-logic="ai-forget" data-tip="Forget key">Forget key</button>
            const sync = () => {
                const id = provider.value as AiModel.ProviderId
                const info = AiModel.provider(id)
                model.placeholder = info.defaultModel
                model.value = AiKeys.settings().models[id] ?? ""
                key.value = ""
                key.placeholder = AiKeys.hasKey(id) ? `saved (${AiKeys.masked(id)}), paste to replace` : `paste your ${info.label} key (${info.keyHint})`
                note.textContent = info.note
                link.href = info.keyUrl
                forget.disabled = !AiKeys.hasKey(id)
                this.#refreshKeyState()
            }
            provider.onchange = () => {
                AiKeys.saveSettings({...AiKeys.settings(), provider: provider.value as AiModel.ProviderId})
                sync()
            }
            model.onchange = () => {
                const settings = AiKeys.settings()
                AiKeys.saveSettings({...settings, models: {...settings.models, [provider.value]: model.value.trim()}})
            }
            save.onclick = () => {
                if (key.value.trim() === "") {return}
                AiKeys.setKey(provider.value as AiModel.ProviderId, key.value)
                AiKeys.saveSettings({...AiKeys.settings(), provider: provider.value as AiModel.ProviderId})
                sync()
                this.#say("assistant", `Key saved for ${AiModel.provider(provider.value).label}, in this browser only.`)
            }
            forget.onclick = () => {
                AiKeys.forget(provider.value as AiModel.ProviderId)
                sync()
                this.#say("assistant", `Forgot the ${AiModel.provider(provider.value).label} key on this browser.`)
            }
            const element: HTMLElement = (
                <div className="settings hidden" data-logic="ai-settings">
                    <label>Provider {provider}</label>
                    <label>Model {model}</label>
                    <label>API key {key}</label>
                    <div className="row">{save}{forget}{link}</div>
                    {note}
                    <p className="note privacy">Your key is stored only in this browser (localStorage) and sent only to the provider you
                        pick. It is never saved in projects, bundles, the cloud or rooms. Requests include a small summary of the
                        project (tempo, key, tracks, channel names and the selected pattern's notes).</p>
                </div>
            )
            sync()
            return element
        }

        #refreshKeyState(): void {
            const id = AiKeys.settings().provider
            this.#keyState.textContent = AiKeys.hasKey(id) ? `${AiModel.provider(id).label} · ${AiKeys.model(id)}` : "no key"
            this.#keyState.classList.toggle("missing", !AiKeys.hasKey(id))
        }

        #say(role: "user" | "assistant" | "error", text: string): HTMLElement {
            const element: HTMLElement = <div className={`msg ${role}`}>{text}</div>
            this.#log.appendChild(element)
            this.#log.scrollTop = this.#log.scrollHeight
            return element
        }

        async #ask(): Promise<void> {
            const prompt = this.#prompt.value.trim()
            if (prompt === "" || this.#busy()) {return}
            const provider = AiKeys.settings().provider
            if (!AiKeys.hasKey(provider)) {
                this.#settings.classList.remove("hidden")
                this.#say("error", "Add your API key first (⚙ settings).")
                return
            }
            this.#discardPending()
            this.#say("user", prompt)
            this.#prompt.value = ""
            const thinking = this.#say("assistant", "Thinking…")
            thinking.classList.add("thinking")
            this.#abort = new AbortController()
            this.#send.textContent = "Stop"
            try {
                const answer = await AiClient.ask(provider, prompt, AiProject.summary(this.#service), this.#abort.signal)
                thinking.remove()
                this.#propose(answer)
            } catch (error) {
                thinking.remove()
                if ((error as Error)?.name === "AbortError") {this.#say("error", "Stopped.")} else {
                    this.#say("error", error instanceof AiClient.AiError ? error.message : "Something went wrong talking to the AI.")
                }
            } finally {
                this.#abort = null
                this.#send.textContent = "Send"
            }
        }

        #discardPending(): void {
            if (this.#pending === null) {return}
            this.#pending.classList.add("discarded")
            this.#pending.querySelectorAll("button").forEach(button => button.remove())
            this.#pending = null
        }

        #propose(answer: AiModel.Answer): void {
            if (answer.reply !== "") {this.#say("assistant", answer.reply)}
            const tips = answer.actions.filter((action): action is Extract<AiModel.Action, { type: "mix_tip" }> => action.type === "mix_tip")
            tips.forEach(tip => this.#say("assistant", `🎚 ${tip.text}`).classList.add("tip"))
            const edits = answer.actions.filter(action => action.type !== "mix_tip")
            if (edits.length === 0) {
                if (answer.reply === "" && tips.length === 0) {this.#say("error", "The AI answered without anything usable. Try rephrasing.")}
                return
            }
            const preview = AiProject.preview(this.#service, edits)
            const apply: HTMLButtonElement = <button className="apply" data-logic="ai-apply" data-tip="Apply AI changes">Apply</button>
            const discard: HTMLButtonElement = <button data-logic="ai-discard">Discard</button>
            const card: HTMLElement = (
                <div className="proposal" data-logic="ai-proposal">
                    <div className="head">Proposed changes{answer.dropped > 0 ? ` (${answer.dropped} invalid skipped)` : ""}</div>
                    {preview.lines.map(line => line.grid !== undefined
                        ? <div className="grid-line"><span className="label">{line.text}</span><code>{line.grid}</code></div>
                        : <div className={line.warn === true ? "line warn" : "line"}>{line.text}</div>)}
                    <div className="row">{apply}{discard}</div>
                </div>
            )
            apply.disabled = !preview.applicable
            apply.onclick = () => {
                if (!this.#service.hasProfile) {return}
                const result = AiProject.apply(this.#service, edits)
                card.classList.add("applied")
                card.querySelectorAll("button").forEach(button => button.remove())
                card.appendChild(<div className="line done">{`Applied ${result.applied} change${result.applied === 1 ? "" : "s"}. ⌘Z / Ctrl+Z undoes all of it.`}</div>)
                this.#pending = null
                AiProject.reveal(this.#service, result)
            }
            discard.onclick = () => this.#discardPending()
            this.#pending = card
            this.#log.appendChild(card)
            this.#log.scrollTop = this.#log.scrollHeight
        }
    }
}
