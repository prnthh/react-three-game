import { useLayoutEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import {
    BoxGeometry, BufferAttribute, BufferGeometry, CapsuleGeometry, EdgesGeometry,
    LineBasicMaterial, LineSegments, SphereGeometry, Vector3, WireframeGeometry,
} from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import type { b3BodyId, b3Quat } from 'box3d.js/inline';
import { b3, type Position } from 'react-three-game/physics';
import type { Box3DWorld, ColliderShape } from './Box3DWorld';

export function colliderEdges(shape: ColliderShape) {
    let geometry: BufferGeometry;
    switch (shape.type) {
        case 'box': {
            const [x, y, z] = shape.halfSize;
            geometry = new BoxGeometry(2 * x, 2 * y, 2 * z);
            break;
        }
        case 'sphere':
            geometry = new SphereGeometry(shape.radius, 16, 10);
            break;
        case 'capsule':
            geometry = new CapsuleGeometry(shape.radius, 2 * shape.halfCylinder, 4, 12);
            break;
        case 'hull': {
            // Both cylinders and arbitrary convex bodies use Box3D's final hull vertices.
            const points = b3.b3GetHullVertices(shape.hull);
            const vertices = [];
            for (let i = 0; i < points.length; i += 3) vertices.push(new Vector3().fromArray(points, i));
            geometry = new ConvexGeometry(vertices);
            break;
        }
        case 'mesh':
            geometry = new BufferGeometry();
            geometry.setAttribute('position', new BufferAttribute(b3.b3GetMeshVertices(shape.mesh), 3));
            geometry.setIndex(new BufferAttribute(b3.b3GetMeshIndices(shape.mesh), 1));
            break;
    }
    const edges = shape.type === 'mesh' ? new WireframeGeometry(geometry) : new EdgesGeometry(geometry);
    geometry.dispose();
    return edges;
}

// Keep debug geometry outside the prefab tree so it never affects picking or collider bounds.
export function ColliderOutlines({ world }: { world: Box3DWorld }) {
    const scene = useThree(state => state.scene);
    const lines = useMemo(() => new Map<b3BodyId, LineSegments>(), []);
    const material = useMemo(() => new LineBasicMaterial({
        color: 0x00ffcc, transparent: true, depthTest: false, depthWrite: false, toneMapped: false,
    }), []);
    const position = useMemo<Position>(() => [0, 0, 0], []);
    const rotation = useMemo<b3Quat>(() => [0, 0, 0, 1], []);
    useLayoutEffect(() => () => {
        lines.forEach(line => { line.removeFromParent(); line.geometry.dispose(); });
        lines.clear();
        material.dispose();
    }, [scene, world, lines, material]);
    useFrame(() => {
        for (const [body, line] of lines) {
            if (world.bodyInfo(body)?.body === body) continue;
            line.removeFromParent();
            line.geometry.dispose();
            lines.delete(body);
        }
        for (const { body, collider } of world.colliders()) {
            if (!collider) continue;
            let line = lines.get(body);
            if (!line) {
                line = new LineSegments(colliderEdges(collider), material);
                line.renderOrder = 1000;
                line.raycast = () => {};
                line.userData.editorHelper = true;
                lines.set(body, line);
                scene.add(line);
            }
            const target = world.renderTarget(body);
            line.position.fromArray(target?.position ?? b3.b3Body_GetPosition(position, body));
            line.quaternion.fromArray(target?.quaternion ?? b3.b3Body_GetRotation(rotation, body));
        }
    }, -.75);
    return null;
}
