"use client";
import { memo, useEffect, useState } from "react";
import { type AssetManifest, loadAssetManifest, ModelListViewer, SoundListViewer, TextureListViewer, SingleModelViewer, SingleTextureViewer, SharedCanvas } from "react-three-game/editor";
import { BASE_PATH, withBasePath } from "../../basePath";

type Selection = { kind: 'texture' | 'model' | 'sound'; file: string };

export default function AssetViewerPage() {
    const [manifest, setManifest] = useState<AssetManifest | null>(null);
    const [selected, setSelected] = useState<Selection | null>(null);
    const [error, setError] = useState('');

    useEffect(() => {
        let active = true;
        void loadAssetManifest(BASE_PATH).then(
            data => { if (active) setManifest(data); },
            error => { if (active) setError(error.message); },
        );
        return () => { active = false; };
    }, []);

    if (error) return <div role="alert" className="p-4 text-red-300">{error}</div>;
    if (!manifest) return <div className="p-4 text-gray-300">Loading assets...</div>;

    return <><main className="flex h-screen flex-col bg-gray-900 text-sm text-gray-300 sm:flex-row">
        <AssetBrowser manifest={manifest} onSelect={setSelected} />
        <section aria-label="Selected asset preview" className="flex min-h-0 min-w-0 flex-1 flex-col items-center justify-center overflow-auto p-6">
            {selected ? <>
                <h2 className="mb-1 break-all text-lg font-semibold text-white">{selected.file.split('/').pop()}</h2>
                <p className="mb-6 break-all text-xs text-gray-400">{selected.file}</p>
                {selected.kind === 'sound'
                    ? <audio key={selected.file} aria-label="Sound preview" controls autoPlay preload="metadata"
                        src={withBasePath(selected.file)} className="w-full max-w-xl" />
                    : <div className="aspect-square w-full max-w-[65vh]">
                        {selected.kind === 'model'
                            ? <SingleModelViewer key={selected.file} file={selected.file} basePath={BASE_PATH} size="100%" />
                            : <SingleTextureViewer key={selected.file} file={selected.file} basePath={BASE_PATH} size="100%" />}
                    </div>}
            </> : <p className="text-gray-400">Choose a texture, model or sound from the browser.</p>}
        </section>
    </main><SharedCanvas /></>;
}

// Selection changes only the large preview; folder navigation and thumbnails stay mounted.
const AssetBrowser = memo(function AssetBrowser({ manifest: { textures, models, sound: sounds }, onSelect }: {
    manifest: AssetManifest; onSelect: (selection: Selection) => void;
}) {
    return (
        <aside aria-label="Asset browser" className="max-h-[45vh] shrink-0 overflow-y-auto border-b border-gray-700 p-4 sm:max-h-none sm:w-72 sm:border-r sm:border-b-0">
            <h1 className="mb-2 text-lg font-semibold text-white">Asset Viewer</h1>
            <p className="mb-5 text-xs text-gray-400">Select an asset to preview it.</p>
            <h2 className="mt-5 mb-2 font-semibold">Textures ({textures.length})</h2>
            <div><TextureListViewer files={textures} basePath={BASE_PATH} onSelect={file => onSelect({ kind: 'texture', file })} /></div>
            <h2 className="mt-5 mb-2 font-semibold">Models ({models.length})</h2>
            <div><ModelListViewer files={models} basePath={BASE_PATH} onSelect={file => onSelect({ kind: 'model', file })} /></div>
            <h2 className="mt-5 mb-2 font-semibold">Sounds ({sounds.length})</h2>
            <SoundListViewer files={sounds} onSelect={file => onSelect({ kind: 'sound', file })} />
        </aside>
    );
});
