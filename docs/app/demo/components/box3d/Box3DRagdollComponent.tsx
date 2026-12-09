import { useEffect, useMemo, useRef } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Quaternion, Vector3, type Mesh, type Object3D } from 'three';
import type { b3BodyId } from 'box3d.js/inline';
import { createRagdollSettings, useNode, useGameObject, type RagdollSettings, type Component, type ComponentViewProps } from 'react-three-game/viewer';
import { b3, type Position } from 'react-three-game/physics';
import { useBox3D } from './Box3DRuntime';
import { createBodyPoseSync } from './Box3DPhysicsComponent';
import type { Box3DWorld } from './Box3DWorld';

type Part = RagdollSettings['joints'][number]['bodyA'];
type Properties = {
    seated?: boolean;
    scale?: number;
    swingAngle?: number;
    shoulderAngle?: number;
    twistAngle?: number;
    stabilize?: boolean;
    color?: string;
    clickImpulse?: number;
    initialLinearVelocity?: Position;
    initialAngularVelocity?: Position;
};

const X_AXIS = new Vector3(1, 0, 0);

export function createRagdoll(
    world: Box3DWorld,
    transform: Object3D,
    settings: RagdollSettings,
    stabilize: boolean,
    linearVelocity: Position,
    angularVelocity: Position,
) {
    const bodies = new Map<Part, b3BodyId>();
    const rotation = transform.getWorldQuaternion(new Quaternion());
    const position = transform.getWorldPosition(new Vector3());
    const partPosition = new Vector3();
    const volume = ([x, y, z]: Position) => 8 * x * y * z;
    const totalMass = [...settings.shapes.values()].reduce((sum, shape) => sum + volume(shape.args) * shape.density, 0);
    try {
        for (const [part, shape] of settings.shapes) {
            partPosition.fromArray(shape.position).applyQuaternion(rotation).add(position);
            bodies.set(part, world.createBox(shape.args, {
                type: b3.b3BodyType.b3_dynamicBody,
                density: stabilize ? totalMass / settings.shapes.size / volume(shape.args) : shape.density,
                position: partPosition.toArray(), rotation: rotation.toArray(),
                linearVelocity, angularVelocity, linearDamping: .05, angularDamping: .05,
            }));
        }
        const frame = (position: Position, axis: Position) => ({
            position,
            quaternion: new Quaternion().setFromUnitVectors(X_AXIS, new Vector3(...axis)).toArray(),
        });
        for (const joint of settings.joints) {
            const def = b3.b3DefaultSphericalJointDef();
            def.base.bodyIdA = bodies.get(joint.bodyA)!;
            def.base.bodyIdB = bodies.get(joint.bodyB)!;
            def.base.localFrameA = frame(joint.pivotA, joint.axisA);
            def.base.localFrameB = frame(joint.pivotB, joint.axisB);
            def.base.collideConnected = false;
            def.enableConeLimit = true;
            def.coneAngle = joint.angle;
            def.enableTwistLimit = true;
            def.lowerTwistAngle = -joint.twistAngle;
            def.upperTwistAngle = joint.twistAngle;
            b3.b3CreateSphericalJoint(world.world, def);
        }
        return bodies;
    } catch (error) {
        bodies.forEach(body => world.removeBody(body));
        throw error;
    }
}

function Box3DRagdollView({ properties, children }: ComponentViewProps<Properties>) {
    const world = useBox3D();
    const object = useGameObject();
    const editMode = useNode(node => node.editMode);
    const nodeInteractionHandlers = useNode(node => node.nodeInteractionHandlers);
    const bodies = useRef(new Map<Part, b3BodyId>());
    const meshes = useRef(new Map<Part, Mesh>());
    const sync = useMemo(createBodyPoseSync, []);
    const { scale, swingAngle, shoulderAngle, twistAngle, seated, stabilize } = properties;
    const [lvx, lvy, lvz] = properties.initialLinearVelocity;
    const [avx, avy, avz] = properties.initialAngularVelocity;
    const settings = useMemo(() => createRagdollSettings(scale, swingAngle, shoulderAngle, twistAngle, seated),
        [scale, swingAngle, shoulderAngle, twistAngle, seated]);

    useEffect(() => {
        if (!world?.active || !object.transform) return;
        const transform = object.transform;
        const clear = () => {
            bodies.current.forEach(body => world.removeBody(body));
            bodies.current.clear();
        };
        const rebuild = () => {
            clear();
            bodies.current = createRagdoll(world, transform, settings, stabilize, [lvx, lvy, lvz], [avx, avy, avz]);
        };
        rebuild();
        transform.addEventListener('objectchange', rebuild);
        return () => { transform.removeEventListener('objectchange', rebuild); clear(); };
    }, [world, object, settings, stabilize, lvx, lvy, lvz, avx, avy, avz]);

    useFrame(() => {
        if (!world?.active || editMode) return;
        for (const [part, body] of bodies.current) {
            const mesh = meshes.current.get(part);
            if (mesh) sync(mesh, body);
        }
    }, -.75);

    const click = (event: ThreeEvent<MouseEvent>, part: Part) => {
        const body = bodies.current.get(part);
        const impulse = properties.clickImpulse;
        if (!world?.active || editMode || !body || impulse <= 0) return;
        event.stopPropagation();
        const { x, y, z } = event.ray.direction;
        b3.b3Body_ApplyLinearImpulse(body, [x * impulse, (y + .35) * impulse, z * impulse], event.point.toArray(), true);
    };

    return <>
        {children}
        <group {...nodeInteractionHandlers}>
            {[...settings.shapes].map(([part, shape]) => <mesh key={part} castShadow receiveShadow
                position={shape.position} onClick={event => click(event, part)}
                ref={mesh => { if (mesh) meshes.current.set(part, mesh); else meshes.current.delete(part); }}>
                <boxGeometry args={[shape.args[0] * 2, shape.args[1] * 2, shape.args[2] * 2]} />
                <meshStandardMaterial color={properties.color} roughness={.72} metalness={.05} />
            </mesh>)}
        </group>
    </>;
}

export const Box3DRagdollComponent: Component<Properties> = {
    name: 'Box3DRagdoll',
    category: 'physics',
    description: 'Jointed Box3D ragdoll. Click a body part in Play to apply an impulse.',
    View: Box3DRagdollView,
    properties: {
        seated: { type: 'boolean', default: false },
        scale: { default: 1.8, min: .1, step: .1 },
        swingAngle: { default: Math.PI / 4, min: 0, max: Math.PI, step: .05 },
        shoulderAngle: { default: Math.PI / 4, min: 0, max: Math.PI, step: .05 },
        twistAngle: { default: 0, min: 0, max: Math.PI, step: .05 },
        stabilize: { type: 'boolean', default: true },
        color: { type: 'color', default: '#f97316' },
        clickImpulse: { default: 4000, min: 0, step: 100 },
        initialLinearVelocity: { type: 'vector3', default: [0, 0, 0] },
        initialAngularVelocity: { type: 'vector3', default: [0, 0, 0] },
    },
};
