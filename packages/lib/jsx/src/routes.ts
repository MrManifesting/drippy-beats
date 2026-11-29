import {isDefined, Lazy, Notifier, Observer, Option, Subscription} from "@opendaw/lib-std"

// The app can be served below a sub path (e.g. https://user.github.io/app/): the host page sets
// globalThis.__ROUTE_BASE__ ("/app", no trailing slash) before the first route is read. Routes stay root-relative.
const routeBase = (): string => {
    const base = (globalThis as { __ROUTE_BASE__?: unknown }).__ROUTE_BASE__
    return typeof base === "string" ? base.replace(/\/$/, "") : ""
}

export class RouteLocation {
    // the browser path for an app route ("/join/x" → "/app/join/x")
    static toBrowserPath(path: string): string {return `${routeBase()}${path}`}
    // the app route for a browser path ("/app/join/x" → "/join/x")
    static fromBrowserPath(pathname: string): string {
        const base = routeBase()
        if (base === "" || !pathname.startsWith(base)) {return pathname}
        const path = pathname.slice(base.length)
        return path.startsWith("/") ? path : `/${path}`
    }
    // an absolute URL for an app route, for links shared with other people
    static toUrl(path: string): string {return `${location.origin}${RouteLocation.toBrowserPath(path)}`}

    @Lazy
    static get(): RouteLocation {return new RouteLocation()}

    readonly #notifier: Notifier<RouteLocation> = new Notifier<RouteLocation>()

    private constructor() {
        window.addEventListener("popstate", () => this.#notifier.notify(this))
        this.#setCanonical()
    }

    // Pushes a new history entry, so the browser's back button returns to the previous path.
    navigateTo(path: string): boolean {
        if (this.path === path) {
            return false
        }
        history.pushState(null, "", RouteLocation.toBrowserPath(path))
        this.#setCanonical()
        this.#notifier.notify(this)
        return true
    }

    // Replaces the current history entry, so the previous path cannot be reached with the back button
    // (for redirects and consumed deep links that must not be revisited).
    replaceWith(path: string): boolean {
        if (this.path === path) {
            return false
        }
        history.replaceState(null, "", RouteLocation.toBrowserPath(path))
        this.#setCanonical()
        this.#notifier.notify(this)
        return true
    }

    catchupAndSubscribe(observer: Observer<RouteLocation>): Subscription {
        observer(this)
        return this.#notifier.subscribe(observer)
    }

    get path(): string {return RouteLocation.fromBrowserPath(location.pathname)}

    #setCanonical(): void {
        const url = location.href
        let link = document.querySelector("link[rel=\"canonical\"]")
        if (isDefined(link)) {
            link.setAttribute("href", url)
        } else {
            link = document.createElement("link")
            link.setAttribute("rel", "canonical")
            link.setAttribute("href", url)
            document.head.appendChild(link)
        }
    }
}

export type Route = { path: string }

export class RouteMatcher<R extends Route> {
    static create<R extends Route>(routes: ReadonlyArray<R>): RouteMatcher<R> {
        return new RouteMatcher<R>(routes)
    }

    static match(route: string, path: string): boolean {
        if (!path.startsWith("/") || !route.startsWith("/")) {
            return false
        }
        if (path.length > 1 && path.endsWith("/")) {
            path = path.slice(0, -1)
        }
        const routeSegments = route.split("/")
        const pathSegments = path.split("/")
        for (let i = 1; i < pathSegments.length; i++) {
            if (routeSegments[i] === "*") {
                return true
            }
            if (pathSegments[i] !== routeSegments[i]) {
                return false
            }
        }
        return true
    }

    readonly #routes: ReadonlyArray<R>

    private constructor(routes: ReadonlyArray<R>) {
        this.#routes = routes.toSorted((a: Route, b: Route) => {
            if (a.path < b.path) {
                return -1
            }
            if (a.path > b.path) {
                return 1
            }
            return 0
        })
    }

    resolve(path: string): Option<R> {
        return Option.wrap(this.#routes.find(route => RouteMatcher.match(route.path, path)))
    }
}