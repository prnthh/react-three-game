import { useLayoutEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import { Box3, Matrix4, Vector3, type BufferGeometry } from 'three';
import type { b3BodyId } from 'box3d.js/inline';
import { createNodeComponentType, TERRAIN_FAILURE_COMPONENT, TERRAIN_SURFACE_COMPONENT, useGameObject,
    useRegisterNodeComponent, useSceneComponents, type Component, type ComponentViewProps } from 'react-three-game/viewer';
import { useBox3D } from './Box3DRuntime';
import { appendTriangles } from './Box3DPhysicsComponent';

const PREPARING = 'Preparing nearby terrain…';
const TERRAIN = createNodeComponentType<{ object: ReturnType<typeof useGameObject>; friction: number }>('Box3DTerrain');
type Properties = { friction?: number };

function Box3DTerrainView({ properties, children }: ComponentViewProps<Properties>) {
    const object = useGameObject();
    const friction = properties.friction;
    const tile = useMemo(() => ({ object, friction }), [object, friction]);
    useRegisterNodeComponent(TERRAIN, tile);
    return <>{children}</>;
}

type Tile = {
    geometry: BufferGeometry;
    matrix: Matrix4;
    friction: number;
    positions: Float32Array;
    indices: Uint32Array;
    body?: b3BodyId;
};

export function Box3DTerrainRuntime({ activeLimit = 1 }: { activeLimit?: number }) {
    const world = useBox3D();
    const targets = useSceneComponents(TERRAIN);
    const tiles = useMemo(() => new Map<string, Tile>(), [world]);
    const scratch = useMemo(() => ({ camera: new Vector3(), center: new Vector3(), bounds: new Box3() }), []);
    useLayoutEffect(() => {
        if (!world) return;
        return () => {
            for (const tile of tiles.values()) if (tile.body) world.removeBody(tile.body);
            tiles.clear();
            world.removeTerrain('tiles');
        };
    }, [world, tiles]);

    useFrame(({ camera }) => {
        if (!world?.active) return;
        const start = performance.now();
        camera.getWorldPosition(scratch.camera);
        const nearby = targets.flatMap(({ key, value }) => {
            const { object } = value;
            if (!object.transform) return [];
            const mesh = object.getComponent(TERRAIN_SURFACE_COMPONENT)?.mesh;
            let distance: number;
            if (mesh?.geometry.boundingBox) {
                mesh.updateWorldMatrix(true, false);
                distance = scratch.bounds.copy(mesh.geometry.boundingBox).applyMatrix4(mesh.matrixWorld).distanceToPoint(scratch.camera);
            } else distance = object.transform.getWorldPosition(scratch.center).distanceTo(scratch.camera);
            return [{ key, value, mesh, distance }];
        });
        nearby.sort((a, b) => a.distance - b.distance);
        const selected = nearby.slice(0, activeLimit);
        const active = new Set(selected.map(tile => tile.key));
        const present = new Set(nearby.map(tile => tile.key));
        for (const [key, tile] of tiles) {
            if (active.has(key)) continue;
            if (tile.body) world.removeBody(tile.body);
            tile.body = undefined;
            if (!present.has(key)) tiles.delete(key);
        }
        let status: string | null = null;
        let count = 0;
        for (const { key, value: { object, friction }, mesh } of selected) {
            let tile = tiles.get(key);
            if (!mesh) {
                if (tile?.body) world.removeBody(tile.body);
                tiles.delete(key);
                status = object.getComponent(TERRAIN_FAILURE_COMPONENT) ?? PREPARING;
                continue;
            }
            if (!tile || tile.geometry !== mesh.geometry || !tile.matrix.equals(mesh.matrixWorld) || tile.friction !== friction) {
                if (tile?.body) world.removeBody(tile.body);
                const positions: number[] = [], indices: number[] = [];
                appendTriangles(mesh, mesh.matrixWorld, positions, indices);
                tile = { geometry: mesh.geometry, matrix: mesh.matrixWorld.clone(), friction,
                    positions: new Float32Array(positions), indices: new Uint32Array(indices) };
                tiles.set(key, tile);
            }
            try {
                if (!tile.body) tile.body = world.createTerrain(tile.positions, tile.indices, friction);
                count++;
            } catch (error) { status = String(error); }
        }
        if (selected.length === 0 && targets.length) status = PREPARING;
        world.setTerrainStatus('tiles', status);
        world.terrainMetrics = { ready: status === null, active: count, prepared: tiles.size, updateMs: performance.now() - start };
    }, -4);
    return null;
}

export const Box3DTerrainComponent: Component<Properties> = {
    name: 'Box3DTerrain',
    category: 'physics',
    description: 'Creates a static Box3D triangle mesh from this node’s Terrain geometry.',
    View: Box3DTerrainView,
    properties: { friction: { default: .8, min: 0, step: .05 } },
};
