import { memo, startTransition, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { getComponentRegistryVersion, PlacementGroup, PreparedPrefabInstance, PrefabContext,
    useAssetRuntime, useMaterialDefinitions, useMaterialOverrides, usePrefabPreparation,
    type PrefabState, type PrefabInstanceProps, type PrefabInstanceStatus } from 'react-three-game/viewer';
import { createPrefabPlan, type PrefabChunk, type PrefabPlan } from './prefabPlan';
import { useStreamPlacement } from './CityStream';
import type { StreamEntry } from './StreamScheduler';
import type { PrefabStreamingOptions } from './streamingOptions';
import { registerChunkBounds } from './chunkFrustum';

export interface PrefabChunkTiming {
    id: string;
    admittedAt: number;
    compilingAt: number;
    readyAt: number;
}

type PlacementProps = Pick<PrefabInstanceProps, 'id' | 'basePath' | 'children'> & {
    unloading?: boolean;
    onStatus?: (status: PrefabInstanceStatus | { phase: 'unloaded' }) => void;
    onChunkTiming?: (timing: PrefabChunkTiming) => void;
};

function Unloaded({ onStatus }: Pick<PlacementProps, 'onStatus'>) {
    useEffect(() => { onStatus?.({ phase: 'unloaded' }); }, []);
    return null;
}

export function DistrictPrefab({ source, options, ...props }: PlacementProps & {
    source: PrefabInstanceProps['source']; options: PrefabStreamingOptions;
}) {
    const runtime = useAssetRuntime();
    const parent = useContext(PrefabContext);
    const basePath = props.basePath ?? parent?.basePath ?? '';
    const prepare = useCallback((signal: AbortSignal) => runtime.preparePrefab(source, {
        basePath, signal, deferMaterialTextures: true,
    }), [runtime, source, basePath]);
    const document = usePrefabPreparation(prepare, 'loading', props.onStatus);
    if (!document && props.unloading) return <Unloaded {...props} />;
    return document && <StreamedPrefab {...props} document={document} options={options} basePath={basePath} />;
}

export function StreamedPrefab({ document, options, ...placement }: PlacementProps & { document: PrefabState; options: PrefabStreamingOptions }) {
    const runtime = useAssetRuntime();
    const { cellSize, maxNodesPerChunk } = options;
    const { basePath } = placement;
    const registryVersion = getComponentRegistryVersion();
    const buildPlan = useCallback((signal: AbortSignal) => createPrefabPlan(document,
        runtime, { cellSize, maxNodesPerChunk }, basePath, signal),
        [document, runtime, cellSize, maxNodesPerChunk, basePath, registryVersion]);
    const plan = usePrefabPreparation(buildPlan, 'compiling', placement.onStatus);
    if (!plan && placement.unloading) return <Unloaded onStatus={placement.onStatus} />;
    return plan && <ChunkList {...placement} plan={plan} />;
}

type CellEntry = StreamEntry & {
    chunk: PrefabChunk;
    onStatus(status: PrefabInstanceStatus): void;
};

const StreamCell = memo(function StreamCell({ entry, id, basePath }: {
    entry: CellEntry; id: string; basePath?: string;
}) {
    const { chunk, onStatus } = entry;
    const [group] = useState(() => new PlacementGroup());
    // Retained keys bind to the new plan. Released cells can be admitted again.
    useLayoutEffect(() => {
        entry.phase = 'preparing';
        return () => { entry.phase = 'cold'; };
    }, [entry]);

    const renderer = useThree(state => state.gl);
    // A material override can move vertices outside the authored bounds.
    const overrides = useMaterialOverrides();
    const cull = chunk.cullable && Object.keys(overrides).length === 0;
    useLayoutEffect(() => {
        if (cull) return registerChunkBounds(renderer, group, chunk.drawBounds);
    }, [renderer, group, cull, chunk.drawBounds]);
    return <PreparedPrefabInstance id={`${id}/cell/${chunk.id}`} document={chunk.document}
        basePath={basePath} group={group} static batchCellSize={null}
        enabledDuringCompile yieldBeforeFirstSlice={false} onStatus={onStatus} />;
});

/** Cold cells are scheduler records. Three objects are created on admission. */
function ChunkList({ plan, ...props }: PlacementProps & { plan: PrefabPlan }) {
    useMaterialDefinitions(plan.materials, props.basePath);
    const [host] = useState(() => new PlacementGroup());
    // Keep admission separate from JSX so a revised plan can update mounted cells by key.
    const [mounted, setMounted] = useState<string[]>([]);
    const unloaded = props.unloading && !mounted.length;
    const callbacks = useRef(props);
    callbacks.current = props;
    const placement = useMemo(() => {
        let active = false;
        const activate = () => {
            if (active || callbacks.current.unloading) return;
            active = true;
            callbacks.current.onStatus?.({ phase: 'active' });
        };
        const entries = plan.chunks.map(chunk => {
            const { id, bounds } = chunk;
            let admittedAt = 0, compilingAt = 0;
            const entry: CellEntry = {
                chunk, bounds, phase: 'cold',
                mount() {
                    if (callbacks.current.onChunkTiming) admittedAt = compilingAt = performance.now();
                    startTransition(() => setMounted(ids => ids.includes(id) ? ids : [...ids, id]));
                },
                onStatus(status) {
                    if (entry.phase !== 'preparing') return;
                    if (status.phase === 'compiling' && admittedAt) compilingAt = performance.now();
                    else if (status.phase === 'active') {
                        entry.phase = 'settled';
                        if (admittedAt) callbacks.current.onChunkTiming?.({ id, admittedAt, compilingAt, readyAt: performance.now() });
                        activate();
                    } else if (status.phase === 'error') {
                        entry.phase = 'settled';
                        callbacks.current.onStatus?.(status);
                    }
                },
            };
            return entry;
        });
        return { host, entries, activate, byId: new Map(entries.map(entry => [entry.chunk.id, entry])) };
    }, [plan, host]);

    useLayoutEffect(() => {
        setMounted(ids => {
            const retained = ids.filter(id => placement.byId.has(id));
            return retained.length === ids.length ? ids : retained;
        });
    }, [placement]);
    const release = useCallback(() => setMounted(mounted.slice(1)), [mounted]);
    useStreamPlacement(unloaded ? null : placement, props.unloading ? release : undefined);
    if (unloaded) return <Unloaded onStatus={props.onStatus} />;
    return <primitive object={host} visible={!props.unloading} matrixAutoUpdate={false}>
        <PreparedPrefabInstance id={`${props.id}/resident`} basePath={props.basePath} document={plan.resident}
            static={plan.residentStatic && props.children == null} onStatus={status => {
                if (status.phase === 'error') callbacks.current.onStatus?.(status);
                else if (status.phase === 'active' && !plan.chunks.length) placement.activate();
            }}>
            {props.children}
        </PreparedPrefabInstance>
        {mounted.map(id => {
            const entry = placement.byId.get(id);
            return entry && <StreamCell key={id} entry={entry} id={props.id} basePath={props.basePath} />;
        })}
    </primitive>;
}
