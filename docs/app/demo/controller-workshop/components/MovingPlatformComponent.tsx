import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useComponentActive, useGameEvent, useGameObject, type Component, type ComponentViewProps, type ContactEventPayload } from 'react-three-game/viewer';
import { LineCurve3, Vector3, type Curve } from 'three';

export type MovingPlatformProperties = {
    offset?: [number, number, number];
    speed?: number;
    activation?: 'automatic' | 'event';
    playback?: 'pingPong' | 'once' | 'return';
    easing?: 'smooth' | 'linear';
    eventName?: string;
    triggerEntityId?: string;
    startDelay?: number;
    returnDelay?: number;
    returnDuration?: number;
};

export const platformOptions = {
    activation: [{ value: 'automatic', label: 'Automatic' }, { value: 'event', label: 'Event' }],
    playback: [{ value: 'pingPong', label: 'Ping Pong' }, { value: 'once', label: 'Once' }, { value: 'return', label: 'Return' }],
    easing: [{ value: 'smooth', label: 'Smooth' }, { value: 'linear', label: 'Linear' }],
} as const;

/** Paths are relative to the authored position, with the first point at the origin. */
export function samplePlatformPath(path: Curve<Vector3>, progress: number, start: Vector3, out: Vector3) {
    return path.getPointAt(progress, out).add(start);
}

type Timing = Required<Pick<MovingPlatformProperties, 'speed' | 'playback' | 'easing' | 'startDelay' | 'returnDelay' | 'returnDuration'>>;

/** Null completes a return trip and rearms event activation. Once holds the far endpoint. */
export function platformProgress(elapsed: number, length: number, timing: Timing) {
    const { speed, playback, easing, startDelay, returnDelay, returnDuration } = timing;
    if (length <= 0 || elapsed <= startDelay) return 0;
    const outbound = length / Math.max(.01, speed);
    const inbound = returnDuration > 0 ? returnDuration : outbound;
    const cycle = outbound + returnDelay + inbound;
    const time = playback === 'pingPong' ? (elapsed - startDelay) % cycle : elapsed - startDelay;
    if (playback === 'return' && time >= cycle) return null;
    const progress = time < outbound ? time / outbound
        : playback === 'once' || time <= outbound + returnDelay ? 1
        : (cycle - time) / inbound;
    return easing === 'smooth' ? .5 - .5 * Math.cos(Math.PI * progress) : progress;
}

function MovingPlatformView({ properties, enabled, children }: ComponentViewProps<MovingPlatformProperties>) {
    const active = useComponentActive(enabled);
    const object = useGameObject();
    const [x, y, z] = properties.offset;
    const path = useMemo(() => new LineCurve3(new Vector3(), new Vector3(x, y, z)), [x, y, z]);
    const start = useMemo(() => new Vector3(), []);
    const elapsed = useRef<number | null>(null);
    const automatic = properties.activation === 'automatic';

    useLayoutEffect(() => {
        const transform = object.transform;
        if (!active || !transform) return;
        elapsed.current = automatic ? 0 : null;
        start.copy(transform.position);
        return () => {
            transform.position.copy(start);
            transform.updateMatrixWorld(true);
        };
    }, [active, automatic, object, start]);

    useGameEvent(active && !automatic ? properties.eventName : '', payload => {
        if (elapsed.current !== null) return;
        const trigger = properties.triggerEntityId.trim();
        const contact = payload as ContactEventPayload | undefined;
        if (trigger && contact?.targetNodeId !== trigger && contact?.targetEntityId !== trigger) return;
        elapsed.current = 0;
    });

    // Write the pose before Box3D samples kinematic targets at -1.2.
    useFrame((_, delta) => {
        const transform = object.transform;
        if (!active || !transform || elapsed.current === null) return;
        elapsed.current += Math.min(delta, .1);
        const progress = platformProgress(elapsed.current, path.getLength(), properties);
        samplePlatformPath(path, progress ?? 0, start, transform.position);
        if (progress === null) elapsed.current = null;
    }, -1.3);
    return <>{children}</>;
}

export const MovingPlatformComponent: Component<MovingPlatformProperties> = {
    name: 'MovingPlatform',
    category: 'physics',
    description: 'Moves along a 3D offset. Pair with a Box3D Kinematic Position body.',
    View: MovingPlatformView,
    properties: {
        offset: { type: 'vector3', default: [-5, 0, 0], description: 'Travel in parent coordinates, in meters.' },
        speed: { default: 1.6, min: .01, step: .1, description: 'Average outbound speed in meters per second.' },
        activation: { type: 'select', default: 'automatic', options: [...platformOptions.activation] },
        playback: { type: 'select', default: 'pingPong', options: [...platformOptions.playback],
            description: 'Ping Pong repeats, Once stays at the end, Return goes home and waits.' },
        easing: { type: 'select', default: 'smooth', options: [...platformOptions.easing] },
        eventName: { type: 'string', default: 'platform:activate', description: 'Event that starts the trip in Event mode.' },
        triggerEntityId: { type: 'string', default: '', description: 'Optional contact target ID. Empty accepts any source.' },
        startDelay: { default: 0, min: 0, step: .1 },
        returnDelay: { default: 0, min: 0, step: .1 },
        returnDuration: { default: 0, min: 0, step: .1, description: 'Seconds for the return leg. Zero uses the outbound speed.' },
    },
};
