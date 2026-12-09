"use client";

import { useFrame } from "@react-three/fiber";
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import {
    SKINNED_MESH_COMPONENT,
    createNodeComponentType,
    PrefabEditorMode,
    useRegisterNodeComponent,
    useScene,
    useSceneComponents,
} from "react-three-game/viewer";
import type { SkinnedMeshHandle, Component, ComponentViewProps, SceneComponent } from "react-three-game/viewer";
import type { b3BodyId, b3JointId, b3Quat } from "box3d.js/inline";
import { b3, type Position } from "react-three-game/physics";
import {
    Bone,
    Box3,
    Matrix4,
    Mesh,
    MeshBasicMaterial,
    Quaternion,
    Ray,
    Raycaster,
    Vector3,
    type Object3D,
} from "three";

import { PLAYER_CONTROLLER_COMPONENT, type PlayerRegistration } from "./playerState";
import { useBox3D } from "../../components/box3d/Box3DRuntime";
import type { Box3DWorld } from "../../components/box3d/Box3DWorld";

const DEFAULT_NPC_SCALE = 0.92;
const DEFAULT_NPC_SPEED = 1.15;
const NPC_STOP_DISTANCE = 1.5;
const NPC_IDLE_MIN_DURATION = 1.5;
const NPC_IDLE_MAX_DURATION = 4;
const NPC_WANDER_MIN_DISTANCE = 2.5;
const NPC_WANDER_MAX_DISTANCE = 6;
const NPC_WANDER_GOAL_DISTANCE = 0.45;
const NPC_WANDER_TIMEOUT = 9;
const NPC_TURN_RESPONSE = 6.5;
const NPC_HITBOX_SYNC_INTERVAL = 1 / 30;
const NPC_NAVIGATION_RADIUS = 0.34;
const NPC_NAVIGATION_HALF_HEIGHT = 0.48;
const NPC_NAVIGATION_CENTER_HEIGHT = NPC_NAVIGATION_RADIUS + NPC_NAVIGATION_HALF_HEIGHT;
const NPC_NAVIGATION_SPACING = NPC_NAVIGATION_RADIUS * 2 + 0.08;
const NPC_OBSTACLE_PROBE_LENGTH = 1.35;
const NPC_OBSTACLE_TURN_ANGLE = Math.PI * 0.38;
const DEFAULT_NPC_HP = 200;
const DEFAULT_RAGDOLL_LIFETIME = 8;
const NPC_RAGDOLL_MAX_LINEAR_VELOCITY = 10;
const NPC_RAGDOLL_MAX_ANGULAR_VELOCITY = 14;
const partStart = new Vector3();
const partEnd = new Vector3();
const partDirection = new Vector3();
const partQuaternion = new Quaternion();
const bodyPosition = new Vector3();
const parentQuaternion = new Quaternion();
const inverseQuaternion = new Quaternion();
const desiredBoneQuaternion = new Quaternion();
const desiredBonePosition = new Vector3();
const bodyMatrix = new Matrix4();
const inverseBodyMatrix = new Matrix4();
const localHitPoint = new Vector3();
const worldHitPoint = new Vector3();
const objectWorldPosition = new Vector3();
const objectLocalPosition = new Vector3();
const localRay = new Ray();
const unitScale = new Vector3(1, 1, 1);
const localBodyBox = new Box3();
const navigationProbeOrigin: [number, number, number] = [0, 0, 0];
const navigationProbeDirection: [number, number, number] = [0, 0, 1];
const readPosition: Position = [0, 0, 0];
const readRotation: b3Quat = [0, 0, 0, 1];
const identity: b3Quat = [0, 0, 0, 1];
const zero: Position = [0, 0, 0];
const { b3_kinematicBody: KINEMATIC, b3_dynamicBody: DYNAMIC } = b3.b3BodyType;

const AXIS_X = new Vector3(1, 0, 0);
const AXIS_Y = new Vector3(0, 1, 0);
const AXIS_Z = new Vector3(0, 0, 1);

export type NPCBodyPart = "head" | "torso" | "hips"
    | "leftUpperArm" | "leftLowerArm" | "rightUpperArm" | "rightLowerArm"
    | "leftUpperLeg" | "leftLowerLeg" | "rightUpperLeg" | "rightLowerLeg";

type BodyPartDefinition = {
    bone: string;
    endBone: string;
    axis: "x" | "y";
    halfExtents: readonly [number, number, number];
    parent: NPCBodyPart | null;
};

const BODY_PARTS: Record<NPCBodyPart, BodyPartDefinition> = {
    hips: { bone: "mixamorigHips", endBone: "mixamorigSpine", axis: "y", halfExtents: [0.23, 0.12, 0.15], parent: null },
    torso: { bone: "mixamorigSpine1", endBone: "mixamorigNeck", axis: "y", halfExtents: [0.19, 0.22, 0.12], parent: "hips" },
    head: { bone: "mixamorigHead", endBone: "mixamorigHeadTop_End", axis: "y", halfExtents: [0.15, 0.18, 0.15], parent: "torso" },
    leftUpperArm: { bone: "mixamorigLeftArm", endBone: "mixamorigLeftForeArm", axis: "x", halfExtents: [0.2, 0.075, 0.075], parent: "torso" },
    leftLowerArm: { bone: "mixamorigLeftForeArm", endBone: "mixamorigLeftHand", axis: "x", halfExtents: [0.2, 0.07, 0.07], parent: "leftUpperArm" },
    rightUpperArm: { bone: "mixamorigRightArm", endBone: "mixamorigRightForeArm", axis: "x", halfExtents: [0.2, 0.075, 0.075], parent: "torso" },
    rightLowerArm: { bone: "mixamorigRightForeArm", endBone: "mixamorigRightHand", axis: "x", halfExtents: [0.2, 0.07, 0.07], parent: "rightUpperArm" },
    leftUpperLeg: { bone: "mixamorigLeftUpLeg", endBone: "mixamorigLeftLeg", axis: "y", halfExtents: [0.09, 0.25, 0.1], parent: "hips" },
    leftLowerLeg: { bone: "mixamorigLeftLeg", endBone: "mixamorigLeftFoot", axis: "y", halfExtents: [0.08, 0.25, 0.09], parent: "leftUpperLeg" },
    rightUpperLeg: { bone: "mixamorigRightUpLeg", endBone: "mixamorigRightLeg", axis: "y", halfExtents: [0.09, 0.25, 0.1], parent: "hips" },
    rightLowerLeg: { bone: "mixamorigRightLeg", endBone: "mixamorigRightFoot", axis: "y", halfExtents: [0.08, 0.25, 0.09], parent: "rightUpperLeg" },
};
const BODY_PART_ENTRIES = Object.entries(BODY_PARTS) as Array<[NPCBodyPart, BodyPartDefinition]>;

type NPCState = "idle" | "wander" | "chase" | "dead";
type NPCAnimState = "idle" | "walk" | "run";

export type NPCData = {
    id: string;
    position: readonly [number, number, number];
    scale?: number;
    speed?: number;
    ragdollLifetime?: number;
    debugRagdoll?: boolean;
    maxHp?: number;
    hp?: number;
};

type StoredNPC = {
    id: string;
    position: Vector3;
    spawnPosition: Vector3;
    state: NPCState;
    animState: NPCAnimState;
    stateTime: number;
    idleDuration: number;
    wanderTarget: Vector3;
    randomState: number;
    hp: number;
    maxHp: number;
    scale: number;
    speed: number;
    ragdollLifetime: number;
    debugRagdoll: boolean;
    avoidanceSign: -1 | 1;
    hitParts: Set<NPCBodyPart>;
    hiddenParts: Set<NPCBodyPart>;
};

type BoneRestTransform = {
    position: Vector3;
    quaternion: Quaternion;
    scale: Vector3;
};

type BoneBinding = {
    bone: Bone;
    endBone: Bone;
    positionOffset: Vector3;
    quaternionOffset: Quaternion;
};

type NPCRuntime = {
    data: StoredNPC;
    root: Object3D;
    model: SkinnedMeshHandle;
    localPosition: Vector3;
    localQuaternion: Quaternion;
    localScale: Vector3;
    boneRestTransforms: Map<Bone, BoneRestTransform>;
    bindings: Map<NPCBodyPart, BoneBinding>;
    bodies: Map<NPCBodyPart, b3BodyId>;
    navigationBody: b3BodyId | null;
    navigationDirection: Vector3;
    navigationBlocked: boolean;
    hitboxSyncAccumulator: number;
    constraints: b3JointId[];
};

export type NPCHit = {
    npcId: string;
    bodyId: number;
    distance: number;
    point: Vector3;
    bodyPart: NPCBodyPart;
};

/** Runtime API exposed by the mounted NPCManager scene component. */
export type NPCManagerRef = {
    raycast: (raycaster: Raycaster, maxDistance: number) => NPCHit | null;
    damage: (hit: NPCHit, amount: number) => void;
};

type NPCSystemProps = {
    player: PlayerRegistration;
    models: readonly SceneComponent<SkinnedMeshHandle>[];
    settings: NPCManagerProperties;
};

type NPCManagerProperties = {
    scale?: number;
    maxHp?: number;
    speed?: number;
    ragdollLifetime?: number;
    debugRagdoll?: boolean;
};

export const NPC_MANAGER_COMPONENT = createNodeComponentType<NPCManagerRef>("NPCManager");

function NPCManagerView({ properties, children }: ComponentViewProps<NPCManagerProperties>) {
    const { mode } = useScene();
    const players = useSceneComponents(PLAYER_CONTROLLER_COMPONENT);
    const models = useSceneComponents(SKINNED_MESH_COMPONENT);
    const [manager, setManager] = useState<NPCManagerRef | null>(null);
    useRegisterNodeComponent(NPC_MANAGER_COMPONENT, manager);
    const playing = mode === PrefabEditorMode.Play;
    return <>
        {playing && players.length > 0 ? <NPCSystem ref={setManager} player={players[0].value} models={models} settings={properties} /> : null}
        {children}
    </>;
}

export const NPCManagerComponent: Component<NPCManagerProperties> = {
    name: "NPCManager",
    View: NPCManagerView,
    properties: {
        scale: { default: DEFAULT_NPC_SCALE, min: 0.01, step: 0.05 },
        maxHp: { default: DEFAULT_NPC_HP, label: "Max HP", min: 1, step: 10 },
        speed: { default: DEFAULT_NPC_SPEED, label: "Move Speed", min: 0, step: 0.1 },
        ragdollLifetime: { default: DEFAULT_RAGDOLL_LIFETIME, label: "Ragdoll Reset Delay", min: 0, step: 0.5 },
        debugRagdoll: { type: "boolean", default: false, label: "Debug Ragdoll Colliders" },
    },
};

function scaleDownBoneBranch(bone: Bone) {
    bone.traverse((child) => {
        if (child instanceof Bone) child.scale.setScalar(0);
    });
}

function restoreBoneScales(runtime: NPCRuntime) {
    runtime.boneRestTransforms.forEach((transform, bone) => bone.scale.copy(transform.scale));
}

function applyHitPartScales(runtime: NPCRuntime) {
    runtime.data.hiddenParts.forEach((part) => {
        const bone = runtime.bindings.get(part)?.bone;
        if (bone) scaleDownBoneBranch(bone);
    });
    runtime.root.updateMatrixWorld(true);
}

function hashNPCId(id: string) {
    let hash = 2166136261;
    for (const character of id) {
        hash ^= character.charCodeAt(0);
        hash = Math.imul(hash, 16777619);
    }
    return hash >>> 0 || 1;
}

function nextNPCRandom(data: StoredNPC) {
    let value = data.randomState;
    value ^= value << 13;
    value ^= value >>> 17;
    value ^= value << 5;
    data.randomState = value >>> 0 || 1;
    return data.randomState / 0x100000000;
}

function enterIdle(data: StoredNPC) {
    data.state = "idle";
    data.stateTime = 0;
    data.idleDuration = NPC_IDLE_MIN_DURATION
        + nextNPCRandom(data) * (NPC_IDLE_MAX_DURATION - NPC_IDLE_MIN_DURATION);
}

function requestWanderGoal(data: StoredNPC, origin: Vector3) {
    const angle = nextNPCRandom(data) * Math.PI * 2;
    const distance = NPC_WANDER_MIN_DISTANCE
        + nextNPCRandom(data) * (NPC_WANDER_MAX_DISTANCE - NPC_WANDER_MIN_DISTANCE);
    data.wanderTarget.set(
        origin.x + Math.sin(angle) * distance,
        origin.y,
        origin.z + Math.cos(angle) * distance,
    );
    data.state = "wander";
    data.stateTime = 0;
}

function dampAngle(current: number, target: number, response: number, delta: number) {
    const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
    return current + difference * (1 - Math.exp(-response * delta));
}

function createStoredNPC(npc: NPCData): StoredNPC {
    const position = new Vector3(...npc.position);
    const maxHp = Math.max(1, npc.maxHp ?? DEFAULT_NPC_HP);
    const hp = Math.min(maxHp, Math.max(0, npc.hp ?? maxHp));
    const data: StoredNPC = {
        id: npc.id,
        position,
        spawnPosition: position.clone(),
        state: "idle",
        animState: "idle",
        stateTime: 0,
        idleDuration: NPC_IDLE_MIN_DURATION,
        wanderTarget: position.clone(),
        randomState: hashNPCId(npc.id),
        hp,
        maxHp,
        scale: Math.max(0.01, npc.scale ?? DEFAULT_NPC_SCALE),
        speed: Math.max(0, npc.speed ?? DEFAULT_NPC_SPEED),
        ragdollLifetime: Math.max(0, npc.ragdollLifetime ?? DEFAULT_RAGDOLL_LIFETIME),
        debugRagdoll: npc.debugRagdoll ?? false,
        avoidanceSign: [...npc.id].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 2 === 0 ? 1 : -1,
        hitParts: new Set(),
        hiddenParts: new Set(),
    };
    enterIdle(data);
    return data;
}

function setNPCAnimState(runtime: NPCRuntime, animState: NPCAnimState, immediate = false) {
    if (runtime.data.animState === animState && !immediate) return;
    runtime.data.animState = animState;
    runtime.model.setAnimationState(animState, immediate);
}

function setObjectWorldPosition(object: Object3D, position: Vector3) {
    const parent = object.parent;
    if (!parent) {
        object.position.copy(position);
    } else {
        parent.updateWorldMatrix(true, false);
        objectLocalPosition.copy(position);
        parent.worldToLocal(objectLocalPosition);
        object.position.copy(objectLocalPosition);
    }
    object.updateMatrixWorld(true);
}

function resetRuntime(runtime: NPCRuntime) {
    const { data, root } = runtime;
    data.position.copy(data.spawnPosition);
    enterIdle(data);
    data.hp = data.maxHp;
    data.hitParts.clear();
    data.hiddenParts.clear();
    runtime.navigationDirection.set(0, 0, 1);
    runtime.navigationBlocked = false;
    runtime.hitboxSyncAccumulator = 0;
    runtime.boneRestTransforms.forEach((transform, bone) => {
        bone.position.copy(transform.position);
        bone.quaternion.copy(transform.quaternion);
        bone.scale.copy(transform.scale);
    });
    setObjectWorldPosition(root, data.position);
    setNPCAnimState(runtime, "idle", true);
    root.updateMatrixWorld(true);
}

function createNPCBodies(api: Box3DWorld, id: string, scale: number) {
    const bodies = new Map<NPCBodyPart, b3BodyId>();
    for (const [part, definition] of BODY_PART_ENTRIES) {
        const halfExtents = definition.halfExtents.map(value => value * scale) as Position;
        const body = api.createBox(halfExtents, {
            nodeId: `${id}-${part}`,
            type: KINEMATIC,
            density: 1,
            ragdoll: true,
            linearDamping: .24,
            angularDamping: .65,
        });
        bodies.set(part, body);
    }
    return bodies;
}

function createNPCNavigationBody(api: Box3DWorld, runtime: NPCRuntime) {
    const { id, position } = runtime.data;
    return api.createCapsule(NPC_NAVIGATION_RADIUS, NPC_NAVIGATION_HALF_HEIGHT, {
        nodeId: `${id}-navigation`,
        type: KINEMATIC,
        position: [position.x, position.y + NPC_NAVIGATION_CENTER_HEIGHT, position.z],
        friction: 0,
    });
}

function syncNavigationBody(runtime: NPCRuntime) {
    const body = runtime.navigationBody;
    if (!body) return;
    if (!b3.b3Body_IsEnabled(body)) b3.b3Body_Enable(body);
    const { x, y, z } = runtime.data.position;
    b3.b3Body_SetTransform(body, [x, y + NPC_NAVIGATION_CENTER_HEIGHT, z], identity);
}

function hasNavigationObstacle(runtime: NPCRuntime, api: Box3DWorld, direction: Vector3) {
    const { position, id } = runtime.data;
    navigationProbeOrigin[0] = position.x + direction.x * (NPC_NAVIGATION_RADIUS + .04);
    navigationProbeOrigin[1] = position.y + NPC_NAVIGATION_CENTER_HEIGHT;
    navigationProbeOrigin[2] = position.z + direction.z * (NPC_NAVIGATION_RADIUS + .04);
    navigationProbeDirection[0] = direction.x * NPC_OBSTACLE_PROBE_LENGTH;
    navigationProbeDirection[1] = 0;
    navigationProbeDirection[2] = direction.z * NPC_OBSTACLE_PROBE_LENGTH;
    return Boolean(api.ray(navigationProbeOrigin, navigationProbeDirection,
        body => !api.bodyInfo(body)?.nodeId?.startsWith(`${id}-`)));
}

function syncAnimatedColliders(runtime: NPCRuntime) {
    // Compute colliders from the complete animated skeleton, then reapply visual damage.
    restoreBoneScales(runtime);
    runtime.root.updateMatrixWorld(true);
    for (const [part, definition] of BODY_PART_ENTRIES) {
        const body = runtime.bodies.get(part);
        const binding = runtime.bindings.get(part);
        if (!body || !binding) continue;
        binding.bone.getWorldPosition(partStart);
        binding.endBone.getWorldPosition(partEnd);
        partDirection.copy(partEnd).sub(partStart).normalize();
        partQuaternion.setFromUnitVectors(
            definition.axis === "x" ? AXIS_X : AXIS_Y,
            partDirection,
        );
        partStart.add(partEnd).multiplyScalar(0.5);
        b3.b3Body_SetTransform(body, partStart.toArray(), partQuaternion.toArray());
    }
    applyHitPartScales(runtime);
}

function syncAnimatedCollidersAtFixedRate(runtime: NPCRuntime, delta: number) {
    runtime.hitboxSyncAccumulator += delta;
    if (runtime.hitboxSyncAccumulator < NPC_HITBOX_SYNC_INTERVAL) return;
    runtime.hitboxSyncAccumulator %= NPC_HITBOX_SYNC_INTERVAL;
    syncAnimatedColliders(runtime);
}

function captureBoneOffsets(runtime: NPCRuntime) {
    for (const [part, binding] of runtime.bindings) {
        const body = runtime.bodies.get(part);
        if (!body) continue;
        binding.bone.getWorldPosition(partStart);
        binding.bone.getWorldQuaternion(desiredBoneQuaternion);
        partQuaternion.fromArray(b3.b3Body_GetRotation(readRotation, body));
        inverseQuaternion.copy(partQuaternion).invert();
        bodyPosition.fromArray(b3.b3Body_GetPosition(readPosition, body));
        binding.positionOffset.copy(partStart).sub(bodyPosition).applyQuaternion(inverseQuaternion);
        binding.quaternionOffset.copy(inverseQuaternion).multiply(desiredBoneQuaternion);
    }
}

function createNPCConstraints(runtime: NPCRuntime, api: Box3DWorld) {
    const constraints: b3JointId[] = [];
    for (const [part, definition] of BODY_PART_ENTRIES) {
        if (!definition.parent) continue;
        const body = runtime.bodies.get(part);
        const parentBody = runtime.bodies.get(definition.parent);
        const binding = runtime.bindings.get(part);
        if (!body || !parentBody || !binding) continue;

        binding.bone.getWorldPosition(partStart);
        const def = b3.b3DefaultSphericalJointDef();
        def.base.bodyIdA = body;
        def.base.bodyIdB = parentBody;
        const childRotation = partQuaternion.fromArray(b3.b3Body_GetRotation(readRotation, body));
        const parentRotation = parentQuaternion.fromArray(b3.b3Body_GetRotation(readRotation, parentBody));
        // Match the two joint frames in world space so the animated death pose is the reference pose.
        desiredBoneQuaternion.copy(childRotation);
        if (definition.axis === "y") desiredBoneQuaternion.multiply(new Quaternion().setFromUnitVectors(AXIS_X, AXIS_Y));
        def.base.localFrameA = {
            position: b3.b3Body_GetLocalPoint([0, 0, 0], body, partStart.toArray()),
            quaternion: inverseQuaternion.copy(childRotation).invert().multiply(desiredBoneQuaternion).toArray(),
        };
        def.base.localFrameB = {
            position: b3.b3Body_GetLocalPoint([0, 0, 0], parentBody, partStart.toArray()),
            quaternion: inverseQuaternion.copy(parentRotation).invert().multiply(desiredBoneQuaternion).toArray(),
        };
        def.base.collideConnected = false;
        def.enableConeLimit = true;
        def.coneAngle = part === "head" ? Math.PI / 5
            : part === "torso" ? Math.PI / 6
                : part.includes("Arm") ? Math.PI / 2.8 : Math.PI / 4;
        def.enableTwistLimit = true;
        def.lowerTwistAngle = -Math.PI / 8;
        def.upperTwistAngle = Math.PI / 8;
        constraints.push(b3.b3CreateSphericalJoint(api.world, def));
    }
    return constraints;
}

function stabilizeRagdollMotion(runtime: NPCRuntime) {
    for (const body of runtime.bodies.values()) {
        const linear = b3.b3Body_GetLinearVelocity(readPosition, body);
        const linearSpeed = Math.hypot(...linear);
        if (linearSpeed > NPC_RAGDOLL_MAX_LINEAR_VELOCITY) {
            b3.b3Body_SetLinearVelocity(body, linear.map(v => v * NPC_RAGDOLL_MAX_LINEAR_VELOCITY / linearSpeed) as Position);
        }
        const angular = b3.b3Body_GetAngularVelocity(readPosition, body);
        const angularSpeed = Math.hypot(...angular);
        if (angularSpeed > NPC_RAGDOLL_MAX_ANGULAR_VELOCITY) {
            b3.b3Body_SetAngularVelocity(body, angular.map(v => v * NPC_RAGDOLL_MAX_ANGULAR_VELOCITY / angularSpeed) as Position);
        }
    }
}

function activateRagdoll(runtime: NPCRuntime, api: Box3DWorld) {
    if (runtime.data.state === "dead") return;
    captureBoneOffsets(runtime);
    runtime.model.stop();
    for (const body of runtime.bodies.values()) {
        b3.b3Body_SetType(body, DYNAMIC);
        b3.b3Body_SetLinearVelocity(body, zero);
        b3.b3Body_SetAngularVelocity(body, zero);
    }
    runtime.constraints = createNPCConstraints(runtime, api);
    if (runtime.navigationBody) b3.b3Body_Disable(runtime.navigationBody);
    runtime.data.state = "dead";
    runtime.data.stateTime = 0;
}

function deactivateRagdoll(runtime: NPCRuntime) {
    runtime.constraints.forEach(joint => b3.b3DestroyJoint(joint, true));
    runtime.constraints = [];
    for (const body of runtime.bodies.values()) {
        b3.b3Body_SetType(body, KINEMATIC);
        b3.b3Body_SetLinearVelocity(body, zero);
        b3.b3Body_SetAngularVelocity(body, zero);
    }
}

function syncBonesFromRagdoll(runtime: NPCRuntime) {
    if ([...runtime.bodies.values()].every(body => !b3.b3Body_IsAwake(body))) return;
    for (const [part] of BODY_PART_ENTRIES) {
        const body = runtime.bodies.get(part);
        const binding = runtime.bindings.get(part);
        if (!body || !binding || !binding.bone.parent) continue;
        partQuaternion.fromArray(b3.b3Body_GetRotation(readRotation, body));
        desiredBonePosition.copy(binding.positionOffset).applyQuaternion(partQuaternion)
            .add(bodyPosition.fromArray(b3.b3Body_GetPosition(readPosition, body)));
        desiredBoneQuaternion.copy(partQuaternion).multiply(binding.quaternionOffset);
        binding.bone.parent.updateWorldMatrix(true, false);
        binding.bone.parent.getWorldQuaternion(parentQuaternion);
        binding.bone.position.copy(binding.bone.parent.worldToLocal(desiredBonePosition));
        binding.bone.quaternion.copy(inverseQuaternion.copy(parentQuaternion).invert().multiply(desiredBoneQuaternion));
        binding.bone.updateWorldMatrix(false, true);
    }
}

function NPCDebugColliders({ runtime }: { runtime: NPCRuntime }) {
    const meshesRef = useRef(new Map<NPCBodyPart, Mesh>());
    const navigationMeshRef = useRef<Mesh>(null);
    const navigationProbeMeshRef = useRef<Mesh>(null);

    useFrame(() => {
        const ragdolled = runtime.data.state === "dead";
        for (const [part] of BODY_PART_ENTRIES) {
            const mesh = meshesRef.current.get(part);
            const body = runtime.bodies.get(part);
            if (!mesh || !body) continue;
            mesh.visible = true;
            mesh.position.fromArray(b3.b3Body_GetPosition(readPosition, body));
            mesh.quaternion.fromArray(b3.b3Body_GetRotation(readRotation, body));
            const color = ragdolled ? "#ff7a18" : runtime.data.hitParts.has(part) ? "#ff2244" : "#00ff88";
            (mesh.material as MeshBasicMaterial).color.set(color);
        }
        const navigationMesh = navigationMeshRef.current;
        const navigationBody = runtime.navigationBody;
        if (navigationMesh && navigationBody) {
            navigationMesh.visible = runtime.data.state !== "dead";
            navigationMesh.position.fromArray(b3.b3Body_GetPosition(readPosition, navigationBody));
        }
        const navigationProbeMesh = navigationProbeMeshRef.current;
        if (navigationProbeMesh && navigationBody) {
            navigationProbeMesh.visible = navigationMesh?.visible ?? false;
            navigationProbeMesh.position.set(
                readPosition[0] + runtime.navigationDirection.x * (NPC_NAVIGATION_RADIUS + 0.04 + NPC_OBSTACLE_PROBE_LENGTH / 2),
                readPosition[1],
                readPosition[2] + runtime.navigationDirection.z * (NPC_NAVIGATION_RADIUS + 0.04 + NPC_OBSTACLE_PROBE_LENGTH / 2),
            );
            navigationProbeMesh.quaternion.setFromUnitVectors(AXIS_Z, runtime.navigationDirection);
            (navigationProbeMesh.material as MeshBasicMaterial).color.set(runtime.navigationBlocked ? "#ff3344" : "#ffd400");
        }
    });

    return <>
        {BODY_PART_ENTRIES.map(([part, definition]) => (
            <mesh
                key={part}
                ref={(mesh) => {
                    if (mesh) meshesRef.current.set(part, mesh);
                    else meshesRef.current.delete(part);
                }}
                renderOrder={1000}
            >
                <boxGeometry args={definition.halfExtents.map(value => value * runtime.data.scale * 2) as [number, number, number]} />
                <meshBasicMaterial
                    color="#00ff88"
                    depthTest={false}
                    opacity={0.9}
                    transparent
                    wireframe
                />
            </mesh>
        ))}
        <mesh ref={navigationMeshRef} renderOrder={1000}>
            <capsuleGeometry args={[NPC_NAVIGATION_RADIUS, NPC_NAVIGATION_HALF_HEIGHT * 2, 6, 10]} />
            <meshBasicMaterial color="#00bfff" depthTest={false} opacity={0.9} transparent wireframe />
        </mesh>
        <mesh ref={navigationProbeMeshRef} renderOrder={1000}>
            <boxGeometry args={[0.025, 0.025, NPC_OBSTACLE_PROBE_LENGTH]} />
            <meshBasicMaterial color="#ffd400" depthTest={false} />
        </mesh>
    </>;
}

function NPCInstance({
    id,
    model,
    settings,
    register,
}: {
    id: string;
    model: SkinnedMeshHandle;
    settings: NPCManagerProperties;
    register: (runtime: NPCRuntime | null, id: string) => void;
}) {
    const api = useBox3D();
    const data = useMemo(() => createStoredNPC({
        ...settings, id, position: model.object.getWorldPosition(new Vector3()).toArray(),
    }), [id, model, settings]);
    const runtime = useMemo<NPCRuntime>(() => {
        const root = model.object;
        const localPosition = root.position.clone();
        const localQuaternion = root.quaternion.clone();
        const localScale = root.scale.clone();
        const bones = new Map<string, Bone>();
        const boneRestTransforms = new Map<Bone, BoneRestTransform>();
        root.traverse((object) => {
            if (object instanceof Bone) {
                bones.set(object.name, object);
                boneRestTransforms.set(object, {
                    position: object.position.clone(),
                    quaternion: object.quaternion.clone(),
                    scale: object.scale.clone(),
                });
            }
        });
        const bindings = new Map<NPCBodyPart, BoneBinding>();
        BODY_PART_ENTRIES.forEach(([part, definition]) => {
            const bone = bones.get(definition.bone);
            const endBone = bones.get(definition.endBone);
            if (bone && endBone) {
                bindings.set(part, {
                    bone,
                    endBone,
                    positionOffset: new Vector3(),
                    quaternionOffset: new Quaternion(),
                });
            }
        });
        root.updateMatrixWorld(true);
        const nextRuntime: NPCRuntime = {
            data,
            root,
            model,
            localPosition,
            localQuaternion,
            localScale,
            boneRestTransforms,
            bindings,
            bodies: new Map<NPCBodyPart, b3BodyId>(),
            navigationBody: null,
            navigationDirection: new Vector3(0, 0, 1),
            navigationBlocked: false,
            hitboxSyncAccumulator: 0,
            constraints: [],
        };
        return nextRuntime;
    }, [data, model]);

    // The instance owns physics resources while SkinnedMesh owns rendering and animation.
    /* eslint-disable react-hooks/immutability */
    useEffect(() => {
        if (!api) return;
        setObjectWorldPosition(runtime.root, data.position);
        setNPCAnimState(runtime, "idle", true);
        runtime.model.update(0);
        runtime.bodies = createNPCBodies(api, data.id, data.scale);
        runtime.navigationBody = createNPCNavigationBody(api, runtime);
        syncAnimatedColliders(runtime);
        syncNavigationBody(runtime);
        register(runtime, data.id);
        return () => {
            if (runtime.data.state === "dead") {
                const hips = runtime.bodies.get("hips");
                if (hips && api.active) {
                    const [x, , z] = b3.b3Body_GetPosition(readPosition, hips);
                    data.position.set(x, data.spawnPosition.y, z);
                }
                enterIdle(data);
                data.hp = data.maxHp;
                data.hitParts.clear();
                data.hiddenParts.clear();
            } else {
                runtime.root.getWorldPosition(objectWorldPosition);
                data.position.copy(objectWorldPosition);
            }
            if (api.active) runtime.constraints.forEach(joint => b3.b3DestroyJoint(joint, true));
            runtime.bodies.forEach(body => api.removeBody(body));
            if (runtime.navigationBody) api.removeBody(runtime.navigationBody);
            runtime.navigationBody = null;
            register(null, data.id);
            runtime.model.stop();
            runtime.boneRestTransforms.forEach((transform, bone) => {
                bone.position.copy(transform.position);
                bone.quaternion.copy(transform.quaternion);
                bone.scale.copy(transform.scale);
            });
            runtime.model.setAnimationState("idle", true);
            runtime.model.update(0);
            runtime.root.position.copy(runtime.localPosition);
            runtime.root.quaternion.copy(runtime.localQuaternion);
            runtime.root.scale.copy(runtime.localScale);
            runtime.root.updateMatrixWorld(true);
        };
    }, [api, data, register, runtime]);
    /* eslint-enable react-hooks/immutability */

    return (
        <>
            {data.debugRagdoll ? <NPCDebugColliders runtime={runtime} /> : null}
        </>
    );
}

const NPCSystem = forwardRef<NPCManagerRef, NPCSystemProps>(function NPCSystem({ models, settings, player }, ref) {
    const api = useBox3D();
    const runtimesRef = useRef(new Map<string, NPCRuntime>());
    const playerPositionRef = useRef(new Vector3());
    const movementRef = useRef(new Vector3());
    const separationRef = useRef(new Vector3());
    const nextPositionRef = useRef(new Vector3());

    const register = useCallback((runtime: NPCRuntime | null, id: string) => {
        if (runtime) runtimesRef.current.set(id, runtime);
        else runtimesRef.current.delete(id);
    }, []);

    useImperativeHandle(ref, () => ({
        raycast: (aimRaycaster, maxDistance) => {
            let closestHit: NPCHit | null = null;
            for (const runtime of runtimesRef.current.values()) {
                if (runtime.data.state === "dead") continue;
                for (const [bodyPart, definition] of BODY_PART_ENTRIES) {
                    if (runtime.data.hiddenParts.has(bodyPart)) continue;
                    const body = runtime.bodies.get(bodyPart);
                    if (!body) continue;
                    const halfExtents = definition.halfExtents;
                    const scale = runtime.data.scale;
                    localBodyBox.min.set(-halfExtents[0] * scale, -halfExtents[1] * scale, -halfExtents[2] * scale);
                    localBodyBox.max.set(halfExtents[0] * scale, halfExtents[1] * scale, halfExtents[2] * scale);
                    partStart.fromArray(b3.b3Body_GetPosition(readPosition, body));
                    partQuaternion.fromArray(b3.b3Body_GetRotation(readRotation, body));
                    bodyMatrix.compose(partStart, partQuaternion, unitScale);
                    inverseBodyMatrix.copy(bodyMatrix).invert();
                    localRay.copy(aimRaycaster.ray).applyMatrix4(inverseBodyMatrix);
                    if (!localRay.intersectBox(localBodyBox, localHitPoint)) continue;
                    worldHitPoint.copy(localHitPoint).applyMatrix4(bodyMatrix);
                    const distance = aimRaycaster.ray.origin.distanceTo(worldHitPoint);
                    if (distance > maxDistance) continue;
                    if (closestHit && closestHit.distance <= distance) continue;
                    closestHit = { npcId: runtime.data.id, bodyId: body.index1, distance, point: worldHitPoint.clone(), bodyPart };
                }
            }
            return closestHit;
        },
        damage: (hit, amount) => {
            const runtime = runtimesRef.current.get(hit.npcId);
            if (!runtime || !api || runtime.data.state === "dead") return;
            runtime.data.hitParts.add(hit.bodyPart);
            if (hit.bodyPart !== "torso" && hit.bodyPart !== "hips") {
                runtime.data.hiddenParts.add(hit.bodyPart);
                applyHitPartScales(runtime);
            }
            const damage = hit.bodyPart === "head" ? runtime.data.hp : Math.max(0, amount);
            runtime.data.hp = Math.max(0, runtime.data.hp - damage);
            runtime.data.stateTime = 0;
            if (runtime.data.hp <= 0) {
                activateRagdoll(runtime, api);
            } else {
                runtime.data.state = "chase";
                setNPCAnimState(runtime, "run");
            }
        },
    }), [api]);

    useFrame((_, delta) => {
        if (!api) return;
        const playerBody = player.runtime.current?.getBody();
        if (!playerBody || !api.active) return;
        playerPositionRef.current.fromArray(b3.b3Body_GetPosition(readPosition, playerBody));

        for (const runtime of runtimesRef.current.values()) {
            const { data, root, model } = runtime;
            data.stateTime += delta;
            if (data.state === "dead") {
                stabilizeRagdollMotion(runtime);
                syncBonesFromRagdoll(runtime);
                if (data.stateTime >= data.ragdollLifetime) {
                    deactivateRagdoll(runtime);
                    resetRuntime(runtime);
                    syncAnimatedColliders(runtime);
                    syncNavigationBody(runtime);
                }
                continue;
            }

            if (data.state === "idle" && data.stateTime >= data.idleDuration) {
                requestWanderGoal(data, data.position);
            }

            let stopDistance = NPC_STOP_DISTANCE;
            if (data.state === "wander") {
                movementRef.current.copy(data.wanderTarget).sub(data.position);
                movementRef.current.y = 0;
                stopDistance = NPC_WANDER_GOAL_DISTANCE;
                if (movementRef.current.lengthSq() <= stopDistance * stopDistance || data.stateTime >= NPC_WANDER_TIMEOUT) {
                    enterIdle(data);
                }
            } else if (data.state === "chase") {
                movementRef.current.copy(playerPositionRef.current).sub(data.position);
                movementRef.current.y = 0;
            }

            const distance = movementRef.current.length();
            runtime.navigationBlocked = false;
            const shouldMove = data.state !== "idle" && distance > stopDistance;
            setNPCAnimState(runtime, data.state === "idle" ? "idle" : data.state === "chase" ? "run" : "walk");
            if (shouldMove) {
                movementRef.current.normalize();
                runtime.navigationDirection.copy(movementRef.current);

                runtime.navigationBlocked = hasNavigationObstacle(runtime, api, movementRef.current);
                if (runtime.navigationBlocked) {
                    movementRef.current.applyAxisAngle(
                        AXIS_Y,
                        data.avoidanceSign * NPC_OBSTACLE_TURN_ANGLE,
                    );
                }

                for (const other of runtimesRef.current.values()) {
                    if (other === runtime || other.data.state === "dead") continue;
                    separationRef.current.copy(data.position).sub(other.data.position);
                    separationRef.current.y = 0;
                    const separationDistance = separationRef.current.length();
                    if (separationDistance <= 1e-4 || separationDistance >= NPC_NAVIGATION_SPACING * 1.5) continue;
                    movementRef.current.addScaledVector(
                        separationRef.current.multiplyScalar(1 / separationDistance),
                        (1 - separationDistance / (NPC_NAVIGATION_SPACING * 1.5)) * 1.4,
                    );
                }
                movementRef.current.normalize();

                const targetRotation = Math.atan2(movementRef.current.x, movementRef.current.z);
                root.rotation.y = dampAngle(root.rotation.y, targetRotation, NPC_TURN_RESPONSE, delta);
                movementRef.current.set(Math.sin(root.rotation.y), 0, Math.cos(root.rotation.y));
                runtime.navigationDirection.copy(movementRef.current);

                nextPositionRef.current.copy(data.position).addScaledVector(movementRef.current, data.speed * delta);
                for (const other of runtimesRef.current.values()) {
                    if (other === runtime || other.data.state === "dead") continue;
                    separationRef.current.copy(nextPositionRef.current).sub(other.data.position);
                    separationRef.current.y = 0;
                    const separationDistance = separationRef.current.length();
                    if (separationDistance >= NPC_NAVIGATION_SPACING) continue;
                    if (separationDistance <= 1e-4) {
                        separationRef.current.set(data.avoidanceSign, 0, 0);
                    } else {
                        separationRef.current.multiplyScalar(1 / separationDistance);
                    }
                    nextPositionRef.current.addScaledVector(
                        separationRef.current,
                        NPC_NAVIGATION_SPACING - separationDistance,
                    );
                }
                data.position.copy(nextPositionRef.current);
                setObjectWorldPosition(root, data.position);
            }
            model.update(delta);
            syncAnimatedCollidersAtFixedRate(runtime, delta);
            syncNavigationBody(runtime);
        }
    });

    return <>{models.map(({ key, value }) => <NPCInstance key={key} id={key} model={value} settings={settings} register={register} />)}</>;
});
