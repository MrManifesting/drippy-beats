/*! coi-serviceworker v0.1.7 - Guido Zuidhof and contributors, licensed under MIT */
/* https://github.com/gzuidhof/coi-serviceworker
 * Drippy Beats changes (also MIT): when the app is served below a sub path (GitHub Pages:
 * /drippy-beats/), same-origin requests for root paths ("/fonts/…", "/images/…") are mapped into the
 * app's folder, because openDAW refers to many public files by absolute path. */
let coepCredentialless = false;
if (typeof window === 'undefined') {
    self.addEventListener("install", () => self.skipWaiting());
    self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

    self.addEventListener("message", (ev) => {
        if (!ev.data) {
            return;
        } else if (ev.data.type === "deregister") {
            self.registration
                .unregister()
                .then(() => {
                    return self.clients.matchAll();
                })
                .then(clients => {
                    clients.forEach((client) => client.navigate(client.url));
                });
        } else if (ev.data.type === "coepCredentialless") {
            coepCredentialless = ev.data.value;
        }
    });

    self.addEventListener("fetch", function (event) {
        const r = event.request;
        if (r.cache === "only-if-cached" && r.mode !== "same-origin") {
            return;
        }

        let request = (coepCredentialless && r.mode === "no-cors")
            ? new Request(r, {
                credentials: "omit",
            })
            : r;
        const basePath = new URL(self.registration.scope).pathname; // e.g. "/drippy-beats/"
        const url = new URL(r.url);
        if (basePath !== "/" && url.origin === self.location.origin && r.mode !== "navigate"
            && (r.method === "GET" || r.method === "HEAD") && !url.pathname.startsWith(basePath)) {
            url.pathname = basePath + url.pathname.slice(1);
            request = new Request(url.href, {method: r.method, headers: r.headers, credentials: "same-origin",
                cache: r.cache === "only-if-cached" ? "default" : r.cache, redirect: r.redirect});
        }
        event.respondWith(
            fetch(request)
                .then((response) => {
                    if (response.status === 0) {
                        return response;
                    }

                    const newHeaders = new Headers(response.headers);
                    newHeaders.set("Cross-Origin-Embedder-Policy",
                        coepCredentialless ? "credentialless" : "require-corp"
                    );
                    if (!coepCredentialless) {
                        newHeaders.set("Cross-Origin-Resource-Policy", "cross-origin");
                    }
                    newHeaders.set("Cross-Origin-Opener-Policy", "same-origin");

                    // Drippy Beats: null-body statuses (e.g. 204 from a REST DELETE) can't carry a body
                    const nullBody = [101, 103, 204, 205, 304].includes(response.status);
                    return new Response(nullBody ? null : response.body, {
                        status: response.status,
                        statusText: response.statusText,
                        headers: newHeaders,
                    });
                })
                .catch((e) => console.error(e))
        );
    });

} else {
    (() => {
        const reloadedBySelf = window.sessionStorage.getItem("coiReloadedBySelf");
        window.sessionStorage.removeItem("coiReloadedBySelf");
        const coepDegrading = (reloadedBySelf == "coepdegrade");

        // You can customize the behavior of this script through a global `coi` variable.
        const coi = {
            shouldRegister: () => !reloadedBySelf,
            shouldDeregister: () => false,
            coepCredentialless: () => true,
            coepDegrade: () => true,
            doReload: () => window.location.reload(),
            quiet: false,
            ...window.coi
        };

        const n = navigator;
        const controlling = n.serviceWorker && n.serviceWorker.controller;

        // Record the failure if the page is served by serviceWorker.
        if (controlling && !window.crossOriginIsolated) {
            window.sessionStorage.setItem("coiCoepHasFailed", "true");
        }
        const coepHasFailed = window.sessionStorage.getItem("coiCoepHasFailed");

        if (controlling) {
            // Reload only on the first failure.
            const reloadToDegrade = coi.coepDegrade() && !(
                coepDegrading || window.crossOriginIsolated
            );
            n.serviceWorker.controller.postMessage({
                type: "coepCredentialless",
                value: (reloadToDegrade || coepHasFailed && coi.coepDegrade())
                    ? false
                    : coi.coepCredentialless(),
            });
            if (reloadToDegrade) {
                !coi.quiet && console.log("Reloading page to degrade COEP.");
                window.sessionStorage.setItem("coiReloadedBySelf", "coepdegrade");
                coi.doReload("coepdegrade");
            }

            if (coi.shouldDeregister()) {
                n.serviceWorker.controller.postMessage({ type: "deregister" });
            }
        }

        // Drippy Beats: reloaded by us but still not controlled (the worker wasn't ready yet): wait for it, reload once more
        if (reloadedBySelf && !controlling && window.crossOriginIsolated === false && n.serviceWorker
            && !window.sessionStorage.getItem("coiRetried")) {
            n.serviceWorker.ready.then(() => {
                window.sessionStorage.setItem("coiRetried", "1");
                window.sessionStorage.setItem("coiReloadedBySelf", "retry");
                coi.doReload();
            });
            return;
        }
        if (controlling && window.crossOriginIsolated) { window.sessionStorage.removeItem("coiRetried"); }

        // If we're already coi: do nothing. Perhaps it's due to this script doing its job, or COOP/COEP are
        // already set from the origin server. Also if the browser has no notion of crossOriginIsolated, just give up here.
        if (window.crossOriginIsolated !== false || !coi.shouldRegister()) return;

        if (!window.isSecureContext) {
            !coi.quiet && console.log("COOP/COEP Service Worker not registered, a secure context is required.");
            return;
        }

        // In some environments (e.g. Firefox private mode) this won't be available
        if (!n.serviceWorker) {
            !coi.quiet && console.error("COOP/COEP Service Worker not registered, perhaps due to private mode.");
            return;
        }

        n.serviceWorker.register(window.document.currentScript.src).then(
            (registration) => {
                !coi.quiet && console.log("COOP/COEP Service Worker registered", registration.scope);

                // Drippy Beats: reload only once the new worker is active. Reloading while it is still
                // installing left the reloaded page uncontrolled (no COOP/COEP) and the app stuck at the spinner.
                registration.addEventListener("updatefound", () => {
                    const worker = registration.installing;
                    const reload = () => {
                        !coi.quiet && console.log("Reloading page to make use of updated COOP/COEP Service Worker.");
                        window.sessionStorage.setItem("coiReloadedBySelf", "updatefound");
                        coi.doReload();
                    };
                    if (!worker || worker.state === "activated") { reload(); return; }
                    worker.addEventListener("statechange", () => { if (worker.state === "activated") reload(); });
                });

                // If the registration is active, but it's not controlling the page
                if (registration.active && !n.serviceWorker.controller) {
                    !coi.quiet && console.log("Reloading page to make use of COOP/COEP Service Worker.");
                    window.sessionStorage.setItem("coiReloadedBySelf", "notcontrolling");
                    coi.doReload();
                }
            },
            (err) => {
                !coi.quiet && console.error("COOP/COEP Service Worker failed to register:", err);
            }
        );
    })();
}
