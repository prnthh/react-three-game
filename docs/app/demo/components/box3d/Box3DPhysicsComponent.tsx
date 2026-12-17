import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Box3, Matrix4, Quaternion, Vector3, type Mesh, type Object3D } from 'three';
import type { b3BodyId, b3Quat } from 'box3d.js/inline';
import { b3, type Position } from 'react-three-game/physics';
import { useGameObject, useNode, type Component, type ComponentViewProps } from 'react-three-game/viewer';
import { useBox3D } from './Box3DRuntime';
import type { Box3DWorld } from './Box3DWorld';

type Properties = {
    type?: 'fixed' | 'dynamic' | 'kinematicPosition' | 'kinematicVelocity';
    colliders?: 'cuboid' | 'ball' | 'capsule' | 'cylinder' | 'hull' | 'trimesh';
    startSleeping?: boolean;
    friction?: number;
    restitution?: number;
    sensor?: boolean;
    capsuleRadius?: number;
    capsuleHalfHeight?: number;
    cylinderRadius?: number;
    cylinderHalfHeight?: number;
    sensorEnterEventName?: string;
    sensorExitEventName?: string;
    collisionEnterEventName?: string;
    collisionExitEventName?: string;
    linearVelocity?: Position;
    angularVelocity?: Position;
};

const ONE = new Vector3(1, 1, 1);
const { b3_staticBody: STATIC, b3_dynamicBody: DYNAMIC, b3_kinematicBody: KINEMATIC } = b3.b3BodyType;

/** Bounds in the rigid body's frame, with scale baked into the shape. */
function objectBox(object: Object3D) {
    object.updateWorldMatrix(true, true);
    const position = object.getWorldPosition(new Vector3());
    const rotation = object.getWorldQuaternion(new Quaternion());
    const toLocal = new Matrix4().compose(position, rotation, ONE).invert();
    const bounds = new Box3(), partBounds = new Box3(), partToLocal = new Matrix4();
    object.traverse(part => {
        const mesh = part as Mesh;
        if (!mesh.isMesh || !mesh.geometry.attributes.position) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        partToLocal.multiplyMatrices(toLocal, mesh.matrixWorld);
        bounds.union(partBounds.copy(mesh.geometry.boundingBox!).applyMatrix4(partToLocal));
    });
    if (bounds.isEmpty()) return null;
    const offset = bounds.getCenter(new Vector3());
    return {
        halfSize: bounds.getSize(new Vector3()).multiplyScalar(.5).max(new Vector3(.01, .01, .01)).toArray(),
        position: position.add(offset.clone().applyQuaternion(rotation)).toArray(),
        rotation: rotation.toArray(),
        origin: offset.negate().toArray(),
    };
}

export function appendTriangles(mesh: Mesh, matrix: Matrix4, vertices: number[], indices: number[]) {
    const position = mesh.geometry.attributes.position;
    const start = vertices.length / 3;
    const vertex = new Vector3();
    for (let i = 0; i < position.count; i++) {
        vertex.fromBufferAttribute(position, i).applyMatrix4(matrix);
        vertices.push(vertex.x, vertex.y, vertex.z);
    }
    const index = mesh.geometry.getIndex();
    const reverse = matrix.determinant() < 0;
    const at = (i: number) => start + (index?.getX(i) ?? i);
    for (let i = 0; i < (index?.count ?? position.count); i += 3) {
        indices.push(at(i), at(i + (reverse ? 2 : 1)), at(i + (reverse ? 1 : 2)));
    }
}

function createNodeBody(world: Box3DWorld, nodeId: string, object: Object3D, properties: Required<Properties>) {
    const { colliders, sensor, startSleeping, friction, restitution } = properties;
    const type = properties.type === 'dynamic' ? DYNAMIC : properties.type === 'fixed' ? STATIC : KINEMATIC;
    const position = object.getWorldPosition(new Vector3());
    const rotation = object.getWorldQuaternion(new Quaternion());
    const options = {
        nodeId, object, type, sensor, isAwake: !startSleeping,
        friction, restitution, position: position.toArray(), rotation: rotation.toArray(),
        sensorEnter: properties.sensorEnterEventName, sensorExit: properties.sensorExitEventName,
        collisionEnter: properties.collisionEnterEventName, collisionExit: properties.collisionExitEventName,
        linearVelocity: properties.linearVelocity, angularVelocity: properties.angularVelocity,
    };
    const origin: Position = [0, 0, 0];
    if (colliders === 'capsule') {
        return { body: world.createCapsule(properties.capsuleRadius, properties.capsuleHalfHeight, options), origin };
    }
    if (colliders === 'hull' || colliders === 'trimesh') {
        object.updateWorldMatrix(true, true);
        const vertices: number[] = [], indices: number[] = [];
        const toLocal = new Matrix4().compose(position, rotation, ONE).invert();
        const matrix = new Matrix4();
        object.traverse(part => {
            const mesh = part as Mesh;
            if (mesh.isMesh && mesh.geometry.attributes.position) appendTriangles(mesh, matrix.multiplyMatrices(toLocal, mesh.matrixWorld), vertices, indices);
        });
        if (!vertices.length) return null;
        const body = colliders === 'hull'
            ? world.createConvex(b3.b3CreateHull(new Float32Array(vertices)), options)
            : world.createTerrain(new Float32Array(vertices), new Uint32Array(indices), friction, options);
        return { body, origin };
    }
    const bounds = objectBox(object);
    if (!bounds && colliders !== 'cylinder') return null;
    if (bounds) options.position = bounds.position;
    const [x, , z] = bounds?.halfSize ?? [.35, .45, .35];
    const body = colliders === 'ball'
        ? world.createSphere(Math.max(...bounds!.halfSize), options)
        : colliders === 'cylinder'
            ? world.createConvex(b3.b3CreateCylinder(properties.cylinderHalfHeight || bounds?.halfSize[1] || .45, properties.cylinderRadius || Math.max(x, z), 0, 16), options)
            : world.createBox(bounds!.halfSize, options);
    return { body, origin: bounds?.origin ?? origin };
}

/** Use the same world-to-local pose conversion for loose props and ragdoll parts. */
export function createBodyPoseSync() {
    const position: Position = [0, 0, 0];
    const rotation: b3Quat = [0, 0, 0, 1];
    const localPosition = new Vector3();
    const localRotation = new Quaternion();
    const parentRotation = new Quaternion();
    return (object: Object3D, body: b3BodyId, origin?: Position) => {
        if (origin) b3.b3Body_GetWorldPoint(position, body, origin);
        else b3.b3Body_GetPosition(position, body);
        b3.b3Body_GetRotation(rotation, body);
        localPosition.fromArray(position);
        localRotation.fromArray(rotation);
        if (object.parent) {
            object.parent.worldToLocal(localPosition);
            object.parent.getWorldQuaternion(parentRotation);
            localRotation.premultiply(parentRotation.invert());
        }
        if (object.position.equals(localPosition) && object.quaternion.equals(localRotation)) return;
        object.position.copy(localPosition);
        object.quaternion.copy(localRotation);
        object.updateMatrixWorld(true);
    };
}

function Box3DPhysicsView({ properties, children }: ComponentViewProps<Properties>) {
    const object = useGameObject();
    const editMode = useNode(node => node.editMode);
    const world = useBox3D();
    const drivingTarget = !editMode && properties.type === 'kinematicPosition';
    const state = useRef<{ body: b3BodyId; origin: Position } | null>(null);
    const sync = useMemo(createBodyPoseSync, []);
    const pose = useMemo(() => ({
        position: new Vector3(), rotation: new Quaternion(), offset: new Vector3(),
        target: { position: [0, 0, 0] as Position, quaternion: [0, 0, 0, 1] as b3Quat },
    }), []);
    // On returning to Edit, rebuild at the restored transform and discard the last target.
    useEffect(() => {
        if (!world?.active || !object.transform) return;
        const transform = object.transform;
        const rebuild = () => {
            if (state.current) world.removeBody(state.current.body);
            state.current = createNodeBody(world, object.id, transform, properties);
        };
        rebuild();
        transform.addEventListener('objectchange', rebuild);
        return () => {
            transform.removeEventListener('objectchange', rebuild);
            if (state.current) world.removeBody(state.current.body);
            state.current = null;
        };
    }, [world, object, properties, drivingTarget]);
    useFrame(() => {
        if (!drivingTarget || !world?.active || !state.current || !object.transform) return;
        const { body, origin } = state.current;
        object.transform.getWorldQuaternion(pose.rotation);
        object.transform.getWorldPosition(pose.position);
        pose.position.sub(pose.offset.fromArray(origin).applyQuaternion(pose.rotation));
        pose.position.toArray(pose.target.position);
        pose.rotation.toArray(pose.target.quaternion);
        world.setTarget(body, pose.target);
    }, -1.2);
    useFrame(() => {
        if (editMode || properties.type === 'fixed' || properties.type === 'kinematicPosition' || !world?.active || !state.current || !object.transform) return;
        sync(object.transform, state.current.body, state.current.origin);
    }, -.75);
    return <>{children}</>;
}

export const Box3DPhysicsComponent: Component<Properties> = {
    name: 'Box3DPhysics',
    category: 'physics',
    description: 'Creates a Box3D rigid body or sensor from this node’s geometry.',
    View: Box3DPhysicsView,
    properties: {
        type: { type: 'select', default: 'fixed', options: [
            { value: 'fixed', label: 'Fixed' },
            { value: 'dynamic', label: 'Dynamic' },
            { value: 'kinematicPosition', label: 'Kinematic Position' },
            { value: 'kinematicVelocity', label: 'Kinematic Velocity' },
        ] },
        colliders: { type: 'select', default: 'cuboid', options: [
            { value: 'cuboid', label: 'Cuboid' }, { value: 'ball', label: 'Sphere' },
            { value: 'capsule', label: 'Capsule' }, { value: 'cylinder', label: 'Cylinder' },
            { value: 'hull', label: 'Convex Hull' }, { value: 'trimesh', label: 'Triangle Mesh' },
        ] },
        startSleeping: { type: 'boolean', default: false },
        friction: { default: .5, min: 0, step: .05 },
        restitution: { default: 0, min: 0, max: 1, step: .05 },
        sensor: { type: 'boolean', default: false },
        capsuleRadius: { default: .35, min: .01, step: .01 },
        capsuleHalfHeight: { default: .45, min: .01, step: .01 },
        cylinderRadius: { default: 0, min: 0, step: .01 },
        cylinderHalfHeight: { default: 0, min: 0, step: .01 },
        sensorEnterEventName: { type: 'string', default: '' },
        sensorExitEventName: { type: 'string', default: '' },
        collisionEnterEventName: { type: 'string', default: '' },
        collisionExitEventName: { type: 'string', default: '' },
        linearVelocity: { type: 'vector3', default: [0, 0, 0] },
        angularVelocity: { type: 'vector3', default: [0, 0, 0] },
    },
};
