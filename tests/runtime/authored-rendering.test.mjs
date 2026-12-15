import test from 'node:test';
import assert from 'node:assert/strict';
import { AgXToneMapping, NoToneMapping, SRGBColorSpace, LinearSRGBColorSpace } from 'three';
import { applyRendererSettings } from '../../src/runtime/components/RenderSettingsComponent.tsx';
import { createDiffuseProbeSH } from '../../src/runtime/components/DiffuseLightProbeComponent.tsx';
import { getPrefabEditorView } from '../../src/editor/sceneView.ts';
import { denormalizePrefab, normalizePrefab } from '../../src/core/prefab.ts';
import { evaluateSceneCommands } from '../../src/core/sceneCommands.ts';
import { getComponent, resolveComponentProperties } from '../../src/core/ComponentRegistry.ts';
import { registerBuiltInComponents } from '../../src/runtime/components/index.ts';
import SkyComponent from '../../src/runtime/components/SkyComponent.tsx';

registerBuiltInComponents();

test('authored render settings override only specified fields and restore their host values', () => {
    const renderer = { toneMapping: NoToneMapping, toneMappingExposure: 2, outputColorSpace: LinearSRGBColorSpace, shadowMap: { enabled: false, type: 1 } };
    const reset = applyRendererSettings(renderer, { toneMapping: 'agx', exposure: 1.05, outputColorSpace: 'srgb' });
    assert.equal(renderer.toneMapping, AgXToneMapping);
    assert.equal(renderer.toneMappingExposure, 1.05);
    assert.equal(renderer.outputColorSpace, SRGBColorSpace);
    reset.restore();
    assert.equal(renderer.toneMapping, NoToneMapping);
    assert.equal(renderer.toneMappingExposure, 2);
    assert.equal(renderer.outputColorSpace, LinearSRGBColorSpace);
    const resetExposure = applyRendererSettings(renderer, { exposure: 0.5 });
    renderer.outputColorSpace = SRGBColorSpace;
    resetExposure.restore();
    assert.equal(renderer.toneMappingExposure, 2);
    assert.equal(renderer.outputColorSpace, SRGBColorSpace, 'unspecified fields are not captured or restored');
});

test('sky, probe and render settings use ordinary discovery, command validation and JSON round trips', () => {
    const original = { root: { id: 'root' } };
    const commands = ['RenderSettings', 'Sky', 'DiffuseLightProbe', 'PostProcessing', 'InstanceSettings'].map((type, i) => ({ op: 'component', id: 'root', key: `c${i}`, component: { type, properties: {} } }));
    const edited = evaluateSceneCommands(original, { commands });
    assert.equal(JSON.parse(JSON.stringify(edited.prefab)).root.components.c0.type, 'RenderSettings');
    assert.ok(getComponent('Sky').properties.turbidity);
    assert.ok(getComponent('DiffuseLightProbe').properties.skyColor);
    assert.throws(() => evaluateSceneCommands(original, { commands: [{ ...commands[0], component: { type: 'RenderSettings', properties: { toneMapping: 'unknown' } } }] }), /toneMapping/);
    assert.throws(() => evaluateSceneCommands(original, { commands: [{ ...commands[1], component: { type: 'Sky', properties: { sunPosition: [1] } } }] }), /sunPosition/);
});

test('frame cap defaults and an explicit uncapped choice survive scene export', () => {
    for (const [properties, expected] of [[{}, 60], [{ fpsCap: undefined }, null], [{ fpsCap: null }, null], [{ fpsCap: 30 }, 30]]) {
        const scene = { root: { id: 'world', components: { render: { type: 'RenderSettings', properties } } } };
        const saved = JSON.parse(JSON.stringify(denormalizePrefab(normalizePrefab(scene))));
        assert.equal(resolveComponentProperties(getComponent('RenderSettings'), saved.root.components.render.properties).fpsCap, expected);
    }
});

test('sampled diffuse probes preserve constant radiance and respond to authored direction', () => {
    const p = resolveComponentProperties(getComponent('DiffuseLightProbe'), { skyColor: '#ffffff', groundColor: '#ffffff' });
    const sh = createDiffuseProbeSH(p);
    assert.ok(Math.abs(sh.coefficients[0].x - Math.sqrt(4 * Math.PI)) < 0.001);
    const directional = createDiffuseProbeSH({ ...p, directionality: 0.65 });
    assert.ok(directional.coefficients[0].x < sh.coefficients[0].x);
    const rotated = createDiffuseProbeSH({ ...p, directionality: 0.65, axis: [1, 0, 0] });
    assert.notDeepEqual(rotated.coefficients, directional.coefficients);
});

test('editor starting view follows authored parent transforms and ignores disabled cameras', () => {
    const view = getPrefabEditorView({ root: { id: 'root', components: { t: { type: 'Transform', properties: { position: [0, 0, -15] } } }, children: [
        { id: 'disabled', disabled: true, components: { c: { type: 'Camera', properties: {} } } },
        { id: 'camera', components: { t: { type: 'Transform', properties: { position: [0, 17, 55], rotation: [0.16, 0, 0] } }, c: { type: 'Camera', properties: { fov: 60, far: 420, focus: 45 } } } },
    ] } });
    assert.deepEqual(view.position, [0, 17, 40]);
    assert.equal(view.fov, 60); assert.equal(view.far, 420);
    assert.ok(view.target[1] > 17); assert.ok(view.target[2] < 0);
});

test('sky uniform edits invalidate static environment capture without replacing its mesh or shader', async t => {
    const { act, createElement: h } = await import('react');
    const { createRoot } = await import('@react-three/fiber');
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ gl: { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });
    let store;
    const render = (turbidity, cloudCoverage) => act(async () => { store = root.render(h(SkyComponent.View, {
        properties: resolveComponentProperties(SkyComponent, { turbidity, cloudCoverage, sunPosition: [0, turbidity, 5], size: 500, sunDisc: false }), enabled: true,
    })); });
    await render(8);
    const sky = store.getState().scene.children.find(object => object.isSkyMesh);
    assert.ok(sky);
    const material = sky.material, revision = sky.userData.environmentVersion;
    await render(12, 0.2);
    assert.equal(store.getState().scene.children.find(object => object.isSkyMesh), sky);
    assert.equal(sky.material, material);
    assert.deepEqual(sky.sunPosition.value.toArray(), [0, 12, 5]);
    assert.deepEqual(sky.scale.toArray(), [500, 500, 500]);
    assert.equal(sky.showSunDisc.value, 0);
    assert.equal(sky.turbidity.value, 12);
    assert.equal(sky.cloudCoverage.value, 0.2);
    assert.equal(sky.userData.environmentVersion, revision + 1);
    await render(12, 0.2);
    assert.equal(sky.userData.environmentVersion, revision + 1, 'unchanged values do not force another environment capture');
});

test('changing postprocessing settings disposes every owned GPU pass, including on unmount', async t => {
    const { act, createElement: h } = await import('react');
    const { createRoot } = await import('@react-three/fiber');
    const { PassNode, RenderPipeline } = await import('three/webgpu');
    const { default: GTAONode } = await import('three/addons/tsl/display/GTAONode.js');
    const { default: BloomNode } = await import('three/addons/tsl/display/BloomNode.js');
    const { default: PostProcessing } = await import('../../src/runtime/components/PostProcessingComponent.tsx');
    const counts = { scene: 0, ao: 0, bloom: 0, pipeline: 0 };
    for (const [name, Type] of Object.entries({ scene: PassNode, ao: GTAONode, bloom: BloomNode, pipeline: RenderPipeline })) {
        const original = Type.prototype.dispose;
        Type.prototype.dispose = function () { counts[name]++; return original.call(this); };
        t.after(() => { Type.prototype.dispose = original; });
    }
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    const renderer = { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas,
        getRenderTarget: () => null, setRenderTarget() {}, getMRT: () => null, setMRT() {} };
    await root.configure({ gl: renderer, size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });
    const render = radius => act(async () => root.render(h(PostProcessing.View, { properties: resolveComponentProperties(PostProcessing, { ambientOcclusion: true, bloom: true, ambientOcclusionRadius: radius }), enabled: true })));
    await render(0.25);
    await render(0.5);
    assert.deepEqual(counts, { scene: 1, ao: 1, bloom: 1, pipeline: 1 });
    await act(async () => root.render(null));
    assert.deepEqual(counts, { scene: 2, ao: 2, bloom: 2, pipeline: 2 });
});

test('scene root settings are explicit, live-editable and inherited without applying nested prefab settings', async t => {
    const { act, createElement: h } = await import('react');
    const { createRoot, extend } = await import('@react-three/fiber');
    const { Group } = await import('three');
    const { createPrefabStore } = await import('../../src/core/prefabStore.ts');
    const { normalizePrefab } = await import('../../src/core/prefab.ts');
    const { PrefabRoot } = await import('../../src/runtime/prefabs/PrefabRoot.tsx');
    const { registerComponent } = await import('../../src/core/ComponentRegistry.ts');
    const { RenderPipeline } = await import('three/webgpu');
    const draws = { raw: 0, effects: 0 };
    t.mock.method(RenderPipeline.prototype, 'render', () => { draws.effects++; });
    extend({ Group }); globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const nested = { root: { id: 'nested', components: { render: { type: 'RenderSettings', properties: { exposure: 7 } } } } };
    registerComponent({ name: 'NestedSettingsTest', properties: {}, View: () => h(PrefabRoot, { data: nested }) });
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const renderer = { render() { draws.raw++; }, setSize() {}, setPixelRatio() {}, domElement: canvas,
        toneMapping: NoToneMapping, toneMappingExposure: 1.8, outputColorSpace: LinearSRGBColorSpace,
        shadowMap: { enabled: false, type: 1 },
        getRenderTarget: () => null, setRenderTarget() {}, getMRT: () => null, setMRT() {},
    };
    const root = createRoot(canvas);
    await root.configure({ gl: renderer, size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });
    const data = { root: { id: 'root', components: {}, children: [{ id: 'nested-host', components: { child: { type: 'NestedSettingsTest', properties: {} } } }] } };
    const store = createPrefabStore(data);
    let state;
    await act(async () => { state = root.render(h(PrefabRoot, { store })); });
    const baseline = { exposure: renderer.toneMappingExposure, mapping: renderer.toneMapping, space: renderer.outputColorSpace };
    assert.equal(baseline.exposure, 1.8, 'nested prefab presentation does not configure the outer scene');
    await act(async () => state.getState().advance(0.1, false));
    assert.deepEqual(draws, { raw: 1, effects: 0 }, 'without effects, a frame uses the host renderer');
    const update = components => act(async () => store.getState().restoreState(normalizePrefab({ ...data, root: { ...data.root, components } })));
    await update({ render: { type: 'RenderSettings', properties: {} }, post: { type: 'PostProcessing', properties: {} } });
    assert.equal(renderer.toneMappingExposure, baseline.exposure);
    assert.equal(renderer.toneMapping, baseline.mapping);
    assert.equal(renderer.outputColorSpace, baseline.space);
    await act(async () => state.getState().advance(0.2, false));
    assert.deepEqual(draws, { raw: 2, effects: 0 }, 'empty settings preserve normal rendering');
    await update({ render: { type: 'RenderSettings', properties: { exposure: 0.75, shadows: true } } });
    assert.equal(renderer.toneMappingExposure, 0.75);
    assert.equal(renderer.toneMapping, baseline.mapping);
    assert.equal(renderer.shadowMap.enabled, true);
    await act(async () => { await root.configure({ frameloop: 'never', size: { width: 110, height: 100, top: 0, left: 0 } }); });
    assert.equal(renderer.shadowMap.enabled, false, 'canvas reconfiguration reapplies its shadow default');
    await act(async () => state.getState().advance(1, false));
    assert.equal(renderer.shadowMap.enabled, true, 'authored settings survive canvas reconfiguration before rendering');
    await update({ post: { type: 'PostProcessing', properties: { bloom: true } } });
    assert.equal(renderer.toneMappingExposure, baseline.exposure);
    assert.equal(renderer.shadowMap.enabled, false);
    draws.raw = 0;
    await act(async () => state.getState().advance(2, false));
    assert.deepEqual(draws, { raw: 0, effects: 1 }, 'enabled effects render the composed frame exactly once');
    await act(async () => { root.render(h(PrefabRoot, { store, editMode: true })); });
    await act(async () => state.getState().advance(3, false));
    assert.deepEqual(draws, { raw: 1, effects: 1 }, 'Edit renders directly with bloom still authored');
    await act(async () => { root.render(h(PrefabRoot, { store, editMode: false })); });
    await act(async () => state.getState().advance(4, false));
    assert.deepEqual(draws, { raw: 1, effects: 2 }, 'Play resumes the authored effects');
    await update({});
    await act(async () => state.getState().advance(5, false));
    assert.deepEqual(draws, { raw: 2, effects: 2 }, 'removing effects restores normal rendering');
});

test('scene-scope components are discoverable and edits reject child placement or duplicate owners', () => {
    const { scope } = getComponent('InstanceSettings');
    assert.equal(scope, 'scene');
    const prefab = { root: { id: 'root', children: [{ id: 'child' }] } };
    assert.throws(() => evaluateSceneCommands(prefab, { commands: [{ op: 'component', id: 'child', key: 'instances', component: { type: 'InstanceSettings', properties: {} } }] }), /scene root/);
    assert.throws(() => evaluateSceneCommands(prefab, { commands: [{ op: 'component', id: 'root', key: 'a', component: { type: 'InstanceSettings', properties: {} } },
        { op: 'component', id: 'root', key: 'b', component: { type: 'InstanceSettings', properties: {} } }] }), /exclusive group/);
    const replacement = { id: 'new-root', components: { instances: { type: 'InstanceSettings', properties: {} } } };
    assert.equal(evaluateSceneCommands(prefab, { commands: [{ op: 'replaceNode', id: 'root', node: replacement }] }).prefab.root.id, 'new-root');
});

test('root instance settings reconfigure the real mesh grid and restore its default when removed', async t => {
    const { act, createElement: h, useRef } = await import('react');
    const { createRoot, extend } = await import('@react-three/fiber');
    const { Group, Mesh, BoxGeometry, MeshBasicMaterial } = await import('three');
    const { createPrefabStore } = await import('../../src/core/prefabStore.ts');
    const { normalizePrefab } = await import('../../src/core/prefab.ts');
    const { PrefabRoot } = await import('../../src/runtime/prefabs/PrefabRoot.tsx');
    const { registerComponent } = await import('../../src/core/ComponentRegistry.ts');
    const { useMeshInstanceRegistration } = await import('../../src/runtime/rendering/MeshInstanceProvider.tsx');
    extend({ Group }); globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const geometry = new BoxGeometry(), material = new MeshBasicMaterial();
    registerComponent({ name: 'InstanceGridSource', properties: {}, View() {
        const mesh = useRef(new Mesh(geometry, material));
        useMeshInstanceRegistration(mesh, true); return h('primitive', { object: mesh.current });
    } });
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ gl: { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas }, size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); geometry.dispose(); material.dispose(); });
    const children = [0, 30].map((x, i) => ({ id: `mesh-${i}`, components: { source: { type: 'InstanceGridSource', properties: {} }, transform: { type: 'Transform', properties: { position: [x, 0, 0] } } } }));
    const data = size => ({ root: { id: 'root', components: size ? { chunks: { type: 'InstanceSettings', properties: { batchCellSize: size } } } : {}, children } });
    const store = createPrefabStore(data(10)); let state;
    await act(async () => { state = root.render(h(PrefabRoot, { store })); state.getState().advance(1, false); });
    const batches = () => { const found = []; state.getState().scene.traverse(o => { if (o.isInstancedMesh) found.push(o); }); return found; };
    await act(async () => state.getState().advance(2, false));
    assert.equal(batches().length, 0);
    await act(async () => store.getState().restoreState(normalizePrefab(data(64))));
    await act(async () => state.getState().advance(3, false));
    assert.equal(batches().length, 1); assert.equal(batches()[0].count, 2);
    await act(async () => store.getState().restoreState(normalizePrefab(data())));
    await act(async () => state.getState().advance(4, false));
    assert.equal(batches().length, 0);
});

test('streamed local lights share a stable shader key across prefab roots', async t => {
    const { act, createElement: h } = await import('react');
    const { createRoot, extend } = await import('@react-three/fiber');
    const { Group } = await import('three');
    const { PrefabRoot } = await import('../../src/runtime/prefabs/PrefabRoot.tsx');
    const { createPrefabStore } = await import('../../src/core/prefabStore.ts');
    const { ClusteredLighting } = await import('three/examples/jsm/lighting/ClusteredLighting.js');
    extend({ Group }); globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const { Lighting, PointLight, Scene, SpotLight } = await import('three/webgpu');
    const fallback = new Lighting(), renderer = { lighting: fallback, render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas };
    const root = createRoot(canvas);
    await root.configure({ gl: renderer, size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    const document = createPrefabStore({ root: { id: 'root' } });
    let disposals = 0;
    const dispose = ClusteredLighting.prototype.dispose;
    ClusteredLighting.prototype.dispose = function () { disposals++; return dispose.call(this); };
    t.after(async () => { await act(async () => root.unmount()); ClusteredLighting.prototype.dispose = dispose; });
    await act(async () => root.render(h(PrefabRoot, { key: 'first', store: document })));
    const automatic = renderer.lighting;
    assert.ok(automatic instanceof ClusteredLighting);
    const lights = renderer.lighting.getNode(new Scene());
    const point = new PointLight(), spot = new SpotLight();
    const key = lights.customCacheKey();
    for (const streamed of [[point], [point, spot], [spot], []]) {
        lights.setLights(streamed);
        assert.equal(lights.customCacheKey(), key);
        assert.deepEqual(lights.clusteredLights, streamed);
    }
    spot.castShadow = true;
    lights.setLights([spot]);
    assert.deepEqual(lights.getBuiltinLights(), [spot]);
    const second = createPrefabStore({ root: { id: 'other' } });
    const pair = first => [first && h(PrefabRoot, { key: 'first', store: document }),
        h(PrefabRoot, { key: 'second', store: second })];
    await act(async () => root.render(pair(true)));
    assert.equal(renderer.lighting, automatic);
    await act(async () => root.render(pair(false)));
    assert.equal(renderer.lighting, automatic);
    await act(async () => root.render(null));
    assert.equal(renderer.lighting, fallback);
    assert.equal(disposals, 1);
    const custom = new ClusteredLighting(32);
    renderer.lighting = custom;
    await act(async () => root.render(pair(true)));
    await act(async () => root.render(null));
    assert.equal(renderer.lighting, custom);
    assert.equal(disposals, 1);
    custom.dispose();
});

test('declarative fog restores the host scene and probe edits preserve the light object', async t => {
    const { act, createElement: h } = await import('react');
    const { createRoot, extend } = await import('@react-three/fiber');
    const { Fog, Group, LightProbe, Scene } = await import('three');
    const { PrefabRoot } = await import('../../src/runtime/prefabs/PrefabRoot.tsx');
    const { createPrefabStore } = await import('../../src/core/prefabStore.ts');
    extend({ Fog, Group, LightProbe }); globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const scene = new Scene(), originalFog = new Fog('#123456', 3, 40);
    scene.fog = originalFog;
    const root = createRoot(canvas);
    await root.configure({ scene, gl: { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });
    const store = createPrefabStore({ root: { id: 'world', children: [
        { id: 'fog', components: { fog: { type: 'Fog', properties: { color: '#abcdef', near: 5, far: 80 } } } },
        { id: 'probe', components: { probe: { type: 'DiffuseLightProbe', properties: { intensity: 0.3 } } } },
    ] } });
    await act(async () => root.render(h(PrefabRoot, { store })));
    assert.equal(scene.fog.color.getHexString(), 'abcdef');
    assert.equal(scene.fog.far, 80);
    const fog = scene.fog;
    await act(async () => store.getState().updateNode('fog', node => ({ ...node, components: {
        fog: { type: 'Fog', properties: { color: '#abcdef', near: 10, far: 120 } },
    } })));
    assert.equal(scene.fog, fog);
    assert.equal(fog.near, 10);
    assert.equal(fog.far, 120);
    let probe;
    scene.traverse(object => { if (object.isLightProbe) probe = object; });
    assert.ok(probe);
    const before = probe.sh.coefficients[0].clone();
    await act(async () => store.getState().updateNode('probe', node => ({ ...node, components: {
        probe: { type: 'DiffuseLightProbe', properties: { intensity: 0.8, skyColor: '#ffffff' } },
    } })));
    assert.ok(probe.parent, 'editing probe values keeps the existing light mounted');
    assert.equal(probe.intensity, 0.8);
    assert.notDeepEqual(probe.sh.coefficients[0], before);
    await act(async () => {
        for (const id of ['fog', 'probe']) store.getState().updateNode(id, node => ({ ...node, components: {} }));
    });
    assert.equal(scene.fog, originalFog);
    assert.equal(probe.parent, null);
});

test('capped and uncapped canvases share one pair of global effects per display tick', async t => {
    const { act, createElement: h } = await import('react');
    const { createRoot, addEffect, addAfterEffect } = await import('@react-three/fiber');
    const settings = getComponent('RenderSettings').View;
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const callbacks = new Map(), roots = [], stores = [], caps = [60, 30, null];
    const counts = [0, 0, 0];
    let id = 0, now = 100, before = 0, after = 0;
    const originalRAF = globalThis.requestAnimationFrame, originalCancel = globalThis.cancelAnimationFrame;
    t.mock.method(performance, 'now', () => now);
    globalThis.requestAnimationFrame = callback => { callbacks.set(++id, callback); return id; };
    globalThis.cancelAnimationFrame = handle => callbacks.delete(handle);
    const stopBefore = addEffect(() => before++), stopAfter = addAfterEffect(() => after++);
    t.after(async () => {
        stopBefore(); stopAfter();
        for (const root of roots) await act(() => root.unmount());
        frame();
        globalThis.requestAnimationFrame = originalRAF;
        globalThis.cancelAnimationFrame = originalCancel;
    });
    function frame(step = 1000 / 120) {
        now += step;
        for (const [handle, callback] of [...callbacks]) if (callbacks.delete(handle)) callback(now);
    }
    for (const [i, fpsCap] of caps.entries()) {
        const canvas = { width: 64, height: 64, style: {}, addEventListener() {}, removeEventListener() {} };
        const root = createRoot(canvas);
        roots.push(root);
        await root.configure({ gl: { render() { counts[i]++; }, setSize() {}, setPixelRatio() {}, domElement: canvas, shadowMap: {} },
            size: { width: 64, height: 64, top: 0, left: 0 } });
        await act(() => { stores.push(root.render(h(settings, { properties: { fpsCap }, enabled: true }))); });
    }
    for (let i = 0; i < 5; i++) frame();
    counts.fill(0); before = after = 0;
    for (let i = 0; i < 120; i++) {
        for (const store of stores) store.getState().invalidate();
        frame();
    }
    assert.deepEqual(counts, [60, 30, 120]);
    assert.deepEqual([before, after], [120, 120]);

    // With one capped canvas left, skip the intervening 120 Hz refresh.
    // The due tick must draw immediately without an external invalidation.
    stores[1].setState({ frameloop: 'never' });
    stores[2].setState({ frameloop: 'never' });
    const previous = counts[0];
    for (let i = 0; i < 4 && counts[0] === previous; i++) {
        frame();
        await Promise.resolve();
    }
    assert.equal(counts[0], previous + 1);
    for (let i = 1; i <= 4; i++) {
        frame(1000 / 60);
        await Promise.resolve();
        assert.equal(counts[0], previous + 1 + i);
    }
});

test('live Environment edits preserve the scene binding, capture children and unrelated meshes', async t => {
    const { act, createElement: h, useLayoutEffect } = await import('react');
    const { createRoot, extend, useThree } = await import('@react-three/fiber');
    const { CubeCamera, Group, Mesh, Scene, Texture } = await import('three');
    const { PrefabRoot, registerComponent } = await import('../../src/viewer/index.ts');
    extend({ Group, Mesh });
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const scene = new Scene(), original = new Texture(), background = new Texture();
    scene.background = background;
    scene.environmentIntensity = 0.4;
    let map = original, worldRenders = 0, mounts = 0, captureScene;
    const writes = [];
    Object.defineProperty(scene, 'environment', {
        get: () => map, set: value => { writes.push(value); map = value; },
    });
    registerComponent({ name: 'EnvironmentIdentityProbe', slot: 'leaf', properties: {}, View() {
        const current = useThree(state => state.scene);
        if (current === scene) worldRenders++;
        else captureScene = current;
        useLayoutEffect(() => { mounts++; }, []);
        return null;
    } });
    const { AssetCacheContext, createAssetCache } = await import('../../src/runtime/assets/assetCache.ts');
    const pending = Promise.withResolvers();
    const cache = createAssetCache({ texture: () => pending.promise });
    t.after(() => cache.dispose());
    const capture = t.mock.method(CubeCamera.prototype, 'update', () => {});
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ scene, gl: { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });
    const probe = { type: 'EnvironmentIdentityProbe', properties: {} };
    const settings = { intensity: 1, resolution: 128 };
    const skyProps = { turbidity: 5 };
    const image = { materialType: 'basic', side: 'BackSide' };
    const data = { root: { id: 'root', children: [
        { id: 'env', name: 'env', components: { lighting: { type: 'Environment', properties: settings } },
            children: [
                { id: 'sky', components: { probe, sky: { type: 'Sky', properties: skyProps } } },
                { id: 'sphere', name: 'sphere', components: {
                    shape: { type: 'Geometry', properties: { geometryType: 'sphere' } },
                    surface: { type: 'Material', properties: image },
                } },
            ] },
        { id: 'world', name: 'world', components: { probe, shape: { type: 'Geometry', properties: {} } } },
    ] } };
    let store, frame = 0;
    async function show() {
        await act(async () => { store = root.render(h(AssetCacheContext.Provider, { value: cache },
            h(PrefabRoot, { data: structuredClone(data) }))); });
        await act(async () => store.getState().advance(++frame, false));
    }
    await show();
    const texture = scene.environment, env = scene.getObjectByName('env');
    const sky = captureScene.getObjectByProperty('isSkyMesh', true);
    const world = scene.getObjectByName('world').children.find(o => o.isMesh);
    assert.ok(texture?.isCubeTexture && sky && world);
    assert.equal(capture.mock.callCount(), 1);
    writes.length = 0;
    Object.assign(settings, { intensity: 2, environmentRotation: [0, 1, 0], background: false });
    await show();
    assert.equal(scene.environmentIntensity, 2);
    assert.equal(scene.environmentRotation.y, 1);
    assert.equal(scene.background, background);
    assert.equal(writes.length, 0, 'do not detach and reattach the same map');
    assert.equal(capture.mock.callCount(), 1);
    settings.background = true;
    skyProps.turbidity = 9;
    await show();
    await show();
    assert.equal(scene.background, texture);
    assert.equal(scene.environment, texture);
    assert.equal(sky.turbidity.value, 9);
    assert.equal(capture.mock.callCount(), 2);
    settings.resolution = 256;
    await show();
    assert.equal(writes.length, 1, 'swap directly to the resized map');
    assert.equal(scene.environment.image[0].width, 256);
    assert.equal(scene.background, scene.environment);
    assert.equal(capture.mock.callCount(), 3);
    assert.equal(scene.getObjectByName('env'), env);
    assert.equal(captureScene.getObjectByProperty('isSkyMesh', true), sky);
    assert.equal(scene.getObjectByName('world').children.find(o => o.isMesh), world);
    assert.equal(worldRenders, 1);
    assert.equal(mounts, 2);
    const resized = scene.environment;
    const sphere = captureScene.getObjectByName('sphere').children.find(o => o.isMesh);
    image.texture = '/new-sky.jpg';
    await show();
    assert.equal(scene.environment, resized);
    assert.equal(capture.mock.callCount(), 3, 'keep the last complete capture while the image loads');
    const replacement = new Texture();
    await act(async () => { pending.resolve(replacement); });
    await show();
    assert.equal(captureScene.getObjectByName('sphere').children.find(o => o.isMesh), sphere);
    assert.equal(sphere.material.map.source, replacement.source);
    assert.equal(capture.mock.callCount(), 4);
    assert.equal(writes.length, 1);
    assert.equal(worldRenders, 1);
    settings.frames = 0;
    await show();
    await show();
    assert.equal(capture.mock.callCount(), 6, 'continuous mode captures every frame');
    settings.frames = 1;
    await show();
    await show();
    assert.equal(capture.mock.callCount(), 7, 'return to one capture without replacing the map');
    assert.equal(scene.environment, resized);
    data.root.children.shift();
    await show();
    assert.equal(scene.environment, original);
    assert.equal(scene.background, background);
    assert.equal(scene.environmentIntensity, 0.4);
    assert.equal(scene.environmentRotation.y, 0);
});
