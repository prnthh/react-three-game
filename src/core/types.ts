export interface Prefab {
    id?: string;
    name?: string;
    root: GameObject;
}

export type PrefabMaterialType = 'standard' | 'basic' | 'sprite';

export interface PrefabMaterial {
    name?: string;
    materialType?: PrefabMaterialType;
    color?: string;
    toneMapped?: boolean;
    wireframe?: boolean;
    transparent?: boolean;
    opacity?: number;
    alphaTest?: number;
    depthTest?: boolean;
    depthWrite?: boolean;
    metalness?: number;
    roughness?: number;
    diffuseRoughness?: number;
    emissive?: string;
    emissiveIntensity?: number;
    transmission?: number;
    thickness?: number;
    ior?: number;
    rotation?: number;
    sizeAttenuation?: boolean;
    texture?: string;
    offset?: [number, number];
    repeat?: boolean;
    repeatCount?: [number, number];
    generateMipmaps?: boolean;
    anisotropy?: number;
    minFilter?: string;
    magFilter?: string;
    normalMapTexture?: string;
    normalScale?: [number, number];
    parallaxScale?: number;
    side?: 'FrontSide' | 'BackSide' | 'DoubleSide';
}

export interface MaterialComponentProperties extends PrefabMaterial {
    attach?: string;
}

export interface GameObject {
    /** This subtree defines a reusable prefab under this node’s ID. */
    packed?: boolean;
    id: string;
    name?: string;
    disabled?: boolean;
    hidden?: boolean;
    locked?: boolean;
    children?: GameObject[];
    components?: {
        [key: string]: ComponentData | undefined;
    };
}

export interface ComponentData<P extends object = Record<string, any>> {
    type: string;
    properties: P;
}

type ComponentHost = Pick<GameObject, 'components'> | null | undefined;

export const RESERVED_USER_DATA_KEYS: ReadonlySet<string> = new Set([
    'prefabNodeId',
    'prefabNodeName',
    'prefabNodeScope',
]);

/** Component keys identify instances. Only the registered type determines behavior. */
export function findComponentEntry(node: ComponentHost, type: string): [string, ComponentData] | undefined {
    for (const [key, component] of Object.entries(node?.components ?? {})) {
        if (component?.type === type) return [key, component];
    }
}

export function findComponent(node: ComponentHost, type: string) {
    return findComponentEntry(node, type)?.[1];
}

export function hasComponent(node: ComponentHost, type: string) {
    return findComponentEntry(node, type) !== undefined;
}
