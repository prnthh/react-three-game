import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement as h } from 'react';
import { createRoot, extend } from '@react-three/fiber';
import { Color, Group, Mesh } from 'three';
import { PrefabRoot, registerBuiltInComponents } from '../../src/viewer/index.ts';
import { createPrefabStore } from '../../src/core/prefabStore.ts';
import { denormalizePrefab } from '../../src/core/prefab.ts';
import { SceneRuntime } from '../../src/runtime/SceneRuntime.tsx';

registerBuiltInComponents();
extend({ Group, Mesh });
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
const box = (id, properties) => ({ id, name: id, components: {
    geometry: { type: 'Geometry', properties: { instanced: false } },
    material: { type: 'Material', properties },
} });
const document = (id, children) => createPrefabStore({ root: { id, children } });

async function host(t) {
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ gl: { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });
    return root;
}
function mesh(scene, name) {
    const node = scene.getObjectByName(name);
    let result;
    node.traverse(object => { if (object.isMesh) result = object; });
    return result;
}

test('ID references resolve across loaded prefabs, follow edits, and empty on definition unload', async t => {
    const root = await host(t);
    const references = document('references', [box('reference', { name: 'paint' }), box('unrelated', { name: 'unknown' })]);
    const definitions = document('definitions', [box('owner', { name: 'paint', color: '#ff0000' })]);
    let state;
    const render = async loaded => act(async () => {
        state = root.render(h(SceneRuntime, null,
            h(PrefabRoot, { key: 'references', store: references }),
            loaded && h(PrefabRoot, { key: 'definitions', store: definitions })));
    });
    await render(false);
    const scene = state.getState().scene;
    const reference = mesh(scene, 'reference');
    assert.equal(reference.material.visible, false);
    await render(true);
    assert.equal(reference.material.visible, true);
    assert.equal(reference.material, mesh(scene, 'owner').material);
    assert.ok(reference.material.color.equals(new Color('#ff0000')));
    assert.equal(mesh(scene, 'unrelated').material.visible, false);
    await act(async () => definitions.getState().updateNode('owner', node => ({ ...node, components: { ...node.components,
        material: { type: 'Material', properties: { name: 'paint', color: '#00ff00' } },
    } })));
    assert.ok(reference.material.color.equals(new Color('#00ff00')));
    assert.equal(reference.material, mesh(scene, 'owner').material);
    await render(false);
    assert.equal(reference.material.visible, false);
    await render(true);
    assert.ok(reference.material.color.equals(new Color('#00ff00')));
    const saved = denormalizePrefab(definitions.getState());
    assert.equal(saved.materials, undefined);
    assert.equal(saved.root.children[0].components.material.properties.color, '#00ff00');
    assert.deepEqual(denormalizePrefab(references.getState()).root.children[0].components.material.properties, { name: 'paint' });
});

test('separate scene runtimes do not share material IDs, and explicit defaults remain definitions', async t => {
    const root = await host(t);
    const owner = document('a', [box('white-owner', { name: 'paint', materialType: 'standard', color: '#ffffff' })]);
    const reference = document('b', [box('isolated', { name: 'paint' })]);
    let state;
    await act(async () => { state = root.render(h(GroupComponent)); });
    function GroupComponent() { return h('group', null, h(PrefabRoot, { store: owner }), h(PrefabRoot, { store: reference })); }
    assert.equal(mesh(state.getState().scene, 'white-owner').material.visible, true);
    assert.equal(mesh(state.getState().scene, 'isolated').material.visible, false);
    const saved = denormalizePrefab(owner.getState());
    assert.equal(saved.root.children[0].components.material.properties.materialType, 'standard');
    assert.equal(saved.root.children[0].components.material.properties.color, '#ffffff');
});

test('the first live definition retains ownership across edits', async t => {
    const root = await host(t);
    const store = document('root', [
        box('owner', { name: 'metal', metalness: 1, roughness: 0.2 }),
        box('duplicate', { name: 'metal', metalness: 0, roughness: 1 }),
        box('reference', { name: 'metal' }),
    ]);
    let state;
    await act(async () => { state = root.render(h(PrefabRoot, { store })); });
    const scene = state.getState().scene;
    await act(async () => store.getState().updateNode('duplicate', node => ({ ...node, components: {
        ...node.components, material: { ...node.components.material, properties: { ...node.components.material.properties, metalness: 0.6 } },
    } })));
    for (const id of ['owner', 'duplicate', 'reference']) assert.equal(mesh(scene, id).material.metalness, 1);
    for (const metalness of [0.8, 0.4, 1]) {
        await act(async () => store.getState().updateNode('owner', node => ({ ...node, components: {
            ...node.components, material: { ...node.components.material, properties: { ...node.components.material.properties, materialType: 'standard', metalness, roughness: 0.2 } },
        } })));
        for (const id of ['owner', 'duplicate', 'reference']) {
            assert.equal(mesh(scene, id).material.metalness, metalness);
            assert.equal(mesh(scene, id).material, mesh(scene, 'owner').material);
        }
    }
    await act(async () => store.getState().deleteNode('owner'));
    assert.equal(mesh(scene, 'reference').material.metalness, 0.6);
});

test('UI and command duplicates keep material references and attachment without copying definitions', async () => {
    const { evaluateSceneCommands } = await import('../../src/core/sceneCommands.ts');
    const original = box('owner', { name: 'paint', materialType: 'standard', metalness: 0.8, attach: 'material-0' });
    original.children = [box('child', { name: 'paint', color: '#ff0000' })];
    const prefab = { root: { id: 'root', children: [original] } };
    const store = createPrefabStore(prefab);
    const copyId = store.getState().duplicateNode('owner');
    const commandCopy = evaluateSceneCommands(prefab, { commands: [{ op: 'duplicate', id: 'owner', newId: 'copy' }] }).prefab.root.children.find(node => node.id === 'copy');
    for (const copy of [denormalizePrefab(store.getState()).root.children.find(node => node.id === copyId), commandCopy]) {
        assert.deepEqual(copy.components.material.properties, { name: 'paint', attach: 'material-0' });
        assert.deepEqual(copy.children[0].components.material.properties, { name: 'paint' });
    }
    assert.equal(store.getState().materials.paint.metalness, 0.8);
    assert.equal(original.components.material.properties.metalness, 0.8);
});

test('renaming a material component only changes that node', () => {
    const store = document('root', [box('owner', { name: 'metal', metalness: 1 }), box('ref', { name: 'metal' }), box('other', { name: 'wood', color: '#884422' })]);
    let updates = 0;
    store.subscribe(() => updates++);
    store.getState().updateNode('owner', node => ({ ...node, components: {
        ...node.components, material: { ...node.components.material, properties: { ...node.components.material.properties, name: 'steel', metalness: 0.9 } },
    } }));
    assert.equal(updates, 1);
    assert.equal(store.getState().nodesById.ref.components.material.properties.name, 'metal');
    assert.equal(store.getState().materials.metal, undefined);
    assert.equal(store.getState().materials.steel.metalness, 0.9);
    assert.equal(updates, 1);
});

test('the editor discovers unique inline materials and sharing persists a live ID reference', async t => {
    const { collectSceneMaterials, ensureMaterialReference } = await import('../../src/editor/components/materialPicker.ts');
    const { createPrefabDocumentApi } = await import('../../src/core/prefabDocumentApi.ts');
    const doc = document('catalog', [
        box('red', { color: '#ff0000', roughness: 1 }),
        box('same-red', { color: '#ff0000' }),
        box('blue', { color: '#0000ff' }),
        box('default', {}),
        box('reference', { name: 'missing' }),
    ]);
    const catalog = collectSceneMaterials(doc.getState().nodesById);
    assert.equal(catalog.length, 3, 'deduplicates defaults and ignores unresolved reference-only nodes');
    assert.equal(catalog.filter(entry => entry.material.color === '#ff0000').length, 1);
    const api = createPrefabDocumentApi(doc);
    const before = denormalizePrefab(doc.getState());
    let id, publications = 0;
    const unsubscribe = doc.subscribe(() => publications++);
    api.batch(() => {
        id = ensureMaterialReference(api, 'red', 'material');
        api.update('blue', node => ({ ...node, components: { ...node.components,
            material: { type: 'Material', properties: { name: id } },
        } }));
    });
    unsubscribe();
    assert.equal(publications, 1, 'source promotion and assignment are one atomic edit');
    assert.equal(ensureMaterialReference(api, 'red', 'material'), id, 'ID remains stable');
    const saved = denormalizePrefab(doc.getState());
    const loaded = createPrefabStore(JSON.parse(JSON.stringify(saved)));
    assert.equal(loaded.getState().materials[id].color, '#ff0000');
    assert.deepEqual(loaded.getState().nodesById.blue.components.material.properties, { name: id });
    assert.equal(collectSceneMaterials(loaded.getState().nodesById).length, 2, 'named definition absorbs identical inline picker entry');
    const root = await host(t);
    let state;
    await act(async () => { state = root.render(h(PrefabRoot, { store: loaded })); });
    assert.equal(mesh(state.getState().scene, 'blue').material, mesh(state.getState().scene, 'red').material);
    await act(async () => loaded.getState().updateNode('red', node => ({ ...node, components: { ...node.components,
        material: { type: 'Material', properties: { name: id, color: '#00ff00' } },
    } })));
    assert.equal(mesh(state.getState().scene, 'blue').material.color.getHexString(), '00ff00');
    doc.getState().replacePrefab(before);
    assert.equal(doc.getState().nodesById.red.components.material.properties.name, undefined, 'restoring snapshot reverses promotion');
});


test('lit materials implement physical settings and preserve them through document and model round trips', async t => {
    const root = await host(t);
    const settings = { name: 'glass', transmission: 0.7, thickness: 0.2, ior: 1.4, diffuseRoughness: 0.6 };
    const store = document('root', [box('glass', settings)]);
    let state;
    await act(async () => { state = root.render(h(PrefabRoot, { store })); });
    const object = mesh(state.getState().scene, 'glass');
    assert.equal(object.material.isMeshPhysicalNodeMaterial, true, 'fields must be backed by the physical shader');
    for (const key of ['transmission', 'thickness', 'ior', 'diffuseRoughness']) assert.equal(object.material[key], settings[key]);
    const saved = denormalizePrefab(store.getState());
    const properties = saved.root.children[0].components.material.properties;
    for (const [key, value] of Object.entries(settings)) assert.equal(properties[key], value);
    const { decomposeModelToPrefabNodes } = await import('../../src/core/modelPrefab.ts');
    const imported = decomposeModelToPrefabNodes(object);
    const materials = [];
    const visit = node => {
        for (const component of Object.values(node.components ?? {})) if (component.type === 'Material') materials.push(component.properties);
        node.children?.forEach(visit);
    };
    visit(imported.root);
    for (const key of ['transmission', 'thickness', 'ior', 'diffuseRoughness']) assert.equal(materials[0][key], settings[key]);
    await act(async () => store.getState().updateNode('glass', node => ({ ...node, components: {
        ...node.components, material: { type: 'Material', properties: { name: 'glass', color: '#ffffff' } },
    } })));
    assert.equal(object.material.transmission, 0);
    assert.equal(object.material.diffuseRoughness, 0);
});

test('evicting a placement only publishes changes to the effective material or asset path', async () => {
    const { SceneMaterialPool } = await import('../../src/runtime/rendering/MaterialPoolProvider.tsx');
    const pool = new SceneMaterialPool();
    const material = { texture: 'wall.png' };
    const [first, second, third] = [{}, {}, {}];
    const updates = [];
    pool.subscribe('wall', () => updates.push(pool.resolve('wall')));
    pool.registerDefinition(first, 'wall', material, '/city');
    pool.registerDefinition(second, 'wall', material, '/city');
    pool.registerDefinition(third, 'wall', material, '/interior');
    const initial = pool.resolve('wall');
    pool.unregisterDefinition(first, 'wall');
    assert.equal(pool.resolve('wall'), initial);
    assert.equal(updates.length, 1);
    pool.unregisterDefinition(second, 'wall');
    assert.equal(pool.resolve('wall').basePath, '/interior');
    pool.unregisterDefinition(third, 'wall');
    assert.deepEqual(updates, [initial, { material, basePath: '/interior' }, null]);
});

test('numeric IDs and reordering follow JSON declaration order without remounting consumers', async t => {
    const root = await host(t);
    const store = document('root', [
        box('ref', { name: 'paint' }),
        box('20', { name: 'paint', color: '#ff0000' }),
        box('1', { name: 'paint', color: '#0000ff' }),
    ]);
    let state;
    await act(async () => { state = root.render(h(PrefabRoot, { store })); });
    const scene = state.getState().scene;
    const reference = mesh(scene, 'ref');
    assert.equal(reference.material.color.getHexString(), 'ff0000');
    await act(async () => store.getState().batch(() => store.getState().moveNode('1', '20', 'before')));
    assert.equal(mesh(scene, 'ref'), reference);
    assert.equal(reference.material.color.getHexString(), '0000ff');
    assert.equal(reference.material, mesh(scene, '20').material);
    await act(async () => store.getState().moveNode('20', '1', 'before'));
    assert.equal(reference.material.color.getHexString(), 'ff0000');
});

test('only explicitly opted-in geometry batches, independently of child meshes and shared materials', async t => {
    const root = await host(t);
    const paint = { name: 'paint', color: '#ff0000' };
    const nodes = ['a', 'b', 'c'].map(id => box(id, paint));
    for (const node of nodes) {
        node.components.geometry.properties = {};
        node.children = [box(node.id + '-child', { name: 'paint' })];
    }
    const store = document('root', nodes);
    let state;
    await act(async () => { state = root.render(h(PrefabRoot, { store })); });
    const scene = state.getState().scene;
    const source = id => scene.getObjectByName(id).children.find(object => object.isMesh);
    const a = source('a');
    let frame = 0;
    async function batches() {
        await act(async () => state.getState().advance(++frame, false));
        return scene.getObjectsByProperty('isInstancedMesh', true).map(batch => batch.count);
    }
    const opt = (id, instanced) => act(async () => store.getState().updateNode(id, node => ({
        ...node, components: { ...node.components, geometry: { type: 'Geometry', properties: { instanced } } },
    })));
    assert.deepEqual(await batches(), []);
    assert.equal(a.material, source('b').material);
    await opt('a', true);
    assert.deepEqual(await batches(), []);
    await opt('b', true);
    assert.deepEqual(await batches(), [2]);
    assert.equal(source('a'), a);
    assert.equal(a.layers.mask, 0);
    assert.equal(source('a-child').layers.mask, 1);
    assert.equal(source('c').layers.mask, 1);
    await opt('a', false);
    assert.deepEqual(await batches(), []);
    assert.equal(a.layers.mask, 1);
    assert.equal(source('a'), a);
});

test('equivalent material settings share a draw resource regardless of key order and explicit defaults', async t => {
    const root = await host(t);
    const store = document('row', [
        box('a', { color: '#778899', metalness: 0.3 }),
        box('b', { name: 'steel', roughness: 1, metalness: 0.3, color: '#778899' }),
        box('c', { name: 'steel' }),
        box('d', { color: '#778899', metalness: 0.3, roughness: 0.5 }),
    ]);
    let state;
    await act(async () => { state = root.render(h(PrefabRoot, { store })); });
    const material = id => mesh(state.getState().scene, id).material;
    assert.equal(material('a'), material('b'));
    assert.equal(material('a'), material('c'));
    assert.notEqual(material('a'), material('d'));
});
