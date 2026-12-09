"use client";

import { createPortal, useFrame, useThree } from "@react-three/fiber";

import type { ThreeEvent } from "@react-three/fiber";

import type { Mat3, Vec3 } from "mathcat";

import { mat3, mat4, quat, vec3 } from "mathcat";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { box, ConstraintSpace, massProperties, motionProperties, MotionType, rigidBody, swingTwistConstraint, type RigidBody, type SwingTwistConstraint, type World } from "crashcat";

import { Mesh, Quaternion, Vector3 } from "three";

import type { Component, ComponentViewProps, NodeInteractionHandlers } from "../../core/ComponentRegistry.js";

import { useNode, useGameObject } from "../../runtime/scene/SceneContext.js";

import { createRagdollSettings, RagdollBodyPart, type RagdollSettings, type SkeletonJoint } from "../../core/ragdoll.js";

import { useCrashcat, type CrashcatApi } from "./CrashcatRuntime.js";

export { createRagdollSettings, RagdollBodyPart, type RagdollSettings } from "../../core/ragdoll.js";

export type CrashcatRagdollProps = {
    position?: [number, number, number];
    seated?: boolean;
    scale?: number;
    swingAngle?: number;
    shoulderAngle?: number;
    twistAngle?: number;
    stabilize?: boolean;
    initialLinearVelocity?: [number, number, number];
    initialAngularVelocity?: [number, number, number];
    color?: string;
    clickImpulse?: number;
    nodeInteractionHandlers?: NodeInteractionHandlers;
};

export type CrashcatRagdollComponentProperties = Omit<CrashcatRagdollProps, "position" | "nodeInteractionHandlers">;

let nextRagdollId = 0;

const DEFAULT_POSITION: [number, number, number] = [0, 0, 0];

const ZERO_VECTOR: [number, number, number] = [0, 0, 0];

function getTangent(out: Vec3, axis: Vec3): Vec3 {
    const ax = Math.abs(axis[0]);
    const ay = Math.abs(axis[1]);
    const az = Math.abs(axis[2]);

    if (ax <= ay && ax <= az) {
        vec3.set(out, 0, -axis[2], axis[1]);
    } else if (ay <= az) {
        vec3.set(out, axis[2], 0, -axis[0]);
    } else {
        vec3.set(out, -axis[1], axis[0], 0);
    }
    vec3.normalize(out, out);
    return out;
}

function createRagdollBodies(
    api: CrashcatApi,
    instanceId: string,
    settings: RagdollSettings,
    offset: Vec3,
    stabilize: boolean,
) {
    const bodies = new Map<RagdollBodyPart, RigidBody>();
    const constraints: SwingTwistConstraint[] = [];
    const nodeIds: string[] = [];

    for (const [part, config] of settings.shapes) {
        const body = rigidBody.create(api.world, {
            shape: box.create({
                halfExtents: vec3.fromValues(config.args[0], config.args[1], config.args[2]),
                convexRadius: Math.min(0.05, Math.min(config.args[0], config.args[1], config.args[2]) * 0.45),
                density: config.density,
            }),
            objectLayer: api.movingObjectLayer,
            motionType: MotionType.DYNAMIC,
            position: vec3.fromValues(
                config.position[0] + offset[0],
                config.position[1] + offset[1],
                config.position[2] + offset[2],
            ),
            quaternion: quat.create(),
            linearDamping: 0.05,
            angularDamping: 0.05,
            restitution: 0,
            userData: { nodeId: `${instanceId}-${part}` },
        });
        const nodeId = `${instanceId}-${part}`;
        api.register(nodeId, body, { motionType: MotionType.DYNAMIC, sensor: false });
        bodies.set(part, body);
        nodeIds.push(nodeId);
    }

    if (stabilize) {
        stabilizeRagdoll(bodies, settings.skeleton);
    }

    for (const joint of settings.joints) {
        const bodyA = bodies.get(joint.bodyA);
        const bodyB = bodies.get(joint.bodyB);
        if (!bodyA || !bodyB) continue;

        constraints.push(swingTwistConstraint.create(api.world, {
            bodyIdA: bodyA.id,
            bodyIdB: bodyB.id,
            position1: vec3.fromValues(joint.pivotA[0], joint.pivotA[1], joint.pivotA[2]),
            position2: vec3.fromValues(joint.pivotB[0], joint.pivotB[1], joint.pivotB[2]),
            twistAxis1: vec3.fromValues(joint.axisA[0], joint.axisA[1], joint.axisA[2]),
            planeAxis1: getTangent(vec3.create(), joint.axisA),
            twistAxis2: vec3.fromValues(joint.axisB[0], joint.axisB[1], joint.axisB[2]),
            planeAxis2: getTangent(vec3.create(), joint.axisB),
            space: ConstraintSpace.LOCAL,
            normalHalfConeAngle: joint.angle,
            planeHalfConeAngle: joint.angle,
            twistMinAngle: -joint.twistAngle,
            twistMaxAngle: joint.twistAngle,
        }));
    }

    return { bodies, constraints, nodeIds };
}

function stabilizeRagdoll(bodies: Map<RagdollBodyPart, RigidBody>, skeleton: SkeletonJoint[]): void {
    const minMassRatio = 0.8;
    const maxMassRatio = 1.2;
    const maxInertiaIncrease = 2;
    const visited = new Set<RagdollBodyPart>();
    const massRatios = new Map<RagdollBodyPart, number>();
    const roots = skeleton.filter((joint) => joint.parentBodyPart === null);

    for (const root of roots) {
        const chain: RagdollBodyPart[] = [];
        const toProcess: RagdollBodyPart[] = [root.bodyPart];

        while (toProcess.length > 0) {
            const current = toProcess.shift();
            if (current === undefined || visited.has(current)) continue;
            visited.add(current);
            chain.push(current);

            for (const joint of skeleton) {
                if (joint.parentBodyPart === current && !visited.has(joint.bodyPart)) {
                    toProcess.push(joint.bodyPart);
                }
            }
        }

        if (chain.length <= 1) continue;

        let totalMassRatio = 1;
        massRatios.set(chain[0], 1);

        for (let i = 1; i < chain.length; i += 1) {
            const childPart = chain[i];
            const parentPart = skeleton.find((joint) => joint.bodyPart === childPart)?.parentBodyPart;
            if (parentPart === undefined || parentPart === null) continue;

            const childBody = bodies.get(childPart);
            const parentBody = bodies.get(parentPart);
            if (!childBody || !parentBody) continue;

            const ratio = childBody.massProperties.mass / parentBody.massProperties.mass;
            const clampedRatio = Math.max(minMassRatio, Math.min(maxMassRatio, ratio));
            const parentRatio = massRatios.get(parentPart) ?? 1;
            const childRatio = parentRatio * clampedRatio;
            massRatios.set(childPart, childRatio);
            totalMassRatio += childRatio;
        }

        let totalMass = 0;
        for (const part of chain) {
            totalMass += bodies.get(part)?.massProperties.mass ?? 0;
        }

        const ratioToMass = totalMass / totalMassRatio;
        for (const part of chain) {
            const body = bodies.get(part);
            const ratio = massRatios.get(part);
            if (!body || ratio === undefined) continue;

            const oldMass = body.massProperties.mass;
            const newMass = ratio * ratioToMass;
            body.massProperties.mass = newMass;

            const massScale = oldMass > 0 ? newMass / oldMass : 1;
            for (let i = 0; i < 15; i += 1) {
                body.massProperties.inertia[i] *= massScale;
            }
            body.massProperties.inertia[15] = 1;
        }

        type Principal = {
            rotation: Mat3;
            diagonal: Vec3;
            childSum: number;
        };

        const principals = new Map<RagdollBodyPart, Principal>();
        for (const part of chain) {
            const body = bodies.get(part);
            if (!body) continue;
            const rotation = mat3.create();
            const diagonal = vec3.create();
            if (motionProperties.decomposePrincipalMomentsOfInertia(body.massProperties.inertia, rotation, diagonal)) {
                principals.set(part, { rotation, diagonal, childSum: 0 });
            }
        }

        for (let i = chain.length - 1; i > 0; i -= 1) {
            const childPart = chain[i];
            const parentPart = skeleton.find((joint) => joint.bodyPart === childPart)?.parentBodyPart;
            if (parentPart === undefined || parentPart === null) continue;

            const childPrincipal = principals.get(childPart);
            const parentPrincipal = principals.get(parentPart);
            if (childPrincipal && parentPrincipal) {
                parentPrincipal.childSum += childPrincipal.diagonal[0] + childPrincipal.childSum;
            }
        }

        for (const part of chain) {
            const principal = principals.get(part);
            const body = bodies.get(part);
            if (!principal || !body || principal.childSum === 0) continue;

            const minimum = Math.min(maxInertiaIncrease * principal.diagonal[0], principal.childSum);
            principal.diagonal[0] = Math.max(principal.diagonal[0], minimum);
            principal.diagonal[1] = Math.max(principal.diagonal[1], minimum);
            principal.diagonal[2] = Math.max(principal.diagonal[2], minimum);

            const scale = mat4.create();
            mat4.fromScaling(scale, principal.diagonal);

            const rot4x4 = mat4.create();
            mat4.identity(rot4x4);
            for (let i = 0; i < 3; i += 1) {
                for (let j = 0; j < 3; j += 1) {
                    rot4x4[i + j * 4] = principal.rotation[i + j * 3];
                }
            }

            const temp1 = mat4.create();
            const temp2 = mat4.create();
            mat4.multiply(temp1, rot4x4, scale);
            mat4.transpose(temp2, rot4x4);
            mat4.multiply(body.massProperties.inertia, temp1, temp2);
            body.massProperties.inertia[15] = 1;
        }
    }

    for (const body of bodies.values()) {
        if (body.motionType !== MotionType.DYNAMIC) continue;
        const mp = massProperties.create();
        massProperties.copy(mp, body.massProperties);
        body.massPropertiesOverride = rigidBody.MassPropertiesOverride.MASS_AND_INERTIA_PROVIDED;
        body.motionProperties.invMass = mp.mass > 0 ? 1 / mp.mass : 0;

        const rotation = mat3.create();
        const diagonal = vec3.create();
        if (motionProperties.decomposePrincipalMomentsOfInertia(mp.inertia, rotation, diagonal)) {
            vec3.set(
                body.motionProperties.invInertiaDiagonal,
                diagonal[0] !== 0 ? 1 / diagonal[0] : 0,
                diagonal[1] !== 0 ? 1 / diagonal[1] : 0,
                diagonal[2] !== 0 ? 1 / diagonal[2] : 0,
            );
            quat.fromMat3(body.motionProperties.inertiaRotation, rotation);
        }
    }
}

const meshPosition = new Vector3();

const meshQuaternion = new Quaternion();

export function CrashcatRagdoll({
    position = DEFAULT_POSITION,
    seated = false,
    scale = 1.8,
    swingAngle = Math.PI / 4,
    shoulderAngle = Math.PI / 4,
    twistAngle = 0,
    stabilize = true,
    initialLinearVelocity = ZERO_VECTOR,
    initialAngularVelocity = ZERO_VECTOR,
    color = "#f97316",
    clickImpulse = 4000,
    nodeInteractionHandlers,
}: CrashcatRagdollProps) {
    const api = useCrashcat();
    const instanceId = useRef(`crashcat-ragdoll-${nextRagdollId++}`);
    const stateRef = useRef<ReturnType<typeof createRagdollBodies> | null>(null);
    const meshRefs = useRef(new Map<RagdollBodyPart, Mesh>());
    const settings = useMemo(
        () => createRagdollSettings(scale, swingAngle, shoulderAngle, twistAngle, seated),
        [scale, seated, shoulderAngle, swingAngle, twistAngle],
    );
    const shapeEntries = useMemo(() => [...settings.shapes], [settings]);
    const [px, py, pz] = position;
    const [lvx, lvy, lvz] = initialLinearVelocity;
    const [avx, avy, avz] = initialAngularVelocity;

    useEffect(() => {
        if (!api) return undefined;

        const state = createRagdollBodies(api, instanceId.current, settings, [px, py, pz], stabilize);
        stateRef.current = state;

        for (const body of state.bodies.values()) {
            rigidBody.addLinearVelocity(api.world, body, [lvx, lvy, lvz]);
            rigidBody.addAngularVelocity(api.world, body, [avx, avy, avz]);
        }

        return () => {
            for (const constraint of state.constraints) {
                swingTwistConstraint.remove(api.world, constraint);
            }
            for (const nodeId of state.nodeIds) {
                api.unregister(nodeId);
            }
            stateRef.current = null;
        };
    }, [api, avx, avy, avz, lvx, lvy, lvz, px, py, pz, settings, stabilize]);

    useFrame(() => {
        const state = stateRef.current;
        if (!state) return;

        for (const [part, body] of state.bodies) {
            const mesh = meshRefs.current.get(part);
            if (!mesh) continue;
            meshPosition.set(body.position[0], body.position[1], body.position[2]);
            meshQuaternion.set(body.quaternion[0], body.quaternion[1], body.quaternion[2], body.quaternion[3]);
            mesh.position.copy(meshPosition);
            mesh.quaternion.copy(meshQuaternion);
        }
    });

    const handleClick = useCallback((event: ThreeEvent<PointerEvent>) => {
        nodeInteractionHandlers?.onClick?.(event);
        const apiWorld = api?.world;
        const state = stateRef.current;
        if (!apiWorld || !state || clickImpulse <= 0) return;

        let hitBody: RigidBody | null = null;
        let minDistanceSq = Infinity;
        for (const body of state.bodies.values()) {
            const dx = body.position[0] - event.point.x;
            const dy = body.position[1] - event.point.y;
            const dz = body.position[2] - event.point.z;
            const distanceSq = dx * dx + dy * dy + dz * dz;
            if (distanceSq < minDistanceSq) {
                minDistanceSq = distanceSq;
                hitBody = body;
            }
        }

        if (!hitBody) return;

        rigidBody.addImpulseAtPosition(
            apiWorld,
            hitBody,
            [
                event.ray.direction.x * clickImpulse,
                event.ray.direction.y * clickImpulse + clickImpulse * 0.35,
                event.ray.direction.z * clickImpulse,
            ],
            [event.point.x, event.point.y, event.point.z],
        );
    }, [api, clickImpulse, nodeInteractionHandlers]);

    const interactionHandlers = {
        ...nodeInteractionHandlers,
        onClick: handleClick,
    };

    return (
        <group {...interactionHandlers}>
            {shapeEntries.map(([part, config]) => (
                <mesh
                    key={part}
                    ref={(mesh) => {
                        if (mesh) meshRefs.current.set(part, mesh);
                        else meshRefs.current.delete(part);
                    }}
                    castShadow
                    receiveShadow
                    position={[
                        config.position[0] + px,
                        config.position[1] + py,
                        config.position[2] + pz,
                    ]}
                >
                    <boxGeometry args={[config.args[0] * 2, config.args[1] * 2, config.args[2] * 2]} />
                    <meshStandardMaterial color={color} roughness={0.72} metalness={0.05} />
                </mesh>
            ))}
        </group>
    );
}

function CrashcatRagdollView({
    properties,
    children,
}: ComponentViewProps<CrashcatRagdollComponentProperties>) {
    const scene = useThree((state) => state.scene);
    const editMode = useNode(node => node.editMode);
    const nodeInteractionHandlers = useNode(node => node.nodeInteractionHandlers);
    const object = useGameObject();
    const [worldPosition, setWorldPosition] = useState<Vec3 | null>(null);
    const position = useRef(new Vector3());
    useFrame(() => {
        if ((!editMode && worldPosition) || !object.transform) return;
        object.transform.getWorldPosition(position.current);
        const { x, y, z } = position.current;
        if (!worldPosition || worldPosition[0] !== x || worldPosition[1] !== y || worldPosition[2] !== z) {
            setWorldPosition([x, y, z]);
        }
    });

    return (
        <>
            {children}
            {worldPosition
                ? createPortal(
                    <CrashcatRagdoll
                        seated={properties.seated}
                        position={worldPosition}
                        scale={properties.scale ?? 1.8}
                        swingAngle={properties.swingAngle ?? Math.PI / 4}
                        shoulderAngle={properties.shoulderAngle ?? Math.PI / 4}
                        twistAngle={properties.twistAngle ?? 0}
                        stabilize={properties.stabilize !== false}
                        color={properties.color ?? "#f97316"}
                        clickImpulse={editMode ? 0 : properties.clickImpulse ?? 4000}
                        initialLinearVelocity={properties.initialLinearVelocity}
                        initialAngularVelocity={properties.initialAngularVelocity}
                        nodeInteractionHandlers={nodeInteractionHandlers}
                    />,
                    scene,
                )
                : null}
        </>
    );
}

const CrashcatRagdollComponent: Component<CrashcatRagdollComponentProperties> = {
    name: "CrashcatRagdoll",
    View: CrashcatRagdollView,
    properties: {
        seated: { type: "boolean", default: false },
        scale: { default: 1.8, step: 0.1 },
        swingAngle: { default: Math.PI / 4, step: 0.05 },
        shoulderAngle: { default: Math.PI / 4, step: 0.05 },
        twistAngle: { default: 0, step: 0.05 },
        stabilize: { type: "boolean", default: true },
        color: { type: "color", default: "#f97316" },
        clickImpulse: { default: 4000, min: 0, step: 100 },
        initialLinearVelocity: { type: "vector3", default: [0, 0, 0] },
        initialAngularVelocity: { type: "vector3", default: [0, 0, 0] },
    },
};

export default CrashcatRagdollComponent;

export function createStaticBoxBody(
    world: World,
    objectLayer: number,
    halfExtents: Vec3,
    position: Vec3,
) {
    return rigidBody.create(world, {
        shape: box.create({ halfExtents }),
        objectLayer,
        motionType: MotionType.STATIC,
        position,
    });
}
