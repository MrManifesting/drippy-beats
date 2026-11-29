import {isInstanceOf, RuntimeNotifier} from "@opendaw/lib-std"
import {AudioUnitBox, NoteRegionBox, PlayfieldDeviceBox, TrackBox} from "@opendaw/studio-boxes"
import {StudioService} from "@/service/StudioService"
import {createStudioScriptHost} from "@/service/StudioScriptHost"
import {LogicViews} from "@/ui/logic/LogicViews"
import {DrippyContent} from "./DrippyContent"

// "New Drippy Trap Beat": builds the default template with the script runtime and opens the Channel Rack on the kit
export namespace DrippyTemplate {
    export const ProjectName = "Drippy Trap Beat"

    export const findKitRegion = (service: StudioService): NoteRegionBox | undefined => {
        if (!service.hasProfile) {return undefined}
        const playfield = service.project.boxGraph.boxes().find(box => box instanceof PlayfieldDeviceBox)
        if (!isInstanceOf(playfield, PlayfieldDeviceBox)) {return undefined}
        const unit = playfield.host.targetVertex.map(vertex => vertex.box).unwrapOrNull()
        if (!isInstanceOf(unit, AudioUnitBox)) {return undefined}
        for (const {box: track} of unit.tracks.pointerHub.incoming()) {
            if (!isInstanceOf(track, TrackBox)) {continue}
            const region = track.regions.pointerHub.incoming().map(({box}) => box)
                .find((box): box is NoteRegionBox => box instanceof NoteRegionBox)
            if (region !== undefined) {return region}
        }
        return undefined
    }

    // a note region by its label ("808", "Pad", ...)
    export const findRegionByLabel = (service: StudioService, label: string): NoteRegionBox | undefined => {
        if (!service.hasProfile) {return undefined}
        return service.project.boxGraph.boxes()
            .find((box): box is NoteRegionBox => box instanceof NoteRegionBox && box.label.getValue() === label)
    }

    export const create = async (service: StudioService): Promise<void> => {
        const before = service.optProject.unwrapOrNull()
        await createStudioScriptHost(service).executeScript(DrippyContent.templateSource(), {
            sampleRate: service.audioContext.sampleRate,
            baseFrequency: 440.0
        })
        // the studio swaps in the new project asynchronously, wait for it
        for (let attempt = 0; attempt < 100; attempt++) {
            const current = service.optProject.unwrapOrNull()
            if (current !== null && current !== before) {break}
            await new Promise(resolve => setTimeout(resolve, 50))
        }
        if (service.optProject.unwrapOrNull() === before) {return} // cancelled (unsaved changes kept) or failed
        await new Promise(resolve => setTimeout(resolve, 300)) // let the workspace mount
        const region = findKitRegion(service)
        if (region === undefined) {
            RuntimeNotifier.notify({message: "Drippy template loaded, but the drum pattern was not found.", icon: "Info"})
            return
        }
        LogicViews.openChannelRack(service, region)
    }
}
