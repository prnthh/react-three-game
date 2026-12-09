import { useMemo } from "react";

import { Color, Euler, FrontSide, Matrix4, Vector3, type Texture } from "three";

import { MeshBasicNodeMaterial, type Node } from "three/webgpu";

import {
    Discard, Fn, cameraPosition, cameraProjectionMatrix, cameraWorldMatrix, float, max, min,
    modelWorldMatrixInverse, positionGeometry, texture, uniform, varying, vec2, vec3, vec4,
} from "three/tsl";

import { useTextureAsset, useSharedMaterialResource, usePrefab, type Component, type ComponentViewProps } from "react-three-game/viewer";

import { resolveAssetPath as withBasePath } from "react-three-game/viewer";

export type InteriorMapProperties = {
    attach?: string;
    texture?: string;
    roomSize?: [number, number, number];
    roomOffset?: [number, number, number];
    roomRotation?: [number, number, number];
    color?: string;
};

export const DEFAULT_TEXTURE = "/textures/interiors/room-atlas.webp";
const NO_TRANSFORM: [number, number, number] = [0, 0, 0];

function createInteriorMapNode(
    atlas: Texture,
    size: Node<"vec3">,
    windowToRoom: Node<"mat4">,
    tint: Node<"color">,
    inverseInstanceMatrix?: Node<"mat4">,
) {
    const worldToWindow = inverseInstanceMatrix
        ? inverseInstanceMatrix.mul(modelWorldMatrixInverse)
        : modelWorldMatrixInverse;
    const eye = worldToWindow.mul(vec4(cameraPosition, 1)).xyz;
    const forward = worldToWindow.mul(cameraWorldMatrix.mul(vec4(0, 0, -1, 0))).xyz;
    // The bottom-right projection element is 1 for orthographic cameras and 0 for perspective.
    const orthographic = cameraProjectionMatrix.mul(vec4(0, 0, 0, 1)).w.greaterThan(0.5);
    const viewRay = orthographic.select(forward, positionGeometry.sub(eye));
    const rayOrigin = varying(windowToRoom.mul(vec4(positionGeometry, 1)).xyz);
    const rayDirection = varying(windowToRoom.mul(vec4(viewRay, 0)).xyz).normalize().toVar();
    const halfWidth = size.x.mul(0.5);
    const halfHeight = size.y.mul(0.5);
    const boxMin = vec3(halfWidth.negate(), halfHeight.negate(), size.z.negate());
    const boxMax = vec3(halfWidth, halfHeight, 0);

    // Intersect each room slab from the aperture. A parallel ray only hits a
    // slab if it starts inside it, in which case that axis has no exit.
    const intersectSlab = (origin: Node<"float">, direction: Node<"float">, lower: Node<"float">, upper: Node<"float">) => {
        const parallel = direction.abs().lessThan(1e-6);
        const outside = origin.lessThan(lower).or(origin.greaterThan(upper));
        const divisor = parallel.select(1, direction);
        const a = lower.sub(origin).div(divisor);
        const b = upper.sub(origin).div(divisor);
        return [
            parallel.select(outside.select(1e20, -1e20), min(a, b)),
            parallel.select(outside.select(-1e20, 1e20), max(a, b)),
        ] as const;
    };
    const [nearX, tx] = intersectSlab(rayOrigin.x, rayDirection.x, boxMin.x, boxMax.x);
    const [nearY, ty] = intersectSlab(rayOrigin.y, rayDirection.y, boxMin.y, boxMax.y);
    const [nearZ, tz] = intersectSlab(rayOrigin.z, rayDirection.z, boxMin.z, boxMax.z);
    const entry = max(float(0), max(nearX, max(nearY, nearZ)));
    const distance = min(tx, min(ty, tz)).toVar();
    const hit = rayOrigin.add(rayDirection.mul(distance));
    const horizontal = hit.x.div(size.x).add(0.5);
    const vertical = hit.y.div(size.y).add(0.5);
    const intoRoom = hit.z.negate().div(size.z);
    const positiveX = rayDirection.x.greaterThan(0);
    const positiveY = rayDirection.y.greaterThan(0);
    const positiveZ = rayDirection.z.greaterThan(0);
    const xUv = vec2(positiveX.select(intoRoom, intoRoom.oneMinus()), vertical);
    const yUv = vec2(horizontal, positiveY.select(intoRoom, intoRoom.oneMinus()));
    const zUv = vec2(positiveZ.select(horizontal, horizontal.oneMinus()), vertical);
    const isXFace = tx.lessThanEqual(ty).and(tx.lessThanEqual(tz));
    const isYFace = ty.lessThanEqual(tx).and(ty.lessThanEqual(tz));
    const faceUv = isXFace.select(xUv, isYFace.select(yUv, zUv));
    const column = isXFace.select(0, isYFace.select(1, 2));
    const positiveFace = isXFace.select(positiveX, isYFace.select(positiveY, positiveZ));
    const row = positiveFace.select(1, 0);
    const atlasUv = faceUv.clamp(0.002, 0.998).add(vec2(column, row)).mul(vec2(1 / 3, 1 / 2));
    return Fn(() => {
        Discard(distance.lessThanEqual(entry));
        return texture(atlas, atlasUv).rgb.mul(tint);
    })();
}

function useInteriorMapMaterial(atlas: Texture | null, texturePath: string, properties: InteriorMapProperties) {
    const roomSize = properties.roomSize ?? [1, 1, 2.5];
    const offset = properties.roomOffset ?? NO_TRANSFORM;
    const rotation = properties.roomRotation ?? NO_TRANSFORM;
    const tint = properties.color ?? "#ffffff";
    const dimensions = roomSize.map(value => Math.max(0.001, value));
    const tintKey = useMemo(() => new Color(tint).getHexString(), [tint]);
    const signature = `interior:${texturePath}:${atlas?.uuid ?? 'pending'}:${dimensions}:${offset}:${rotation}:${tintKey}`;
    const createColorNode = (atlas: Texture, inverseInstanceMatrix?: Node<"mat4">) => {
        const degreesToRadians = Math.PI / 180;
        const windowToRoom = new Matrix4().makeRotationFromEuler(new Euler(
            rotation[0] * degreesToRadians, rotation[1] * degreesToRadians, rotation[2] * degreesToRadians,
        )).setPosition(...offset);
        return createInteriorMapNode(
            atlas, uniform(new Vector3().fromArray(dimensions)), uniform(windowToRoom),
            uniform(new Color(`#${tintKey}`)), inverseInstanceMatrix,
        );
    };
    const material = useSharedMaterialResource(signature, () => {
        const result = new MeshBasicNodeMaterial({ color: atlas ? '#ffffff' : '#000000', side: FrontSide, toneMapped: !!atlas });
        result.name = 'DemoInteriorMap';
        if (atlas) {
            result.colorNode = createColorNode(atlas);
        }
        return result;
    }, {
        createInstanced: (source, inverseInstanceMatrix) => {
            const instanced = source.clone();
            if (atlas) instanced.colorNode = createColorNode(atlas, inverseInstanceMatrix);
            return instanced;
        },
    });
    return material;
}

function InteriorMapView({ properties, children }: ComponentViewProps<InteriorMapProperties>) {
    const { basePath } = usePrefab();
    const texturePath = withBasePath(basePath, properties.texture ?? DEFAULT_TEXTURE);
    const atlas = useTextureAsset(texturePath);
    const material = useInteriorMapMaterial(atlas, texturePath, properties);
    return <>
        <primitive key={material.uuid} object={material} attach={properties.attach ?? "material"} dispose={null} />
        {children}
    </>;
}

const InteriorMapComponent: Component<InteriorMapProperties> = {
    name: "InteriorMap",
    category: 'materials',
    renderWhenDisabled: true,
    dependencies: properties => [{ kind: "texture", path: properties.texture ?? DEFAULT_TEXTURE }],
    slot: 'material', exclusive: 'material',
    View: InteriorMapView,
    properties: {
        attach: { type: "string", default: "material" },
        texture: { type: "string", default: DEFAULT_TEXTURE },
        roomSize: { type: "vector3", default: [1, 1, 2.5], description: "Virtual room width, height, and depth." },
        roomOffset: { type: "vector3", default: NO_TRANSFORM, description: "Window center relative to the room's front-wall center. Negative Z goes into the room." },
        roomRotation: { type: "vector3", default: NO_TRANSFORM, description: "Window orientation in room coordinates, in XYZ Euler degrees." },
        color: { type: "color", default: "#ffffff" },
    },
};

export default InteriorMapComponent;
