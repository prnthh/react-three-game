import type { b3BodyId } from 'box3d.js/inline';
import { b3, type Position } from 'react-three-game/physics';
import { Quaternion, Vector3 } from 'three';

/** Carry by the platform's completed transform before simulating local movement. */
export function createPlatformSupport() {
    let body: b3BodyId | null = null;
    const position = new Vector3();
    const rotation = new Quaternion();
    const offset = new Vector3();
    const nextPosition = new Vector3();
    const nextRotation = new Quaternion();
    const displacement = new Vector3();
    const location: Position = [0, 0, 0];
    const quaternion: [number, number, number, number] = [0, 0, 0, 1];
    function readPose(body: b3BodyId) {
        nextPosition.fromArray(b3.b3Body_GetPosition(location, body));
        nextRotation.fromArray(b3.b3Body_GetRotation(quaternion, body));
    }
    return {
        clear() { body = null; },
        get body() { return body; },
        carry(center: Position) {
            displacement.set(0, 0, 0);
            if (!body || !b3.b3Body_IsValid(body)) {
                body = null;
                return displacement;
            }
            readPose(body);
            offset.fromArray(center).sub(position).applyQuaternion(rotation.invert()).applyQuaternion(nextRotation).add(nextPosition);
            displacement.set(offset.x - center[0], offset.y - center[1], offset.z - center[2]);
            offset.toArray(center);
            position.copy(nextPosition);
            rotation.copy(nextRotation);
            return displacement;
        },
        capture(support: b3BodyId | null) {
            body = support && b3.b3Body_GetType(support) === b3.b3BodyType.b3_kinematicBody ? support : null;
            if (body) {
                readPose(body);
                position.copy(nextPosition);
                rotation.copy(nextRotation);
            }
        },
    };
}
