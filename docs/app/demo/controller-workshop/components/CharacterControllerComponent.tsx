import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { playLocomotion, resetLocomotion } from './locomotion';
import { getEyeBones, headLayer, setBodyShadowSide, setHeadShadowLayer } from './firstPersonBody';
import { ColliderOutlinesContext } from '../../components/box3d/Box3DRuntime';
import { PlayerStatusContext } from '../../components/PlayerStatus';
import { useFrame, useThree } from '@react-three/fiber';
import { PerspectiveCamera } from '@react-three/drei';
import { Vector3, type PerspectiveCamera as Camera } from 'three';
import { SHADOW_ONLY_LAYER, useRegisterNodeComponent, usePrefabStore, SKINNED_MESH_COMPONENT, useGameObject, useNode, useComponentActive, useSceneComponents, type Component, type ComponentViewProps } from 'react-three-game/viewer';
import { CHARACTER_PHYSICS, DEFAULT_AIR_ACCELERATION, type CharacterBody } from '../../components/characterPhysics';

export type CharacterControllerProperties = {
    speed?: number;
    runSpeed?: number;
    jumpSpeed?: number;
    airAcceleration?: number;
    radius?: number;
    height?: number;
    pushForce?: number;
    cameraDistance?: number;
    modelNodeId?: string;
};

function CharacterControllerView({ properties, enabled, children }: ComponentViewProps<CharacterControllerProperties>) {
    const showOutlines = useContext(ColliderOutlinesContext);
    const editMode = useNode(node => node.editMode);
    const selected = useNode(node => node.isSelected);
    const object = useGameObject();
    const nodeId = useNode(node => node.nodeId);
    const modelId = usePrefabStore(state => properties.modelNodeId || state.childIdsById[nodeId]?.find(id =>
        Object.values(state.nodesById[id]?.components ?? {}).some(component => component?.type === 'SkinnedMesh')));
    const model = useGameObject(modelId ?? '');
    const mesh = useSceneComponents(SKINNED_MESH_COMPONENT).find(entry => entry.key === model.id)?.value;
    const physics = useSceneComponents(CHARACTER_PHYSICS)[0]?.value;
    const canvas = useThree(state => state.gl.domElement);
    const camera = useRef<Camera>(null);
    const character = useRef<CharacterBody | null>(null);
    const keys = useRef(new Set<string>());
    const [status, setStatus] = useState<string | null>(null);
    const [lookHint, setLookHint] = useState('Click to look');
    const reportStatus = useContext(PlayerStatusContext);
    const view = useRef({ yaw: 0, pitch: 0, jump: false });
    const position = useMemo(() => new Vector3(), []);
    const followCamera = useMemo(() => ({
        origin: [0, 0, 0] as [number, number, number],
        direction: new Vector3(),
        rayDirection: [0, 0, 0] as [number, number, number],
    }), []);
    const radius = Math.max(.1, properties.radius), height = Math.max(radius * 2, properties.height);
    const eyeHeight = height / 2 - .15;
    const { cameraDistance, pushForce, runSpeed } = properties;
    const playing = useComponentActive(enabled);
    const firstPerson = playing && cameraDistance <= 0 && !!modelId;
    useRegisterNodeComponent(SHADOW_ONLY_LAYER, firstPerson && mesh ? headLayer : null);
    const { head, crown } = firstPerson && mesh ? getEyeBones(mesh) : {};
    const top = useMemo(() => new Vector3(), []);
    useLayoutEffect(() => {
        if (!firstPerson || !mesh) return;
        const body = model.transform;
        const yaw = body?.rotation.y;
        const restoreBody = setBodyShadowSide(mesh.object);
        const restoreHead = setHeadShadowLayer(mesh.object);
        return () => {
            restoreHead();
            restoreBody();
            if (body && yaw !== undefined) body.rotation.y = yaw;
            resetLocomotion(mesh);
        };
    }, [firstPerson, mesh, model]);
    useEffect(() => {
        const run = runSpeed > 0 ? ' · Shift run' : '';
        reportStatus(playing ? status ?? `WASD / ↑↓ move${run} · ←→ turn · Space jump · ${lookHint}` : null);
        return () => reportStatus(null);
    }, [playing, status, reportStatus, runSpeed, lookHint]);
    useEffect(() => {
        if (!playing || !physics || !object.transform) return;
        const transform = object.transform;
        const spawn = transform.position.clone();
        transform.getWorldPosition(position);
        const actor = physics.createCharacter(position.toArray(), radius, height, pushForce);
        character.current = actor;
        view.current = { yaw: 0, pitch: cameraDistance > 0 ? -.18 : 0, jump: false };
        return () => {
            actor.dispose();
            transform.position.copy(spawn);
            transform.updateMatrixWorld(true);
            character.current = null;
            keys.current.clear();
        };
    }, [playing, physics, object, radius, height, position, pushForce, cameraDistance]);
    useEffect(() => {
        if (!playing) return;
        const onKey = (event: KeyboardEvent) => {
            if (event.code === 'Escape') { release(); return; }
            if (event.target instanceof HTMLElement && (event.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName))) return;
            if (runSpeed > 0 && (event.code === 'ShiftLeft' || event.code === 'ShiftRight')) {
                keys.current.add(event.code);
                return;
            }
            if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) return;
            event.preventDefault(); keys.current.add(event.code);
            if (event.code === 'Space' && !event.repeat) view.current.jump = true;
        };
        const onUp = (event: KeyboardEvent) => { keys.current.delete(event.code); };
        const clear = () => { keys.current.clear(); view.current.jump = false; };
        const doc = canvas.ownerDocument;
        const release = () => {
            clear();
            if (doc.pointerLockElement === canvas) doc.exitPointerLock();
        };
        const lockChanged = () => {
            const locked = doc.pointerLockElement === canvas;
            if (!locked) clear();
            setLookHint(locked ? 'Esc releases mouse' : 'Click to look');
        };
        let active = true;
        const lockFailed = () => {
            if (active) setLookHint('Mouse lock unavailable · Click to retry');
        };
        const lock = async () => {
            if (doc.pointerLockElement) return;
            try {
                await canvas.requestPointerLock();
                if (!active) release();
            } catch {
                lockFailed();
            }
        };
        const move = (event: MouseEvent) => {
            if (doc.pointerLockElement !== canvas) return;
            view.current.yaw -= event.movementX * .004;
            view.current.pitch = Math.max(firstPerson ? -1.55 : -1.4, Math.min(1.4, view.current.pitch - event.movementY * .004));
        };
        lockChanged();
        window.addEventListener('keydown', onKey);
        window.addEventListener('keyup', onUp);
        window.addEventListener('blur', release);
        canvas.addEventListener('click', lock);
        doc.addEventListener('mousemove', move);
        doc.addEventListener('pointerlockchange', lockChanged);
        doc.addEventListener('pointerlockerror', lockFailed);
        return () => {
            active = false;
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('keyup', onUp);
            window.removeEventListener('blur', release);
            canvas.removeEventListener('click', lock);
            doc.removeEventListener('mousemove', move);
            doc.removeEventListener('pointerlockchange', lockChanged);
            doc.removeEventListener('pointerlockerror', lockFailed);
            release();
        };
    }, [playing, canvas, firstPerson, runSpeed]);
    useFrame((_, delta) => {
        const actor = character.current, transform = object.transform;
        if (!playing || !physics || !actor || !transform) return;
        const dt = Math.min(delta, .05);
        if (dt <= 0) return;
        if (keys.current.has('ArrowLeft')) view.current.yaw += dt * 1.8;
        if (keys.current.has('ArrowRight')) view.current.yaw -= dt * 1.8;
        const physicsStatus = physics.status();
        if (physicsStatus !== status) setStatus(physicsStatus);
        if (physicsStatus) return;
        const forward = Number(keys.current.has('KeyW') || keys.current.has('ArrowUp')) - Number(keys.current.has('KeyS') || keys.current.has('ArrowDown'));
        const right = Number(keys.current.has('KeyD')) - Number(keys.current.has('KeyA'));
        const length = Math.max(1, Math.hypot(forward, right));
        const running = runSpeed > 0 && (keys.current.has('ShiftLeft') || keys.current.has('ShiftRight'));
        const yaw = view.current.yaw, speed = Math.max(0, running ? runSpeed : properties.speed) / length;
        const x = (right * Math.cos(yaw) - forward * Math.sin(yaw)) * speed;
        const z = (-right * Math.sin(yaw) - forward * Math.cos(yaw)) * speed;
        const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
        for (let i = 0; i < steps; i++) {
            actor.step(x, z, view.current.jump ? Math.max(0, properties.jumpSpeed) : 0, dt / steps, properties.airAcceleration);
            view.current.jump = false;
        }
        position.fromArray(actor.renderPosition);
        transform.parent?.worldToLocal(position);
        transform.position.copy(position); transform.updateMatrixWorld(true);
        if (modelId) {
            const [dx, , dz] = actor.planarVelocity;
            const moveSpeed = Math.hypot(dx, dz);
            const body = model.transform;
            if (body && firstPerson) body.rotation.y = yaw + Math.PI;
            else if (body && moveSpeed > .15) body.rotation.y = Math.atan2(dx, dz);
            if (mesh) playLocomotion(mesh, moveSpeed, forward, right, runSpeed > 0 ? running : moveSpeed > 3, firstPerson, actor.jumpProgress);
        }
    }, -.7);

    useFrame(() => {
        const actor = character.current, activeCamera = camera.current;
        if (!playing || !actor || !activeCamera) return;
        activeCamera.rotation.set(view.current.pitch, view.current.yaw, 0, 'YXZ');
        activeCamera.position.set(0, eyeHeight, 0);
        if (cameraDistance <= 0) {
            if (head && crown && object.transform) {
                // Follow eye height between the head and crown, keeping look independent of bone rotation.
                head.getWorldPosition(position);
                crown.getWorldPosition(top);
                activeCamera.position.copy(object.transform.worldToLocal(position.lerp(top, .32)));
                // Lean forward as the gaze drops so the shoulders don't obscure the feet.
                const offset = .12 + .1 * Math.max(0, -Math.sin(view.current.pitch));
                activeCamera.position.x -= Math.sin(view.current.yaw) * offset;
                activeCamera.position.z -= Math.cos(view.current.yaw) * offset;
            }
            return;
        }

        const { origin, direction, rayDirection } = followCamera;
        const [x, y, z] = actor.renderPosition;
        origin[0] = x;
        origin[1] = y + eyeHeight;
        origin[2] = z;
        direction.set(0, 0, 1).applyEuler(activeCamera.rotation).toArray(rayDirection);
        const hit = actor.cameraDistance(origin, rayDirection, cameraDistance);
        const distance = hit < cameraDistance ? Math.max(0, hit - .15) : cameraDistance;
        activeCamera.position.addScaledVector(direction, distance);
    }, -.6);

    return <>
        <PerspectiveCamera ref={camera} makeDefault={playing} position={[0, eyeHeight, cameraDistance]} fov={65} near={.05} far={2000} />
        <mesh visible={(!!editMode && (!modelId || !!selected)) || (showOutlines && (!!editMode || cameraDistance > 0))}><capsuleGeometry args={[radius, height - 2 * radius, 4, 8]} /><meshBasicMaterial color="#44ccff" wireframe /></mesh>
        {children}
    </>;
}
export const CharacterControllerComponent: Component<CharacterControllerProperties> = {
    name: 'CharacterController', category: 'physics', renderWhenDisabled: true,
    description: 'Play-only capsule controller. WASD moves, arrows turn/move, Space jumps, click to lock the mouse, Esc to release.',
    View: CharacterControllerView,
    properties: {
        speed: { default: 2, min: 0 },
        runSpeed: { default: 8, min: 0, description: 'Speed while holding Shift. Zero disables sprinting.' },
        jumpSpeed: { default: 5, min: 0 },
        airAcceleration: { default: DEFAULT_AIR_ACCELERATION, min: 0, step: .5, description: 'Maximum airborne steering acceleration in m/s². Zero preserves takeoff velocity until contact.' },
        radius: { default: .35, min: .1 },
        height: { default: 1.8, min: .2 },
        pushForce: { default: 0, min: 0, step: 100, description: 'Maximum force in newtons used to push dynamic bodies.' },
        cameraDistance: { default: 0, min: 0, step: .25, description: 'Distance behind the player. Zero places the camera at eye level.' },
        modelNodeId: { type: 'string', default: '', description: 'Optional model override. Defaults to the first child with a SkinnedMesh.' },
    },
};
