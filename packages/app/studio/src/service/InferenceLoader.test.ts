import {describe, expect, it, vi} from "vitest"

vi.mock("@opendaw/studio-core", () => ({Workers: {}}))
const {assetsServeThisOrigin, installModelMirrors} = await import("./InferenceLoader")

const fakeInference = () => {
    const models: Record<string, {url: string, bytes: number, sha256: string}> = {
        "stem-separation": {url: "https://assets.opendaw.studio/models/htdemucs/v4/model.onnx", bytes: 250_000_000,
            sha256: "d2b401f322558cd57d67a752ed7be3fa55178a0626011eda8ac7bb74e17280c0"},
        "stem-separation-alt": {url: "https://assets.opendaw.studio/models/htdemucs-jx/v4/model.onnx", bytes: 304_330_587,
            sha256: "0cf9f378b3a736efacafe09b8c07aafbb3109568c274ffb7b963b540aa1978d2"}
    }
    return {models, Inference: {modelDescriptor: (key: string) => models[key]} as any}
}

describe("model mirrors", () => {
    it("knows which origins openDAW's asset server answers", () => {
        expect(assetsServeThisOrigin("localhost")).toBe(true)
        expect(assetsServeThisOrigin("opendaw.studio")).toBe(true)
        expect(assetsServeThisOrigin("mrmanifesting.github.io")).toBe(false)
    })
    it("loads the stem models from the pinned Hugging Face files on other hosts", () => {
        const {models, Inference} = fakeInference()
        expect(installModelMirrors(Inference, "mrmanifesting.github.io")).toBe(2)
        expect(models["stem-separation"].url).toMatch(/^https:\/\/huggingface\.co\/smank\/htdemucs-onnx\/resolve\/[0-9a-f]{40}\/htdemucs\.onnx$/)
        expect(models["stem-separation-alt"].url).toMatch(/jackjiangxinfa\/demucs-onnx\/resolve\/[0-9a-f]{40}\/model\.onnx$/)
        expect(models["stem-separation"].bytes).toBe(304_321_552)
    })
    it("keeps openDAW's own server on localhost", () => {
        const {models, Inference} = fakeInference()
        expect(installModelMirrors(Inference, "localhost")).toBe(0)
        expect(models["stem-separation"].url).toContain("assets.opendaw.studio")
    })
})
