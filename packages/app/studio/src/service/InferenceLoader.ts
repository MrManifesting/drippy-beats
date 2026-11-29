import {isNull, Nullable} from "@opendaw/lib-std"
import type * as InferenceLib from "@opendaw/lib-inference"
import {Workers} from "@opendaw/studio-core"

type InferenceModule = typeof InferenceLib

let cached: Nullable<InferenceModule> = null

// Drippy Beats: assets.opendaw.studio only answers CORS requests from openDAW's own origins and localhost, so on any
// other host (GitHub Pages) the stem models load from the same files on Hugging Face instead, pinned to a commit.
// The library still checks every download against the SHA-256 it ships with, so a mirror can't swap the model.
const Mirrors: Readonly<Record<string, {url: string, bytes: number}>> = {
    // smank/htdemucs-onnx (MIT)
    "d2b401f322558cd57d67a752ed7be3fa55178a0626011eda8ac7bb74e17280c0": {
        url: "https://huggingface.co/smank/htdemucs-onnx/resolve/fb1fd25aa6260c253d86bbb4aa26b73aebc79f10/htdemucs.onnx",
        bytes: 304_321_552
    },
    // jackjiangxinfa/demucs-onnx (Apache-2.0)
    "0cf9f378b3a736efacafe09b8c07aafbb3109568c274ffb7b963b540aa1978d2": {
        url: "https://huggingface.co/jackjiangxinfa/demucs-onnx/resolve/49fcb820b3fa39937e955dda5cef1ad35dec1f7c/model.onnx",
        bytes: 304_330_587
    }
}

export const assetsServeThisOrigin = (hostname: string = location.hostname): boolean =>
    hostname === "localhost" || hostname === "127.0.0.1" || hostname === "opendaw.studio" || hostname.endsWith(".opendaw.studio")

export const installModelMirrors = (Inference: InferenceModule["Inference"], hostname: string = location.hostname): number => {
    let swapped = 0
    for (const key of ["stem-separation", "stem-separation-alt"] as const) {
        const model = Inference.modelDescriptor(key) as {url: string, bytes: number, sha256: string}
        const mirror = Mirrors[model.sha256]
        if (mirror === undefined) {continue}
        model.bytes = mirror.bytes // the shipped descriptor rounds the first model to 250 MB
        if (!assetsServeThisOrigin(hostname)) {
            model.url = mirror.url
            swapped++
        }
    }
    return swapped
}

/**
 * Lazy-load `@opendaw/lib-inference` and install it (once) on first use.
 * Keeps the lib-inference chunk out of the studio's boot bundle. Safe to
 * call from any feature that needs to run an inference task.
 */
export const ensureInference = async (): Promise<typeof InferenceLib.Inference> => {
    if (isNull(cached)) {
        cached = await import("@opendaw/lib-inference")
        cached.Inference.install({opfs: Workers.Opfs})
        installModelMirrors(cached.Inference)
    }
    return cached.Inference
}
