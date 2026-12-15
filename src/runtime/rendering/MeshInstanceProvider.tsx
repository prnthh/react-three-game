import { useNode } from '../scene/SceneContext.js';
import type { MeshProperties } from './meshProperties.js';
import { DEFAULT_SPATIAL_CELL_SIZE } from '../spatial/spatialCell.js';
import { InstanceSettingsContext } from '../components/InstanceSettingsComponent.js';
import { createContext, useContext, useLayoutEffect, useMemo, useRef, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { Group, Mesh, type Object3D } from 'three';
import { useStore, type ThreeEvent } from '@react-three/fiber';
import { subscribeFrame } from '../scene/frame.js';
import { MeshInstanceRegistry } from './MeshInstanceRuntime.js';

/** Forward batched clicks to the host that owns each source mesh. */
export const InstanceClickContext = createContext<((event: ThreeEvent<MouseEvent>) => void) | undefined>(undefined);

const MeshInstanceContext = createContext<MeshInstanceRegistry | null>(null);

function MeshInstanceBatches({ registry }: { registry: MeshInstanceRegistry }) {
    const root = useMemo(() => new Group(), []);
    const store = useStore();
    useLayoutEffect(() => {
        let unsubscribe: (() => void) | undefined;
        const tick = () => {
            if (registry.update()) return;
            unsubscribe?.();
            unsubscribe = undefined;
        };
        const disconnect = registry.connect(root, () => {
            unsubscribe ??= subscribeFrame(store, tick);
        });
        return () => { disconnect(); unsubscribe?.(); };
    }, [registry, root, store]);
    return <primitive object={root} onClick={registry.handleClick} dispose={null} />;
}

/** Pass null to batch an isolated group without a grid. */
export function MeshInstanceProvider({ children, isolated = false, static: isStatic = false, spatialCellSize }: { children: ReactNode; isolated?: boolean; static?: boolean; spatialCellSize?: number | null }) {
    const settings = useContext(InstanceSettingsContext);
    const inheritedCellSize = settings?.batchCellSize ?? DEFAULT_SPATIAL_CELL_SIZE;
    const cellSize = spatialCellSize === undefined ? inheritedCellSize : spatialCellSize;
    const parent = useContext(MeshInstanceContext);
    const inherited = isolated ? null : parent;
    const registry = useMemo(() => inherited ?? new MeshInstanceRegistry(isStatic, cellSize), [inherited, isStatic, cellSize]);
    if (inherited) return children;
    return (
        <MeshInstanceContext.Provider value={registry}>
            {children}
            <MeshInstanceBatches registry={registry} />
        </MeshInstanceContext.Provider>
    );
}

type InstanceSource = RefObject<Mesh | null> | Object3D;

/** Mount after the source so R3F has attached its geometry and material. */
export function MeshInstanceSource({ source, properties }: { source: InstanceSource; properties: MeshProperties }) {
    const interactive = useNode(node => node.isSelected || !!node.nodeInteractionHandlers);
    useMeshInstanceRegistration(source, !interactive && !properties.emitClickEvent);
    const invalidate = useInvalidateMeshInstances();
    useLayoutEffect(invalidate, [invalidate, properties.castShadow, properties.receiveShadow, properties.frustumCulled]);
    return null;
}

/** Register the mounted mesh or the rigid mesh descendants of an imported clone. */
export function useMeshInstanceRegistration(source: InstanceSource, eligible: boolean) {
    const registry = useContext(MeshInstanceContext);
    const onClick = useContext(InstanceClickContext);
    const clickHandler = useRef(onClick);
    useLayoutEffect(() => { clickHandler.current = onClick; }, [onClick]);
    useLayoutEffect(() => {
        if (!registry || !eligible) return;
        const onSourceClick = (event: ThreeEvent<MouseEvent>) => clickHandler.current?.(event);
        if ('current' in source) {
            // A Geometry owns exactly this mesh. Its JSON children opt in independently.
            const mesh = source.current;
            if (mesh) return registry.register({ mesh, onClick: onSourceClick });
            return;
        }
        if (source.animations.length) return;
        const release: (() => void)[] = [];
        source.traverse(mesh => {
            if (!(mesh instanceof Mesh) || 'isSkinnedMesh' in mesh || 'isInstancedMesh' in mesh || mesh.morphTargetInfluences) return;
            release.push(registry.register({ mesh, onClick: onSourceClick }));
        });
        return () => release.forEach(unregister => unregister());
    }, [eligible, source, registry]);
}

const NOOP = () => {};

/** Rebuilds instance batches after a custom material changes its instancing contract. */
export function useInvalidateMeshInstances() {
    return useContext(MeshInstanceContext)?.invalidate ?? NOOP;
}

const noSubscribe = () => NOOP;
const zero = () => 0;
/** Observe batch revisions only while an instance is preparing. */
export function useMeshInstanceRevision(enabled = true) {
    const registry = useContext(MeshInstanceContext);
    if (!registry) throw new Error("Mesh instance registry is unavailable");
    return useSyncExternalStore(enabled ? registry.subscribe : noSubscribe, enabled ? registry.getSnapshot : zero, zero);
}
