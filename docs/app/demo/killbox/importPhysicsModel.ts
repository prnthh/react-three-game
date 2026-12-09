import { decomposeModelToPrefabNodes, parseCollisionName, type DecomposeModelOptions } from "react-three-game/core";
import { Mesh, type Object3D } from "three";

/** Turn authored collision proxies into live Box3D bodies in the Killbox editor. */
export function importPhysicsModel(model: Object3D, options: DecomposeModelOptions = {}) {
    const markers = new Map<Object3D, NonNullable<ReturnType<typeof parseCollisionName>>>();
    model.traverse(object => {
        const marker = parseCollisionName(object.name);
        if (object instanceof Mesh && marker) markers.set(object, marker);
    });
    if (!markers.size) return null;
    return decomposeModelToPrefabNodes(model, {
        ...options,
        collisionNames: false,
        includeInvisible: true,
        mapNode(node, object) {
            const marker = markers.get(object);
            if (!marker) return node;
            return {
                ...node, name: marker.name, hidden: false,
                components: {
                    ...node.components,
                    geometry: { type: "BufferGeometry", properties: { ...node.components?.geometry?.properties, visible: marker.visible } },
                    physics: { type: "Box3DPhysics", properties: { type: "fixed", colliders: marker.shape === "convex" ? "hull" : "trimesh" } },
                },
            };
        },
    });
}
