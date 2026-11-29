import {AiModel} from "./AiModel"

// Bring-your-own-key: the key lives in THIS browser's localStorage only. It is sent to the chosen provider and
// nowhere else; it is never written into projects, bundles, cloud saves, rooms or logs.
export namespace AiKeys {
    const KeyPrefix = "drippy:ai:key:"
    const SettingsKey = "drippy:ai:settings"
    type Settings = { provider: AiModel.ProviderId, models: Partial<Record<AiModel.ProviderId, string>> }

    export const settings = (): Settings => {
        try {
            const parsed = JSON.parse(localStorage.getItem(SettingsKey) ?? "{}")
            return {provider: AiModel.provider(parsed.provider).id, models: typeof parsed.models === "object" && parsed.models !== null ? parsed.models : {}}
        } catch {return {provider: "openai", models: {}}}
    }
    export const saveSettings = (next: Settings): void => {
        try {localStorage.setItem(SettingsKey, JSON.stringify(next))} catch {/* private mode */}
    }
    export const model = (id: AiModel.ProviderId): string => settings().models[id]?.trim() || AiModel.provider(id).defaultModel
    export const key = (id: AiModel.ProviderId): string | null => {
        try {return localStorage.getItem(KeyPrefix + id)} catch {return null}
    }
    export const hasKey = (id: AiModel.ProviderId): boolean => (key(id) ?? "") !== ""
    export const setKey = (id: AiModel.ProviderId, value: string): void => {
        try {localStorage.setItem(KeyPrefix + id, value.trim())} catch {/* private mode */}
    }
    // forget the key of one provider, or all of them
    export const forget = (id?: AiModel.ProviderId): void => {
        try {
            AiModel.Providers.filter(entry => id === undefined || entry.id === id)
                .forEach(entry => localStorage.removeItem(KeyPrefix + entry.id))
        } catch {/* private mode */}
    }
    // a masked preview for the settings ("sk-…f3a9"), never the key itself
    export const masked = (id: AiModel.ProviderId): string => {
        const value = key(id) ?? ""
        return value.length < 8 ? (value === "" ? "" : "••••") : `${value.slice(0, 3)}…${value.slice(-4)}`
    }
}

export namespace AiClient {
    export class AiError extends Error {}

    const scrub = (text: string, apiKey: string): string => apiKey.length >= 6 ? text.split(apiKey).join("[key]") : text

    export const ask = async (providerId: AiModel.ProviderId, prompt: string, summary: unknown, signal?: AbortSignal): Promise<AiModel.Answer> => {
        const apiKey = AiKeys.key(providerId) ?? ""
        if (apiKey === "") {throw new AiError("Add your API key in AI settings first.")}
        const provider = AiModel.provider(providerId)
        const model = AiKeys.model(providerId)
        const user = `Project summary (JSON):\n${JSON.stringify(summary)}\n\nRequest: ${prompt}`
        let response: Response
        const headers: Record<string, string> = {"content-type": "application/json"}
        let body: unknown
        if (provider.style === "anthropic") {
            headers["x-api-key"] = apiKey
            headers["anthropic-version"] = "2023-06-01"
            headers["anthropic-dangerous-direct-browser-access"] = "true"
            body = {model, max_tokens: 4000, system: AiModel.SystemPrompt, messages: [{role: "user", content: user}]}
        } else {
            headers["authorization"] = `Bearer ${apiKey}`
            if (providerId === "openrouter") {headers["X-Title"] = "Drippy Beats"}
            body = {model, temperature: 0.7, messages: [{role: "system", content: AiModel.SystemPrompt}, {role: "user", content: user}],
                ...(provider.jsonMode ? {response_format: {type: "json_object"}} : {})}
        }
        try {
            response = await fetch(provider.url, {method: "POST", headers, body: JSON.stringify(body), signal})
        } catch (error) {
            if ((error as Error)?.name === "AbortError") {throw error}
            throw new AiError(`Could not reach ${provider.label}. Check your connection (or an ad blocker / network filter).`)
        }
        const text = await response.text()
        if (!response.ok) {throw new AiError(scrub(AiModel.errorMessage(response.status, text), apiKey))}
        let content = ""
        try {
            const json = JSON.parse(text)
            content = provider.style === "anthropic"
                ? (json.content ?? []).filter((part: any) => part?.type === "text").map((part: any) => part.text).join("")
                : json.choices?.[0]?.message?.content ?? ""
        } catch {
            throw new AiError(`${provider.label} sent an unreadable answer.`)
        }
        if (typeof content !== "string" || content.trim() === "") {throw new AiError(`${provider.label} sent an empty answer. Try again or pick another model.`)}
        return AiModel.parseAnswer(content)
    }
}
