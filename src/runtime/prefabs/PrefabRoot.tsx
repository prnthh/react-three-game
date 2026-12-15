import { useMaterialDefinitions } from '../rendering/MaterialPoolProvider.js';
import { forwardRef, memo, useCallback, useContext, useImperativeHandle, useLayoutEffect, useRef, useMemo, useState } from 'react';
import type { Object3D } from 'three';
import type { PrefabState } from '../../core/prefab.js';
import type { GameObject, Prefab } from '../../core/types.js';
import { createPrefabStore, type PrefabStoreApi } from '../../core/prefabStore.js';
import { PrefabStoreProvider, usePrefabStore, usePrefabStoreApi } from './PrefabStoreContext.js';
import { useGameEvents, type GameEvents } from '../scene/GameEvents.js';
import { createPrefabRegistry, PrefabContext, PrefabEditorMode, SceneContext, RuntimeNodeIdPrefixContext, RuntimeNodeIdScope, NodeScope, type PrefabApi, type Scene } from '../scene/SceneContext.js';
import { SceneRuntime } from '../SceneRuntime.js';
import { createPrefabApi } from './prefabApi.js';
import { scopedNodeId } from '../scene/gameObject.js';
import { PrefabNode, renderNodeContent } from './PrefabNode.js';
import { ComponentLookupContext, analyzeNodeComponents } from './nodePlan.js';
import { MeshInstanceProvider } from '../rendering/MeshInstanceProvider.js';
import type { NodeInteractionEvent, NodeInteractionEventType } from '../../core/nodeInteractions.js';

export type { Scene };

export interface PrefabRootProps {
    /** Placement identity when the same document is mounted more than once. */
    id?: string;
    /** Supply the editor's current mode, or omit for a standalone viewer. */
    editMode?: boolean;
    data?: Prefab | PrefabState;
    store?: PrefabStoreApi;
    enabled?: boolean;
    onPointerEvent?: (eventType: NodeInteractionEventType, event: NodeInteractionEvent, node: GameObject) => void;
    basePath?: string;
    /** Share an existing document API and live object registry. */
    prefab?: PrefabApi;
    children?: React.ReactNode;
}

/** Establish a document instance, then render its root node. Shared services are inherited. */
export const PrefabRoot = forwardRef<Scene, PrefabRootProps>(({ data, store, id = '', ...props }, ref) => {
    // The placement owns the store. A new snapshot updates it after commit.
    const resolvedStore = useMemo(() => store ?? (data ? createPrefabStore(data) : null), [store]);
    const previous = useRef(data);
    useLayoutEffect(() => {
        if (!store && data && data !== previous.current) resolvedStore?.getState().replacePrefab(data);
        previous.current = data;
    }, [data, store, resolvedStore]);
    if (!resolvedStore || (!store && !data)) throw new Error('PrefabRoot requires either a `data` or `store` prop');
    return <SceneRuntime>
        <RuntimeNodeIdScope prefix={id}>
            <PrefabStoreProvider store={resolvedStore}>
                <PrefabRootBody ref={ref} {...props} />
            </PrefabStoreProvider>
        </RuntimeNodeIdScope>
    </SceneRuntime>;
});

function DocumentMaterials({ basePath }: { basePath: string }) {
    const materials = usePrefabStore(state => state.materials);
    useMaterialDefinitions(useMemo(() => new Map(Object.entries(materials)), [materials]), basePath);
    return null;
}

const PrefabRootBody = memo(forwardRef<Scene, Omit<PrefabRootProps, 'data' | 'store' | 'id'>>(({
    prefab, editMode, basePath: providedBasePath, onPointerEvent, enabled = true, children,
}, ref) => {
    const parentPrefab = useContext(PrefabContext);
    const basePath = providedBasePath ?? parentPrefab?.basePath ?? '';
    const store = usePrefabStoreApi();
    const rootNode = usePrefabStore(state => state.nodesById[state.rootId]);
    const rootId = rootNode.id;
    const lookup = useContext(ComponentLookupContext);
    const events = useGameEvents();
    const prefix = useContext(RuntimeNodeIdPrefixContext);
    const parentScene = useContext(SceneContext);
    const [registry] = useState(createPrefabRegistry);
    const document = useMemo(() => prefab ?? createPrefabApi(store, registry, basePath),
        [prefab, store, registry, basePath]);
    const scene = useMemo<Scene>(() => parentScene ?? ({
        get root() { return document.root; },
        editable: editMode !== undefined,
        mode: editMode ? PrefabEditorMode.Edit : PrefabEditorMode.Play,
    }), [parentScene, document, editMode]);
    useImperativeHandle(ref, () => scene, [scene]);
    const handlePointerEvent = useCallback((eventType: NodeInteractionEventType, event: NodeInteractionEvent,
        nodeId: string, object: Object3D | null, eventName: string | null) => {
        const node = store.getState().nodesById[nodeId];
        if (!node) return;
        emitNodePointerEvent(events, eventType, eventName, event, scopedNodeId(prefix, nodeId), node, object);
        onPointerEvent?.(eventType, event, node);
    }, [events, onPointerEvent, prefix, store]);

    let content: React.ReactNode = <MeshInstanceProvider>
        <DocumentMaterials basePath={basePath} />
        <PrefabNode key={rootId} nodeId={rootId} onPointerEvent={handlePointerEvent} isEnabled={enabled} />
        {children}
    </MeshInstanceProvider>;
    if (!parentScene) {
        const components = rootNode.disabled || rootNode.hidden ? [] : analyzeNodeComponents(rootNode, lookup, 'scene').composition;
        content = renderNodeContent(components, content, enabled);
    }
    return <SceneContext.Provider value={scene}>
        <PrefabContext.Provider value={document}><NodeScope nodeId={rootId} editMode={scene.mode === PrefabEditorMode.Edit}>{content}</NodeScope></PrefabContext.Provider>
    </SceneContext.Provider>;
}));

function emitNodePointerEvent(
    gameEvents: GameEvents,
    eventType: NodeInteractionEventType,
    eventName: string | null,
    event: NodeInteractionEvent,
    nodeId: string,
    node: GameObject,
    fallbackObject: Object3D | null,
) {
    const nativeEvent = event.nativeEvent as MouseEvent | PointerEvent | WheelEvent;
    const payload = {
        sourceEntityId: nodeId,
        sourceNodeId: nodeId,
        nodeId,
        node,
        object: event.object ?? fallbackObject,
        point: [event.point.x, event.point.y, event.point.z] as [number, number, number],
        button: event.button,
        altKey: nativeEvent.altKey,
        ctrlKey: nativeEvent.ctrlKey,
        metaKey: nativeEvent.metaKey,
        shiftKey: nativeEvent.shiftKey,
        r3fEvent: event,
    };

    gameEvents.emit(eventType, payload);

    if (eventType === 'click' && eventName) gameEvents.emit(eventName, payload);
}

export default PrefabRoot;
