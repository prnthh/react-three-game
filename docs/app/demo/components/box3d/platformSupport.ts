import type { b3BodyId, b3Transform } from 'box3d.js/inline';
import { b3, type Position } from 'react-three-game/physics';
import { Quaternion, Vector3 } from 'three';

/** Carry by the platform's completed transform before simulating local movement. */
export function createPlatformSupport() {
    let body: b3BodyId | null = null;
    const position = new Vector3();
    const inverseRotation = new Quaternion();
    const offset = new Vector3();
    const nextPosition = new Vector3();
    const nextRotation = new Quaternion();
    const displacement = new Vector3();
    const projected: Position = [0, 0, 0];
    const location: Position = [0, 0, 0];
    const quaternion: [number, number, number, number] = [0, 0, 0, 1];
    function readPose(body: b3BodyId) {
        nextPosition.fromArray(b3.b3Body_GetPosition(location, body));
        nextRotation.fromArray(b3.b3Body_GetRotation(quaternion, body));
    }
    function transformPoint(point: Position) {
        return offset.fromArray(point).sub(position).applyQuaternion(inverseRotation)
            .applyQuaternion(nextRotation).add(nextPosition);
    }
    return {
        clear() { body = null; },
        get body() { return body; },
        // Preview the same local point at the render pose without advancing physics.
        project(center: Position, target: b3Transform): Position {
            nextPosition.fromArray(target.position);
            nextRotation.fromArray(target.quaternion);
            return transformPoint(center).toArray(projected);
        },
        carry(center: Position) {
            displacement.set(0, 0, 0);
            if (!body || !b3.b3Body_IsValid(body)) {
                body = null;
                return displacement;
            }
            readPose(body);
            const carried = transformPoint(center);
            displacement.set(carried.x - center[0], carried.y - center[1], carried.z - center[2]);
            carried.toArray(center);
            position.copy(nextPosition);
            inverseRotation.copy(nextRotation).invert();
            return displacement;
        },
        capture(support: b3BodyId | null) {
            body = support && b3.b3Body_GetType(support) === b3.b3BodyType.b3_kinematicBody ? support : null;
            if (body) {
                readPose(body);
                position.copy(nextPosition);
                inverseRotation.copy(nextRotation).invert();
            }
        },
    };
}
