import {Hosting} from "@/hosting"

export const openManual = (path: string): void => {window.open(Hosting.docsUrl(path), "manuals")}
