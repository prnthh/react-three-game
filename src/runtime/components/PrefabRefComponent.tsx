import { AssetBoundary } from '../assets/AssetBoundary.js';
import { usePrefabStoreApi } from '../prefabs/PrefabStoreContext.js';
import { createContext, useContext, useDeferredValue, useEffect, useMemo } from 'react';
import type { Component, ComponentViewProps } from '../../core/ComponentRegistry.js';
import { useNode, usePrefab } from '../scene/SceneContext.js';
import { useStore } from 'zustand';
import { resolveInlinePrefab } from '../../core/inlinePrefabs.js';
import type { PrefabStoreApi } from '../../core/prefabStore.js';
import type { Prefab } from '../../core/types.js';
import { withBasePath } from "../assets/assetPaths.js";
import { PrefabRoot } from '../prefabs/PrefabRoot.js';
import { useAsset } from '../assets/assetCache.js';

export type PrefabRefProperties = {
    url?: string;
    prefabId?: string;
};

// Inline placements share the defining document. A URL starts a new definition scope.
type SourceScope = { store?: PrefabStoreApi; ancestors: (string | Prefab)[] };
const SourceContext = createContext<SourceScope>({ ancestors: [] });

function LoadedPrefabRef({ properties: { prefabId, url }, enabled, store, ancestors }:
    ComponentViewProps<PrefabRefProperties> & Required<SourceScope>) {
    const { basePath } = usePrefab();
    const nodeId = useNode(node => node.nodeId);
    const path = useDeferredValue(url ? withBasePath(basePath, url) : '');
    const source = useStore(store, state => prefabId ? state.prefabs?.[prefabId] : path);
    const cyclic = !!source && ancestors.includes(source);
    const external = useAsset('prefab', cyclic || prefabId ? null : path);
    // Refresh the placement only when its own source changes. Nested refs subscribe independently.
    const document = useMemo(() => prefabId && !cyclic
        ? resolveInlinePrefab(store.getState(), prefabId) : external, [source, store, prefabId, cyclic, external]);
    const context = useMemo(() => ({
        store: prefabId ? store : undefined,
        ancestors: source ? [...ancestors, source] : ancestors,
    }), [ancestors, source, prefabId, store]);

    useEffect(() => {
        if (cyclic) console.warn('[PrefabRef] Cyclic prefab reference:', prefabId ?? path);
    }, [cyclic, path, prefabId]);

    if (cyclic) return null;
    return document && <SourceContext.Provider value={context}>
        <PrefabRoot id={nodeId} data={document} enabled={enabled} />
    </SourceContext.Provider>;
}

function PrefabRefView(props: ComponentViewProps<PrefabRefProperties>) {
    const local = usePrefabStoreApi();
    const { store = local, ancestors } = useContext(SourceContext);
    return <><AssetBoundary subscribeToRetry={store.subscribe}>
        <LoadedPrefabRef {...props} store={store} ancestors={ancestors} />
    </AssetBoundary>{props.children}</>;
}

const PrefabRefComponent: Component<PrefabRefProperties> = {
    dependencies: properties => !properties.prefabId && properties.url ? [{ kind: 'prefab', path: properties.url }] : [],
    name: 'PrefabRef',
    category: 'misc',
    renderWhenDisabled: true,
    description: "Place an inline definition by prefabId or load a prefab by URL; use Transform here to place the instance. Each instance has its own objects and local node IDs.",
    View: PrefabRefView,
    properties: {
        prefabId: { description: "ID of a packed node in this scene. Takes precedence over URL.", type: 'string', default: '' },
        url: { description: "Prefab JSON URL relative to basePath or an absolute URL.", type: 'string', default: '' },
    },
};

export default PrefabRefComponent;
