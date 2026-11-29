import css from "./DrippyCoach.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {StudioService} from "@/service/StudioService"

// Coach marks: a highlight ring around a part of the studio and a card with Back / Next / Skip.
// Steps can prepare the studio first (open the Channel Rack, the mixer...), so a tour shows real things.
export type CoachStep = {
    readonly title: string
    readonly text: string
    readonly keys?: ReadonlyArray<{ readonly label: string, readonly fl?: boolean }>
    readonly target?: () => Element | null
    readonly before?: (service: StudioService) => void | Promise<void>
}

export type CoachTour = { readonly id: string, readonly name: string, readonly steps: ReadonlyArray<CoachStep> }

const className = Html.adoptStyleSheet(css, "DrippyCoach")

export namespace DrippyCoach {
    let active: Run | null = null

    export const isRunning = (): boolean => active !== null
    export const current = (): { tour: string, step: number } | null =>
        active === null ? null : {tour: active.tour.id, step: active.index}

    export const start = (service: StudioService, tour: CoachTour): void => {
        active?.finish()
        active = new Run(service, tour)
    }

    export const stop = (): void => {active?.finish()}

    class Run {
        readonly tour: CoachTour
        readonly #service: StudioService
        readonly #root: HTMLElement
        readonly #ring: HTMLElement
        readonly #card: HTMLElement
        readonly #onKey: (event: KeyboardEvent) => void
        #frame: number = 0
        index: number = 0

        constructor(service: StudioService, tour: CoachTour) {
            this.#service = service
            this.tour = tour
            this.#root = document.createElement("div")
            this.#root.className = className
            this.#root.setAttribute("data-logic", "coach")
            this.#ring = document.createElement("div")
            this.#ring.className = "ring"
            this.#card = document.createElement("div")
            this.#card.className = "card"
            this.#root.append(this.#ring, this.#card)
            document.body.appendChild(this.#root)
            this.#onKey = (event: KeyboardEvent) => {
                if (event.key === "Escape") {this.finish()}
                else if (event.key === "ArrowRight" || event.key === "Enter") {this.go(this.index + 1)}
                else if (event.key === "ArrowLeft") {this.go(this.index - 1)}
                else {return}
                event.preventDefault()
                event.stopImmediatePropagation()
            }
            window.addEventListener("keydown", this.#onKey, {capture: true})
            const loop = () => {
                this.#place()
                this.#frame = requestAnimationFrame(loop)
            }
            this.#frame = requestAnimationFrame(loop)
            this.go(0).finally()
        }

        async go(index: number): Promise<void> {
            if (index < 0) {return}
            if (index >= this.tour.steps.length) {this.finish(); return}
            this.index = index
            const step = this.tour.steps[index]
            if (step.before !== undefined) {
                try {await step.before(this.#service)} catch (reason) {console.warn("coach step", reason)}
                await new Promise(resolve => setTimeout(resolve, 250))
            }
            if (this.index !== index || active !== this) {return}
            this.#render(step)
        }

        #render(step: CoachStep): void {
            const card = this.#card
            card.replaceChildren()
            const kicker = document.createElement("div")
            kicker.className = "kicker"
            kicker.textContent = this.tour.name
            const title = document.createElement("h3")
            title.textContent = step.title
            const text = document.createElement("p")
            text.textContent = step.text
            card.append(kicker, title, text)
            if (step.keys !== undefined && step.keys.length > 0) {
                const keys = document.createElement("div")
                keys.className = "keys"
                step.keys.forEach(({label, fl}) => {
                    const key = document.createElement("span")
                    key.textContent = label
                    if (fl === true) {key.className = "fl"}
                    keys.appendChild(key)
                })
                card.appendChild(keys)
            }
            const buttons = document.createElement("div")
            buttons.className = "buttons"
            const progress = document.createElement("span")
            progress.className = "progress"
            progress.textContent = `${this.index + 1} / ${this.tour.steps.length}`
            const button = (label: string, cls: string, action: () => void) => {
                const element = document.createElement("button")
                element.textContent = label
                element.className = cls
                element.setAttribute("data-coach", cls)
                element.onclick = event => {event.stopPropagation(); action()}
                return element
            }
            const last = this.index === this.tour.steps.length - 1
            buttons.append(progress,
                button("Skip", "skip", () => this.finish()),
                ...(this.index > 0 ? [button("Back", "back", () => this.go(this.index - 1))] : []),
                button(last ? "Done" : "Next", "primary", () => this.go(this.index + 1)))
            card.appendChild(buttons)
            this.#place()
        }

        #place(): void {
            const step = this.tour.steps[this.index]
            const target = step?.target?.() ?? null
            const card = this.#card
            const width = window.innerWidth, height = window.innerHeight
            const cardW = card.offsetWidth || 300, cardH = card.offsetHeight || 180
            if (target === null || !target.isConnected) {
                this.#ring.style.display = "none"
                card.style.left = `${(width - cardW) / 2}px`
                card.style.top = `${(height - cardH) / 2}px`
                return
            }
            const r = target.getBoundingClientRect()
            const pad = 4
            const left = Math.max(2, r.left - pad), top = Math.max(2, r.top - pad)
            const right = Math.min(width - 2, r.right + pad), bottom = Math.min(height - 2, r.bottom + pad)
            Object.assign(this.#ring.style, {
                display: "block", left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px`
            })
            // below, above, right, left of the target, else centred over it
            const gap = 12
            let x = Math.min(Math.max(8, left), width - cardW - 8)
            let y: number
            if (bottom + gap + cardH < height) {y = bottom + gap}
            else if (top - gap - cardH > 0) {y = top - gap - cardH}
            else if (right + gap + cardW < width) {x = right + gap; y = Math.min(Math.max(8, top), height - cardH - 8)}
            else if (left - gap - cardW > 0) {x = left - gap - cardW; y = Math.min(Math.max(8, top), height - cardH - 8)}
            else {x = (width - cardW) / 2; y = Math.max(8, Math.min(height - cardH - 8, top + 16))}
            card.style.left = `${x}px`
            card.style.top = `${y}px`
        }

        finish(): void {
            cancelAnimationFrame(this.#frame)
            window.removeEventListener("keydown", this.#onKey, {capture: true})
            this.#root.remove()
            if (active === this) {active = null}
        }
    }
}
