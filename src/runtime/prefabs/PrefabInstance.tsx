import { useCallback, useContext, type ReactNode } from 'react';
import { useAssetRuntime } from '../assets/AssetRuntime.js';
import { SceneRuntime } from '../SceneRuntime.js';
import { usePrefabPreparation } from './usePrefabPreparation.js';
import { PreparedPrefabInstance } from './PreparedPrefabInstance.js';
import { PrefabContext } from '../scene/SceneContext.js';
import type { PrefabState } from '../../core/prefab.js';

export type PrefabInstanceStatus =
    | { phase: 'loading' }
    | { phase: 'compiling' }
    | { phase: 'active' }
    | { phase: 'error'; error: unknown };

export interface PrefabInstanceProps {
    /** Unique placement identity within the enclosing scene. */
    id: string;
    /** URL or normalized prefab definition to prepare for this placement. */
    source: string | PrefabState;
    basePath?: string;
    /** Immutable scenery. Prepared objects retain their local transforms and follow the placement. */
    static?: boolean;
    onStatus?: (status: PrefabInstanceStatus) => void;
    children?: ReactNode;
}

/** Load a shared definition, build an isolated instance, compile it, then activate gameplay. */
export function PrefabInstance({ source, basePath: providedBasePath, ...props }: PrefabInstanceProps) {
    const parentPrefab = useContext(PrefabContext);
    const basePath = providedBasePath ?? parentPrefab?.basePath ?? '';
    if (!source) throw new Error('PrefabInstance requires a prefab source.');
    return <SceneRuntime>
        <InstanceResource key={JSON.stringify([props.id, basePath, typeof source === 'string' ? source : null, !!props.static])}
            {...props} source={source} basePath={basePath} />
    </SceneRuntime>;
}

function InstanceResource({ source, ...placement }: PrefabInstanceProps) {
    const runtime = useAssetRuntime();
    const { basePath } = placement;
    const prepare = useCallback((signal: AbortSignal) => runtime.preparePrefab(source, { basePath, signal }),
        [runtime, source, basePath]);
    const document = usePrefabPreparation(prepare, 'loading', placement.onStatus);
    return document && <PreparedPrefabInstance {...placement} document={document} />;
}
