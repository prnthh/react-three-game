import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useRef, type RefObject } from "react";
import type { b3BodyId, b3Quat } from "box3d.js/inline";
import { b3, type Position } from "react-three-game/physics";
import { PrefabEditorMode, useScene } from "react-three-game/viewer";
import { Quaternion, Raycaster, Vector2, Vector3, type Camera } from "three";
import { useBox3D } from "../../components/box3d/Box3DRuntime";
import type { NPCManagerRef } from "./NPCManager";
import { bindGravityGunInput } from "./gravityGunInput";

const centerScreen = new Vector2();
const aimRaycaster = new Raycaster();
const forward = new Vector3();
const target = new Vector3();
const bodyPosition = new Vector3();
const velocityTarget = new Vector3();
const cameraRotation = new Quaternion();
const bodyRotation = new Quaternion();
const position: Position = [0, 0, 0];
const angularVelocity: Position = [0, 0, 0];
const zero: Position = [0, 0, 0];
const rotation: b3Quat = [0, 0, 0, 1];
const GRAB_RANGE = 8;
const DYNAMIC = b3.b3BodyType.b3_dynamicBody;

type NPCAimSystemProps = {
    npcManager?: NPCManagerRef | null;
    maxDistance: number;
    damage: number;
    onTargetChange?: (canHit: boolean) => void;
};

export function NPCAimSystem({ npcManager, maxDistance, damage, onTargetChange }: NPCAimSystemProps) {
    const { mode } = useScene();
    const runtime = useBox3D();
    const cameraRef = useRef<Camera | null>(null);
    const canHitRef = useRef(false);
    const updateTarget = useCallback((canHit: boolean) => {
        if (canHitRef.current === canHit) return;
        canHitRef.current = canHit;
        onTargetChange?.(canHit);
    }, [onTargetChange]);
    const findVisibleTarget = useCallback((camera: Camera) => {
        if (!npcManager || !runtime?.active) return null;
        aimRaycaster.setFromCamera(centerScreen, camera);
        const npc = npcManager.raycast(aimRaycaster, maxDistance);
        if (!npc) return null;
        const { origin, direction } = aimRaycaster.ray;
        const hit = runtime.ray(origin.toArray(), forward.copy(direction).multiplyScalar(npc.distance).toArray(),
            body => !runtime.bodyInfo(body)?.nodeId?.endsWith("-navigation"));
        return !hit || hit.body.index1 === npc.bodyId ? npc : null;
    }, [maxDistance, npcManager, runtime]);

    useEffect(() => {
        if (mode !== PrefabEditorMode.Play) return;
        const mouseDown = (event: MouseEvent) => {
            if (event.button !== 0 || !document.pointerLockElement || !cameraRef.current) return;
            const hit = findVisibleTarget(cameraRef.current);
            if (hit) npcManager?.damage(hit, damage);
        };
        window.addEventListener("mousedown", mouseDown);
        return () => { window.removeEventListener("mousedown", mouseDown); updateTarget(false); };
    }, [damage, findVisibleTarget, mode, npcManager, updateTarget]);

    useFrame(({ camera }) => {
        cameraRef.current = camera;
        if (mode === PrefabEditorMode.Play) updateTarget(Boolean(findVisibleTarget(camera)));
    }, -1);
    return null;
}

export function GrabArms({ velocity }: { velocity: RefObject<Vector3> }) {
    const { mode } = useScene();
    const runtime = useBox3D();
    const held = useRef<{ body: b3BodyId; bullet: boolean } | null>(null);
    const rotationOffset = useRef(new Quaternion());
    const grabRequested = useRef(false);
    const throwRequested = useRef(false);
    const drop = useCallback(() => {
        const grab = held.current;
        if (runtime?.active && grab && b3.b3Body_IsValid(grab.body)) b3.b3Body_SetBullet(grab.body, grab.bullet);
        held.current = null;
    }, [runtime]);
    useEffect(() => {
        if (mode !== PrefabEditorMode.Play) return;
        const unbind = bindGravityGunInput(window, document, {
            grab: () => { grabRequested.current = true; },
            throw: () => { throwRequested.current = true; },
            clear: () => { grabRequested.current = false; throwRequested.current = false; },
            drop,
        });
        return () => { unbind(); drop(); };
    }, [mode, drop]);

    useFrame(({ camera }) => {
        if (mode !== PrefabEditorMode.Play || !runtime?.active) return;
        camera.getWorldPosition(target);
        camera.getWorldDirection(forward);
        if (grabRequested.current) {
            grabRequested.current = false;
            if (held.current) drop();
            else {
                const hit = runtime.ray(target.toArray(), velocityTarget.copy(forward).multiplyScalar(GRAB_RANGE).toArray(),
                    body => !runtime.bodyInfo(body)?.nodeId?.endsWith("-navigation"));
                if (hit && b3.b3Body_GetType(hit.body) === DYNAMIC) {
                    held.current = { body: hit.body, bullet: b3.b3Body_IsBullet(hit.body) };
                    b3.b3Body_SetBullet(hit.body, true);
                    camera.getWorldQuaternion(cameraRotation);
                    bodyRotation.fromArray(b3.b3Body_GetRotation(rotation, hit.body));
                    rotationOffset.current.copy(cameraRotation).invert().multiply(bodyRotation);
                }
            }
        }
        const launch = throwRequested.current;
        throwRequested.current = false;
        const body = held.current?.body;
        if (!body) return;
        if (!b3.b3Body_IsValid(body) || b3.b3Body_GetType(body) !== DYNAMIC) { drop(); return; }
        const ragdoll = runtime.bodyInfo(body)?.ragdoll;
        if (launch) {
            b3.b3Body_SetAngularVelocity(body, zero);
            b3.b3Body_SetLinearVelocity(body, velocityTarget.copy(forward).multiplyScalar(ragdoll ? 10 : 18).add(velocity.current).toArray());
            drop();
            return;
        }
        target.addScaledVector(forward, 2.75);
        b3.b3Body_GetPosition(position, body);
        bodyPosition.fromArray(position);
        if (bodyPosition.distanceToSquared(target) > (GRAB_RANGE * 1.5) ** 2) { drop(); return; }
        velocityTarget.copy(target).sub(bodyPosition).multiplyScalar(ragdoll ? 10 : 18).clampLength(0, ragdoll ? 6 : 14);
        if (ragdoll) {
            b3.b3Body_GetAngularVelocity(angularVelocity, body);
            b3.b3Body_SetAngularVelocity(body, angularVelocity.map(value => value * .25) as Position);
        } else {
            b3.b3Body_SetAngularVelocity(body, zero);
            camera.getWorldQuaternion(cameraRotation);
            b3.b3Body_SetTransform(body, position, bodyRotation.copy(cameraRotation).multiply(rotationOffset.current).toArray());
        }
        b3.b3Body_SetLinearVelocity(body, velocityTarget.toArray());
    }, -2);
    return null;
}
