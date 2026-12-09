import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { PlayerStatusContext } from './PlayerStatus';
import { useFrame, useThree } from '@react-three/fiber';
import { PerspectiveCamera } from '@react-three/drei';
import { Vector3, type PerspectiveCamera as Camera } from 'three';
import { SKINNED_MESH_COMPONENT, useGameObject, useNode, useComponentActive, useSceneComponents, type Component, type ComponentViewProps } from 'react-three-game/viewer';
import { CHARACTER_PHYSICS, type CharacterBody } from './characterPhysics';

export type CharacterControllerProperties = {
    speed?: number;
    jumpSpeed?: number;
    radius?: number;
    height?: number;
    pushForce?: number;
    cameraDistance?: number;
    modelNodeId?: string;
};

function CharacterControllerView({ properties, enabled, children }: ComponentViewProps<CharacterControllerProperties>) {
    const editMode = useNode(node => node.editMode);
    const selected = useNode(node => node.isSelected);
    const object = useGameObject();
    const model = useGameObject(properties.modelNodeId);
    const physics = useSceneComponents(CHARACTER_PHYSICS)[0]?.value;
    const canvas = useThree(state => state.gl.domElement);
    const camera = useRef<Camera>(null);
    const character = useRef<CharacterBody | null>(null);
    const keys = useRef(new Set<string>());
    const [status, setStatus] = useState<string | null>(null);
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
    const { cameraDistance, pushForce } = properties;
    const playing = useComponentActive(enabled);
    useEffect(() => {
        reportStatus(playing ? status ?? 'WASD / ↑↓ move · ←→ turn · Space jump · Drag to look' : null);
        return () => reportStatus(null);
    }, [playing, status, reportStatus]);
    useEffect(() => {
        if (!playing || !physics || !object.transform) return;
        object.transform.getWorldPosition(position);
        const actor = physics.createCharacter(position.toArray(), radius, height, pushForce);
        character.current = actor;
        view.current = { yaw: 0, pitch: cameraDistance > 0 ? -.18 : 0, jump: false };
        return () => {
            actor.dispose();
            character.current = null;
            keys.current.clear();
        };
    }, [playing, physics, object, radius, height, position, pushForce, cameraDistance]);
    useEffect(() => {
        if (!playing) return;
        let pointer: number | null = null, x = 0, y = 0;
        const onKey = (event: KeyboardEvent) => {
            if (event.target instanceof HTMLElement && (event.target.isContentEditable || /INPUT|TEXTAREA|SELECT/.test(event.target.tagName))) return;
            if (!['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(event.code)) return;
            event.preventDefault(); keys.current.add(event.code);
            if (event.code === 'Space' && !event.repeat) view.current.jump = true;
        };
        const onUp = (event: KeyboardEvent) => { keys.current.delete(event.code); };
        const release = () => { if (pointer !== null && canvas.hasPointerCapture(pointer)) canvas.releasePointerCapture(pointer); pointer = null; };
        const clear = () => { keys.current.clear(); view.current.jump = false; release(); };
        const down = (event: PointerEvent) => { if (event.button !== 0 || pointer !== null) return; pointer = event.pointerId; x = event.clientX; y = event.clientY; canvas.setPointerCapture(pointer); };
        const move = (event: PointerEvent) => {
            if (event.pointerId !== pointer) return;
            view.current.yaw -= (event.clientX - x) * .004;
            view.current.pitch = Math.max(-1.4, Math.min(1.4, view.current.pitch - (event.clientY - y) * .004));
            x = event.clientX; y = event.clientY;
        };
        window.addEventListener('keydown', onKey); window.addEventListener('keyup', onUp); window.addEventListener('blur', clear);
        canvas.addEventListener('pointerdown', down); canvas.addEventListener('pointermove', move);
        canvas.addEventListener('pointerup', release); canvas.addEventListener('pointercancel', release);
        return () => {
            clear(); window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onUp); window.removeEventListener('blur', clear);
            canvas.removeEventListener('pointerdown', down); canvas.removeEventListener('pointermove', move);
            canvas.removeEventListener('pointerup', release); canvas.removeEventListener('pointercancel', release);
        };
    }, [playing, canvas]);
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
        const yaw = view.current.yaw, speed = Math.max(0, properties.speed) / length;
        const x = (right * Math.cos(yaw) - forward * Math.sin(yaw)) * speed;
        const z = (-right * Math.sin(yaw) - forward * Math.cos(yaw)) * speed;
        const [previousX, , previousZ] = actor.position;
        const steps = Math.max(1, Math.ceil(dt / (1 / 60)));
        for (let i = 0; i < steps; i++) {
            actor.step(x, z, view.current.jump ? Math.max(0, properties.jumpSpeed) : 0, dt / steps);
            view.current.jump = false;
        }
        position.fromArray(actor.position);
        transform.parent?.worldToLocal(position);
        transform.position.copy(position); transform.updateMatrixWorld(true);
        if (properties.modelNodeId) {
            const dx = actor.position[0] - previousX;
            const dz = actor.position[2] - previousZ;
            const moveSpeed = forward || right ? Math.hypot(dx, dz) / dt : 0;
            const mesh = model.getComponent(SKINNED_MESH_COMPONENT);
            if (moveSpeed > .15 && model.transform) model.transform.rotation.y = Math.atan2(dx, dz);
            const locomotion = moveSpeed > 3 && mesh?.getAction('run') ? 'run' : 'walk';
            mesh?.setAnimationState(moveSpeed > .15 ? locomotion : 'idle');
        }
    }, -2);

    useFrame(() => {
        const actor = character.current, activeCamera = camera.current;
        if (!playing || !actor || !activeCamera) return;
        activeCamera.rotation.set(view.current.pitch, view.current.yaw, 0, 'YXZ');
        activeCamera.position.set(0, eyeHeight, 0);
        if (cameraDistance <= 0) return;

        const { origin, direction, rayDirection } = followCamera;
        origin[0] = actor.position[0];
        origin[1] = actor.position[1] + eyeHeight;
        origin[2] = actor.position[2];
        direction.set(0, 0, 1).applyEuler(activeCamera.rotation).toArray(rayDirection);
        const hit = actor.cameraDistance(origin, rayDirection, cameraDistance);
        const distance = hit < cameraDistance ? Math.max(0, hit - .15) : cameraDistance;
        activeCamera.position.addScaledVector(direction, distance);
    }, -1.5);

    return <>
        <PerspectiveCamera ref={camera} makeDefault={playing} position={[0, eyeHeight, cameraDistance]} fov={65} near={.05} far={2000} />
        <mesh visible={!!editMode && (!properties.modelNodeId || !!selected)}><capsuleGeometry args={[radius, height - 2 * radius, 4, 8]} /><meshBasicMaterial color="#44ccff" wireframe /></mesh>
        {children}
    </>;
}
export const CharacterControllerComponent: Component<CharacterControllerProperties> = {
    name: 'CharacterController', category: 'physics', renderWhenDisabled: true,
    description: 'Play-only capsule controller. WASD moves, arrows turn/move, Space jumps, drag the canvas to look.',
    View: CharacterControllerView,
    properties: {
        speed: { default: 8, min: 0 },
        jumpSpeed: { default: 5, min: 0 },
        radius: { default: .35, min: .1 },
        height: { default: 1.8, min: .2 },
        pushForce: { default: 0, min: 0, step: 100, description: 'Maximum force in newtons used to push dynamic bodies.' },
        cameraDistance: { default: 0, min: 0, step: .25, description: 'Distance behind the player. Zero places the camera at eye level.' },
        modelNodeId: { type: 'string', default: '', description: 'Child node with a SkinnedMesh that faces movement and plays idle, walk, or run clips.' },
    },
};
