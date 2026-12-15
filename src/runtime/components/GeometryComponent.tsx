import { MeshNode } from '../rendering/MeshNode.js';
import { meshProperties, type MeshProperties } from "../rendering/meshProperties.js";
import { useGameObject } from "../scene/SceneContext.js";
import { notifyObjectChanged } from '../scene/objectChanges.js';
import { useInvalidateMeshInstances } from "../rendering/MeshInstanceProvider.js";
import { getComponentRegistryVersion, type GeometryModifier, type Component, type ComponentViewProps } from "../../core/ComponentRegistry.js";

import { createContext, useContext, useEffect, useLayoutEffect, useMemo, useState, type ReactNode } from "react";

import { BoxGeometry, CylinderGeometry, PlaneGeometry, SphereGeometry, TorusGeometry, type BufferGeometry } from "three";

export const GEOMETRY_ARGS: Record<string, {
    create: (...args: number[]) => BufferGeometry;
    fields: Array<{
        name: string;
        label: string;
        defaultValue: number;
        min?: number;
        step?: number;
        optional?: boolean;
    }>;
}> = {
    box: {
        create: (...args) => new BoxGeometry(...args),
        fields: [
            { name: 'width', label: 'Width', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'height', label: 'Height', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'depth', label: 'Depth', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'widthSegments', label: 'Width Segments', defaultValue: 1, min: 1, step: 1, optional: true },
            { name: 'heightSegments', label: 'Height Segments', defaultValue: 1, min: 1, step: 1, optional: true },
            { name: 'depthSegments', label: 'Depth Segments', defaultValue: 1, min: 1, step: 1, optional: true },
        ],
    },
    sphere: {
        create: (...args) => new SphereGeometry(...args),
        fields: [
            { name: 'radius', label: 'Radius', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'widthSegments', label: 'Width Segments', defaultValue: 32, min: 3, step: 1 },
            { name: 'heightSegments', label: 'Height Segments', defaultValue: 16, min: 2, step: 1 },
        ],
    },
    plane: {
        create: (...args) => new PlaneGeometry(...args),
        fields: [
            { name: 'width', label: 'Width', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'height', label: 'Height', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'widthSegments', label: 'Width Segments', defaultValue: 1, min: 1, step: 1, optional: true },
            { name: 'heightSegments', label: 'Height Segments', defaultValue: 1, min: 1, step: 1, optional: true },
        ],
    },
    cylinder: {
        create: (...args) => new CylinderGeometry(...args),
        fields: [
            { name: 'radiusTop', label: 'Radius Top', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'radiusBottom', label: 'Radius Bottom', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'height', label: 'Height', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'radialSegments', label: 'Radial Segments', defaultValue: 32, min: 3, step: 1 },
            { name: 'heightSegments', label: 'Height Segments', defaultValue: 1, min: 1, step: 1, optional: true },
        ],
    },
    torus: {
        create: (...args) => new TorusGeometry(...args),
        fields: [
            { name: 'radius', label: 'Radius', defaultValue: 1, min: 0.01, step: 0.1 },
            { name: 'tube', label: 'Tube', defaultValue: 0.4, min: 0.01, step: 0.05 },
            { name: 'radialSegments', label: 'Radial Segments', defaultValue: 12, min: 3, step: 1 },
            { name: 'tubularSegments', label: 'Tubular Segments', defaultValue: 24, min: 3, step: 1 },
        ],
    },
};

export const primitiveOptions = Object.keys(GEOMETRY_ARGS).map(value => ({ value, label: value[0].toUpperCase() + value.slice(1) }));

export type GeometryProperties = MeshProperties & {
    geometryType?: string;
    args?: number[];
};

export function getDefaultArgs(geometryType: string) {
    return (GEOMETRY_ARGS[geometryType]?.fields ?? []).filter(field => !field.optional).map(field => field.defaultValue);
}

export function resolvePrimitive({ geometryType = 'box', args }: GeometryProperties) {
    const type = Object.hasOwn(GEOMETRY_ARGS, geometryType) ? geometryType : 'box';
    return { type, args: args?.length ? args : getDefaultArgs(type) };
}

const SceneGeometryPoolContext = createContext<Map<string, BufferGeometry> | null>(null);

export function GeometryRuntimeProvider({ children }: { children: ReactNode }) {
    const [pool] = useState(() => new Map<string, BufferGeometry>());
    useEffect(() => () => pool.forEach(geometry => geometry.dispose()), [pool]);
    return <SceneGeometryPoolContext.Provider value={pool}>{children}</SceneGeometryPoolContext.Provider>;
}

/** Immutable custom geometry is shared across instances by its complete authoring key. */
export function useSharedGeometryResource<T extends BufferGeometry>(key: string, create: () => T): T {
    const pool = useContext(SceneGeometryPoolContext);
    if (!pool) throw new Error('Shared geometry requires a scene geometry pool');
    return useMemo(() => {
        const signature = `custom:${key}`;
        const existing = pool.get(signature);
        if (existing) return existing as T;
        const geometry = create();
        pool.set(signature, geometry);
        return geometry;
    }, [pool, key]);
}

export function applyGeometryModifiers(source: BufferGeometry, modifiers: readonly GeometryModifier[]) {
    let result = source;
    try {
        for (const modifier of modifiers) {
            const next = modifier.modify(result, modifier.properties, modifier.context);
            if (result !== source && result !== next) result.dispose();
            result = next;
        }
        return result;
    } catch (error) {
        if (result !== source) result.dispose();
        throw error;
    }
}

function usePrimitiveGeometry(properties: GeometryProperties, modifiers: readonly GeometryModifier[]) {
    const { type, args } = resolvePrimitive(properties);
    const signature = JSON.stringify([type, args, modifiers.map(({ type, properties, context }) => [type, properties, context]), getComponentRegistryVersion()]);
    return useSharedGeometryResource(signature, () => {
        const source = GEOMETRY_ARGS[type].create(...args);
        let result: BufferGeometry | undefined;
        try { result = applyGeometryModifiers(source, modifiers); return result; }
        finally { if (result !== source) source.dispose(); }
    });
}

function GeometryComponentView({ properties, geometryModifiers = [], children }: ComponentViewProps<GeometryProperties>) {
    const geometry = usePrimitiveGeometry(properties, geometryModifiers);
    const invalidateInstances = useInvalidateMeshInstances();
    const object = useGameObject();
    useLayoutEffect(() => {
        if (properties.instanced === true) invalidateInstances();
        if (object.transform) notifyObjectChanged(object.transform, 'geometry');
    }, [geometry, invalidateInstances, object, properties.instanced]);
    return <MeshNode properties={properties}>
        <primitive object={geometry} attach="geometry" dispose={null} />
        {children}
    </MeshNode>;
}

const GeometryComponent: Component<GeometryProperties> = {
    name: 'Geometry',
    category: 'mesh',
    renderWhenDisabled: true,
    description: "Add a primitive mesh; pair with Material on the same node. Box args are [width,height,depth].",
    slot: 'geometry', exclusive: 'geometry',
    View: GeometryComponentView,
    properties: {
        ...meshProperties,
        geometryType: {
            type: 'select',
            default: 'box',
            options: primitiveOptions,
        },
        args: {
            type: 'number[]',
            description: 'Ordered geometry constructor arguments. Meanings depend on geometryType.',
            schema: properties => {
                const fields = GEOMETRY_ARGS[properties.geometryType ?? 'box']?.fields ?? [];
                return {
                    type: 'array',
                    prefixItems: fields.map(field => ({ type: 'number', title: field.name, description: field.label, default: field.defaultValue, minimum: field.min })),
                    minItems: fields.filter(field => !field.optional).length,
                    maxItems: fields.length,
                };
            },
            default: properties => getDefaultArgs(properties.geometryType ?? 'box'),
        },
    }
};

export default GeometryComponent;
