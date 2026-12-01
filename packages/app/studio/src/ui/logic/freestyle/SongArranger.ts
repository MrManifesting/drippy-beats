import {asInstanceOf, UUID} from "@opendaw/lib-std"
import {PPQN, ppqn} from "@opendaw/lib-dsp"
import {AudioRegionBox, AudioUnitBox, MarkerBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {AnyRegionBoxAdapter, NoteRegionBoxAdapter, RegionAdapters} from "@opendaw/studio-adapters"
import {Project} from "@opendaw/studio-core"
import {FreestyleSession} from "./FreestyleSession"

// Freestyle-to-song: turns the loop you freestyled over into a song (intro, verses, hooks, outro) by copying the
// loop's regions into each section and leaving out parts per section. Markers named Intro / Verse / Hook / Bridge /
// Outro set the plan; without them a default plan is added after the existing music.

export type SectionKind = "intro" | "verse" | "hook" | "bridge" | "outro"
export type Role = "drums" | "bass" | "music" | "vocal"
export type Section = { readonly kind: SectionKind, readonly label: string, readonly start: ppqn, readonly length: ppqn }

export const SectionBars: Record<SectionKind, number> = {intro: 4, verse: 8, hook: 8, bridge: 4, outro: 4}
export const DefaultPlan: ReadonlyArray<[SectionKind, string]> = [
    ["intro", "Intro"], ["verse", "Verse 1"], ["hook", "Hook"], ["verse", "Verse 2"], ["hook", "Hook"], ["outro", "Outro"]
]
export const SectionHues: Record<SectionKind, number> = {intro: 200, verse: 120, hook: 320, bridge: 40, outro: 260}

export const kindOf = (label: string): SectionKind | null => {
    const text = label.toLowerCase()
    if (/intro/.test(text)) {return "intro"}
    if (/hook|chorus|drop/.test(text)) {return "hook"}
    if (/verse/.test(text)) {return "verse"}
    if (/bridge|break/.test(text)) {return "bridge"}
    if (/outro|end/.test(text)) {return "outro"}
    return null
}

// which parts play in which section; the vocal comp goes in the hooks, verses stay open for new verses
export const plays = (kind: SectionKind, role: Role): boolean => {
    switch (kind) {
        case "intro": return role === "music"
        case "verse": return role !== "vocal"
        case "hook": return true
        case "bridge": return role === "music" || role === "vocal"
        case "outro": return role === "music" || role === "drums"
    }
}

// section length: the usual number of bars, rounded to whole loops (never shorter than one loop)
export const sectionLength = (kind: SectionKind, loop: ppqn): ppqn => {
    const bars = SectionBars[kind] * PPQN.Bar
    return Math.max(1, Math.round(bars / loop)) * loop
}

export const defaultPlan = (start: ppqn, loop: ppqn): ReadonlyArray<Section> => {
    let position = start
    return DefaultPlan.map(([kind, label]) => {
        const section = {kind, label, start: position, length: sectionLength(kind, loop)}
        position += section.length
        return section
    })
}

// markers whose names look like sections become the plan; each section runs to the next marker
export const planFromMarkers = (markers: ReadonlyArray<{ position: ppqn, label: string }>, loop: ppqn): ReadonlyArray<Section> => {
    const sorted = [...markers].sort((a, b) => a.position - b.position)
    const sections: Array<Section> = []
    sorted.forEach((marker, index) => {
        const kind = kindOf(marker.label)
        if (kind === null) {return}
        const next = sorted[index + 1]
        const raw = next === undefined ? sectionLength(kind, loop) : next.position - marker.position
        const length = Math.max(loop, Math.floor(raw / loop) * loop)
        sections.push({kind, label: marker.label, start: marker.position, length})
    })
    return sections
}

export const describePlan = (plan: ReadonlyArray<Section>): string =>
    plan.map(section => `${section.label} ${Math.round(section.length / PPQN.Bar)}`).join(" · ")

export namespace SongArranger {
    // offset/length: the part of the region inside the loop; loopOffset: where the pattern is at that point
    type Source = { region: AnyRegionBoxAdapter, role: Role, offset: ppqn, length: ppqn, loopOffset: ppqn }

    const roleOf = (unit: AudioUnitBox): Role | null => {
        if (FreestyleSession.isVocalUnit(unit)) {return "vocal"}
        if (FreestyleSession.isVocalSide(unit)) {return null}
        const input = unit.input.pointerHub.incoming().at(0)?.box
        if (input === undefined) {return null} // aux and bus units carry no regions of their own
        const label = FreestyleSession.unitLabel(unit)
        if (input.name === "PlayfieldDeviceBox" || /drum|kit|perc|hat|kick|snare|clap/i.test(label)) {return "drums"}
        if (/808|bass|sub/i.test(label)) {return "bass"}
        return "music"
    }

    const markers = (project: Project): ReadonlyArray<{ position: ppqn, label: string }> =>
        project.timelineBoxAdapter.markerTrack.events.asArray().map(marker => ({position: marker.position, label: marker.label}))

    // where a default plan starts: after the last region anywhere, on a bar line
    const songEnd = (project: Project): ppqn => {
        let end = 0
        for (const unit of FreestyleSession.audioUnits(project)) {
            for (const {box} of unit.tracks.pointerHub.incoming()) {
                for (const {box: region} of asInstanceOf(box, TrackBox).regions.pointerHub.incoming()) {
                    end = Math.max(end, RegionAdapters.for(project.boxAdapters, region).complete)
                }
            }
        }
        return Math.ceil(end / PPQN.Bar) * PPQN.Bar
    }

    export const plan = (project: Project): { sections: ReadonlyArray<Section>, fromMarkers: boolean } => {
        const [from, to] = FreestyleSession.loopRange(project)
        const loop = Math.max(PPQN.Bar, to - from)
        const fromMarkers = planFromMarkers(markers(project), loop)
            .filter(section => section.start >= to || section.start + section.length <= from)
        if (fromMarkers.length > 0) {return {sections: fromMarkers, fromMarkers: true}}
        return {sections: defaultPlan(Math.max(songEnd(project), to), loop), fromMarkers: false}
    }

    // the regions that make up the loop, with the part each one plays
    export const sources = (project: Project): ReadonlyArray<Source> => {
        const [from, to] = FreestyleSession.loopRange(project)
        const result: Array<Source> = []
        for (const unit of FreestyleSession.audioUnits(project)) {
            const role = roleOf(unit)
            if (role === null) {continue}
            const comps = role === "vocal" ? FreestyleSession.compRegions(unit) : []
            for (const {box} of unit.tracks.pointerHub.incoming()) {
                for (const {box: regionBox} of asInstanceOf(box, TrackBox).regions.pointerHub.incoming()) {
                    if (!(regionBox instanceof NoteRegionBox || regionBox instanceof AudioRegionBox)) {continue}
                    if (role === "vocal") {
                        // the comp if there is one, else whatever take is not muted
                        const isComp = regionBox instanceof AudioRegionBox && FreestyleSession.isComp(regionBox)
                        if (comps.length > 0 ? !isComp : regionBox.mute.getValue()) {continue}
                    }
                    if (regionBox.mute.getValue()) {continue}
                    const region = RegionAdapters.for(project.boxAdapters, regionBox)
                    if (region instanceof NoteRegionBoxAdapter) {
                        // a pattern clip can be longer than the loop: take the part that plays inside it
                        const start = Math.max(region.position, from), end = Math.min(region.complete, to)
                        if (end - start < PPQN.SemiQuaver) {continue}
                        const loopDuration = Math.max(1, region.loopDuration)
                        const loopOffset = ((start - region.position + region.loopOffset) % loopDuration + loopDuration) % loopDuration
                        result.push({region, role, offset: start - from, length: end - start, loopOffset})
                    } else {
                        if (region.position < from - 1 || region.complete > to + 2) {continue} // audio: only what sits inside the loop
                        result.push({region, role, offset: region.position - from, length: region.duration, loopOffset: 0})
                    }
                }
            }
        }
        return result
    }

    // note clips stay linked to the loop's pattern (FL-style pattern clips); audio goes through duplicateRegion
    const copy = (project: Project, source: Source, position: ppqn): boolean => {
        const {region} = source
        if (!(region instanceof NoteRegionBoxAdapter)) {
            return project.api.duplicateRegion(region, {position}).nonEmpty()
        }
        if (region.trackBoxAdapter.isEmpty()) {return false}
        const track = region.trackBoxAdapter.unwrap()
        const start = Math.round(position), complete = start + source.length
        const solver = project.overlapResolver.fromRange(track, start, complete)
        region.copyTo({position: start, duration: source.length, loopOffset: source.loopOffset, target: track.box.regions})
        solver()
        return true
    }

    export type Result = { sections: ReadonlyArray<Section>, copies: number, fromMarkers: boolean, start: ppqn, end: ppqn }

    // one undo step: markers (when the plan is new) and all region copies
    export const arrange = (project: Project): Result => {
        const {sections, fromMarkers} = plan(project)
        const [from, to] = FreestyleSession.loopRange(project)
        const loop = Math.max(PPQN.Bar, to - from)
        const list = sources(project)
        let copies = 0
        project.editing.modify(() => {
            if (!fromMarkers) {
                const markerTrack = project.timelineBoxAdapter.markerTrack
                for (const section of sections) {
                    MarkerBox.create(project.boxGraph, UUID.generate(), box => {
                        box.position.setValue(section.start)
                        box.label.setValue(section.label)
                        box.hue.setValue(SectionHues[section.kind])
                        box.track.refer(markerTrack.object.markers)
                    })
                }
            }
            for (const section of sections) {
                for (let repeat = 0; repeat < Math.round(section.length / loop); repeat++) {
                    for (const source of list) {
                        if (!plays(section.kind, source.role)) {continue}
                        const position = section.start + repeat * loop + source.offset
                        if (copy(project, source, position)) {copies++}
                    }
                }
            }
        })
        const start = sections.at(0)?.start ?? to
        const last = sections.at(-1)
        return {sections, copies, fromMarkers, start, end: last === undefined ? to : last.start + last.length}
    }
}
