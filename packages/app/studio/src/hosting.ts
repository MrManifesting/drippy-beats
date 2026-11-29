import {RouteLocation} from "@opendaw/lib-jsx"

// Where this build is hosted. A production build can live below a sub path (GitHub Pages:
// https://mrmanifesting.github.io/drippy-beats/), set at build time with DRIPPY_BASE (→ vite `base`).
export namespace Hosting {
    export const SourceCodeUrl = "https://github.com/MrManifesting/drippy-beats"
    export const LiveUrl = "https://mrmanifesting.github.io/drippy-beats/"

    // "" for a root deployment, "/drippy-beats" below a sub path (no trailing slash)
    export const base: string = import.meta.env.BASE_URL.replace(/\/$/, "")
    const isDev = import.meta.env.DEV

    // The openDAW manuals and scripting docs are not part of this bundle: outside the dev server
    // (which proxies them) they open on opendaw.studio.
    export const docsUrl = (path: string): string => isDev ? path : `https://opendaw.studio${path}`

    export const routePath = (): string => RouteLocation.fromBrowserPath(location.pathname)

    export const install = (): void => {
        (globalThis as { __ROUTE_BASE__?: string }).__ROUTE_BASE__ = base
        if (isDev) {return}
        // plain <a href="/manuals/…"> links all over the studio
        document.addEventListener("click", (event: MouseEvent) => {
            const anchor = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null
            if (anchor === null) {return}
            const url = new URL(anchor.href, location.href)
            if (url.origin !== location.origin) {return}
            const path = url.pathname
            if (/^\/(manuals|docs)(\/|$)/.test(path)) {
                event.preventDefault()
                window.open(docsUrl(path) + url.search + url.hash, anchor.target || "_blank", "noopener")
            }
        }, true)
    }
}
