import { parseCollisionName } from '../../core/collision.js';
import { meshProperties, type MeshProperties } from '../rendering/meshProperties.js';
import { useModelMeshSettings } from '../rendering/useModelMeshSettings.js';
import { AssetBoundary } from '../assets/AssetBoundary.js';
import { usePrefabStoreApi } from '../prefabs/PrefabStoreContext.js';
import { useLayoutEffect, useMemo } from 'react';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Object3D } from 'three';
import type { Component, ComponentViewProps } from '../../core/ComponentRegistry.js';
import { useModelAsset } from '../assets/AssetRuntime.js';
import { MeshInstanceSource } from '../rendering/MeshInstanceProvider.js';
import { notifyObjectChanged } from '../scene/objectChanges.js';
import { useGameObject, usePrefab } from '../scene/SceneContext.js';
import { withBasePath } from '../assets/assetPaths.js';

export type RepeatAxisConfig = {
    axis: 'x' | 'y' | 'z';
    count: number;
    offset: number;
};

export const DEFAULT_REPEAT_AXES: RepeatAxisConfig[] = [{ axis: 'x', count: 1, offset: 1 }];

export function normalizeRepeatAxes(value: unknown): RepeatAxisConfig[] {
    if (!Array.isArray(value)) return DEFAULT_REPEAT_AXES;
    const seen = new Set<string>();
    const axes: RepeatAxisConfig[] = [];
    for (const entry of value) {
        if (!entry || typeof entry !== 'object') continue;
        const { axis, count, offset } = entry as Partial<RepeatAxisConfig>;
        if ((axis !== 'x' && axis !== 'y' && axis !== 'z') || seen.has(axis)) continue;
        seen.add(axis);
        axes.push({
            axis,
            count: Number.isFinite(Number(count)) ? Math.max(1, Math.floor(Number(count))) : 1,
            offset: Number.isFinite(Number(offset)) ? Number(offset) : 1,
        });
    }
    return axes.length ? axes : DEFAULT_REPEAT_AXES;
}

function getRepeatPositions(properties: ModelProperties): [number, number, number][] {
    if (!properties.repeat) return [];
    const counts: [number, number, number] = [1, 1, 1];
    const offsets: [number, number, number] = [0, 0, 0];
    for (const entry of normalizeRepeatAxes(properties.repeatAxes)) {
        const index = entry.axis === 'x' ? 0 : entry.axis === 'y' ? 1 : 2;
        counts[index] = entry.count;
        offsets[index] = entry.offset;
    }
    const positions: [number, number, number][] = [];
    for (let x = 0; x < counts[0]; x++) {
        for (let y = 0; y < counts[1]; y++) {
            for (let z = 0; z < counts[2]; z++) {
                positions.push([x * offsets[0], y * offsets[1], z * offsets[2]]);
            }
        }
    }
    return positions;
}

export type ModelProperties = MeshProperties & {
    filename?: string;
    repeat?: boolean;
    repeatAxes?: RepeatAxisConfig[];
};

function ClonedModel({ source, properties }: { source: Object3D; properties: ModelProperties }) {
    const model = useMemo(() => {
        const model = clone(source);
        model.traverse(object => {
            if (parseCollisionName(object.name)?.visible === false) object.visible = false;
        });
        return model;
    }, [source]);
    useModelMeshSettings(model, properties);
    return <>
        <primitive object={model} />
        {properties.instanced === true && properties.visible !== false && <MeshInstanceSource source={model} properties={properties} />}
    </>;
}

function LoadedModel({ properties }: ComponentViewProps<ModelProperties>) {
    const { basePath } = usePrefab();
    const path = properties.filename ? withBasePath(basePath, properties.filename) : '';
    const sourceModel = useModelAsset(path);
    const positions = useMemo(() => getRepeatPositions(properties), [properties.repeat, properties.repeatAxes]);
    const owner = useGameObject();
    useLayoutEffect(() => {
        if (owner.transform) notifyObjectChanged(owner.transform, 'geometry');
    }, [owner, positions, sourceModel]);
    if (!sourceModel) return null;
    return <group visible={properties.visible !== false}>
        {positions.length ? positions.map((position, index) =>
            <group key={index} position={position}>
                <ClonedModel source={sourceModel} properties={properties} />
            </group>
        ) : <ClonedModel source={sourceModel} properties={properties} />}
    </group>;
}

function ModelComponentView(props: ComponentViewProps<ModelProperties>) {
    const store = usePrefabStoreApi();
    return <><AssetBoundary subscribeToRetry={store.subscribe}><LoadedModel {...props} /></AssetBoundary>{props.children}</>;
}

const ModelComponent: Component<ModelProperties> = {
    dependencies: properties => properties.filename ? [{ kind: 'model', path: properties.filename }] : [],
    name: 'Model',
    category: 'mesh',
    renderWhenDisabled: true,
    description: "Load a model asset with its embedded materials. Set filename; use SkinnedMesh for skeletal animation. A sibling Material does not override the loaded materials.",
    slot: 'object',
    View: ModelComponentView,
    properties: {
        ...meshProperties,
        filename: { type: 'string', default: '', description: 'Model asset path, relative to the prefab basePath, or an absolute URL.' },
        repeat: { description: "Create a grid of copies using repeatAxes.", type: 'boolean', default: false },
        repeatAxes: { description: "Grid axes: {axis:\"x\"|\"y\"|\"z\",count,offset}; count includes the original, offset is local spacing in scene units.",
            type: 'array', default: [{ axis: 'x', count: 1, offset: 1 }],
            schema: { type: 'array', items: { type: 'object', properties: {
                axis: { type: 'string', enum: ['x', 'y', 'z'] },
                count: { type: 'integer', minimum: 1 }, offset: { type: 'number' },
            }, required: ['axis', 'count', 'offset'], additionalProperties: false } },
        },
    },
};

export default ModelComponent;
