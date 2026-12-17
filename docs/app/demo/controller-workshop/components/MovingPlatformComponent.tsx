import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useComponentActive, useGameObject, type Component, type ComponentViewProps } from 'react-three-game/viewer';
import { Vector3 } from 'three';

type MovingPlatformProperties = {
    offset?: [number, number, number];
    period?: number;
};

function MovingPlatformView({ properties, enabled, children }: ComponentViewProps<MovingPlatformProperties>) {
    const active = useComponentActive(enabled);
    const object = useGameObject();
    const start = useMemo(() => new Vector3(), []);
    const elapsed = useRef(0);
    useLayoutEffect(() => {
        const transform = object.transform;
        if (!active || !transform) return;
        elapsed.current = 0;
        start.copy(transform.position);
        return () => {
            transform.position.copy(start);
            transform.updateMatrixWorld(true);
        };
    }, [active, object, start]);

    // Write the pose before Box3D's kinematic target is sampled at -1.2.
    useFrame((_, delta) => {
        const transform = object.transform;
        if (!active || !transform) return;
        const period = Math.max(.1, properties.period);
        elapsed.current = (elapsed.current + Math.min(delta, .1)) % period;
        const t = .5 - .5 * Math.cos(2 * Math.PI * elapsed.current / period);
        transform.position.fromArray(properties.offset).multiplyScalar(t).add(start);
    }, -1.3);
    return <>{children}</>;
}

export const MovingPlatformComponent: Component<MovingPlatformProperties> = {
    name: 'MovingPlatform',
    category: 'physics',
    description: 'Moves between the authored position and an offset. Pair with a Box3D Kinematic Position body.',
    View: MovingPlatformView,
    properties: {
        offset: { type: 'vector3', default: [-5, 0, 0], description: 'Travel in parent coordinates, in meters.' },
        period: { default: 6, min: .1, step: .5, description: 'Seconds for a full round trip.' },
    },
};
