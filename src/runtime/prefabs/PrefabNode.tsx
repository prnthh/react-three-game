import { AssetBoundary } from '../assets/AssetBoundary.js';
import { useHasNodeMountBudget, useNodeMountAdmission } from './NodeMountBudget.js';
import { Fragment, memo, useCallback, useContext, useLayoutEffect, useMemo } from "react";
import { registerGameObjectOwner } from '../scene/gameObject.js';
import { notifyObjectChanged } from '../scene/objectChanges.js';
import type { Object3D } from "three";
import { usePrefabRenderNode, usePrefabStoreApi } from "./PrefabStoreContext.js";
import { NodeScope, PrefabEditorMode, RuntimeNodeIdPrefixContext, useGameObject, useScene, useNodeSelected, usePrefab } from "../scene/SceneContext.js";
import { createNodeInteractionHandlers, type NodeInteractionEvent, type NodeInteractionEventType } from "../../core/nodeInteractions.js";
import { analyzeNodeComponents, ComponentLookupContext } from "./nodePlan.js";

export const PrefabNode = memo(function PrefabNode(props: RendererProps) {
    const store = usePrefabStoreApi();
    const budgeted = useHasNodeMountBudget();
    const content = <AssetBoundary subscribeToRetry={store.subscribe}><NodeTree {...props} /></AssetBoundary>;
    return budgeted ? <BudgetedNode>{content}</BudgetedNode> : content;
});

function BudgetedNode({ children }: { children: React.ReactNode }) {
    const admitted = useNodeMountAdmission(useScene().mode === PrefabEditorMode.Edit);
    return admitted ? children : null;
}

function NodeTree({
    nodeId,
    onPointerEvent,
    isVisible = true,
    isEnabled = true,
}: RendererProps) {
    const [gameObject, childIds] = usePrefabRenderNode(nodeId);
    const lookup = useContext(ComponentLookupContext);
    const analyzedComponents = useMemo(
        () => gameObject && analyzeNodeComponents(gameObject, lookup),
        [gameObject, lookup],
    );
    const nodeEnabled = isEnabled && !gameObject?.disabled;
    const nodeVisible = isVisible && !gameObject?.hidden && !gameObject?.disabled;
    const childNodes = useMemo(() => childIds.map(id => <PrefabNode key={id} nodeId={id}
        onPointerEvent={onPointerEvent} isVisible={nodeVisible} isEnabled={nodeEnabled}
    />), [childIds, onPointerEvent, nodeVisible, nodeEnabled]);
    if (!gameObject || !analyzedComponents) return null;

    const inner = renderNodeContent(analyzedComponents.composition, childNodes, nodeEnabled);

    return <NodeGroup
        nodeId={nodeId}
        name={gameObject.name?.trim() ?? ''}
        childIds={childIds}
        analyzedComponents={analyzedComponents}
        onPointerEvent={onPointerEvent}
        nodeVisible={nodeVisible}
    >{inner}</NodeGroup>;
}

/** Mode changes update interaction and interested Views while preserving composed children. */
function NodeGroup({ nodeId, name, childIds, analyzedComponents, onPointerEvent, nodeVisible, children }: {
    nodeId: string;
    name: string;
    childIds: string[];
    analyzedComponents: ReturnType<typeof analyzeNodeComponents>;
    onPointerEvent?: RendererProps['onPointerEvent'];
    nodeVisible: boolean;
    children: React.ReactNode;
}) {
    const scope = useContext(RuntimeNodeIdPrefixContext);
    const registerRef = usePrefab().registerObject;
    const editMode = useScene().mode === PrefabEditorMode.Edit;
    const owner = useGameObject(nodeId);
    const isSelected = useNodeSelected(owner.id, editMode);
    const { transform, emitClickEvent, clickEventName } = analyzedComponents;
    useLayoutEffect(() => {
        if (owner.transform) notifyObjectChanged(owner.transform);
    }, [owner, nodeVisible, ...transform.position, ...transform.rotation, ...transform.scale]);
    useLayoutEffect(() => {
        if (owner.transform) notifyObjectChanged(owner.transform, 'geometry');
    }, [owner, childIds]);
    const handleGroupRef = useCallback((object: Object3D | null) => {
        if (!object) return;
        const releaseOwner = registerGameObjectOwner(object, owner);
        const releaseObject = registerRef(nodeId, object);
        return () => { releaseOwner(); releaseObject(); };
    }, [nodeId, registerRef, owner]);
    const primaryInteractionHandlers = useMemo(() => !editMode && emitClickEvent && onPointerEvent
        ? createNodeInteractionHandlers((eventType, event) => {
            event.stopPropagation();
            onPointerEvent(eventType, event, nodeId, owner.transform, clickEventName);
        })
        : undefined, [editMode, emitClickEvent, clickEventName, onPointerEvent, nodeId, owner]);

    return (
        <NodeScope
            nodeId={nodeId}
            editMode={editMode}
            isSelected={isSelected}
            nodeInteractionHandlers={primaryInteractionHandlers}
        >
            <group
                ref={handleGroupRef}
                name={name}
                userData={{ prefabNodeId: nodeId, prefabNodeScope: scope,
                    ...(name && { prefabNodeName: name }), ...analyzedComponents.userData }}
                {...transform}
                {...primaryInteractionHandlers}
                visible={nodeVisible}
            >
                {children}
            </group>
        </NodeScope>
    );
}

export interface RendererProps {
    nodeId: string;
    onPointerEvent?: (
        eventType: NodeInteractionEventType,
        event: NodeInteractionEvent,
        nodeId: string,
        object: Object3D | null,
        eventName: string | null,
    ) => void;
    isVisible?: boolean;
    isEnabled?: boolean;
}

export function renderNodeContent(
    components: ReturnType<typeof analyzeNodeComponents>["composition"],
    childNodes?: React.ReactNode,
    enabled = true,
) {
    // Keep authored children and component views in separate key namespaces.
    let siblings: React.ReactNode[] = [<Fragment key="children">{childNodes}</Fragment>];
    for (let index = components.length - 1; index >= 0; index -= 1) {
        const { component, View, properties, geometryModifiers, key } = components[index];
        if (!enabled && component.scope !== 'scene' && !component.renderWhenDisabled) continue;
        if (component.slot === 'leaf') {
            siblings.unshift(<View key={`component:${key}`} properties={properties} enabled={enabled} />);
        } else {
            siblings = [<View key={`component:${key}`} properties={properties} geometryModifiers={geometryModifiers} enabled={enabled}>
                {siblings}
            </View>];
        }
    }
    return siblings;
}
