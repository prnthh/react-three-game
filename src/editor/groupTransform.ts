import { Matrix4, Object3D, Quaternion, Vector3 } from 'three';

type Target = { id: string; object: Object3D };

/** Capture each movable subtree once. All previews are relative to the start of the drag. */
export function beginGroupTransform(targets: Target[], pivot: Object3D) {
    const selected = new Set(targets.map(target => target.object));
    pivot.updateWorldMatrix(true, false);
    const inversePivot = pivot.matrixWorld.clone().invert();
    const startOrientation = pivot.getWorldQuaternion(new Quaternion()).invert();
    const rootTargets = targets.filter(({ object }) => {
        for (let parent = object.parent; parent; parent = parent.parent) {
            if (selected.has(parent)) return false;
        }
        return true;
    });
    for (const { object } of rootTargets) {
        object.updateWorldMatrix(true, false);
        // A collapsed parent has no inverse mapping from world to local space.
        if (!object.parent || object.parent.matrixWorld.determinant() === 0) return null;
    }
    const roots = rootTargets.map(({ id, object }) => {
        const parent = object.parent!;
        const parentRotation = parent.getWorldQuaternion(new Quaternion()).normalize();
        // A unit-scale basis also works for nodes that start mirrored or scaled to zero.
        const basis = new Matrix4().makeRotationFromQuaternion(object.quaternion).premultiply(parent.matrixWorld);
        return { id, object, position: object.position.clone(), rotation: object.quaternion.clone(), scale: object.scale.clone(),
            worldPosition: object.getWorldPosition(new Vector3()), parentInverse: parent.matrixWorld.clone().invert(),
            parentRotation, mirroredParent: parent.matrixWorld.determinant() < 0, basis, inverseBasis: basis.clone().invert() };
    });
    const delta = new Matrix4(), localDelta = new Matrix4(), rotation = new Quaternion();
    return {
        roots,
        preview(mode: 'translate' | 'rotate' | 'scale') {
            pivot.updateWorldMatrix(true, false);
            delta.multiplyMatrices(pivot.matrixWorld, inversePivot);
            if (mode === 'rotate') pivot.getWorldQuaternion(rotation).multiply(startOrientation).normalize();
            for (const root of roots) {
                const { object } = root;
                object.position.copy(root.worldPosition).applyMatrix4(delta).applyMatrix4(root.parentInverse);
                if (mode === 'rotate') {
                    const localRotation = object.quaternion.copy(root.parentRotation).invert()
                        .multiply(rotation).multiply(root.parentRotation);
                    // Three's decomposition places the reflection on X. Conjugating a
                    // rotation by that reflection reverses its Y and Z components.
                    if (root.mirroredParent) {
                        localRotation.y *= -1;
                        localRotation.z *= -1;
                    }
                    localRotation.multiply(root.rotation).normalize();
                } else if (mode === 'scale') {
                    // Transform stores local TRS. Project axis scaling onto the local axes,
                    // discarding shear while preserving the node's authored orientation.
                    localDelta.multiplyMatrices(root.inverseBasis, delta).multiply(root.basis);
                    const e = localDelta.elements;
                    object.scale.set(root.scale.x * e[0], root.scale.y * e[5], root.scale.z * e[10]);
                }
            }
        },
        restore() {
            for (const { object, position, rotation, scale } of roots) {
                object.position.copy(position);
                object.quaternion.copy(rotation);
                object.scale.copy(scale);
            }
        },
    };
}
