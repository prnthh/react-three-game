import { collectMaterialDefinitions, denormalizePrefab, normalizePrefab } from '../../src/core/prefab.ts';
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { createPrefabStore } from "../../src/core/prefabStore.ts";
import { createPrefabHistory } from '../../src/core/prefabHistory.ts';
import { createPrefabDocumentApi } from '../../src/core/prefabDocumentApi.ts';

const tick = () => new Promise(resolve => queueMicrotask(resolve));
const fixture = () => {
    const store = createPrefabStore({ root: { id: 'root' } });
    const history = createPrefabHistory(store);
    const disconnect = history.connect();
    const api = createPrefabDocumentApi(store);
    return { store, history, disconnect, api };
};

test('group drops preserve hierarchy order, reject cycles and undo together', async () => {
    const { store, history, disconnect, api } = fixture();
    api.add({ id: 'a', children: [{ id: 'leaf' }] });
    api.add({ id: 'b' });
    api.add({ id: 'destination', children: [{ id: 'marker' }] });
    await tick();
    const group = ['b', 'leaf', 'a'];
    const before = store.getState();
    api.move(group, 'leaf', 'inside');
    assert.equal(store.getState(), before);

    api.move(group, 'marker', 'before');
    assert.deepEqual(store.getState().childIdsById.destination, ['a', 'b', 'marker']);
    assert.equal(store.getState().parentIdById.leaf, 'a');
    history.undo();
    assert.deepEqual(store.getState().childIdsById.root, ['a', 'b', 'destination']);
    api.move(group, 'destination', 'inside');
    assert.deepEqual(store.getState().childIdsById.destination, ['marker', 'a', 'b']);
    disconnect();
});

test('API and direct store edits use the same undo history, including synchronous multi-action edits', async () => {
    const { store, history, disconnect, api } = fixture();
    api.add({ id: 'child', components: { material: { type: 'Material', properties: { name: 'concrete', color: '#888' } } } });
    await tick();
    api.update('child', node => ({ ...node, name: 'renamed' }));
    history.undo(); // flush pending edits before undoing
    assert.equal(api.get('child').name, undefined);
    history.undo();
    assert.equal(api.get('child'), null);
    assert.equal(api.getMaterial('concrete'), null);
    assert.deepEqual(history.getSnapshot(), { canUndo: false, canRedo: true });
    history.redo();
    assert.ok(api.get('child'));
    assert.equal(api.getMaterial('concrete').color, '#888');
    await tick();
    assert.equal(history.getSnapshot().canRedo, true, 'undo/redo never record themselves');
    disconnect();
});

test('new edits discard redo; loading clears pending history; play edits are not recorded', async () => {
    const { history, disconnect, api } = fixture();
    api.add({ id: 'a' });
    await tick();
    api.add({ id: 'b' });
    await tick();
    history.undo();
    api.add({ id: 'c' });
    await tick();
    assert.equal(history.getSnapshot().canRedo, false);
    history.setEnabled(false);
    api.update('c', node => ({ ...node, name: 'runtime' }));
    await tick();
    history.undo();
    assert.equal(api.get('c'), null);
    api.replace({ root: { id: 'loaded' } });
    history.clear();
    await tick();
    assert.deepEqual(history.getSnapshot(), { canUndo: false, canRedo: false });
    disconnect();
});

test('a document batch publishes once, supports dependent edits, and preserves undo snapshots', () => {
    const { store, api, history, disconnect } = fixture();
    const before = store.getState();
    let notifications = 0;
    store.subscribe(() => notifications++);
    api.batch(() => {
        api.add({ id: 'group', components: { material: { type: 'Material', properties: { name: 'paint', color: '#fff' } } } });
        api.batch(() => api.add({ id: 'child' }, 'group'));
        assert.ok(api.get('child'), 'reads see preceding edits');
        api.update('group', node => ({ ...node, components: { ...node.components, material: { ...node.components.material, properties: { ...node.components.material.properties, color: '#000' } } } }));
        api.update('child', node => ({ ...node, name: 'updated' }));
        assert.equal(notifications, 0);
    });
    assert.equal(notifications, 1);
    assert.equal(before.nodesById.child, undefined);
    assert.deepEqual(before.childIdsById.root, []);
    assert.equal(before.materials.paint, undefined);
    const committed = store.getState();
    assert.equal(committed.materials.paint.color, '#000');
    api.batch(() => {
        api.move('child', 'root', 'inside');
        api.remove('group');
    });
    assert.deepEqual(committed.childIdsById.group, ['child']);
    assert.equal(committed.parentIdById.child, 'group');
    assert.ok(committed.nodesById.group);
    history.undo();
    assert.equal(api.get('group'), null);
    history.redo();
    assert.equal(api.get('child').name, 'updated');
    disconnect();
});

test('failed and empty document batches do not publish or modify committed state', () => {
    const { store, api, disconnect } = fixture();
    const before = store.getState();
    let notifications = 0;
    store.subscribe(() => notifications++);
    assert.throws(() => api.batch(() => {
        api.add({ id: 'child', components: { material: { type: 'Material', properties: { name: 'paint', color: '#fff' } } } });
        throw new Error('abort');
    }), /abort/);
    api.batch(() => {});
    assert.equal(store.getState(), before);
    assert.equal(api.get('child'), null);
    assert.equal(api.getMaterial('paint'), null);
    assert.equal(notifications, 0);
    api.add({ id: 'next' });
    assert.equal(notifications, 1, 'subsequent individual edits still publish immediately');
    disconnect();
});

describe('Document edits', () => {

    const makeStore = () => createPrefabStore({ root: { id: 'root', children: [
        { id: 'a', children: [{ id: 'leaf' }] }, { id: 'b' },
    ] } });

    test('property edits preserve unrelated references and reject hierarchy changes', () => {
        const store = makeStore();
        const before = store.getState();
        before.updateNode('a', node => ({ ...node, name: 'edited' }));
        const after = store.getState();
        assert.notEqual(after.nodesById.a, before.nodesById.a);
        assert.equal(after.nodesById.b, before.nodesById.b);
        assert.equal(after.childIdsById, before.childIdsById);
        assert.equal(after.parentIdById, before.parentIdById);
        assert.throws(() => after.updateNode('a', node => ({ ...node, id: 'renamed' })), /hierarchy actions/);
        assert.throws(() => after.updateNode('a', node => ({ ...node, children: [] })), /hierarchy actions/);
        assert.equal(store.getState(), after);
    });

    test('hierarchy actions keep parent and child indexes consistent', () => {
        const store = makeStore();
        const api = store.getState();
        api.moveNode('a', 'leaf', 'inside');
        assert.equal(store.getState(), api, 'cycles are ignored');
        api.moveNode('leaf', 'b', 'inside');
        assert.deepEqual(store.getState().childIdsById.a, []);
        assert.deepEqual(store.getState().childIdsById.b, ['leaf']);
        assert.equal(store.getState().parentIdById.leaf, 'b');
        const copy = api.duplicateNode('b');
        const copiedLeaf = store.getState().childIdsById[copy][0];
        assert.notEqual(copiedLeaf, 'leaf');
        assert.equal(store.getState().parentIdById[copiedLeaf], copy);
        api.deleteNode(copy);
        assert.equal(store.getState().nodesById[copiedLeaf], undefined);
        api.replaceNode('b', { id: 'replacement', children: [{ id: 'new-leaf' }] });
        assert.deepEqual(store.getState().childIdsById.root, ['a', 'replacement']);
        assert.equal(store.getState().nodesById.leaf, undefined);
        assert.equal(store.getState().parentIdById['new-leaf'], 'replacement');
        const before = store.getState();
        assert.throws(() => api.addChild('root', { id: 'a' }), /Duplicate/);
        assert.equal(store.getState(), before, 'failed insertion leaves the document unchanged');
        api.replaceNode('root', { id: 'new-root' });
        assert.equal(store.getState().rootId, 'new-root');
        assert.deepEqual(Object.keys(store.getState().nodesById), ['new-root']);
    });
});

test('restoring a document replaces its records and removes deleted nodes', () => {
    const store = createPrefabStore({ root: { id: 'root', children: [{ id: 'a' }, { id: 'b' }] } });
    store.getState().restoreState(normalizePrefab({ root: { id: 'root', children: [{ id: 'b', name: 'updated' }] } }));
    assert.equal(store.getState().nodesById.a, undefined);
    assert.equal(store.getState().nodesById.b.name, 'updated');
    assert.deepEqual(store.getState().childIdsById.root, ['b']);
});

test('attached references leave the first authored material settings in control', () => {
    const children = [{ attach: 'material-0' }, { opacity: 0, depthWrite: false }, { opacity: 1 }]
        .map((properties, i) => ({ id: String(i), components: {
            paint: { type: 'Material', properties: { name: 'glass', ...properties } },
        } }));
    assert.deepEqual(normalizePrefab({ root: { id: 'world', children } }).materials.glass, { opacity: 0, depthWrite: false });
});

test('material indexing reads current authored values even when component identity is reused', () => {
    const component = { type: 'Material', properties: { name: 'paint', color: '#ff0000' } };
    const nodes = { owner: { id: 'owner', components: { material: component } } };
    const tree = { rootId: 'owner', nodesById: nodes, childIdsById: { owner: [] } };
    const first = collectMaterialDefinitions(tree).paint;
    assert.equal(first.color, '#ff0000');
    component.properties.color = "#0000ff";
    assert.equal(collectMaterialDefinitions(tree).paint.color, "#0000ff");
    assert.equal(first.color, "#ff0000");
    nodes.owner.components.material = { ...component, properties: { ...component.properties, color: '#00ff00' } };
    assert.equal(collectMaterialDefinitions(tree).paint.color, '#00ff00');
});

test('material indexing preserves first-definition precedence across edits', () => {
    const store = createPrefabStore({ root: { id: 'root', children: [
        { id: 'reference', components: { material: { type: 'Material', properties: { name: 'paint' } } } },
        { id: 'owner', components: { material: { type: 'Material', properties: { name: 'paint', color: '#ff0000', normalScale: [1, 1] } } } },
        { id: 'fallback', components: { material: { type: 'Material', properties: { name: 'paint', color: '#0000ff' } } } },
        { id: 'other', components: { material: { type: 'Material', properties: { name: 'other', color: '#ffffff' } } } },
    ] } });
    const before = store.getState();
    assert.equal(before.materials.paint.color, '#ff0000');
    before.updateNode('owner', node => ({ ...node, components: { material: {
        type: 'Material', properties: { name: 'paint', color: '#00ff00' },
    } } }));
    assert.equal(store.getState().materials.paint.color, '#00ff00');
    assert.equal(before.materials.paint.color, '#ff0000', 'committed snapshots remain unchanged');
    assert.deepEqual(store.getState().materials.other, before.materials.other);
    before.deleteNode('owner');
    assert.equal(store.getState().materials.paint.color, '#0000ff');
    before.deleteNode('fallback');
    assert.equal(store.getState().materials.paint, undefined);
});

test('snapshot replacement keeps unchanged indexes and restores the original packed document on undo', () => {
    const data = { root: { id: 'root', children: [
        { id: 'packed', packed: true, components: { paint: { type: 'Material', properties: { name: 'wall', color: 'red' } } } },
        { id: 'env' },
    ] } };
    const store = createPrefabStore(structuredClone(data));
    const initial = store.getState();
    const history = createPrefabHistory(store);
    const disconnect = history.connect();
    data.root.children[1].name = 'sunset';
    history.transaction(() => initial.replacePrefab(structuredClone(data)));
    assert.equal(store.getState().prefabs, initial.prefabs);
    assert.equal(store.getState().materials, initial.materials);
    data.root.children[0].components.paint.properties.color = 'blue';
    const next = normalizePrefab(data);
    history.transaction(() => initial.replacePrefab(next));
    assert.equal(store.getState().prefabs, next.prefabs);
    assert.equal(store.getState().materials.wall.color, 'blue');
    history.undo();
    assert.equal(store.getState().prefabs, initial.prefabs);
    assert.equal(store.getState().materials.wall.color, 'red');
    assert.equal(store.getState().nodesById.env.name, 'sunset');
    disconnect();
});

test('unrelated edits leave definition subscribers idle and packed edits reach surviving copies', () => {
    const store = createPrefabStore({ root: { id: 'root', children: [
        { id: 'owner', packed: true, children: [{ id: 'part' }] },
        { id: 'copy', components: { ref: { type: 'PrefabRef', properties: { prefabId: 'owner' } } } },
        { id: 'env', components: { paint: { type: 'Material', properties: { name: 'wall', color: 'red' } } } },
    ] } });
    const { updateNode, deleteNode, batch } = store.getState();
    let notifications = 0;
    store.subscribe(s => s.materials, () => notifications++);
    store.subscribe(s => s.prefabs, () => notifications++);
    const rename = node => ({ ...node, name: 'updated' });
    updateNode('env', rename);
    batch(() => updateNode('env', node => ({ ...node, hidden: true })));
    assert.equal(notifications, 0);

    batch(() => {
        updateNode('part', rename);
        deleteNode('owner');
    });
    const { nodesById, childIdsById, prefabs } = store.getState();
    assert.deepEqual(childIdsById.copy, ['owner']);
    assert.equal(nodesById.owner.packed, true);
    assert.equal(prefabs.owner.root.children[0].name, 'updated');
});

test('nested packed definitions match a fresh JSON load after hierarchy edits', () => {
    const store = createPrefabStore({ root: { id: 'root', children: [
        { id: 'outer', packed: true, children: [{ id: 'inner', packed: true }] },
        { id: 'other', packed: true }, { id: 'untouched', packed: true },
    ] } });
    const initial = store.getState();
    const check = () => {
        const current = store.getState();
        const rebuilt = normalizePrefab(denormalizePrefab(current));
        assert.deepEqual(current.prefabs, rebuilt.prefabs);
        assert.equal(current.prefabs.untouched, initial.prefabs.untouched);
    };
    initial.addChild('inner', { id: 'group', children: [{ id: 'nested', packed: true }] });
    check();
    initial.moveNode('group', 'other', 'inside');
    check();
    initial.replaceNode('group', { id: 'new', packed: true });
    check();
    initial.batch(() => {
        initial.addChild('inner', { id: 'a' });
        initial.addChild('inner', { id: 'b' });
        initial.moveNode(['a', 'b'], 'new', 'before');
        initial.deleteNode('new');
    });
    check();
    assert.deepEqual(store.getState().childIdsById.other, ['a', 'b']);
    assert.deepEqual(initial.childIdsById.inner, []);
});
