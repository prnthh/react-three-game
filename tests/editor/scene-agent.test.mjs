import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { createSceneAgent } from '../../src/editor/agent/sceneAgent.ts';
import { exposeSceneAgent } from '../../src/editor/agent/sceneAgentBridge.ts';
import { createPrefabStore } from '../../src/core/prefabStore.ts';
import { createPrefabHistory } from '../../src/core/prefabHistory.ts';
import { registerComponent } from '../../src/core/ComponentRegistry.ts';
import Transform from '../../src/runtime/components/TransformComponent.tsx';

describe('Editor API', () => {
    registerComponent(Transform);
    registerComponent({
        name: 'AgentFixture',
        properties: { enabled: { type: 'boolean', default: true } },
    });

    function fixture(overrides = {}) {
        const store = createPrefabStore({ root: { id: 'root', children: [
            { id: 'alpha', name: 'Alpha wall', components: {
                custom: { type: 'AgentFixture', properties: { enabled: false } },
                transform: { type: 'Transform', properties: { position: [1, 0, 0] } },
            } },
            { id: 'beta', name: 'Beta wall' },
        ] } });
        const history = createPrefabHistory(store);
        history.connect();
        const focused = [];
        const captures = [];
        const host = {
            mode: () => 'edit',
            openPrefab: prefab => { store.getState().replacePrefab(prefab); history.clear(); },
            selectedId: () => null,
            transaction: history.transaction,
            beforeCommit() {},
            undo: history.undo,
            redo: history.redo,
            history: history.getSnapshot,
            focusNode: id => focused.push(id),
            captureView: async options => {
                captures.push(options);
                return { mimeType: 'image/png', dataUrl: 'data:image/png;base64,fixture', width: 1, height: 1 };
            },
            canSave: () => false,
            save: async () => {},
            ...overrides,
        };
        const service = createSceneAgent(store, () => host);
        return { store, service, scene: service.scene, focused, captures };
    }

    test('tree edits and additive selection use the scene API and shared history', () => {
        const selections = [];
        const { scene } = fixture({ setSelection: (...args) => selections.push(args) });
        scene.select({ id: 'alpha', additive: true });
        assert.deepEqual(selections, [['alpha', true]]);
        const children = () => scene.get({ id: 'root' }).node.childIds;
        const revision = scene.info().revision;
        const [copy] = scene.duplicate({ id: 'alpha', expectedRevision: revision }).createdIds;
        assert.deepEqual(children(), ['alpha', copy, 'beta']);
        assert.equal(scene.get({ id: copy }).node.name, 'Alpha wall Copy');
        const move = { ids: [copy, 'beta'], position: 'before', targetId: 'alpha' };
        assert.throws(() => scene.reorder({ ...move, expectedRevision: revision }), /revision conflict/);
        scene.reorder(move);
        assert.deepEqual(children(), [copy, 'beta', 'alpha']);
        scene.undo();
        assert.deepEqual(children(), ['alpha', copy, 'beta']);
        scene.undo();
        assert.deepEqual(children(), ['alpha', 'beta']);
        scene.redo();
        assert.equal(scene.reorder({ ids: ['alpha'], targetId: copy, position: 'inside' }).changed, true);
        assert.equal(scene.get({ id: 'alpha' }).node.parentId, copy);
    });

    test('opening a file starts fresh and preserves editable JSON for missing component types', () => {
        const { scene } = fixture();
        const component = { type: 'AppOnly', properties: { speed: 1 } };
        const prefab = { root: { id: 'custom', components: { app: component } } };
        const expectedRevision = scene.info().revision;
        scene.remove({ id: 'alpha' });
        assert.throws(() => scene.open({ prefab, expectedRevision }), /revision conflict/);
        scene.open({ prefab });
        component.properties.speed = 2;
        assert.equal(scene.get({ id: 'custom' }).node.components.app.properties.speed, 1);
        scene.setComponent({ id: 'custom', key: 'app', component });
        assert.equal(scene.get({ id: 'custom' }).node.components.app.properties.speed, 2);
        assert.throws(() => scene.setComponent({ id: 'custom', key: 'new', component }), /Unknown component/);
        scene.undo();
        assert.equal(scene.get({ id: 'custom' }).node.components.app.properties.speed, 1);
        assert.equal(scene.info().canUndo, false);
    });

    test('analysis skips inactive subtrees and counts every model and light by type', () => {
        const { scene, store } = fixture();
        const light = { type: 'PointLight', properties: { castShadow: true } };
        store.getState().replacePrefab({ root: { id: 'world', children: [
            { id: 'hidden', hidden: true, children: [{ id: 'lamp', components: { light } }] },
            { id: 'disabled', disabled: true, components: { light } },
            { id: 'active', components: {
                geometry: { type: 'Model', properties: { filename: '/a.glb' } },
                other: { type: 'Model', properties: { filename: '/b.glb', instanced: true } },
                light, second: light,
            } },
        ] } });
        const { stats, advisories } = scene.analyze();
        assert.equal(stats.activeNodes, 2);
        assert.equal(stats.meshNodes, 0);
        assert.equal(stats.modelNodes, 1);
        assert.equal(stats.distinctModelUrls, 2);
        assert.equal(stats.instancingRequested, 1);
        assert.equal(stats.livePointShadows, 2);
        assert.equal(advisories[0].code, 'live-point-shadows');
    });

    test('asset discovery filters and paginates without changing the document', async () => {
        const manifest = { models: ['/models/hero.glb'], textures: ['/textures/brick-a.png', '/textures/brick-b.png'], sound: [], prefabs: ['/prefabs/room.json'] };
        const { scene } = fixture({ loadAssetManifest: async () => manifest });
        const revision = scene.info().revision;
        assert.match(scene.help().methods.assets, /^await scene\.assets\(/);
        const first = await scene.assets({ type: 'texture', query: 'BRICK', limit: 1 });
        assert.deepEqual(first, { assets: [{ type: 'texture', path: '/textures/brick-a.png' }], total: 2, nextOffset: 1 });
        const second = await scene.assets({ type: 'texture', query: 'brick', offset: first.nextOffset, limit: 1 });
        assert.equal(second.assets[0].path, '/textures/brick-b.png');
        assert.equal(second.nextOffset, null);
        assert.equal((await scene.assets()).total, 4);
        assert.equal(scene.info().revision, revision);
        await assert.rejects(scene.assets({ type: 'invalid' }), /Unknown asset type/);
        await assert.rejects(fixture().scene.assets(), /not configured/);
        await assert.rejects(fixture({ loadAssetManifest: async () => { throw new Error('Manifest unavailable'); } }).scene.assets(), /Manifest unavailable/);
    });

    test('the normal find, look, update, capture and undo loop works', async () => {
        const { scene, store, focused, captures } = fixture();

        assert.equal(scene.info().nodeCount, 3);
        assert.deepEqual(Object.keys(scene.help().methods).sort(), Object.keys(scene).sort());

        const found = scene.find({ query: 'Alpha' }).node;
        assert.equal(found.id, 'alpha');
        assert.deepEqual(found.world.position, [1, 0, 0]);
        assert.equal(scene.search({ query: 'wall' }).total, 2);

        const full = scene.get({ id: found.id, resolved: true }).node;
        assert.equal(full.resolvedComponents.custom.properties.enabled, false);

        scene.look({ id: found.id });
        scene.update({
            id: found.id,
            patch: { name: 'Placed wall' },
            transform: { position: [4, 5, 6] },
            components: { custom: { properties: { enabled: true } } },
        });
        const image = await scene.capture({ mode: 'wireframe', fov: 42, position: [8, 6, 4], target: [0, 1, 0] });

        assert.deepEqual(focused, ['alpha']);
        assert.equal(image.mimeType, 'image/png');
        assert.deepEqual(captures, [{ mode: 'wireframe', fov: 42, position: [8, 6, 4], target: [0, 1, 0] }]);
        assert.deepEqual(image.capture, captures[0]);
        await assert.rejects(scene.capture({ mode: 'xray' }), /default, unlit or wireframe/);
        assert.equal(scene.info().saveMethod, 'exportJSON');
        assert.equal(JSON.parse(scene.exportJSON()).root.children[0].name, 'Placed wall');
        assert.equal(store.getState().nodesById.alpha.name, 'Placed wall');
        assert.deepEqual(store.getState().nodesById.alpha.components.transform.properties.position, [4, 5, 6]);
        assert.equal(store.getState().nodesById.alpha.components.custom.properties.enabled, true);

        scene.undo();
        assert.equal(store.getState().nodesById.alpha.name, 'Alpha wall');
    });

    test('the page exposes one directly discoverable scene editor', () => {
        const first = fixture();
        const second = fixture();
        const target = {};

        const cleanup = exposeSceneAgent(target, first.scene);
        assert.deepEqual(Object.keys(target), ['scene']);
        assert.equal(target.scene, first.scene);
        assert.throws(() => exposeSceneAgent(target, second.scene), /Only one/);

        cleanup();
        assert.equal(target.scene, undefined);
    });

    test('pack preserves placement, snapshots materials, survives JSON, duplicates and unpacks atomically', async () => {
        registerComponent({ name: 'PrefabRef', properties: { url: { type: 'string', default: '' }, prefabId: { type: 'string', default: '' } } });
        registerComponent({ name: 'Material', properties: { name: { type: 'string', default: '' }, color: { type: 'color', default: undefined } } });
        const original = { root: { id: 'world', children: [
            { id: 'assembly', name: 'Étagère', hidden: true, components: {
                pose: { type: 'Transform', properties: { position: [5, 6, 7], rotation: [0, .4, 0], scale: [2, 3, 4] } },
                custom: { type: 'AgentFixture', properties: { enabled: false } },
            }, children: [{ id: 'leg', components: {
                transform: { type: 'Transform', properties: { position: [1, 2, 3] } },
                material: { type: 'Material', properties: { name: 'brass', color: '#aa8822' } },
            } }] },
        ] } };
        const store = createPrefabStore(original);
        const history = createPrefabHistory(store); history.connect();
        const host = { mode: () => 'edit', selectedId: () => null, transaction: history.transaction,
            beforeCommit() {}, undo: history.undo, redo: history.redo, history: history.getSnapshot,
            canSave: () => false, loadPrefab: async url => (await fetch(url)).json() };
        const { scene } = createSceneAgent(store, () => host);
        const exported = scene.exportPrefab({ id: 'assembly' }).prefab;
        assert.equal(exported.root.components.pose, undefined);
        assert.equal(exported.root.hidden, undefined);
        assert.deepEqual(exported.root.children[0].components.transform.properties.position, [1, 2, 3]);
        const revision = scene.info().revision;
        assert.throws(() => scene.pack({ id: 'world' }), /scene root/);
        scene.pack({ id: 'assembly', expectedRevision: revision });
        const packed = scene.get({ id: 'assembly' }).node;
        assert.deepEqual(packed.components.pose, original.root.children[0].components.pose);
        assert.equal(packed.hidden, true);
        assert.equal(packed.childCount, 1);
        assert.equal(packed.packed, true);
        const asset = scene.exportPrefab({ id: 'assembly' }).prefab;
        assert.equal(asset.name, 'Étagère');
        assert.equal(asset.materials, undefined);
        assert.equal(asset.root.children[0].components.material.properties.color, '#aa8822');
        assert.equal(asset.root.components.custom.properties.enabled, false);
        assert.throws(() => scene.pack({ id: 'assembly' }), /already/);
        const roundtrip = JSON.parse(scene.exportJSON());
        assert.equal(roundtrip.root.children[0].packed, true);
        assert.equal(roundtrip.prefabs, undefined);
        scene.duplicate({ id: 'assembly', newId: 'copy' });
        await scene.unpack({ id: 'copy' });
        const copy = scene.get({ id: 'copy', depth: 2 });
        assert.deepEqual(copy.node.components.pose, packed.components.pose);
        assert.equal(copy.node.components.prefabref, undefined);
        assert.equal(copy.descendants.length, 2);
        const child = copy.descendants.find(n => n.components.material);
        const materialName = child.components.material.properties.name;
        assert.equal(scene.materials({ ids: [materialName] }).materials[0].color, '#aa8822');
        assert.equal(scene.get({ id: 'assembly' }).node.childCount, 1);
        scene.undo();
        assert.ok(scene.get({ id: 'copy' }).node.components.prefabref);
        assert.throws(() => scene.materials({ ids: [materialName] }), /does not exist/);
        scene.undo(); // duplicate
        scene.undo(); // pack
        assert.deepEqual(scene.export().prefab.root, original.root);
    });

    test('bounds returns world measurements without editing and reports unavailable hosts', () => {
        const { store, scene } = fixture();
        assert.throws(() => scene.bounds({ id: 'alpha' }), /not configured/);
        const agent = createSceneAgent(store, () => ({ getBounds: () => ({ min: [0,-2,0], max: [2,-1,2], size: [2,1,2], center: [1,-1.5,1] }) })).scene;
        const result = agent.bounds({ id: 'alpha' });
        assert.equal(result.space, 'world');
        assert.equal(result.bounds.max[1], -1);
        assert.throws(() => agent.bounds({ id: 'missing' }), /does not exist/);
    });

    test('packMany shares matching definitions without changing placements and rejects overlapping batches', () => {
        const { store, scene } = fixture();
        store.getState().replacePrefab({ root: { id: 'root', children: [
            { id: 'a', children: [{ id: 'part-a', name: 'First part' }] },
            { id: 'b', name: 'Second assembly', components: { t: { type: 'Transform', properties: { position: [5,0,0] } } }, children: [{ id: 'part-b', name: 'Other part' }] },
        ] } });
        const before = scene.exportJSON();
        assert.throws(() => scene.packMany({ ids: ['a','part-a'] }), /ancestor/);
        assert.throws(() => scene.packMany({ ids: ['a','a'] }), /unique/);
        assert.throws(() => scene.packMany({ ids: ['a','missing'] }), /does not exist/);
        assert.equal(scene.exportJSON(), before);
        const result = scene.packMany({ ids: ['a','b'], reuse: true });
        assert.equal(scene.export().prefab.prefabs, undefined);
        assert.equal(scene.get({ id: 'a' }).node.packed, true);
        assert.deepEqual(result.reused, [{ id: 'b', sourceId: 'a' }]);
        assert.equal(scene.get({ id: 'b' }).node.components.prefabref.properties.prefabId, 'a');
        assert.deepEqual(scene.find({ query: 'Second assembly' }).node.local.position, [5,0,0]);
        scene.undo();
        assert.equal(scene.exportJSON(), before);
    });

    test('API writes notify editor selectors immediately and undo/redo publish fresh nodes', () => {
        const { scene, store } = fixture();
        const seen = [];
        const unsubscribe = store.subscribe(state => state.nodesById.alpha, node => seen.push(node));
        const original = store.getState().nodesById.alpha;
        scene.update({ id: 'alpha', patch: { name: 'Live rename' }, transform: { position: [8, 2, 1] } });
        assert.equal(seen.length, 1, 'a multi-command edit publishes one coherent node');
        assert.notEqual(seen[0], original);
        assert.equal(seen[0].name, 'Live rename');
        assert.deepEqual(seen[0].components.transform.properties.position, [8, 2, 1]);
        scene.undo();
        assert.equal(seen.length, 2);
        assert.equal(seen[1].name, 'Alpha wall');
        scene.redo();
        assert.equal(seen.length, 3);
        assert.equal(seen[2].name, 'Live rename');
        scene.remove({ id: 'alpha' });
        assert.equal(seen.length, 4);
        assert.equal(seen[3], undefined, 'selected-node deletion reaches the inspector subscription');
        unsubscribe();
    });
});
