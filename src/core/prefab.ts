import {
	getComponentDefaultProperties,
	getComponent,
} from "./ComponentRegistry.js";
import type { ComponentData, GameObject, MaterialComponentProperties, Prefab, PrefabMaterial } from "./types.js";

export type PrefabNodeRecord = Omit<GameObject, "children">;

export interface PrefabState {
	prefabId?: string;
	prefabName?: string;
    /** Derived lookup of packed nodes and inherited definitions; never serialized. */
    prefabs?: Record<string, Prefab>;
	/** First named declarations in document order; never persisted. */
	materials: Record<string, PrefabMaterial>;
	rootId: string;
	nodesById: Record<string, PrefabNodeRecord>;
	childIdsById: Record<string, string[]>;
	parentIdById: Record<string, string | null>;
}

type MaterialDefaults = Required<Omit<PrefabMaterial, 'name' | 'texture' | 'normalMapTexture'>>;
const MATERIAL_DEFAULTS: MaterialDefaults = {
	transparent: false,
	depthTest: true,
	depthWrite: true,
	materialType: "standard",
	color: "#ffffff",
	toneMapped: true,
	wireframe: false,
	opacity: 1,
	alphaTest: 0,
	metalness: 0,
	roughness: 1,
	diffuseRoughness: 0,
	emissive: "#000000",
	emissiveIntensity: 1,
	transmission: 0,
	thickness: 0,
	ior: 1.5,
	rotation: 0,
	sizeAttenuation: true,
	repeat: false,
	repeatCount: [1, 1],
	offset: [0, 0],
	generateMipmaps: true,
	anisotropy: 1,
	minFilter: "LinearMipmapLinearFilter",
	magFilter: "LinearFilter",
	normalScale: [1, 1],
	parallaxScale: 0,
	side: "FrontSide",
};

const SPRITE_DEFAULTS = { ...MATERIAL_DEFAULTS, transparent: true, depthTest: false, depthWrite: false };

function materialDefaults(material: PrefabMaterial) {
    return material.materialType === 'sprite' ? SPRITE_DEFAULTS : MATERIAL_DEFAULTS;
}

/** Apply defaults only after distinguishing authored definitions from named references. */
export function resolveMaterialProperties(material: PrefabMaterial) {
    return { ...materialDefaults(material), ...material };
}

/** @internal Only component maps are ordered. Wrappers in the same slot compose in authored order. */
export function samePrefabValue(left: unknown, right: unknown, ordered = false): boolean {
	if (left === right) return true;
	if (Array.isArray(left) || Array.isArray(right)) {
		return Array.isArray(left) && Array.isArray(right) && left.length === right.length
			&& left.every((value, index) => samePrefabValue(value, right[index]));
	}

	if (!left || !right || typeof left !== "object" || typeof right !== "object") return false;
	const a = left as Record<string, unknown>;
	const b = right as Record<string, unknown>;
	const keys = Object.keys(a);
	const otherKeys = Object.keys(b);
	return keys.length === otherKeys.length && keys.every((key, i) =>
		(ordered ? key === otherKeys[i] : Object.hasOwn(b, key))
		&& samePrefabValue(a[key], b[key], key === 'components' && typeof a.id === 'string')
	);
}

/** Remove values supplied by the runtime so serialized prefab JSON only stores intent. */
export function compactPrefabMaterial(material: PrefabMaterial): PrefabMaterial {
	const defaults = materialDefaults(material);
	const compact: Record<string, unknown> = {};

	Object.entries(material).forEach(([key, value]) => {
		if (value === undefined || samePrefabValue(value, defaults[key as keyof MaterialDefaults])) return;
		compact[key] = structuredClone(value);
	});

	return compact as PrefabMaterial;
}

/** Authored fields only: a name with no settings is a reference, not a definition. */
export const MATERIAL_FIELDS = [
    ...Object.keys(MATERIAL_DEFAULTS), 'texture', 'normalMapTexture',
] as (keyof PrefabMaterial)[];

export function getMaterialDefinition(properties: MaterialComponentProperties): PrefabMaterial | null {
    if (Object.keys(properties).every(key => key === 'name' || key === 'attach')) return null;
    let definition: Record<string, unknown> | null = null;
    for (const key of MATERIAL_FIELDS) {
        const value = properties[key];
        if (value === undefined || value === null || value === '') continue;
        (definition ??= {})[key] = value;
    }
    return definition as PrefabMaterial | null;
}

type PrefabTree = Pick<PrefabState, 'rootId' | 'nodesById' | 'childIdsById'>;

/** Object keys can reorder numeric IDs and retain stale order after a move. */
export function* nodesInDocumentOrder(tree: PrefabTree, { activeOnly = false } = {}) {
    const pending = [tree.rootId];
    while (pending.length) {
        const id = pending.pop()!;
        const node = tree.nodesById[id];
        if (activeOnly && (node.hidden || node.disabled)) continue;
        yield node;
        const children = tree.childIdsById[id];
        for (let i = children.length - 1; i >= 0; i--) pending.push(children[i]);
    }
}

export function collectMaterialDefinitions(tree: PrefabTree): Record<string, PrefabMaterial> {
    const materials: Record<string, PrefabMaterial> = {};
    for (const node of nodesInDocumentOrder(tree)) for (const component of Object.values(node.components ?? {})) {
        if (component?.type !== 'Material') continue;
        const { name: materialName } = component.properties;
        if (!materialName || Object.hasOwn(materials, materialName)) continue;
        const definition = getMaterialDefinition(component.properties);
        if (!definition) continue;
        materials[materialName] = definition;
    }
    return materials;
}

function createComponentMap(
	components: Record<
		string,
		{ type: string; properties?: Record<string, any> }
	>,
) {
	const componentMap: Record<string, ComponentData> = {
		transform: createComponentData("Transform"),
	};

	Object.entries(components).forEach(([key, component]) => {
		componentMap[key] = createComponentData(
			component.type,
			component.properties,
		);
	});

	return componentMap;
}

export function denormalizeNode(
	id: string,
	nodesById: Record<string, PrefabNodeRecord>,
	childIdsById: Record<string, string[]>,
): GameObject {
	const node = nodesById[id];
	const { components: _components, ...nodeProperties } = node;
	const components = Object.entries(node.components ?? {}).reduce<Record<string, ComponentData>>((result, [key, component]) => {
		if (!component) return result;
		const definition = getComponent(component.type);
		const defaults = getComponentDefaultProperties(definition, component.properties);
		const properties = Object.entries(component.properties ?? {}).reduce<Record<string, unknown>>((sparse, [name, value]) => {
			if (value === undefined && definition?.properties[name]?.undefinedAsNull) sparse[name] = null;
			else if (!samePrefabValue(value, defaults[name])) sparse[name] = structuredClone(value);
			return sparse;
		}, {});
		result[key] = { ...component, properties };
		return result;
	}, {});
	const children = (childIdsById[id] ?? []).map((childId) =>
		denormalizeNode(childId, nodesById, childIdsById),
	);
	return {
		...nodeProperties,
		...(Object.keys(components).length > 0 ? { components } : null),
		...(children.length > 0 ? { children } : null),
	};
}

export function createComponentData(
	type: string,
	properties?: Record<string, any>,
): ComponentData {
	return {
		type,
		properties: structuredClone(properties ?? {}),
	};
}

export function createNode(
	name: string,
	components: Record<
		string,
		{ type: string; properties?: Record<string, any> }
	> = {},
	options?: { id?: string; children?: GameObject[] },
): GameObject {
	return {
		id: options?.id ?? crypto.randomUUID(),
		name,
		components: createComponentMap(components),
		...(options?.children ? { children: options.children } : null),
	};
}

export function createEmptyNode(name = "New Node"): GameObject {
	return createNode(name);
}

export function createEmptyPrefab(): Prefab {
	return {
		id: crypto.randomUUID(),
		name: "New Prefab",
		root: createNode("Root", {}, { id: crypto.randomUUID(), children: [] }),
	};
}

/** Give a prefab's materials collision-safe names while keeping every reference in sync. */
export function scopePrefabMaterials(prefab: Prefab, scope: string): Prefab {
    const defined = new Set<string>();
    const collect = (node: GameObject) => {
        for (const component of Object.values(node.components ?? {})) {
            if (component?.type === 'Material' && component.properties.name && getMaterialDefinition(component.properties)) {
                defined.add(component.properties.name);
            }
        }
        node.children?.forEach(collect);
    };
    collect(prefab.root);
    const remap = (node: GameObject): GameObject => ({ ...node,
        components: Object.fromEntries(Object.entries(node.components ?? {}).map(([key, component]) => {
            const id = component?.properties.name;
            return [key, component && (component.type === 'Material' || getComponent(component.type)?.slot === 'material') && defined.has(id) ? { ...component, properties: {
                ...component.properties, name: `${scope}:${id}`,
            } } : component];
        })), children: node.children?.map(remap),
    });
    return { ...prefab, root: remap(prefab.root) };
}

export type PrefabGraph = Pick<PrefabState, 'nodesById' | 'childIdsById' | 'parentIdById'>;

export function normalizePrefab(prefab: Prefab, inheritedDefinitions?: Record<string, Prefab>): PrefabState {
    if (Object.hasOwn(prefab, 'prefabs')) throw new Error('Unexpected prefab field "prefabs"; define reusable subtrees with packed nodes.');
    const graph: PrefabGraph = { nodesById: {}, childIdsById: {}, parentIdById: {} };
    const owners = new Set<string>();
    insertSubtree(prefab.root, null, graph, owners);
    const tree = { ...graph, rootId: prefab.root.id };
    return {
        ...tree,
        prefabId: prefab.id,
        prefabName: prefab.name,
        prefabs: collectPackedPrefabs(graph, owners, inheritedDefinitions),
        materials: collectMaterialDefinitions(tree),
    };
}

export function denormalizePrefab(
	state: Pick<
		PrefabState,
		"prefabId" | "prefabName" | "prefabs" | "rootId" | "nodesById" | "childIdsById"
	>,
): Prefab {

	return {
		id: state.prefabId,
		name: state.prefabName,

		root: embedPrefabDefinitions(denormalizeNode(state.rootId, state.nodesById, state.childIdsById), state.prefabs),
	};
}

/** Build the runtime pool from authored packed subtrees. Placement transforms stay on their owner. */
export function collectPackedPrefabs(
    state: Pick<PrefabState, 'nodesById' | 'childIdsById'>,
    owners: ReadonlySet<string>,
    previous?: Record<string, Prefab>,
): Record<string, Prefab> | undefined {
    if (!owners.size) return previous && Object.keys(previous).length ? previous : undefined;
    const result = { ...previous };
    for (const id of owners) {
        const node = state.nodesById[id];
        if (!node?.packed) {
            delete result[id];
            continue;
        }
        const root = denormalizeNode(node.id, state.nodesById, state.childIdsById);
        delete root.packed;
        delete root.hidden; delete root.disabled; delete root.locked;
        for (const [key, component] of Object.entries(root.components ?? {})) {
            if (component?.type === 'Transform') delete root.components![key];
        }
        const definition = { id: node.id, name: node.name, root };
        const old = previous?.[node.id];
        result[node.id] = old && samePrefabValue(old, definition) ? old : definition;
    }
    if (!Object.keys(result).length) return undefined;
    if (previous && Object.keys(result).length === Object.keys(previous).length
        && Object.entries(result).every(([id, value]) => previous[id] === value)) return previous;
    return result;
}

/** A portable subtree carries missing definitions on the first reference that uses them. */
export function embedPrefabDefinitions(root: GameObject, definitions: Record<string, Prefab> = {}): GameObject {
    const available = new Set<string>();
    const aliases = new Map<string, string>();
    const ids = new Set<string>();
    const scan = (node: GameObject) => { ids.add(node.id); if (node.packed) available.add(node.id); node.children?.forEach(scan); };
    scan(root);
    const visit = (node: GameObject) => {
        for (const [key, component] of Object.entries(node.components ?? {})) {
            const id = component?.type === 'PrefabRef' && component.properties.prefabId;
            if (!id || available.has(id)) continue;
            const definition = definitions[id];
            if (!definition) throw new Error(`Unknown inline prefab "${id}".`);
            available.add(id);
            const owner = remapPrefabNodeIds(definition.root, nodeId => {
                let nextId = nodeId === definition.root.id ? id : `${id}/${nodeId}`;
                while (ids.has(nextId)) nextId += '-copy';
                ids.add(nextId);
                return nextId;
            });
            if (owner.id !== id) aliases.set(id, owner.id);
            owner.packed = true;
            scan(owner);
            delete node.components![key];
            node.children = [owner, ...(node.children ?? [])];
        }
        node.children?.forEach(visit);
    };
    visit(root);
    const rewrite = (node: GameObject) => {
        for (const component of Object.values(node.components ?? {})) {
            const id = component?.type === 'PrefabRef' && component.properties.prefabId;
            if (id && aliases.has(id)) component!.properties.prefabId = aliases.get(id);
        }
        node.children?.forEach(rewrite);
    };
    rewrite(root);
    return root;
}

/** Rename a subtree and its internal prefab references together. */
export function remapPrefabNodeIds(root: GameObject, rename: (id: string) => string): GameObject {
    const ids = new Map<string, string>();
    const copy = (node: GameObject): GameObject => {
        const { children, ...record } = node;
        const id = rename(node.id);
        ids.set(node.id, id);
        return { ...structuredClone(record), id, children: children?.map(copy) };
    };
    const result = copy(root);
    const rewrite = (node: GameObject) => {
        for (const component of Object.values(node.components ?? {})) {
            const id = component?.type === 'PrefabRef' && component.properties.prefabId;
            if (id && ids.has(id)) component!.properties.prefabId = ids.get(id);
        }
        node.children?.forEach(rewrite);
    };
    rewrite(result);
    return result;
}

/** Duplicate a packed owner as a lightweight reference. */
export function packedReference(node: PrefabNodeRecord, prefabId = node.id): PrefabNodeRecord {
    const components: NonNullable<GameObject['components']> = {};
    for (const [key, component] of Object.entries(node.components ?? {})) {
        if (component?.type === 'Transform') components[key] = structuredClone(component);
    }
    let key = 'prefabref';
    while (components[key]) key += '_';
    components[key] = { type: 'PrefabRef', properties: { prefabId } };
    const copy = { ...node, components };
    delete copy.packed;
    return copy;
}

export function collectSubtreeIds(id: string, childIdsById: Record<string, string[]>) {
    const ids: string[] = [];
    function visit(id: string) {
        ids.push(id);
        for (const child of childIdsById[id] ?? []) visit(child);
    }
    visit(id);
    return ids;
}

export function insertSubtree(node: GameObject, parentId: string | null, graph: PrefabGraph, owners: Set<string>) {
    const { children, ...record } = node;
    if (graph.nodesById[node.id]) throw new Error(`Duplicate prefab node id: ${node.id}`);
    if (node.packed) owners.add(node.id);
    graph.nodesById[node.id] = record;
    graph.childIdsById[node.id] = children?.map(child => child.id) ?? [];
    graph.parentIdById[node.id] = parentId;
    for (const child of children ?? []) insertSubtree(child, node.id, graph, owners);
}

/** Same-scene copies share named materials instead of defining them again. */
function cloneComponentsForDuplicate(components: PrefabNodeRecord['components']) {
    const copy = structuredClone(components);
    for (const component of Object.values(copy ?? {})) {
        if (component?.type !== 'Material' || !component.properties.name) continue;
        for (const field of MATERIAL_FIELDS) delete component.properties[field];
    }
    return copy;
}

/** Commands supply a deterministic root ID. Editor copies get fresh IDs and labels. */
export function cloneSubtree(source: Pick<PrefabState, 'nodesById' | 'childIdsById'>, rootId: string, newId?: string) {
    function copy(id: string): GameObject {
        const node = source.nodesById[id];
        const result: GameObject = node.packed
            ? packedReference(node)
            : { ...node, components: cloneComponentsForDuplicate(node.components) };
        if (newId === undefined) {
            result.id = crypto.randomUUID();
            result.name = `${node.name ?? id} Copy`;
        } else {
            result.id = id === rootId ? newId : `${newId}/${id}`;
        }
        if (!node.packed && source.childIdsById[id].length) result.children = source.childIdsById[id].map(copy);
        return result;
    }
    return copy(rootId);
}

export function isDescendant(
	id: string,
	potentialAncestorId: string,
	parentIdById: Record<string, string | null>,
) {
	let currentId: string | null | undefined = id;

	while (currentId) {
		if (currentId === potentialAncestorId) return true;
		currentId = parentIdById[currentId];
	}

	return false;
}
