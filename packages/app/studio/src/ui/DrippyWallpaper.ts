import videoUrl from "@/assets/wallpaper/drippy-beats-background.mp4?url"
import posterUrl from "@/assets/wallpaper/drippy-beats-wallpaper.webp?url"

// Fixed, full-viewport Drippy Beats wallpaper behind the whole studio: a muted,
// looping paint-drip video over the static wallpaper image. The image is both the
// video poster and the layer's CSS background, so the still image shows while the
// video loads, if the video fails, or when the user prefers reduced motion.
// The layer is pointer-transparent and sits behind every panel; panels keep
// their own backgrounds, so the wallpaper shows through gaps and on pages with
// transparent backgrounds.
export const installDrippyWallpaper = (): void => {
    if (document.querySelector(".drippy-wallpaper") !== null) {return}
    const layer = document.createElement("div")
    layer.className = "drippy-wallpaper"
    layer.setAttribute("aria-hidden", "true")
    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
        const video = document.createElement("video")
        video.src = videoUrl
        video.poster = posterUrl
        video.autoplay = true
        video.muted = true
        video.loop = true
        video.playsInline = true
        video.setAttribute("aria-hidden", "true")
        layer.appendChild(video)
    }
    document.body.prepend(layer)
}
