import type {int} from "@opendaw/lib-std"
import type {ppqn} from "@opendaw/lib-dsp"

/**
 * FL Studio-style piano roll tools: strum, chop and slide (glide). Pure note math over plain note data —
 * no engine, no DOM, no box access — so it can be unit-tested in node and reused by the piano roll menu,
 * the step sequencer or the AI producer. The menu in PitchMenu.ts applies the results through the app's
 * own editing API (`editing.modify`, `copyTo`, `box.*.setValue`), so every change is one undo step.
 *
 * Slide notes: openDAW notes carry no slide flag — the engine decides glide per instrument. Glide-capable
 * instruments (Drip 808) glide when a new note starts while another is still held, so a "slide" here is
 * an overlap: the previous note is held into the target note. `isSlidePair` is the same test the piano
 * roll painter uses to draw the glide connector.
 */
export namespace NoteTools {
    export type Note = {
        readonly position: ppqn
        readonly duration: ppqn
        readonly pitch: int
    }

    /** Strum stagger per step, in ticks (960 ticks = one quarter note). 12 ticks is about 6 ms at 120 BPM. */
    export const StrumStep = {Light: 12, Medium: 24, Heavy: 48} as const

    /** Overlap that makes a slide audible without smearing the groove (12 ticks is about 6 ms at 120 BPM). */
    export const SlideOverlap: ppqn = 12

    /**
     * Strum: stagger notes that start together (a chord) by `stepTicks` per note, lowest pitch first.
     * Notes that already start alone are untouched. Returns only the notes that move, each with its new
     * position; the note objects are the same references that were passed in.
     */
    export const strum = <T extends Note>(notes: ReadonlyArray<T>, stepTicks: ppqn): ReadonlyArray<{note: T, position: ppqn}> => {
        if (stepTicks <= 0 || notes.length < 2) {return []}
        const byPosition = new Map<ppqn, Array<T>>()
        for (const note of notes) {
            const group = byPosition.get(note.position)
            if (group === undefined) {byPosition.set(note.position, [note])} else {group.push(note)}
        }
        const moved: Array<{note: T, position: ppqn}> = []
        for (const group of byPosition.values()) {
            if (group.length < 2) {continue}
            const sorted = [...group].sort((a, b) => a.pitch - b.pitch)
            sorted.forEach((note, index) => {
                if (index === 0) {return}
                moved.push({note, position: note.position + index * stepTicks})
            })
        }
        return moved
    }

    /**
     * Chop: split one note into `slices` equal slices. The slices tile the note exactly; any remainder
     * from the integer division lands on the last slice. Returns a single slice when the note is too
     * short to split (`duration < slices`) or `slices < 2`.
     */
    export const chop = (note: Note, slices: int): ReadonlyArray<{position: ppqn, duration: ppqn}> => {
        if (slices < 2 || note.duration < slices) {return [{position: note.position, duration: note.duration}]}
        const step = Math.floor(note.duration / slices)
        return Array.from({length: slices}, (_, index) => ({
            position: note.position + index * step,
            duration: index === slices - 1 ? note.duration - (slices - 1) * step : step
        }))
    }

    /**
     * The note a slide target glides from: the note that ends latest before (or exactly when) the target
     * starts. Notes that already overlap the target are not candidates — they are already slides.
     * Returns null when nothing ends before the target starts.
     */
    export const slideSource = <T extends Note>(notes: ReadonlyArray<T>, target: Note): T | null => {
        let best: T | null = null
        for (const note of notes) {
            if (note === target) {continue}
            const complete = note.position + note.duration
            if (complete > target.position) {continue}
            if (best === null || complete > best.position + best.duration
                || (complete === best.position + best.duration && note.position > best.position)) {
                best = note
            }
        }
        return best
    }

    /** New duration for a slide source so it stays held `overlap` ticks into the target note. */
    export const slideDuration = (source: Note, target: Note, overlap: ppqn = SlideOverlap): ppqn =>
        Math.max(source.duration, target.position - source.position + overlap)

    /**
     * True when `next` starts while `prev` is still held — a glide on overlap-glide instruments
     * (Drip 808). Notes that start together (a chord) are not a slide pair.
     */
    export const isSlidePair = (prev: Note, next: Note): boolean =>
        next.position > prev.position && prev.position + prev.duration > next.position
}
