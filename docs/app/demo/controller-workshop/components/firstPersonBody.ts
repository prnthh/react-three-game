import { BackSide, DoubleSide, type Material, type Mesh, type Object3D } from 'three';

export const headLayer = 1;

export function getEyeBones(model: { getBone: (name: string) => Object3D | null | undefined }) {
    return { head: model.getBone('mixamorigHead'), crown: model.getBone('mixamorigHeadTop_End') };
}

// Remilio's face parts are separate skinned meshes, not children of the head bone.
const headParts = /^(Brow|Ear|Eye|Hair|Head|Horn|Mouth|Neck)/;

export function setHeadShadowLayer(root: Object3D) {
    const previous = new Map<Object3D, number>();
    root.traverse(part => {
        if (!('isMesh' in part)) return;
        let attached = headParts.test(part.name);
        for (let parent = part.parent; !attached && parent && parent !== root; parent = parent.parent) {
            attached = 'isBone' in parent && /head|neck/i.test(parent.name);
        }
        if (!attached) return;
        previous.set(part, part.layers.mask);
        // The player camera sees layer 0. The workshop sun sees layers 0 and 1.
        part.layers.set(headLayer);
    });
    return () => { previous.forEach((mask, part) => { part.layers.mask = mask; }); };
}

// Remilio's double-sided skin and clothing otherwise shadow their own front faces.
// Skeleton clones share materials, so keep these overrides local to the player.
export function setBodyShadowSide(root: Object3D) {
    const originals = new Map<Mesh, Material | Material[]>();
    const copies = new Map<Material, Material>();
    function shadowMaterial(source: Material) {
        if (source.side !== DoubleSide || source.shadowSide !== null) return source;
        let copy = copies.get(source);
        if (!copy) {
            copy = source.clone();
            copy.shadowSide = BackSide;
            copies.set(source, copy);
        }
        return copy;
    }
    root.traverse(part => {
        const mesh = part as Mesh;
        if (!mesh.isMesh || headParts.test(mesh.name)) return;
        const material = mesh.material;
        originals.set(mesh, material);
        mesh.material = Array.isArray(material) ? material.map(shadowMaterial) : shadowMaterial(material);
    });
    return () => {
        originals.forEach((material, mesh) => { mesh.material = material; });
        copies.forEach(material => material.dispose());
    };
}
