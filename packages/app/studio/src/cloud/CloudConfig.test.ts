import {describe, expect, it} from "vitest"
import {CloudConfig} from "./CloudConfig"

const key = "eyJhbGciOiJIUzI1NiJ9.eyJyb2xlIjoiYW5vbiJ9.signature-signature"

describe("CloudConfig.resolve", () => {
    it("is guest mode without a URL and key", () => {
        expect(CloudConfig.resolve({}, null)).toBeNull()
        expect(CloudConfig.resolve({VITE_SUPABASE_URL: "https://x.supabase.co"}, null)).toBeNull()
        expect(CloudConfig.resolve({VITE_SUPABASE_URL: "not a url", VITE_SUPABASE_ANON_KEY: key}, null)).toBeNull()
    })
    it("reads build settings and defaults to public STUN", () => {
        const settings = CloudConfig.resolve({VITE_SUPABASE_URL: "https://x.supabase.co/", VITE_SUPABASE_ANON_KEY: key}, null)
        expect(settings?.supabaseUrl).toBe("https://x.supabase.co")
        expect(settings?.iceServers).toBe(CloudConfig.DefaultIceServers)
    })
    it("lets the runtime config win", () => {
        const settings = CloudConfig.resolve({VITE_SUPABASE_URL: "https://a.supabase.co", VITE_SUPABASE_ANON_KEY: key},
            {supabaseUrl: "https://b.supabase.co", iceServers: [{urls: "turn:t.example.com:3478", username: "u", credential: "p"}]})
        expect(settings?.supabaseUrl).toBe("https://b.supabase.co")
        expect(settings?.iceServers).toEqual([{urls: "turn:t.example.com:3478", username: "u", credential: "p"}])
    })
    it("ignores invalid ICE servers", () => {
        expect(CloudConfig.parseIceServers("[{\"urls\":\"http://nope\"}]")).toBeNull()
        expect(CloudConfig.parseIceServers("garbage")).toBeNull()
        expect(CloudConfig.parseIceServers([{urls: ["stun:a:1", "turns:b:443"]}])).toEqual([{urls: ["stun:a:1", "turns:b:443"]}])
    })
})
