import "./main.sass"

// Escape hatch for AUTOMATED browser sessions (set `localStorage["opendaw-suppress-unload-guard"]`):
// swallow every beforeunload prompt so scripted reloads never hang on the native dialog.
if (localStorage.getItem("opendaw-suppress-unload-guard") !== null) {
    window.addEventListener("beforeunload", event => event.stopImmediatePropagation(), {capture: true})
}
import {AccountPanel} from "@/cloud/AccountPanel"
import {CloudSync} from "@/cloud/sync/CloudSync"
import {ShareComments} from "@/cloud/share/ShareComments"
import {CommentPins} from "@/cloud/share/CommentPins"
import {ResponsiveLayout} from "@/ui/layout/ResponsiveLayout"
import {DrippyCloud} from "@/cloud/DrippyCloud"
import {CollabOverlay} from "@/cloud/collab/CollabOverlay"
import {SampleImportWatcher} from "@/ui/logic/sampling/SampleImportWatcher"
import {SampleLab} from "@/ui/logic/sampling/SampleLab"
import {DrippyCollab} from "@/cloud/collab/DrippyCollab"
import {App} from "@/ui/App.tsx"
import {EmptyExec, isDefined, panic, Progress, RuntimeNotification, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {StudioService} from "@/service/StudioService"
import {SampleMetaData, SoundfontMetaData} from "@opendaw/studio-adapters"
import {Dialogs} from "@/ui/components/dialogs.tsx"
import {installCursors} from "@/ui/Cursors.ts"
import {BuildInfo} from "./BuildInfo"
import {Surface} from "@/ui/surface/Surface.tsx"
import {Layers} from "@/ui/surface/Layers.tsx"
import {replaceChildren} from "@opendaw/lib-jsx"
import {
    AudioContexts,
    AudioWorklets,
    BufferUnderrunDetector,
    CloudAuthManager,
    ContextMenu,
    FactoryCatalog,
    GlobalSampleLoaderManager,
    GlobalSoundfontLoaderManager,
    Workers
} from "@opendaw/studio-core"
import {OpenPresetAPI, OpenSampleAPI, OpenSoundfontAPI, WclapCatalog} from "@/opendaw-api"
import {testFeatures} from "@/features.ts"
import {MissingFeature} from "@/ui/MissingFeature.tsx"
import {UpdateMessage} from "@/ui/UpdateMessage.tsx"
import {showStoragePersistDialog} from "@/AppDialogs"
import {Promises} from "@opendaw/lib-runtime"
import {AnimationFrame, Browser, Html, ShortcutManager} from "@opendaw/lib-dom"
import {AudioOutputDevice} from "@/audio/AudioOutputDevice"
import {reportVisitor} from "@/VisitorReporter"
import {FontLoader} from "@/ui/FontLoader"
import {ErrorHandler} from "@/errors/ErrorHandler.ts"
import {ReportNames} from "@/errors/ReportNames"
import {AudioData} from "@opendaw/lib-dsp"
import {ChainedSampleProvider, ChainedSoundfontProvider, ChainedWclapProvider} from "@opendaw/studio-p2p"
import {IconSymbol, initializeColors, setColorScheme} from "@opendaw/studio-enums"
import {SampleGarbage, StudioPreferences, WclapStorage} from "@opendaw/studio-core"
import {StudioShortcutManager} from "@/service/StudioShortcutManager"
import {Tour} from "@/ui/tour/Tour"
import {DrippyTips} from "@/ui/logic/tips/DrippyTips"
import {DrippyGuides} from "@/ui/logic/guide/DrippyGuides"
import {Menu} from "@/ui/components/Menu"
import {TouchContextMenu} from "@/ui/TouchContextMenu"
import {WasmEngine} from "@opendaw/studio-core-wasm"
import {MasteringDeviceBoxType, MasteringDeviceUrl} from "@opendaw/studio-matchering/device-url"
import {StorageFull} from "@/storage/StorageFull"
import {StorageUsage} from "@/storage/StorageUsage"

if ("stackTraceLimit" in Error) {Error.stackTraceLimit = 50}

const loadBuildInfo = async () => fetch(`/build-info.json?v=${Date.now()}`)
    .then(x => x.json())
    .then(x => BuildInfo.parse(x))

export const boot = async ({workersUrl, workletsUrl, wasmProcessorUrl, wasmOfflineWorkerUrl}: {
    workersUrl: string, workletsUrl: string
    wasmProcessorUrl: string, wasmOfflineWorkerUrl: string
}) => {
    console.debug("booting...")
    console.debug(location.origin)
    const {status, value: buildInfo} = await Promises.tryCatch(loadBuildInfo())
    if (status === "rejected") {
        alert("Error loading build info. Please reload the page.")
        return
    }
    console.debug("buildInfo", JSON.stringify(buildInfo, null, 2))
    await FontLoader.load()
    await Workers.install(workersUrl)
    AudioWorklets.install(workletsUrl)
    const testFeaturesResult = await Promises.tryCatch(testFeatures())
    if (testFeaturesResult.status === "rejected") {
        document.querySelector("#preloader")?.remove()
        replaceChildren(document.body, MissingFeature({error: testFeaturesResult.error}))
        return
    }
    console.debug("isLocalHost", Browser.isLocalHost())
    console.debug("agent", Browser.userAgent)
    const sampleRate = Browser.isFirefox() ? undefined : 48000
    console.debug("requesting custom sampleRate", sampleRate ?? "'No (Firefox)'")
    const context = new AudioContext({sampleRate, latencyHint: 0})
    console.debug(`AudioContext state: ${context.state}, sampleRate: ${context.sampleRate}`)
    if (context.sampleRate < 44100) {
        context.close().catch(EmptyExec)
        document.querySelector("#preloader")?.remove()
        Dialogs.show({
            headline: "Unsupported Sample Rate",
            content: `Your browser runs audio at ${context.sampleRate} Hz. openDAW does not support sample rates below 44100 Hz.`,
            excludeOk: true,
            cancelable: false
        }).catch(EmptyExec)
        return
    }
    console.debug(`Error.stackTraceLimit: ${Error.stackTraceLimit ?? "N/A"}`)
    // purge identifiers written by the old client-side counting (§25 TDDDG)
    localStorage.removeItem("__id__")
    localStorage.removeItem("reported-latencies")
    reportVisitor()
    const audioWorklets = await Promises.tryCatch(AudioWorklets.createFor(context))
    if (audioWorklets.status === "rejected") {
        return panic(audioWorklets.error)
    }
    WasmEngine.install({
        processorUrl: wasmProcessorUrl,
        offlineWorkerUrl: wasmOfflineWorkerUrl,
        wasmUrl: `${import.meta.env.BASE_URL}wasm-engine`,
        extraDevices: [{url: MasteringDeviceUrl, boxType: MasteringDeviceBoxType}]
    })
    if (!await WasmEngine.ensureReady(context)) {
        document.querySelector("#preloader")?.remove()
        Dialogs.info({
            headline: "Engine Unavailable",
            message: "openDAW could not load its audio engine. This is usually a temporary network issue, please reload the page."
        }).finally()
        return
    }
    if (context.state === "suspended") {
        const resumeOnClick = async () => {
            if (!await AudioContexts.resume(context)) {return}
            console.debug(`AudioContext resumed (${context.state})`)
            window.removeEventListener("click", resumeOnClick, {capture: true})
        }
        window.addEventListener("click", resumeOnClick, {capture: true})
    }
    const audioDevices = await AudioOutputDevice.create(context)
    FactoryCatalog.install({
        samples: () => OpenSampleAPI.get().all(),
        soundfonts: () => OpenSoundfontAPI.get().all(),
        presets: () => OpenPresetAPI.get().list()
    })
    WclapCatalog.get().tree().finally()
    const chainedSampleProvider = new ChainedSampleProvider({
        fetch: async (uuid: UUID.Bytes, progress: Progress.Handler): Promise<[AudioData, SampleMetaData]> =>
            OpenSampleAPI.get().load(uuid, progress)
    })
    const chainedSoundfontProvider = new ChainedSoundfontProvider({
        fetch: async (uuid: UUID.Bytes, progress: Progress.Handler): Promise<[ArrayBuffer, SoundfontMetaData]> =>
            OpenSoundfontAPI.get().load(uuid, progress)
    })
    const chainedWclapProvider = new ChainedWclapProvider()
    WclapStorage.installRemote(id => WclapCatalog.get().load(id)
        .catch(() => chainedWclapProvider.fetch(UUID.parse(id), Progress.Empty)))
    const sampleManager = new GlobalSampleLoaderManager(chainedSampleProvider)
    const soundfontManager = new GlobalSoundfontLoaderManager(chainedSoundfontProvider)
    const cloudAuthManager = CloudAuthManager.create({
        Dropbox: "jtehjzxaxf3bf1l",
        GoogleDrive: "628747153367-gt1oqcn3trr9l9a7jhigja6l1t3f1oik.apps.googleusercontent.com",
        SoundCloud: "t2NZPSxHxTi38C9g6gCMfMr7V1zjdEPa"
    })
    const service: StudioService = new StudioService(context, audioWorklets.value, audioDevices,
        sampleManager, soundfontManager, chainedSampleProvider, chainedSoundfontProvider, chainedWclapProvider,
        cloudAuthManager, buildInfo)
    StudioShortcutManager.install(service)
    if (isDefined(context.playbackStats)) {
        new BufferUnderrunDetector(context.playbackStats, service.engine)
    }
    const errorHandler = new ErrorHandler(buildInfo, () => service.recovery.createBackupCommand(),
        () => ReportNames.collectNames(service))
    service.engineErrors.subscribe(event => errorHandler.reportEngineError(event, WasmEngine.recentUpdates()))
    const surface = Surface.main({
        config: (surface: Surface) => surface.ownAll(
            ContextMenu.install(surface.owner, (menuItem, {clientX, clientY, target}, watch) => {
                Html.unfocus(surface.owner)
                const offset = 2
                const x: number = clientX - offset
                const y: number = clientY
                const menu = Menu.create(menuItem)
                menu.moveTo(x, y)
                menu.attach(target instanceof Element ? Layers.get(target).flyout : surface.flyout)
                menu.own(watch(() => menu.terminate()))
                if (target instanceof Element) {
                    menu.own(AnimationFrame.add(() => {if (!target.isConnected) {menu.terminate()}}))
                }
            }),
            TouchContextMenu.install(surface.owner))
    }, errorHandler)
    Surface.subscribeKeyboard("keydown", event => ShortcutManager.get().handleEvent(event), Number.MAX_SAFE_INTEGER)
    StudioPreferences.catchupAndSubscribe(({"color-scheme": scheme}) => {
        setColorScheme(scheme)
        Surface.forEach(surface => initializeColors(surface.owner.document.documentElement))
    }, "appearance")
    document.querySelector("#preloader")?.remove()
    RuntimeNotifier.install({
        info: (request) => Dialogs.info(request),
        approve: (request) => Dialogs.approve({...request, reverse: true}),
        progress: (request): RuntimeNotification.ProgressUpdater => Dialogs.progress(request),
        notify: ({message, icon, origin}) => Surface.get(origin)
            .toast(message, isDefined(icon) ? IconSymbol.fromName(icon) : IconSymbol.Notification)
    })
    StorageFull.install(service.assetCache, () => StorageUsage.refresh().finally())
    replaceChildren(surface.ground, App(service))
    void Tour // the openDAW tour offer is replaced by the Drippy Beats welcome (Help > Take the Studio Tour)
    DrippyGuides.installWelcome(service)
    // fit the studio to the window (small laptop screens): panel sizes, side panels, compact header
    ResponsiveLayout.install(service)
    // Drippy Cloud (accounts, cloud projects, rooms): guest mode unless Supabase is configured
    DrippyCloud.get().init().then(() => AccountPanel.handleRoomLink(service), console.warn)
    CollabOverlay.install(service, () => AccountPanel.open(service, "collab"))
    // cloud sync (autosave, conflicts, offline queue), share-link comments and their timeline pins
    CloudSync.get(service).install()
    ShareComments.get(service).install()
    CommentPins.install(service)
    SampleImportWatcher.install(service, (region, tab) => SampleLab.open(service, tab, region))
    // read-only hook for the end-to-end tests
    Object.defineProperty(window, "drippyCollab", {configurable: true, get: () => {
        const collab = DrippyCollab.current.getValue()
        if (collab === null) {return null}
        return {
            room: collab.room.name, status: collab.status.getValue(), isLeader: collab.isLeader, isOwner: collab.isOwner,
            peers: collab.peers.getValue().map(({name, panel, self, cursor}) => ({name, panel, self, cursor})),
            sent: collab.transport?.sentBytes ?? 0, received: collab.transport?.receivedBytes ?? 0,
            boxes: collab.project?.boxGraph.boxes().length ?? 0,
            notes: collab.project?.boxGraph.boxes().filter(box => box.name === "NoteEventBox").length ?? 0,
            bpm: collab.project?.timelineBox.bpm.getValue() ?? 0,
            current: collab.project !== null && service.hasProfile && service.project === collab.project
        }
    }})
    {
        const providers = new WeakMap<Element, () => {clientX: number, clientY: number, text: string}>()
        DrippyTips.install(document, (element, text) => {
            let provider = providers.get(element)
            if (provider === undefined) {
                provider = () => {
                    const {left, bottom} = element.getBoundingClientRect()
                    return {clientX: left, clientY: bottom + 8, text: text()}
                }
                providers.set(element, provider)
            }
            Layers.get(element).textTooltip.show(provider)
        }, element => Layers.get(element).textTooltip.hide())
    }
    AnimationFrame.start(window)
    installCursors()
    const opfsProbe = await Promises.tryCatch(Workers.Opfs.isAvailable())
    if (opfsProbe.status === "rejected" || !opfsProbe.value) {
        Dialogs.info({
            headline: "Storage Unavailable",
            message: "openDAW cannot start because the browser is blocking access to private storage, so samples, presets and projects cannot be persisted. This typically happens in Private Browsing mode. Please reopen openDAW in a regular browser window."
        }).finally()
        return
    }
    SampleGarbage.purge().catch(console.warn)
    if (buildInfo.env === "production" && !Browser.isLocalHost()) {
        if (import.meta.env.BUILD_UUID !== buildInfo.uuid) {
            console.warn("Cache issue:")
            console.warn("expected uuid", buildInfo.uuid)
            console.warn("embedded uuid", import.meta.env.BUILD_UUID)
            Dialogs.cache()
            return
        }
        const checkExtensions = setInterval(() => {
            // our own scripts: the app module and, on static hosts, the COOP/COEP service worker loader
            const foreign = Array.from(document.scripts).filter(script => !script.src.endsWith("/coi-serviceworker.js"))
            if (foreign.length > 1) {
                Dialogs.info({
                    headline: "Warning",
                    message: "Please disable extensions to avoid undefined behavior.",
                    okText: "Ignore"
                }).finally()
                clearInterval(checkExtensions)
            }
        }, 5_000)
        const checkUpdates = setInterval(async () => {
            if (!navigator.onLine) {return}
            const {status, value: newBuildInfo} = await Promises.tryCatch(loadBuildInfo())
            if (status === "resolved" && newBuildInfo.uuid !== undefined && newBuildInfo.uuid !== buildInfo.uuid) {
                document.body.prepend(UpdateMessage({service}))
                console.warn("A new version is online.")
                clearInterval(checkUpdates)
            }
        }, 5_000)
    } else {
        console.debug("No production checks (build version & updates).")
    }
    if (Browser.isFirefox()) {
        const persisted = await Promises.tryCatch(navigator.storage.persisted())
        console.debug("Firefox.isPersisted", persisted.value)
        if (persisted.status === "resolved" && !persisted.value) {
            await Promises.tryCatch(showStoragePersistDialog())
        }
    }
}