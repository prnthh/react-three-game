import test from 'node:test';
import assert from 'node:assert/strict';
import { Box3, Group, Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { registerBuiltInComponents } from '../../src/runtime/components/index.ts';
registerBuiltInComponents();
import { normalizePrefab } from '../../src/core/prefab.ts';
import { createPrefabPlan } from '../app/components/city/prefabPlan.ts';
import { registerChunkBounds } from '../app/components/city/chunkFrustum.ts';
import { StreamScheduler } from '../app/components/city/StreamScheduler.ts';

const component = (type, properties = {}) => ({ type, properties });
const box = (id, position, material = {}) => ({ id, name: id, components: {
    transform: component('Transform', { position }), geometry: component('Geometry', { geometryType: 'box' }),
    material: component('Material', material),
} });
const state = children => normalizePrefab({ root: { id: 'world', children } });
const runtime = { getPrefab: () => null };
const components = document => Object.values(document.nodesById).flatMap(n => Object.values(n.components ?? {}));

test('chunking preserves JSON order, named references and transforms', async () => {
    const floor = box('long-floor', [500, 0, 0]);
    floor.components.transform.properties.scale = [1200, 1, 10];
    const source = state([box('definition', [1000, 0, 0], { name: 'shared', color: '#abc123' }),
        { id: 'rotated', components: { transform: component('Transform', { position: [10, 0, 0], rotation: [0, 0, Math.PI / 2], scale: [2, 3, 1] }) }, children: [box('near', [2, 0, 0], { name: 'shared' })] }, floor, box('duplicate', [1100, 0, 0], { name: 'shared', color: '#ffffff' })]);
    const before = JSON.stringify(source);
    const plan = await createPrefabPlan(source, runtime, { maxNodesPerChunk: 12 });
    assert.equal(await createPrefabPlan(source, runtime, { maxNodesPerChunk: 12 }), plan);
    assert.notEqual(await createPrefabPlan(source, runtime, { maxNodesPerChunk: 10 }), plan);
    assert.equal(JSON.stringify(source), before, 'planning cannot mutate the shared loaded definition');
    const near = plan.chunks.find(c => Object.values(c.document.nodesById).some(n => n.name === 'near'));
    assert.ok(near);
    assert.deepEqual(components(near.document).find(c => c.type === 'Material').properties, { name: 'shared' });
    assert.deepEqual([...plan.materials], [['shared', { color: '#abc123' }]]);
    assert.deepEqual(near.document.nodesById.rotated.components.transform, source.nodesById.rotated.components.transform);
    assert.deepEqual(plan.chunks.flatMap(c => Object.values(c.document.nodesById).filter(n => n.components?.geometry).map(n => n.name)),
        ['definition', 'near', 'long-floor', 'duplicate']);
    assert.ok(plan.chunks.every(c => Object.keys(c.document.nodesById).length <= 12));
    for (const chunk of plan.chunks) {
        const ids = Object.keys(chunk.document.nodesById);
        assert.equal(ids.length, new Set(ids).size);
    }
});

test('external and packed references expand with distinct placement transforms and stable plans', async () => {
    const habitat = state([box('bay', [2, 0, 0], { name: 'concrete', color: '#888888' })]);
    const inline = { id: 'inline-kit', packed: true, components: { transform: component('Transform', { position: [3, 0, 0] }) }, children: [box('inline-bay', [1, 0, 0])] };
    const source = state([
        { id: 'a', components: { transform: component('Transform', { position: [100, 0, 0] }), ref: component('PrefabRef', { url: '/habitat.json' }) } },
        { id: 'b', components: { transform: component('Transform', { position: [-100, 0, 0] }), ref: component('PrefabRef', { url: '/habitat.json' }) } }, inline,
    ]);
    const paths = [];
    const load = { getPrefab: path => { paths.push(path); return path === '/demo/habitat.json' ? habitat : null; } };
    const plan = await createPrefabPlan(source, load, {}, '/demo');
    assert.ok(paths.length && paths.every(p => p === '/demo/habitat.json'));
    const offsets = plan.chunks.flatMap(c => components(c.document).filter(p => p.type === 'Transform').map(p => p.properties.position?.[0]));
    for (const x of [100, -100, 3, 1, 2]) assert.ok(offsets.includes(x));
    assert.ok(plan.chunks.every(c => !components(c.document).some(p => p.type === 'PrefabRef')));
    assert.deepEqual([...plan.materials], [['concrete', { color: '#888888' }]]);
    const again = await createPrefabPlan(source, load, {}, '/demo');
    assert.deepEqual(again.chunks.map(c => c.id), plan.chunks.map(c => c.id));
});

test('cell meshes share ancestor paths while preserving exact nested affine transforms', async () => {
    const { Euler, Quaternion } = await import('three');
    const children = Array.from({ length: 100 }, (_, i) => box(`bay-${i}`, [i / 10, 0, 0]));
    children[0].components.transform.properties.rotation = [0.3, 0.5, 0.1];
    const source = state([{ id: 'assembly', name: 'assembly', components: {
        transform: component('Transform', { position: [3, 4, 5], rotation: [0, 0, 0.6], scale: [2, 1, 3] }),
    }, children }]);
    const plan = await createPrefabPlan(source, runtime, { maxNodesPerChunk: 96 });
    const matrices = document => {
        const result = new Map();
        const visit = (id, parent) => {
            const node = document.nodesById[id];
            const p = Object.values(node.components ?? {}).find(c => c?.type === 'Transform')?.properties ?? {};
            const local = new Matrix4().compose(new Vector3(...(p.position ?? [0, 0, 0])),
                new Quaternion().setFromEuler(new Euler(...(p.rotation ?? [0, 0, 0]))), new Vector3(...(p.scale ?? [1, 1, 1])));
            const world = parent.clone().multiply(local);
            if (Object.values(node.components ?? {}).some(c => c?.type === 'Geometry')) result.set(node.name, world.elements);
            (document.childIdsById[id] ?? []).forEach(child => visit(child, world));
        };
        visit(document.rootId, new Matrix4()); return result;
    };
    const original = matrices(source), actual = new Map(plan.chunks.flatMap(c => [...matrices(c.document)]));
    assert.deepEqual(actual, original, 'nonuniform scale plus rotation must retain shear, without flattening/decomposition');
    assert.equal(actual.size, 100);
    const nodes = plan.chunks.flatMap(c => Object.values(c.document.nodesById));
    assert.ok(nodes.length < 125, 'a hundred siblings must not create a hundred copies of their parent chain');
    assert.ok(plan.chunks.every(c => Object.keys(c.document.nodesById).length <= 96));
    assert.ok(plan.chunks.every(c => components(c.document).filter(p => p.type === 'Geometry').length <= 48), 'sharing groups must not turn admission into a large mesh burst');
});

test('lights remain resident; unknown behavior preserves its whole document and cross-node references', async () => {
    const fixture = box('fixture', [1000, 0, 0]);
    fixture.children = [{ id: 'lamp', components: { light: component('PointLight', { intensity: 4 }) },
        children: [box('light-child', [0, 1, 0])] }];
    fixture.children.push({ id: 'second-lamp', components: { light: component('SpotLight') } });
    const source = state([fixture]);
    const plan = await createPrefabPlan(source, runtime);
    assert.equal(plan.chunks.length, 1);
    assert.equal(plan.residentStatic, true);
    const follow = state([{ id: 'sun', components: { light: component('DirectionalLight', { followCamera: true }) } }]);
    assert.equal((await createPrefabPlan(follow, runtime)).residentStatic, false);
    const [residentFixture] = Object.values(plan.resident.nodesById).filter(node => node.name === 'fixture');
    assert.ok(residentFixture);
    assert.deepEqual(plan.resident.childIdsById[residentFixture.id].map(id =>
        plan.resident.nodesById[id].components.light.type), ['PointLight', 'SpotLight']);
    assert.equal(Object.values(plan.resident.nodesById).filter(node => node.name === 'fixture').length, 1);
    assert.deepEqual(Object.values(plan.resident.nodesById).filter(n => n.components?.geometry).map(n => n.name), ['light-child']);
    assert.deepEqual(Object.values(plan.chunks[0].document.nodesById).filter(n => n.components?.geometry).map(n => n.name), ['fixture']);
    const scripted = state([{ id: 'script', components: { behavior: component('Follow', { target: 'visual' }) } }, box('visual', [1000, 0, 0])]);
    const pinned = await createPrefabPlan(scripted, runtime);
    assert.equal(pinned.resident, scripted);
    assert.equal(pinned.residentStatic, false);
    const { getComponent } = await import('../../src/core/ComponentRegistry.ts');
    const override = { ...getComponent('Data'), View: () => null };
    const custom = state([{ id: 'behavior', components: { data: component('Data') } }, box('mesh', [0, 0, 0])]);
    assert.equal((await createPrefabPlan(custom, {
        ...runtime, lookup: name => name === 'Data' ? override : getComponent(name),
    })).resident, custom);
    assert.equal(pinned.chunks.length, 0);
});

test('repeated models stay together and animated models stay resident', async () => {
    const { Mesh, BoxGeometry, MeshBasicMaterial, AnimationClip } = await import('three');
    const model = new Mesh(new BoxGeometry(10, 4, 6), new MeshBasicMaterial());
    const source = state([{ id: 'model', components: {
        transform: component('Transform', { position: [20, 0, 0], scale: [2, 1, 1] }),
        model: component('Model', { filename: '/crate.glb' }),
    } }]);
    const assets = { ...runtime, getModel: path => path === '/assets/crate.glb' ? model : null };
    const plan = await createPrefabPlan(source, assets, {}, '/assets');
    assert.equal(plan.chunks.length, 1);
    assert.deepEqual(plan.chunks[0].document.nodesById.model.components.transform.properties.position, [20, 0, 0]);
    assert.deepEqual(plan.chunks[0].bounds[0].min.toArray(), [10, -2, -3]);
    const grid = structuredClone(source);
    Object.assign(grid.nodesById.model.components.model.properties, {
        repeat: true, repeatAxes: [{ axis: 'x', count: 3, offset: -8 }, { axis: 'y', count: 2, offset: 5 }],
    });
    const repeated = await createPrefabPlan(grid, assets, {}, '/assets');
    assert.equal(repeated.chunks.length, 1);
    assert.deepEqual(repeated.chunks[0].bounds[0].min.toArray(), [-22, -2, -3]);
    assert.deepEqual(repeated.chunks[0].bounds[0].max.toArray(), [30, 7, 3]);
    assert.deepEqual(repeated.chunks[0].document.nodesById.model.components.model, grid.nodesById.model.components.model);
    model.animations.push(new AnimationClip('idle', 1));
    assert.equal((await createPrefabPlan(source, assets, {}, '/assets')).resident, source);
    model.geometry.dispose(); model.material.dispose();
});

test('hidden subtrees, cancellation and invalid reference graphs cannot activate streamed geometry', async () => {
    const hidden = { ...box('hidden', [0, 0, 0]), hidden: true, children: [box('hidden-child', [0, 0, 0])] };
    const disabledMesh = box('invisible-mesh', [0, 0, 0]);
    disabledMesh.components.geometry.properties.visible = false;
    disabledMesh.children = [box('also-invisible', [0, 0, 0])];
    assert.equal((await createPrefabPlan(state([hidden, disabledMesh]), runtime)).chunks.length, 0);
    const controller = new AbortController(); controller.abort();
    await assert.rejects(createPrefabPlan(state([box('a', [0, 0, 0])]), runtime, {}, '', controller.signal), { name: 'AbortError' });
    const cyclic = state([{ id: 'ref', components: { ref: component('PrefabRef', { url: '/cycle.json' }) } }]);
    await assert.rejects(createPrefabPlan(cyclic, { getPrefab: () => cyclic }), /Cyclic/);
});

test('evicting a placement between planning slices stops visiting its prefab references', async t => {
    const { act, createElement: h } = await import('react');
    const { createRoot } = await import('@react-three/fiber');
    const { AssetRuntimeContext } = await import('../../src/runtime/assets/AssetRuntime.tsx');
    const { StreamedPrefab } = await import('../app/components/city/StreamedPrefab.tsx');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ gl: { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });

    const document = state(Array.from({ length: 128 }, (_, i) => ({
        id: String(i), components: { ref: component('PrefabRef', { url: 'prop.json' }) },
    })));
    const prop = state([]);
    let reads = 0, now = 0;
    const assets = { getPrefab() { reads++; return prop; } };
    // Hold the next frame so eviction happens at a deterministic planning checkpoint.
    t.mock.method(performance, 'now', () => now += 4);
    const frames = [];
    const previous = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = callback => frames.push(callback);
    t.after(() => {
        if (previous) globalThis.requestAnimationFrame = previous;
        else delete globalThis.requestAnimationFrame;
    });
    await act(async () => { root.render(h(AssetRuntimeContext.Provider, { value: assets },
        h(StreamedPrefab, { id: 'outgoing', document, options: {} }))); });
    const atEviction = reads;
    assert.ok(atEviction > 0 && atEviction < 128 && frames.length > 0);
    await act(async () => { root.render(null); });
    for (const resume of frames.splice(0)) resume(now);
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(reads, atEviction);
});

test('a long road authored last wins by its surface, even across a gap in another chunk', async () => {
    const road = box('road', [500, 0, 0]);
    road.components.transform.properties.scale = [1000, 1, 10];
    const props = { maxNodesPerChunk: 8 };
    const plan = await createPrefabPlan(state([box('a', [-12, 0, 0]), box('b', [12, 0, 0]),
        box('c', [35, 0, 0]), box('d', [56, 0, 0]), road]), runtime, props);
    const queue = new StreamScheduler(), events = [];
    const entries = plan.chunks.map(({ id, bounds }) => ({ phase: 'cold', bounds, mount: () => events.push(id) }));
    queue.register({ host: new Group(), entries });
    queue.update(new PerspectiveCamera());
    const chosen = plan.chunks.find(chunk => chunk.id === events[0]);
    assert.ok(chosen.document.nodesById.road);
    assert.equal(chosen.bounds.length, 1, 'the oversized road has its own group');
    assert.ok(chosen.drawBounds.containsPoint(new Vector3()));
});

test('camera and host movement reorder pending chunks, preserving ties and in-flight work', () => {
    const queue = new StreamScheduler(), events = [], camera = new PerspectiveCamera();
    const cell = (id, x) => ({ phase: 'cold', bounds: [new Box3().setFromCenterAndSize(
        new Vector3(x, 0, 0), new Vector3(1, 1, 1))], mount: () => events.push(id) });
    const first = cell('first', -2), second = cell('second', 2);
    queue.register({ host: new Group(), entries: [first, second, cell('third', 40)] });
    const host = new Group();
    host.position.x = 100;
    const remove = queue.register({ host, entries: [cell('bridge', 0), cell('lamp', 1)] });
    queue.update(camera);
    host.position.x = 0;
    queue.update(camera);
    camera.position.x = 40;
    queue.update(camera);
    assert.deepEqual(events, ['first', 'bridge']);
    remove();
    queue.update(camera);
    assert.deepEqual(events, ['first', 'bridge', 'third']);
    assert.equal(first.phase, 'preparing');
});

test('translated and scaled placements compete in world units without changing shared bounds', () => {
    const queue = new StreamScheduler(), camera = new PerspectiveCamera(), events = [];
    camera.position.x = 12;
    const bounds = [new Box3(new Vector3(1, 0, 0), new Vector3(2, 1, 1))];
    const place = (id, x, scale) => {
        const host = new Group();
        host.position.x = x;
        host.scale.x = scale;
        queue.register({ host, entries: [{ phase: 'cold', bounds, mount: () => events.push(id) }] });
    };
    place('translated', 8, 1);
    place('scaled', 0, 5.5);
    place('distant', 15, 1);
    queue.update(camera);
    camera.position.x = 10;
    queue.update(camera);
    assert.deepEqual(events, ['scaled', 'translated']);
    assert.deepEqual(bounds[0].min.toArray(), [1, 0, 0]);
    assert.deepEqual(bounds[0].max.toArray(), [2, 1, 1]);
});

test('visible geometry wins over a slightly closer cell behind the camera', () => {
    const queue = new StreamScheduler(), events = [];
    const entries = [4, -5].map(z => ({
        phase: 'cold', bounds: [new Box3().expandByPoint(new Vector3(0, 0, z))], mount: () => events.push(z),
    }));
    queue.register({ host: new Group(), entries });
    queue.update(new PerspectiveCamera());
    assert.deepEqual(events, [-5]);
});

test('group culling follows each camera pass and restores the renderer on cleanup', () => {
    const calls = [], camera = new PerspectiveCamera();
    const project = object => calls.push(object);
    const renderer = { drawingPipeline: { project } };
    const a = new Group(), b = new Group();
    const bounds = new Box3().expandByPoint(new Vector3(0, 0, -10));
    b.position.z = 20;
    b.updateMatrixWorld();
    const releaseA = registerChunkBounds(renderer, a, bounds);
    const releaseB = registerChunkBounds(renderer, b, bounds);
    const draw = () => [a, b].forEach(group => renderer.drawingPipeline.project(group, camera));
    draw();
    camera.rotation.y = Math.PI;
    camera.updateMatrixWorld();
    draw();
    assert.deepEqual(calls, [a, b]);
    releaseA();
    draw();
    assert.deepEqual(calls, [a, b, a, b], 'unregistered groups use normal traversal');
    releaseB();
    assert.equal(renderer.drawingPipeline.project, project);
});

test('sibling placements share one frame admission and transfer it when the first unmounts', async t => {
    const { act, createElement: h } = await import('react');
    const { createRoot } = await import('@react-three/fiber');
    const { useStreamPlacement, CityStream } = await import('../app/components/city/CityStream.tsx');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ gl: { domElement: canvas, render() {}, setSize() {}, setPixelRatio() {} },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });
    const admitted = [];
    function placement(...ids) {
        return { host: new Group(), entries: ids.map(id => ({ phase: 'cold',
            bounds: [new Box3().expandByPoint(new Vector3(0, 0, id))], mount() { admitted.push(id); this.phase = 'settled'; } })) };
    }
    function Placement({ value, release }) { useStreamPlacement(value, release); return null; }
    const far = h(Placement, { key: 'far', value: placement(-100) });
    const near = h(Placement, { key: 'near', value: placement(-2, -4) });
    let store;
    const render = children => root.render(h(CityStream, null, children));
    await act(async () => { store = render([near, far]); });
    await act(async () => store.getState().advance(1, false));
    assert.deepEqual(admitted, [-2]);
    await act(async () => render([near]));
    await act(async () => store.getState().advance(2, false));
    assert.deepEqual(admitted, [-2, -4]);
    const leaving = h(Placement, { key: 'leaving', value: placement(-5), release: () => admitted.push('released') });
    await act(async () => render([near, far, leaving]));
    await act(async () => store.getState().advance(3, false));
    assert.deepEqual(admitted, [-2, -4, -100]);
    await act(async () => store.getState().advance(4, false));
    assert.deepEqual(admitted, [-2, -4, -100, 'released']);
    await act(async () => root.render(null));
    assert.equal(store.getState().internal.subscribers.length, 0);
});

for (const mode of ['url', 'embedded']) test(`DistrictPrefab streams ${mode} and keeps prepared cells on camera moves`, async t => {
    const embedded = mode !== 'url';
    const { act, createElement: h, StrictMode, useEffect } = await import('react');
    const { createRoot, extend } = await import('@react-three/fiber');
    const { Group, Mesh, Texture } = await import('three');
    const { DistrictPrefab } = await import('../app/components/city/StreamedPrefab.tsx');
    const { preparePrefab } = await import('../../src/runtime/prefabs/preparePrefab.ts');
    const { AssetCacheContext, createAssetCache } = await import('../../src/runtime/assets/assetCache.ts');
    const { SceneRuntime } = await import('../../src/runtime/SceneRuntime.tsx');
    const { getComponent } = await import('../../src/core/ComponentRegistry.ts');
    const { AssetRuntimeContext } = await import('../../src/runtime/assets/AssetRuntime.tsx');
    const { usePrefab } = await import('../../src/runtime/scene/SceneContext.tsx');
    const { CityStream } = await import('../app/components/city/CityStream.tsx');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    extend({ Group, Mesh });
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    let compiles = 0;
    await root.configure({ gl: { render() {}, compileAsync: async () => { compiles++; }, setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });
    const document = state([
        box('far-mesh', [1000.00001, 0, 0], { texture: '/far.png' }),
        box('paint-definition', [1000, 0, 0], { name: 'paint', color: '#abc123' }),
        box('a', [1, 0, 0]), box('b', [2, 0, 0]),
        box('near-mesh', [0, 0, 0], { name: 'paint' }), box('near-peer', [25, 0, 0], { name: 'paint' }),
        box('missing', [5, 0, 0], { name: 'missing' })]);
    for (const id of ['near-mesh', 'near-peer']) document.nodesById[id].components.geometry.properties.instanced = true;
    const sources = [], textureRequests = [];
    const texture = new Texture();
    let finishTexture;
    const pendingTexture = new Promise(resolve => { finishTexture = resolve; });
    const cache = createAssetCache({ texture: path => { textureRequests.push(path); return pendingTexture; } });
    t.after(() => { cache.dispose(); texture.dispose(); });
    const assets = {
        preparePrefab(source, options) {
            sources.push(source);
            return preparePrefab({
                getComponent,
                loadDocument: async () => document,
                loadTexture: path => cache.load('texture', path),
            }, source, options);
        },
        getPrefab: () => null,
    };
    const statuses = [], timings = [];
    let residentMounts = 0;
    function ResidentChild() {
        const prefab = usePrefab();
        useEffect(() => { assert.ok(prefab); residentMounts++; }, [prefab]);
        return null;
    }
    const view = (settings, current = document, unloading = false) => h(StrictMode, null, h(AssetCacheContext.Provider, { value: cache }, h(SceneRuntime, null, h(CityStream, null,
        h(AssetRuntimeContext.Provider, { value: assets }, h(DistrictPrefab, {
            id: 'runtime', source: embedded ? current : '/same-prefab.json', options: settings ?? { maxNodesPerChunk: 8 }, unloading,
            onStatus: s => statuses.push(s.phase), onChunkTiming: timing => timings.push(timing),
        }, h(ResidentChild)))))));
    let scene;
    await act(async () => { scene = root.render(view(null)); });
    let frame = 0;
    const advance = async () => {
        await act(async () => { scene.getState().advance(++frame / 60, false); await new Promise(resolve => setTimeout(resolve, 4)); });
    };
    // Admit the textured cell first, then move away while its request is stalled.
    scene.getState().camera.position.x = 1000;
    for (let i = 0; i < 12 && !textureRequests.length; i++) await advance();
    assert.deepEqual(textureRequests, ['/far.png']);
    scene.getState().camera.position.x = 0;
    for (let i = 0; i < 12; i++) await advance();
    const batch = () => {
        let result;
        scene.getState().scene.traverse(object => { if (object.isInstancedMesh && object.count === 2) result = object; });
        return result;
    };
    const near = () => scene.getState().scene.getObjectByName('near-mesh');
    assert.ok(near()?.isGroup);
    const materialOf = name => scene.getState().scene.getObjectByName(name).children.find(child => child.isMesh).material;
    assert.ok(batch(), 'nearby untextured geometry mounts while the first request is stalled');
    for (let object = batch(); object; object = object.parent) assert.ok(object.visible, 'the nearby batch is draw-visible');
    assert.equal(batch().material.color.getHexString(), 'abc123');
    assert.equal(materialOf('missing').visible, false);
    assert.ok(batch(), 'one bounded stream chunk batches peers across the global 24-unit grid boundary');
    assert.deepEqual([batch().instanceMatrix.array[12], batch().instanceMatrix.array[28]], [0, 25]);
    assert.equal(materialOf('near-peer'), materialOf('near-mesh'));
    assert.equal(batch().material, materialOf('near-peer'));
    assert.ok(statuses.includes('active')); assert.ok(compiles > 0);
    const residentBatch = batch(), preparations = sources.length;
    await act(async () => { root.render(view({ maxNodesPerChunk: 8 })); });
    assert.equal(sources.length, preparations, 'passing equivalent chunk settings preserves preparation');
    assert.equal(batch(), residentBatch, 'the existing GPU batch survives the settings edit');
    const mounts = residentMounts;
    assert.ok(mounts > 0, 'host children inherit the resident prefab context');
    scene.getState().camera.position.x = 1000;
    for (let i = 0; i < 4; i++) await advance();
    assert.deepEqual(textureRequests, ['/far.png']);
    assert.ok(!scene.getState().scene.getObjectByName('far-mesh'), 'a cell waits for its textures before committing');
    finishTexture(texture);
    for (let i = 0; i < 12; i++) await advance();
    assert.ok(near()?.isGroup);
    assert.ok(batch());
    const single = scene.getState().scene.getObjectByName('far-mesh').children.find(child => child.isMesh);
    assert.ok(single.isMesh && !single.isInstancedMesh);
    assert.equal(single.getWorldPosition(new Vector3()).x, 1000.00001);
    assert.equal(single.material.map.source, texture.source);
    scene.getState().camera.position.x = 0;
    for (let i = 0; i < 12; i++) await advance();
    assert.ok(near()?.isGroup);
    assert.equal(batch().material.color.getHexString(), 'abc123');
    const originalNode = near(), originalBatch = batch();
    if (embedded) {
        const updated = structuredClone(document);
        updated.nodesById['near-peer'].components.transform.properties.position[0] = 26;
        // An unbatched sibling opts the whole cell out of group culling.
        updated.nodesById.a.components.geometry.properties.frustumCulled = false;
        await act(async () => { root.render(view({ maxNodesPerChunk: 8 }, updated)); });
        for (let i = 0; i < 12; i++) await advance();
        assert.ok(near() === originalNode && batch() === originalBatch, 'a JSON edit retains the node and GPU batch');
        assert.equal(batch().instanceMatrix.array[28], 26);
    }
    const readyIds = timings.map(sample => sample.id);
    assert.ok(readyIds.length > 0);
    assert.equal(new Set(readyIds).size, readyIds.length, 'returning to a cell preserves its residency');
    assert.ok(timings.every(t => t.admittedAt <= t.compilingAt && t.compilingAt <= t.readyAt));
    assert.ok(!statuses.includes('error'));
    assert.equal(residentMounts, mounts, 'cell residency cannot remount host children');
    assert.ok(sources.slice(0, preparations).every(source => source === (embedded ? document : '/same-prefab.json')));
    const unload = unloading => act(async () => { root.render(view(null, document, unloading)); });
    const remaining = () => [near(), scene.getState().scene.getObjectByName('far-mesh')].filter(Boolean).length;
    await unload(true);
    assert.equal(remaining(), 2);
    let visible = false;
    scene.getState().scene.traverseVisible(object => { if (object === near()) visible = true; });
    assert.equal(visible, false, 'hide before releasing cells');
    await advance();
    assert.equal(remaining(), 1, 'release one cell per frame');
    await unload(false);
    for (let i = 0; i < 12; i++) await advance();
    assert.equal(remaining(), 2, 'reversing course admits released cells again');
    await unload(true);
    for (let i = 0; i < 12; i++) await advance();
    assert.equal(remaining(), 0);
    assert.equal(statuses.at(-1), 'unloaded');
});

test('authored presentation remains resident without pinning ordinary scenery beneath the scene root', async () => {
    const source = normalizePrefab({ root: { id: 'world', components: {
        settings: component('RenderSettings', { exposure: 1.2 }),
        probe: component('DiffuseLightProbe', { intensity: 0.3 }),
        fog: component('Fog', { far: 200 }),
        ambient: component('AmbientLight', { intensity: 0.2 }),
        hemisphere: component('HemisphereLight'),
        transform: component('Transform', { position: [10, 0, 0] }),
    }, children: [
        box('scenery', [100, 0, 0]),
        { id: 'environment', components: { environment: component('Environment') }, children: [
            { id: 'sky', components: { sky: component('Sky') }, children: [box('capture-only', [0, 0, 0])] },
        ] },
    ] } });
    const before = JSON.stringify(source);
    const plan = await createPrefabPlan(source, runtime);
    assert.equal(plan.chunks.length, 1, 'presentation components must not disable scenery streaming');
    assert.deepEqual(plan.chunks[0].document.nodesById.world.components.transform.properties.position, [10, 0, 0]);
    const resident = components(plan.resident);
    for (const type of ['RenderSettings', 'DiffuseLightProbe', 'Fog', 'AmbientLight', 'HemisphereLight', 'Environment', 'Sky']) {
        assert.equal(resident.filter(c => c.type === type).length, 1, `${type} must stay resident exactly once`);
        assert.ok(!plan.chunks.some(chunk => components(chunk.document).some(c => c.type === type)));
    }
    assert.equal(resident.filter(c => c.type === 'Geometry').length, 1, 'environment capture children stay in the capture subtree');
    assert.ok(!Object.values(plan.resident.nodesById).some(node => node.name === 'scenery'));
    assert.equal(JSON.stringify(source), before);
});
