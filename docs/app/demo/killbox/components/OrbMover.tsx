"use client";

import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { useNode, useGameObject, useGameEvents, type Component, type ComponentViewProps } from "react-three-game/viewer";
import { b3, type Position } from "react-three-game/physics";
import type { b3BodyId, b3ShapeId } from "box3d.js/inline";
import { Vector3 } from "three";
import { useBox3D } from "../../components/box3d/Box3DRuntime";
import { PLAYER, SOLID } from "../../components/box3d/Box3DWorld";

const query = { ...b3.b3DefaultQueryFilter(), maskBits: SOLID | PLAYER };
const origin = new Vector3();
const movement = new Vector3();
const surfaceNormal = new Vector3();
const sphereCenter: Position = [0, 0, 0];

type Properties = { speed?: number; velocityX?: number; velocityZ?: number };

function direction(x: number, z: number) {
    return x || z ? new Vector3(x, 0, z).normalize() : new Vector3(1, 0, 0);
}

function OrbMoverView({ properties, children }: ComponentViewProps<Properties>) {
    const { editMode } = useNode();
    const object = useGameObject();
    const world = useBox3D();
    const events = useGameEvents();
    const { velocityX, velocityZ, speed } = properties;
    const velocity = useRef(direction(velocityX, velocityZ));
    useEffect(() => { velocity.current = direction(velocityX, velocityZ); }, [velocityX, velocityZ]);

    useFrame((_, delta) => {
        if (editMode || !world?.active || !object.transform) return;
        const orb = object.transform;
        const body = world.getBody(object.id);
        const info = body && world.bodyInfo(body);
        if (!info || b3.b3Shape_GetType(info.shape) !== b3.b3ShapeType.b3_sphereShape) return;
        const { radius } = b3.b3Shape_GetSphere(info.shape);
        orb.getWorldPosition(origin);
        movement.copy(velocity.current).multiplyScalar(speed * Math.min(.05, delta));
        const impact: { fraction: number; obstacle: b3BodyId | null } = { fraction: 1, obstacle: null };
        // Box3D skips contacts between kinematic and static bodies. Sweep the
        // authored orb before moving it so it still bounces off the layout.
        b3.b3World_CastShape(world.world, origin.toArray(), sphereCenter, radius, movement.toArray(), query,
            (shape: b3ShapeId, _point: Position, normal: Position, hit: number) => {
                const target = b3.b3Shape_GetBody(shape);
                const [nx, , nz] = normal;
                if (target.index1 === info.body.index1 || movement.x * nx + movement.z * nz >= -1e-6) return -1;
                if (hit < impact.fraction) {
                    impact.obstacle = target;
                    impact.fraction = hit;
                    surfaceNormal.set(nx, 0, nz).normalize();
                }
                return impact.fraction;
            });
        origin.addScaledVector(movement, impact.fraction);
        if (impact.obstacle) {
            origin.addScaledVector(surfaceNormal, .005);
            velocity.current.reflect(surfaceNormal).normalize();
            const target = world.bodyInfo(impact.obstacle);
            if (info.collisionEnter) events.emit(info.collisionEnter, {
                sourceEntityId: object.id, sourceNodeId: object.id, sourceObject: orb,
                targetEntityId: target?.nodeId ?? null, targetNodeId: target?.nodeId ?? null, targetObject: target?.object,
                collisionNormal: surfaceNormal.clone().negate().toArray(),
            });
        }
        orb.parent?.worldToLocal(origin);
        orb.position.copy(origin);
        orb.updateMatrixWorld(true);
    }, -2);
    return <>{children}</>;
}

const OrbMover: Component<Properties> = {
    name: "OrbMover",
    View: OrbMoverView,
    properties: {
        speed: { default: 1.2, min: 0, step: 0.1 },
        velocityX: { default: 1, step: 0.1 },
        velocityZ: { default: 0, step: 0.1 },
    },
};
export default OrbMover;
