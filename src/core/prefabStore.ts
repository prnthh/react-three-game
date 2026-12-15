import { subscribeWithSelector } from "zustand/middleware";
import { createStore } from "zustand/vanilla";

import { GameObject, Prefab } from "./types.js";
import {
    collectMaterialDefinitions,
    collectPackedPrefabs,
    cloneSubtree,
    denormalizePrefab,
    insertSubtree,
    isDescendant,
    normalizePrefab,
    samePrefabValue,
    PrefabState,
    PrefabGraph,
    PrefabNodeRecord,
} from "./prefab.js";

export interface PrefabStoreState extends PrefabState {
    /** Synchronous edits publish once; an uncaught error rolls back the batch. */
    batch: (action: () => void) => void;
    replacePrefab: (prefab: Prefab | PrefabState) => void;
    restoreState: (snapshot: PrefabState) => void;
    updateNode: (id: string, update: (node: PrefabNodeRecord) => PrefabNodeRecord) => void;
    replaceNode: (id: string, node: GameObject) => void;
    addChild: (parentId: string, node: GameObject) => void;
    deleteNode: (id: string) => void;
    duplicateNode: (id: string) => string | null;
    moveNode: (draggedId: string | readonly string[], targetId: string, position: "before" | "inside") => void;
}

export type PrefabStoreApi = ReturnType<typeof createPrefabStore>;

// A nested edit changes every packed ancestor, including outer reusable subtrees.
function packedAncestors(state: PrefabState, ...ids: (string | null)[]) {
    const owners = new Set<string>();
    for (let id of ids) {
        while (id) {
            if (state.nodesById[id].packed) owners.add(id);
            id = state.parentIdById[id];
        }
    }
    return owners;
}

function removeSubtreeFromGraph(id: string, graph: PrefabGraph, owners: Set<string>) {
    for (const child of graph.childIdsById[id]) removeSubtreeFromGraph(child, graph, owners);
    if (graph.nodesById[id].packed) owners.add(id);
    delete graph.nodesById[id];
    delete graph.childIdsById[id];
    delete graph.parentIdById[id];
}

function namedMaterials(node: PrefabNodeRecord) {
    return Object.values(node.components ?? {}).filter(c => c?.type === 'Material' && c.properties.name);
}

// Keep selector identities when a fresh JSON snapshot changes only some records.
function reuseRecords<T>(before: Record<string, T>, next: Record<string, T>) {
    if (before === next) return before;
    const keys = Object.keys(next);
    let shared = 0;
    const result = { ...next };
    for (const id of keys) {
        if (!samePrefabValue(before[id], next[id])) continue;
        result[id] = before[id];
        shared++;
    }
    if (shared === keys.length && shared === Object.keys(before).length) return before;
    return shared ? result : next;
}

export function createPrefabStore(prefab: Prefab | PrefabState) {
    const initialState = 'nodesById' in prefab ? prefab : normalizePrefab(prefab);
    let draft: PrefabStoreState | null = null;
    let owned = new WeakSet<object>();
    // Copy each container once per batch instead of once per edit. Only those
    // batch-owned copies may be mutated; undo snapshots stay immutable.
    function writable<T extends object>(value: T): T {
        if (draft && owned.has(value)) return value;
        const copy = (Array.isArray(value) ? [...value] : { ...value }) as T;
        if (draft) owned.add(copy);
        return copy;
    }
    const cloneGraphState = (state: PrefabStoreState) => ({
        nodesById: writable(state.nodesById),
        childIdsById: writable(state.childIdsById),
        parentIdById: writable(state.parentIdById),
    });
    const store = createStore<PrefabStoreState>()(subscribeWithSelector((publish, read) => {
        const get = () => draft ?? read();
        let materialsDirty = false;
        const apply = (patch: Partial<PrefabStoreState>) => {
            if (draft) {
                materialsDirty ||= !patch.materials;
                draft = { ...draft, ...patch };
                return;
            }
            if (!patch.materials) {
                const before = read();
                patch.materials = reuseRecords(before.materials, collectMaterialDefinitions({ ...before, ...patch }));
            }
            publish(patch);
        };
        const updateDefinitions = (patch: Partial<PrefabStoreState>, owners: Set<string>) => {
            if (!owners.size) return apply(patch);
            const before = get();
            const next = { ...before, ...patch };
            const prefabs = collectPackedPrefabs(next, owners, before.prefabs);
            // When an owner is removed or unpacked, move its data to a surviving user.
            if (before.prefabs && [...owners].some(id => before.prefabs?.[id] && !prefabs?.[id])) {
                const missing = Object.values(next.nodesById).some(node => Object.values(node.components ?? {}).some(component =>
                    component?.type === 'PrefabRef' && component.properties.prefabId
                    && !prefabs?.[component.properties.prefabId] && before.prefabs?.[component.properties.prefabId]));
                if (missing) return apply(normalizePrefab(denormalizePrefab({ ...next, prefabs: { ...before.prefabs, ...prefabs } })));
            }
            apply({ ...patch, prefabs });
        };
        const insert = (parentId: string, node: GameObject, after?: string) => {
            const state = get();
            if (!state.nodesById[parentId]) return;
            const owners = packedAncestors(state, parentId);
            const next = cloneGraphState(state);
            insertSubtree(node, parentId, next, owners);
            const siblings = writable(next.childIdsById[parentId]);
            if (after === undefined) siblings.push(node.id);
            else siblings.splice(siblings.indexOf(after) + 1, 0, node.id);
            next.childIdsById[parentId] = siblings;
            updateDefinitions(next, owners);
        };
        const replace = (id: string, node?: GameObject) => {
            const state = get();
            if (!state.nodesById[id] || (!node && id === state.rootId)) return;
            const parent = state.parentIdById[id];
            const owners = packedAncestors(state, parent);
            const next = cloneGraphState(state);
            removeSubtreeFromGraph(id, next, owners);
            if (node) insertSubtree(node, parent, next, owners);
            if (parent) {
                const siblings = writable(next.childIdsById[parent]);
                const index = siblings.indexOf(id);
                if (node) siblings[index] = node.id;
                else siblings.splice(index, 1);
                next.childIdsById[parent] = siblings;
            }
            updateDefinitions({ ...next, rootId: parent ? state.rootId : node!.id }, owners);
        };
        return ({
            ...initialState,
            batch: (action) => {
                if (draft) { action(); return; } // Nested batches join the outer transaction.
                const before = read();
                draft = before;
                materialsDirty = false;
                owned = new WeakSet();
                let next: PrefabStoreState;
                try {
                    const result: unknown = action();
                    if (result && typeof (result as PromiseLike<unknown>).then === 'function') {
                        throw new Error("Scene batches must be synchronous.");
                    }
                    next = draft;
                } finally {
                    draft = null;
                    owned = new WeakSet();
                }
                if (next !== before) apply(materialsDirty ? { ...next, materials: undefined } : next);
            },
            replacePrefab: (nextPrefab) => {
                const next = 'nodesById' in nextPrefab ? nextPrefab : normalizePrefab(nextPrefab);
                const before = get();
                before.restoreState({
                    ...next,
                    nodesById: reuseRecords(before.nodesById, next.nodesById),
                    childIdsById: reuseRecords(before.childIdsById, next.childIdsById),
                    prefabs: before.prefabs && next.prefabs ? reuseRecords(before.prefabs, next.prefabs) : next.prefabs,
                    materials: reuseRecords(before.materials, next.materials),
                });
            },
            restoreState: ({ prefabId, prefabName, prefabs, materials, rootId, nodesById, childIdsById, parentIdById }) =>
                apply({ prefabId, prefabName, prefabs, materials, rootId, nodesById, childIdsById, parentIdById }),
            updateNode: (id, update) => {
                const state = get();
                const node = state.nodesById[id];
                if (!node) return;

                const nextNode = update(node);
                if (nextNode.id !== id || 'children' in nextNode) {
                    throw new Error("updateNode changes node properties only; use hierarchy actions to replace or move nodes");
                }
                if (nextNode === node) return;

                const owners = packedAncestors(state, id);
                if (nextNode.packed) owners.add(id);
                const nodesById = writable(state.nodesById);
                nodesById[id] = nextNode;
                const unchanged = node.components === nextNode.components || samePrefabValue(namedMaterials(node), namedMaterials(nextNode));
                const patch = unchanged ? { nodesById, materials: state.materials } : { nodesById };
                updateDefinitions(patch, owners);
            },
            replaceNode: replace,
            addChild: insert,
            deleteNode: id => replace(id),
            duplicateNode: (id) => {
                const state = get();
                if (id === state.rootId || !state.nodesById[id]) return null;

                const parentId = state.parentIdById[id];
                if (!parentId) return null;

                const copy = cloneSubtree(state, id);
                insert(parentId, copy, id);
                return copy.id;
            },
            moveNode: (draggedId, targetId, position) => {
                const state = get();
                const ids = new Set(typeof draggedId === "string" ? [draggedId] : draggedId);
                if (!ids.size || !state.nodesById[targetId] || ids.has(state.rootId)) return;
                for (const id of ids) {
                    if (!state.nodesById[id] || isDescendant(targetId, id, state.parentIdById)) return;
                }
                const destination = position === "inside" ? targetId : state.parentIdById[targetId];
                if (!destination) return;

                // Move selected subtrees in hierarchy order, keeping nested selections together.
                const roots: string[] = [];
                const visit = (id: string) => {
                    if (ids.has(id)) roots.push(id);
                    else for (const child of state.childIdsById[id] ?? []) visit(child);
                };
                if (ids.size === 1) roots.push(...ids);
                else visit(state.rootId);

                const nextChildIdsById = writable(state.childIdsById);
                const nextParentIdById = writable(state.parentIdById);
                const parents = new Set(roots.map(id => state.parentIdById[id]!));
                const owners = packedAncestors(state, destination, ...parents);
                for (const parent of parents) {
                    const siblings = state.childIdsById[parent];
                    if (roots.length === 1) {
                        nextChildIdsById[parent] = writable(siblings);
                        nextChildIdsById[parent].splice(siblings.indexOf(roots[0]), 1);
                    } else nextChildIdsById[parent] = siblings.filter(id => !ids.has(id));
                }
                const children = writable(nextChildIdsById[destination]);
                const index = position === "inside" ? children.length : children.indexOf(targetId);
                children.splice(index, 0, ...roots);
                nextChildIdsById[destination] = children;
                for (const id of roots) nextParentIdById[id] = destination;

                updateDefinitions({
                    childIdsById: nextChildIdsById,
                    parentIdById: nextParentIdById,
                }, owners);
            },
        });
    }));
    const read = store.getState;
    store.getState = () => draft ?? read();
    return store;
}
