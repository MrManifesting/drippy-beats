import {Option, UUID} from "@opendaw/lib-std"
import {Project, ProjectMeta, ProjectProfile} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {SampleLab} from "@/ui/logic/sampling/SampleLab"

// Drippy Beats: openDAW's Neural Demux (htdemucs v4) now runs through the Sample Lab's "Split stems" flow
// (stem choice, size/memory warnings, progress with time left, cancel, WebGPU -> CPU fallback). See
// ui/logic/sampling/StemSplitter.ts for the inference part, which still uses @opendaw/lib-inference unchanged.
export namespace NeuralDemux {
    export const run = async (service: StudioService): Promise<void> => {
        if (!service.hasProfile) {
            service.projectProfileService.setValue(Option.wrap(
                new ProjectProfile(UUID.generate(), Project.new(service), ProjectMeta.init("Untitled"), Option.None)))
            await new Promise(resolve => setTimeout(resolve, 300))
        }
        SampleLab.open(service, "stems")
    }
    export const splitFile = async (service: StudioService): Promise<void> => {
        await run(service)
        SampleLab.splitFile(service)
    }
}
