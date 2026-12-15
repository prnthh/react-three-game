import { GEOMETRY_ARGS, spatialCellKey, normalizeRepeatAxes, yieldToFrame, resolveAssetPath as withBasePath } from 'react-three-game/viewer';
import { Box3, Matrix4, Vector3, type Object3D } from 'three';
import { composeTransform, type ComponentData, getMaterialDefinition, nodesInDocumentOrder, normalizePrefab, type PrefabState, getComponent, getComponentRegistryVersion,
    isBuiltInComponent, type GameObject, type PrefabMaterial, resolveInlinePrefab } from 'react-three-game/core';
import { finitePositive, STREAMING_DEFAULTS, type PrefabStreamingOptions } from './streamingOptions';

export interface PrefabChunk {
    id: string;
    bounds: Box3[];
    drawBounds: Box3;
    cullable: boolean;
    document: PrefabState;
}
export interface PrefabPlan {
    chunks: PrefabChunk[];
    resident: PrefabState;
    residentStatic: boolean;
    materials: ReadonlyMap<string, PrefabMaterial>;
}
export interface PlanRuntime {
    getPrefab(path: string): PrefabState | null;
    getModel?(path: string): Object3D | null;
    lookup?: typeof getComponent;
}

// Conservative bounds without allocating geometry buffers.
function primitiveBounds({ geometryType = 'box', args = [] }: { geometryType?: string; args?: number[] }) {
    const [a = 1, b = geometryType === 'torus' ? 0.4 : 1, c = 1] = args.map(Math.abs);
    const radius = Math.max(a, b);
    const half = new Vector3();
    switch (geometryType) {
        case 'sphere': half.setScalar(a); break;
        case 'plane': half.set(a / 2, b / 2, 0); break;
        case 'cylinder': half.set(radius, c / 2, radius); break;
        case 'torus': half.set(a + b, a + b, b); break;
        default: half.set(a / 2, b / 2, c / 2);
    }
    return new Box3(half.clone().negate(), half);
}

// Keep oversized surfaces such as the boulevard in coarser cells.
function cellKey(bounds: Box3, center: Vector3, leafSize: number) {
    let width = leafSize;
    for (let level = 0; ; level++, width *= 2) {
        const fits = (axis: 'x' | 'y' | 'z') => {
            const middle = (Math.floor(center[axis] / width) + 0.5) * width;
            return bounds.min[axis] >= middle - width && bounds.max[axis] <= middle + width;
        };
        if (fits('x') && fits('y') && fits('z')) return level + '/' + spatialCellKey(center, width);
        if (!Number.isFinite(width)) throw new Error('Invalid spatial bounds');
    }
}

// Keep one completed layout per immutable source. Plans that read external
// prefabs or models must observe the current assets on the next placement.
const completedPlans = new WeakMap<PrefabState, { key: string; plan: PrefabPlan }>();

const visualTypes = new Set(['Transform', 'Geometry', 'Material', 'Data', 'PrefabRef', 'Model']);
const fixedResidentTypes = new Set(['Fog', 'AmbientLight', 'PointLight', 'SpotLight', 'HemisphereLight']);
const residentTypes = new Set([...fixedResidentTypes, 'DiffuseLightProbe', 'DirectionalLight', 'Camera', 'Environment', 'Sky']);
/**
 * Partition immutable visual scenery without mounting Three objects. Transform
 * chains are retained (including shear) and references are expanded.
 * Unknown behavior keeps its complete document resident to preserve references.
 */
export async function createPrefabPlan(document: PrefabState, runtime: PlanRuntime,
    options: PrefabStreamingOptions = {}, basePath = '', signal?: AbortSignal,
    yieldWork: () => Promise<void> = yieldToFrame): Promise<PrefabPlan> {
    const lookup = runtime.lookup ?? getComponent;
    const cellSize = finitePositive(options.cellSize, STREAMING_DEFAULTS.cellSize);
    const limit = Math.max(8, Math.floor(finitePositive(options.maxNodesPerChunk, STREAMING_DEFAULTS.maxNodesPerChunk)));
    signal?.throwIfAborted();
    const key = JSON.stringify([cellSize, limit, getComponentRegistryVersion()]);
    let reusable = lookup === getComponent;
    const cached = reusable ? completedPlans.get(document) : undefined;
    if (cached?.key === key) return cached.plan;
    const chunks: PrefabChunk[] = [];
    const buckets = new Map<string, { part: number; roots: GameObject[]; nodes: Map<string, GameObject>; bounds: Box3[]; cullable: boolean }>();
    const center = new Vector3();
    // Mesh/material setup costs more than an empty transform group. Retain a
    // separate renderable cap when sharing ancestor paths frees node capacity.
    const rendererLimit = Math.max(1, Math.floor(limit / 2));
    // Synthetic resident IDs also disambiguate reference paths from authored IDs containing slashes.
    let residentIndex = 0;
    const residentId = (id: string) => `resident-${residentIndex++}/${id}`;
    const materials = new Map<string, PrefabMaterial>();
    const modelBounds = new Map<string, Box3>();
    const root: GameObject = { id: '__stream-root', components: Object.fromEntries(Object.entries(document.nodesById[document.rootId].components ?? {}).filter(([, c]) => c && lookup(c.type)?.scope === 'scene')), children: [] };
    let lastYield = performance.now(), visits = 0;
    const shouldYield = () => {
        signal?.throwIfAborted();
        return ++visits % 32 === 0 && performance.now() - lastYield >= 3;
    };
    const pause = async () => {
        await yieldWork();
        signal?.throwIfAborted();
        lastYield = performance.now();
    };
    const reference = (state: PrefabState, properties: Record<string, any>) => {
        if (properties.prefabId) return resolveInlinePrefab(state, properties.prefabId);
        reusable = false;
        const path = withBasePath(basePath, properties.url ?? '');
        const loaded = runtime.getPrefab(path);
        if (!loaded) throw new Error(`Prepared prefab reference is unavailable: ${path}`);
        return loaded;
    };
    // Check behavior across references before splitting anything. Never silently
    // turn off a script, collider, animation, or a cross-node gameplay reference.
    let residentStatic = true;
    const checked = new Set<PrefabState>();
    const checking = new Set<PrefabState>();
    const safe = async (state: PrefabState): Promise<boolean> => {
        if (checking.has(state)) throw new Error('Cyclic prefab reference while partitioning scenery.');
        if (checked.has(state)) return true;
        checking.add(state);
        for (const node of nodesInDocumentOrder(state)) {
            if (shouldYield()) await pause();
            let renderers = 0;
            for (const c of Object.values(node.components ?? {})) {
                if (!c) continue;
                if ((c.type === 'Geometry' || c.type === 'Model' || c.type === 'PrefabRef') && ++renderers > 1) return false;
                const definition = lookup(c.type);
                if (!definition || !isBuiltInComponent(definition)) return false;
                if (definition.scope === 'scene') {
                    if (c.type !== 'InstanceSettings') residentStatic = false;
                    continue;
                }
                if (!visualTypes.has(c.type)) {
                    if (!residentTypes.has(c.type)) return false;
                    if (!fixedResidentTypes.has(c.type)) residentStatic = false;
                }
                if (c.type === 'Geometry' && !Object.hasOwn(GEOMETRY_ARGS, c.properties.geometryType ?? 'box')) return false;
                if (c.type === 'Material' && c.properties.name && !materials.has(c.properties.name)) {
                    const definition = getMaterialDefinition(c.properties);
                    if (definition) materials.set(c.properties.name, definition);
                }
                if (c.type === 'Model' && c.properties.filename) {
                    reusable = false;
                    const { filename } = c.properties;
                    if (modelBounds.has(filename)) continue;
                    const model = runtime.getModel?.(withBasePath(basePath, filename));
                    if (!model || model.animations.length) return false;
                    let dynamic = false;
                    model.traverse(object => { if ('isSkinnedMesh' in object || 'isLight' in object || 'isCamera' in object) dynamic = true; });
                    if (dynamic) return false;
                    const box = new Box3().setFromObject(model);
                    if (box.isEmpty()) box.expandByPoint(new Vector3());
                    modelBounds.set(filename, box);
                }
                if (c.type === 'PrefabRef' && (c.properties.url || c.properties.prefabId) && !await safe(reference(state, c.properties))) return false;
            }
        }
        checking.delete(state); checked.add(state);
        return true;
    };
    if (!await safe(document)) return { chunks, resident: document, residentStatic: false, materials: new Map() };
    const flush = (key: string) => {
        const bucket = buckets.get(key)!;
        const { roots, nodes, bounds, cullable } = bucket;
        const id = `${key}/${bucket.part++}`;
        let rootId = `__cell/${id}`;
        while (nodes.has(rootId)) rootId += '/root';
        const document = normalizePrefab({ root: { id: rootId, children: roots } });
        const drawBounds = bounds.reduce((union, box) => union.union(box), new Box3());
        chunks.push({ id, document, bounds, drawBounds, cullable });
        bucket.roots = []; nodes.clear(); bucket.bounds = []; bucket.cullable = true;
    };
    const visit = async (state: PrefabState, id: string, ancestors: GameObject[], parent: Matrix4, prefix: string,
        pinned = false): Promise<GameObject | undefined> => {
        if (shouldYield()) await pause();
        const node = state.nodesById[id];
        if (!node || (!pinned && (node.disabled || node.hidden))) return;
        const inCapture = pinned;
        const scopedId = prefix + id;
        const inherited: Record<string, ComponentData> = {};
        const local: Record<string, ComponentData> = {};
        let residents: Record<string, ComponentData> | undefined;
        let transform, geometry, model, external;
        for (const [key, c] of Object.entries(node.components ?? {})) {
            if (!c) continue;
            const { type, properties } = c;
            if (type === 'PrefabRef') {
                if (properties.url || properties.prefabId) external = reference(state, properties);
                continue;
            }
            if (residentTypes.has(type)) {
                (residents ??= {})[key] = c;
                // Wrappers such as Environment keep their complete capture subtree.
                if (lookup(type)?.slot !== 'leaf') pinned = true;
            } else if (!visualTypes.has(type)) continue; // Scene settings live on the root.
            if (type === 'Transform' || type === 'Data') inherited[key] = c;
            if (type === 'Transform') transform = properties;
            if (type === 'Geometry') geometry = properties;
            if (type === 'Model') model = properties;
            // Material definitions belong to the placement, independent of cell order.
            const { name, attach } = properties;
            local[key] = type === 'Material' && name
                ? { ...c, properties: attach === undefined ? { name } : { name, attach } } : c;
        }
        if (!inCapture && geometry?.visible === false) return;
        const world = transform ? composeTransform(transform.position, transform.rotation, transform.scale).premultiply(parent) : parent;
        const shell = { id: scopedId, name: node.name, components: inherited };
        const box = !pinned && (geometry ? primitiveBounds(geometry) :
            model && model.visible !== false && modelBounds.get(model.filename)?.clone());
        if (box) {
            if (model?.repeat) {
                for (const { axis, count, offset } of normalizeRepeatAxes(model.repeatAxes)) {
                    const end = (count - 1) * offset;
                    box.min[axis] += Math.min(0, end);
                    box.max[axis] += Math.max(0, end);
                }
            }
            box.applyMatrix4(world);
            const key = cellKey(box, box.getCenter(center), cellSize);
            let bucket = buckets.get(key);
            if (!bucket) buckets.set(key, bucket = { part: 0, roots: [], nodes: new Map(), bounds: [], cullable: true });
            const { nodes } = bucket;
            for (const field in residents) delete local[field];
            const chain = [...ancestors, { ...shell, components: local }];
            let cost = 0;
            for (const part of chain) if (!nodes.has(part.id)) cost++;
            if (nodes.size && (nodes.size + cost + 1 > limit || bucket.bounds.length >= rendererLimit)) flush(key);
            if (model || geometry?.frustumCulled === false) bucket.cullable = false;
            let siblings = bucket.roots;
            for (let index = 0; index < chain.length; index++) {
                const part = chain[index];
                let shared = nodes.get(part.id);
                if (!shared) {
                    shared = { ...part, children: [] };
                    nodes.set(part.id, shared); siblings.push(shared);
                } else if (index === chain.length - 1) {
                    // This path may already be an ancestor shell of another mesh.
                    shared.components = part.components;
                }
                siblings = shared.children!;
            }
            bucket.bounds.push(box);
        }
        const next = pinned ? ancestors : [...ancestors, shell];
        const children: GameObject[] = [];
        const referenced = external && await visit(external, external.rootId, next, world, scopedId + '/', pinned);
        if (referenced && !pinned) children.push(referenced);
        for (const childId of state.childIdsById[id] ?? []) {
            const child = await visit(state, childId, next, world, prefix, pinned);
            if (child) children.push(child);
        }
        if (referenced && pinned) children.push(referenced);
        if (pinned) return { ...node, packed: undefined, id: residentId(scopedId), components: local, children };
        if (children.length || residents) {
            return { ...shell, id: residentId(scopedId), components: { ...inherited, ...residents }, children };
        }
    };
    const residentRoot = await visit(document, document.rootId, [], new Matrix4(), '');
    for (const key of buckets.keys()) { if (shouldYield()) await pause(); flush(key); }
    signal?.throwIfAborted();
    if (residentRoot) root.children = [residentRoot];
    const plan = { chunks, resident: chunks.length ? normalizePrefab({ root }) : document, residentStatic, materials };
    if (reusable && chunks.length) completedPlans.set(document, { key, plan });
    return plan;
}
