import type { Object3D, Texture } from "three";
import { canParseModelFile, canParseSoundFile, canParseTextureFile, parseModelFromFile, parseSoundFromFile, parseTextureFromFile } from "../../runtime/assets/assetLoaders.js";

export interface AssetLoadOptions {
    onModelLoadStart?: (model: Promise<Object3D>, filename: string, file: File) => void | Promise<void>;
    onModelLoaded?: (model: Object3D, filename: string, file: File) => void | Promise<void>;
    onTextureLoadStart?: (texture: Promise<Texture>, filename: string, file: File) => void | Promise<void>;
    onTextureLoaded?: (texture: Texture, filename: string, file: File) => void | Promise<void>;
    onSoundLoaded?: (sound: AudioBuffer, filename: string, file: File) => void | Promise<void>;
    onUnhandledFile?: (file: File) => void | Promise<void>;
    onFilesLoaded?: (files: File[]) => void | Promise<void>;
    onLoadError?: (error: unknown, filename: string, file: File) => void | Promise<void>;
}

function getStringFromItem(item: DataTransferItem) {
    return new Promise<string>(resolve => item.getAsString(value => resolve(value ?? "")));
}

function parseUriList(value: string) {
    return value
        .split(/\r?\n/)
        .map(line => line.trim())
        .filter(line => line && !line.startsWith("#"));
}

function parseDroppedUrls(value: string) {
    const urls = new Set<string>();
    const addUrl = (candidate: string) => {
        try {
            const url = new URL(candidate.trim());
            if (url.protocol === "http:" || url.protocol === "https:") {
                urls.add(url.href);
            }
        } catch {
            // Ignore non-URL dropped text.
        }
    };

    parseUriList(value).forEach(addUrl);

    if (typeof DOMParser !== "undefined" && value.includes("<")) {
        const document = new DOMParser().parseFromString(value, "text/html");
        document.querySelectorAll("[href], [src]").forEach(element => {
            const rawUrl = element.getAttribute("href") ?? element.getAttribute("src");
            if (rawUrl) addUrl(rawUrl);
        });
    }

    return Array.from(urls);
}

async function getDroppedUrls(dataTransfer?: DataTransfer | null) {
    if (!dataTransfer) return [];

    const urls = new Set<string>();
    // DataTransfer is readable only during the synchronous drop event.
    const values = ["text/uri-list", "text/plain", "text/html"].map(type => dataTransfer.getData(type));
    const itemValues = await Promise.all(
        Array.from(dataTransfer.items ?? [])
            .filter(item => item.kind === "string")
            .map(getStringFromItem),
    );

    for (const value of [...itemValues, ...values]) {
        if (value) parseDroppedUrls(value).forEach(url => urls.add(url));
    }
    return Array.from(urls);
}

function getExtensionFromMimeType(mimeType: string) {
    const type = mimeType.split(";", 1)[0].toLowerCase();
    const extensions: Record<string, string> = {
        "image/jpeg": ".jpg",
        "image/png": ".png",
        "image/webp": ".webp",
        "image/gif": ".gif",
        "image/bmp": ".bmp",
        "image/svg+xml": ".svg",
        "model/gltf-binary": ".glb",
        "model/gltf+json": ".gltf",
        "audio/mpeg": ".mp3",
        "audio/wav": ".wav",
        "audio/ogg": ".ogg",
        "audio/mp4": ".m4a",
    };

    return extensions[type] ?? "";
}

function getFilenameFromUrl(url: string, mimeType: string) {
    const parsedUrl = new URL(url);
    const rawName = parsedUrl.pathname.split("/").filter(Boolean).pop() || "asset";
    let name = rawName;
    try { name = decodeURIComponent(rawName); } catch { /* Keep malformed escapes as literal text. */ }
    const decodedName = name.replace(/[^\w.\-]+/g, "-");
    const hasExtension = /\.[a-z0-9]+$/i.test(decodedName);
    return hasExtension ? decodedName : `${decodedName}${getExtensionFromMimeType(mimeType)}`;
}

async function fetchUrlAsFile(url: string) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Failed to fetch ${url}: ${response.status} ${response.statusText}`);
    }

    const blob = await response.blob();
    return new File([blob], getFilenameFromUrl(url, blob.type), { type: blob.type });
}

export async function loadDroppedAssets(dataTransfer: DataTransfer | null, options: AssetLoadOptions) {
    const localFiles = Array.from(dataTransfer?.files ?? []);
    const remoteUrls = await getDroppedUrls(dataTransfer);
    const localNames = new Set(localFiles.map(file => file.name));

    await Promise.all(remoteUrls.map(async url => {
        const fallbackName = getFilenameFromUrl(url, "");
        if (/\.\w+$/.test(fallbackName) && localNames.has(fallbackName)) return;
        let file: File;
        try {
            file = await fetchUrlAsFile(url);
        } catch (error) {
            if (options.onLoadError) await options.onLoadError(error, url, new File([], fallbackName));
            else console.error("URL load error:", error);
            return;
        }
        if (!localNames.has(file.name)) await loadFile(file, options, url);
    }));

    await loadFiles(localFiles, options);
}

export async function loadFiles(files: File[], options: AssetLoadOptions) {
    await Promise.all(files.map(file => loadFile(file, options)));
    await options.onFilesLoaded?.(files);
}

async function loadFile(file: File, options: AssetLoadOptions, assetRef = file.name) {
    try {
        if (canParseModelFile(file)) {
            const model = parseModelFromFile(file);
            void model.catch(() => {}); // A start callback can throw or settle after the parse.
            await options.onModelLoadStart?.(model, assetRef, file);
            const loaded = await model;
            await options.onModelLoaded?.(loaded, assetRef, file);
        } else if (canParseTextureFile(file)) {
            const texture = parseTextureFromFile(file);
            void texture.catch(() => {});
            await options.onTextureLoadStart?.(texture, assetRef, file);
            const loaded = await texture;
            await options.onTextureLoaded?.(loaded, assetRef, file);
        } else if (canParseSoundFile(file)) {
            const sound = await parseSoundFromFile(file);
            await options.onSoundLoaded?.(sound, assetRef, file);
        } else {
            return options.onUnhandledFile?.(file);
        }
    } catch (error) {
        if (options.onLoadError) await options.onLoadError(error, assetRef, file);
        else console.error("File load error:", error);
    }
}
