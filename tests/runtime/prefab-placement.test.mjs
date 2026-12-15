import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { registerBuiltInComponents } from '../../src/runtime/components/index.ts';
registerBuiltInComponents();
import { normalizePrefab } from '../../src/core/prefab.ts';
const component = (type, properties = {}) => ({ type, properties });
const state = children => normalizePrefab({ root: { id: 'world', children } });
test('shader preparation yields between bounded draw groups and serializes/cancels renderer work', async t => {
    const { Group, Scene, PerspectiveCamera, Mesh, BoxGeometry, MeshBasicMaterial } = await import('three');
    const { compileInSlices } = await import('../../src/runtime/rendering/compileInSlices.ts');
    const geometry = new BoxGeometry(), material = new MeshBasicMaterial();
    const root = new Group(); root.visible = false;
    for (let i = 0; i < 7; i++) root.add(new Mesh(geometry, material));
    const sizes = [];
    let now = 0, yields = 0, busy = 0, maxBusy = 0;
    t.mock.method(performance, 'now', () => now);
    const renderer = { compileAsync: async group => {
        busy++; maxBusy = Math.max(maxBusy, busy); sizes.push(group.children.length);
        assert.ok(group.children.every(child => child.parent === root), 'preparation must not reparent live objects');
        await Promise.resolve(); now += 4; busy--;
    } };
    const controller = new AbortController();
    const scene = new Scene(), camera = new PerspectiveCamera();
    const first = compileInSlices(renderer, root, camera, scene, { yieldFrame: async () => { yields++; } });
    const cancelled = compileInSlices(renderer, root, camera, scene, { signal: controller.signal, yieldFrame: async () => {} });
    controller.abort();
    await first; await assert.rejects(cancelled, { name: 'AbortError' });
    assert.deepEqual(sizes, [2, 2, 2, 1]);
    assert.equal(yields, 4); assert.equal(maxBusy, 1);
    assert.equal(root.visible, false);
    assert.ok(root.children.every(child => child.frustumCulled), 'temporary preparation flags must be restored');
    geometry.dispose(); material.dispose();
});

test('warm shader batches reuse a measured slice budget without turning into an unbounded burst', async t => {
    const { Group, Scene, PerspectiveCamera, Mesh, BoxGeometry, MeshBasicMaterial } = await import('three');
    const { compileInSlices } = await import('../../src/runtime/rendering/compileInSlices.ts');
    let now = 0, yields = 0, batches = 0;
    t.mock.method(performance, 'now', () => now);
    const geometry = new BoxGeometry(), material = new MeshBasicMaterial(), root = new Group();
    for (let i = 0; i < 24; i++) root.add(new Mesh(geometry, material));
    const renderer = { compileAsync: async group => { assert.ok(group.children.length <= 2); batches++; now += 1; } };
    await compileInSlices(renderer, root, new PerspectiveCamera(), new Scene(), {
        yieldFrame: async () => { yields++; now += 16; },
    });
    assert.equal(yields, 4, 'twelve cheap batches fit into four bounded slices, instead of twelve frames');
    assert.equal(batches, 12);
    yields = batches = 0;
    await compileInSlices(renderer, root, new PerspectiveCamera(), new Scene(), {
        yieldBeforeFirstSlice: false,
        yieldFrame: async () => { yields++; now += 16; },
    });
    assert.equal(yields, 3, 'a cell can start its first slice without an extra frame');
    assert.equal(batches, 12);
    geometry.dispose(); material.dispose();
});

test('compilation pass state survives frame yields and restores on failure or replacement', async () => {
    const { Group, Scene, PerspectiveCamera, Mesh, BoxGeometry, MeshBasicMaterial } = await import('three');
    const { compileInSlices, registerPrefabCompilationContext } = await import('../../src/runtime/rendering/compileInSlices.ts');
    const geometry = new BoxGeometry(), material = new MeshBasicMaterial(), root = new Group(); root.add(new Mesh(geometry, material));
    let target = 'screen', active = 'screen';
    const renderer = { compileAsync: async () => { assert.equal(target, 'scene'); assert.equal(active, 'mrt'); throw Error('driver'); } };
    const old = registerPrefabCompilationContext(renderer, () => { throw Error('obsolete context'); });
    const remove = registerPrefabCompilationContext(renderer, () => {
        const savedTarget = target, savedActive = active;
        target = 'scene'; active = 'mrt';
        return () => { target = savedTarget; active = savedActive; };
    });
    old();
    await assert.rejects(compileInSlices(renderer, root, new PerspectiveCamera(), new Scene(), {
        yieldFrame: async () => {
            assert.equal(target, 'scene');
            // A normal screen render temporarily switches targets and restores
            // the paused compilation's standing state before it resumes.
            const saved = target; target = 'screen'; target = saved;
        },
    }), /driver/);
    assert.equal(target, 'screen'); assert.equal(active, 'screen');
    remove(); geometry.dispose(); material.dispose();
});

test('render-pass resources survive replacement until admitted shader preparation finishes or fails', async () => {
    const { Group, Mesh, BoxGeometry, MeshBasicMaterial, PerspectiveCamera, Scene } = await import('three');
    const { compileInSlices, disposeAfterPrefabCompilation, registerPrefabCompilationContext } = await import('../../src/runtime/rendering/compileInSlices.ts');
    const geometry = new BoxGeometry(), material = new MeshBasicMaterial(), root = new Group();
    root.add(new Mesh(geometry, material));
    try {
        for (const fail of [false, true]) {
            let release, started, disposed = false, targetSelected = false;
            const begun = new Promise(resolve => { started = resolve; });
            const renderer = { compileAsync: () => new Promise((resolve, reject) => {
                assert.equal(targetSelected, true); started();
                release = () => fail ? reject(Error('compilation failed')) : resolve();
            }) };
            const unregister = registerPrefabCompilationContext(renderer, () => {
                targetSelected = true; return () => { targetSelected = false; };
            });
            const work = compileInSlices(renderer, root, new PerspectiveCamera(), new Scene(), { yieldFrame: async () => {} });
            await begun;
            unregister();
            disposeAfterPrefabCompilation(renderer, () => { assert.equal(targetSelected, false); disposed = true; });
            assert.equal(disposed, false, 'a replaced target must remain alive while compilation is pending');
            release();
            if (fail) await assert.rejects(work, /compilation failed/);
            else await work;
            await Promise.resolve();
            assert.equal(disposed, true);
        }
    } finally { geometry.dispose(); material.dispose(); }
});

test('frozen placement descendants refresh when an ancestor moves and sleep when it holds still', async t => {
    const { Group } = await import('three');
    const { PlacementGroup } = await import('../../src/runtime/prefabs/PlacementGroup.ts');
    const parent = new Group(), placement = new PlacementGroup(), mesh = new Group();
    parent.add(placement); placement.add(mesh);
    mesh.position.x = 2;
    mesh.updateMatrix();
    mesh.matrixAutoUpdate = placement.matrixAutoUpdate = false;
    parent.updateMatrixWorld();
    const multiply = t.mock.method(mesh.matrixWorld, 'multiplyMatrices');
    for (let i = 0; i < 60; i++) parent.updateMatrixWorld();
    assert.equal(multiply.mock.callCount(), 0);
    parent.position.x = 10;
    parent.scale.x = 3;
    parent.updateMatrixWorld();
    assert.equal(mesh.matrixWorld.elements[12], 16);
    assert.equal(multiply.mock.callCount(), 1);
});

test('compiled cells skip static descendants and refresh moved placements, edits and late attachments', async t => {
    const { Group } = await import('three');
    const { PlacementGroup } = await import('../../src/runtime/prefabs/PlacementGroup.ts');
    const { notifyObjectChanged } = await import('../../src/runtime/scene/objectChanges.ts');
    const world = new Group(), placement = new PlacementGroup(), cell = new PlacementGroup();
    const branch = new Group(), leaf = new Group(), actor = new Group();
    const camera = new PerspectiveCamera();
    world.add(placement, camera);
    placement.matrixAutoUpdate = false;
    placement.add(cell, actor);
    cell.add(branch); branch.add(leaf);
    leaf.position.x = 2;
    const edit = cell.sleep();
    world.updateMatrixWorld();
    const visits = t.mock.method(leaf, 'updateMatrixWorld');
    const updates = t.mock.method(leaf.matrixWorld, 'multiplyMatrices');
    for (let i = 0; i < 60; i++) {
        camera.rotation.y += 0.01;
        actor.position.x++;
        world.updateMatrixWorld();
    }
    assert.equal(actor.matrixWorld.elements[12], 60);
    assert.equal(visits.mock.callCount(), 0);
    assert.equal(updates.mock.callCount(), 0);
    world.position.set(10, 3, 0);
    world.rotation.z = Math.PI / 2;
    world.scale.x = 2;
    world.updateMatrixWorld();
    assert.ok(new Vector3().setFromMatrixPosition(leaf.matrixWorld).distanceTo(new Vector3(10, 7, 0)) < 1e-9);
    assert.equal(visits.mock.callCount(), 1);
    branch.position.x = 1;
    notifyObjectChanged(branch);
    world.updateMatrixWorld();
    assert.equal(leaf.matrixWorld.elements[13], 9);
    const late = new Group();
    branch.add(late);
    world.updateMatrixWorld();
    const batch = new Group();
    batch.position.x = 4;
    late.add(batch);
    world.updateMatrixWorld();
    assert.equal(batch.matrixWorld.elements[13], 13, 'a nested late batch receives its world matrix');
    late.removeFromParent();
    const previous = visits.mock.callCount();
    late.add(new Group());
    world.updateMatrixWorld();
    assert.equal(visits.mock.callCount(), previous, 'detached objects no longer wake the cell');
    edit();
    leaf.position.x = 5;
    world.updateMatrixWorld();
    assert.equal(leaf.matrixWorld.elements[13], 15, 'edit mode sees direct gizmo writes without notifications');
    const resumeEdit = cell.sleep();
    world.updateMatrixWorld();
    const afterEdit = visits.mock.callCount();
    world.updateMatrixWorld();
    assert.equal(visits.mock.callCount(), afterEdit, 'returning to play sleeps the cell again');
    resumeEdit();
});

test('a static prefab sleeps as a unit, editor moves and gameplay stay live', async t => {
    const { createElement: h, act } = await import('react');
    const { createRoot, extend } = await import('@react-three/fiber');
    const { Group, Mesh } = await import('three');
    const { PrefabInstance } = await import('../../src/runtime/prefabs/PrefabInstance.tsx');
    const { SceneContext, PrefabEditorMode } = await import('../../src/runtime/scene/SceneContext.tsx');
    const { AssetRuntimeContext } = await import('../../src/runtime/assets/AssetRuntime.tsx');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    extend({ Group, Mesh });
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ gl: { render() {}, async compileAsync() {}, setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(() => act(async () => root.unmount()));

    const shelf = state([{ id: 'mug', name: 'mug', components: {
        pose: component('Transform', { position: [1, 0, 0] }), shape: component('Geometry'),
    } }]);
    const actor = state([{ id: 'actor', name: 'Actor', components: {
        motion: component('Runtime', { update: 'object.position.y += 1;' }),
    } }]);
    const assets = { preparePrefab: async document => document };
    const active = new Set();
    const place = (id, document) => h(PrefabInstance, { id, source: document, static: id === 'shelf', onStatus(status) {
        if (status.phase === 'active') active.add(id);
    } });
    let store;
    const render = mode => act(async () => {
        store = root.render(h(SceneContext.Provider, { value: { mode, editable: true } },
            h(AssetRuntimeContext.Provider, { value: assets },
                h('group', { name: 'placement' }, place('shelf', shelf)),
                place('gameplay', actor))));
    });
    await render(PrefabEditorMode.Play);
    const scene = store.getState().scene;
    let frame = 0;
    const advance = () => act(async () => {
        store.getState().advance(++frame / 60, false);
        await new Promise(resolve => setTimeout(resolve, 4));
    });
    for (let i = 0; i < 30 && active.size < 2; i++) await advance();
    assert.deepEqual([...active].sort(), ['gameplay', 'shelf']);
    const mug = scene.getObjectByName('mug'), actorObject = scene.getObjectByName('Actor');
    scene.updateMatrixWorld();
    const visits = t.mock.method(mug, 'updateMatrixWorld');
    const y = actorObject.position.y;
    await advance();
    scene.updateMatrixWorld();
    assert.equal(actorObject.matrixWorld.elements[13], y + 1);
    assert.equal(visits.mock.callCount(), 0);
    scene.getObjectByName('placement').position.x = 10;
    scene.updateMatrixWorld();
    assert.equal(mug.matrixWorld.elements[12], 11);
    scene.updateMatrixWorld();
    assert.equal(visits.mock.callCount(), 1);

    await render(PrefabEditorMode.Edit);
    mug.position.x = 3;
    scene.updateMatrixWorld();
    assert.equal(mug.matrixWorld.elements[12], 13);
    await render(PrefabEditorMode.Play);
    scene.updateMatrixWorld();
    const afterEdit = visits.mock.callCount();
    scene.updateMatrixWorld();
    assert.equal(visits.mock.callCount(), afterEdit);
});

test('supplying a group preserves normal prefab activation and instance spacing', async t => {
    const { createElement: h, act } = await import('react');
    const { createRoot, extend } = await import('@react-three/fiber');
    const { Group, Mesh } = await import('three');
    const { SceneRuntime } = await import('../../src/runtime/SceneRuntime.tsx');
    const { PreparedPrefabInstance } = await import('../../src/runtime/prefabs/PreparedPrefabInstance.tsx');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    extend({ Group, Mesh });
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas), group = new Group();
    const gate = Promise.withResolvers();
    let compiling = false;
    await root.configure({ gl: { render() {}, compileAsync() { compiling = true; return gate.promise; },
        setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { gate.resolve(); await act(async () => root.unmount()); });
    const document = state([
        { id: 'actor', name: 'Actor', components: { motion: component('Runtime', { update: 'object.position.y += 1;' }) } },
        ...[1, 30].map(x => ({ id: 'box' + x, components: {
            pose: component('Transform', { position: [x, 0, 0] }), shape: component('Geometry', { instanced: true }),
        } })),
    ]);
    let store;
    await act(async () => {
        store = root.render(h(SceneRuntime, null, h(PreparedPrefabInstance, { id: 'custom', document, group })));
    });
    const advance = () => act(async () => {
        store.getState().advance(1, false);
        await new Promise(resolve => setTimeout(resolve, 4));
    });
    for (let i = 0; i < 10 && !compiling; i++) await advance();
    assert.ok(compiling);
    await advance();
    assert.equal(group.visible, false);
    assert.equal(group.getObjectByName('Actor').position.y, 0);
    assert.equal(group.getObjectByProperty('isInstancedMesh', true), undefined);
    gate.resolve();
    await advance();
    await advance();
    assert.ok(group.visible);
    assert.ok(group.getObjectByName('Actor').position.y > 0);
});
