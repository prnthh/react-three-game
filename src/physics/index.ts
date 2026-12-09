import { compileBoxCollider, compileMeshCollider, type MeshColliderProperties, type WorldBox, type WorldMeshCollider } from "../core/collision.js";
import { walkPrefabWorldTransforms } from "../core/transforms.js";
import type { GameObject, Prefab } from "../core/types.js";
import { ColliderWorld } from "./world.js";

export { ColliderWorld };
export { b3, CapsuleMover, type Position } from "./box3d.js";

export type PrefabCollider = (WorldBox | WorldMeshCollider) & { id: string };

/** Expand prefab instances, bake transforms and keep each compound shape independently queryable. */
export function compilePrefabColliders(document: Prefab): PrefabCollider[];
export function compilePrefabColliders<T extends object>(document: Prefab, describe: (node: GameObject) => T): (PrefabCollider & T)[];
export function compilePrefabColliders(document: Prefab, describe?: (node: GameObject) => object): PrefabCollider[] {
  const result: PrefabCollider[] = [];
  walkPrefabWorldTransforms(document, (node, world) => {
    const colliders = Object.entries(node.components ?? {}).filter(([, c]) => c?.type === "BoxCollider" || c?.type === "MeshCollider");
    if (!colliders.length) return;
    const metadata = describe?.(node);
    for (const [key, component] of colliders) {
      const shape = component!.type === "MeshCollider"
        ? compileMeshCollider(world, component!.properties as MeshColliderProperties)
        : compileBoxCollider(world, component!.properties);
      result.push({ ...metadata, ...shape, id: colliders.length === 1 ? node.id : `${node.id}/${key}` });
    }
  });
  return result;
}
