import {DefaultObservableValue, int} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {NoteEventCollectionBoxAdapter, NoteRegionBoxAdapter} from "@opendaw/studio-adapters"
import {Project} from "@opendaw/studio-core"

/**
 * FL Studio-style ghost notes for the piano roll: the notes of every other pattern (note region) that plays at the
 * same time, on any track, drawn faintly behind the notes you edit. Purely visual: nothing is written to the project.
 */
export namespace GhostNotes {
    const StorageKey = "drippy:ghost-notes"
    export const enabled = new DefaultObservableValue<boolean>((() => {
        try {return localStorage.getItem(StorageKey) !== "off"} catch {return true}
    })())
    enabled.subscribe(owner => {
        try {localStorage.setItem(StorageKey, owner.getValue() ? "on" : "off")} catch {/* private mode */}
    })
    export const toggle = (): void => enabled.setValue(!enabled.getValue())

    export type Ghost = {
        readonly position: ppqn // absolute timeline position
        readonly complete: ppqn
        readonly pitch: int
        readonly hue: int
        readonly sameTrack: boolean
    }

    export type Source = { readonly region: NoteRegionBoxAdapter, readonly collection: NoteEventCollectionBoxAdapter, readonly sameTrack: boolean }

    // every other, unmuted note region in the project; empty when the edited content isn't a timeline region (clips)
    export const sources = (project: Project, edited: NoteEventCollectionBoxAdapter): ReadonlyArray<Source> => {
        const regions: Array<NoteRegionBoxAdapter> = project.rootBoxAdapter.audioUnits.adapters()
            .flatMap(unit => unit.tracks.values())
            .flatMap(track => track.regions.collection.asArray())
            .filter((region): region is NoteRegionBoxAdapter => region instanceof NoteRegionBoxAdapter)
        const own = regions.filter(region => region.optCollection.mapOr(content => content === edited, false))
        if (own.length === 0) {return []}
        const ownTracks = new Set(own.flatMap(region => region.trackBoxAdapter.mapOr(track => [track], [])))
        const result: Array<Source> = []
        for (const region of regions) {
            if (region.mute) {continue}
            const collection = region.optCollection.unwrapOrNull()
            if (collection === null || collection === edited) {continue}
            result.push({region, collection, sameTrack: region.trackBoxAdapter.mapOr(track => ownTracks.has(track), false)})
        }
        return result
    }

    // the notes those regions play between [from, to) in absolute timeline positions (loops unrolled)
    export const collect = (sources: ReadonlyArray<Source>, from: ppqn, to: ppqn, limit: int = 4000): ReadonlyArray<Ghost> => {
        const ghosts: Array<Ghost> = []
        for (const {region, collection, sameTrack} of sources) {
            const start = Math.max(from, region.position)
            const end = Math.min(to, region.complete)
            if (start >= end) {continue}
            const loop = region.loopDuration
            if (loop <= 0) {continue}
            // pass k starts at region.offset + k * loop (offset = position - loopOffset)
            const firstPass = Math.floor((start - region.offset) / loop)
            for (let pass = firstPass; region.offset + pass * loop < end; pass++) {
                const passStart = region.offset + pass * loop
                for (const note of collection.events.asArray()) {
                    if (note.position >= loop) {continue}
                    const position = passStart + note.position
                    const complete = Math.min(position + note.duration, passStart + loop, region.complete)
                    if (complete <= start || position >= end || position < region.position) {continue}
                    ghosts.push({position, complete, pitch: note.pitch, hue: region.hue, sameTrack})
                    if (ghosts.length >= limit) {return ghosts}
                }
            }
        }
        return ghosts
    }
}
