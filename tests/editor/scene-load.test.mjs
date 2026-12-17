import test from 'node:test';
import assert from 'node:assert/strict';
import { createSceneAgent } from '../../src/editor/agent/sceneAgent.ts';
import { createPrefabStore } from '../../src/core/prefabStore.ts';
import { createPrefabHistory } from '../../src/core/prefabHistory.ts';
import { registerComponent } from '../../src/core/ComponentRegistry.ts';
import Transform from '../../src/runtime/components/TransformComponent.tsx';

registerComponent(Transform);
function fixture(overrides = {}) {
    const store = createPrefabStore({ name: 'Load test scene', root: { id: 'root', children: [{ id: 'wall', name: 'Concrete wall', components: {
        transform: { type: 'Transform', properties: { position: [1, 0, 0] } },
    } }] } });
    const history = createPrefabHistory(store); history.connect();
    let mode = 'edit', selection = null;
    const service = createSceneAgent(store, () => ({
        mode: () => mode, setMode: value => { mode = value; }, selectedId: () => selection, setSelection: id => { selection = id; },
        transaction: history.transaction, beforeCommit() {}, undo: history.undo, redo: history.redo,
        history: history.getSnapshot, canSave: () => false, save: async () => {},
        captureView: async () => ({ mimeType: 'image/png', dataUrl: 'data:image/png;base64,cG5n', width: 1, height: 1 }),
        focusNode() {}, ...overrides,
    }));
    return { service, scene: service.scene };
}

test('URL scene loading uses fresh data, validates, shares undo and exposes selection without UI', async () => {
    const next = { name: 'Loaded scene', root: { id: 'loaded', children: [{ id: 'part' }] } };
    const f = fixture({ loadPrefab: async (url, options) => {
        assert.equal(url, '/scene.json'); assert.equal(options.fresh, true); assert.ok(options.signal instanceof AbortSignal);
        return next;
    } });
    const result = await f.scene.load({ url: '/scene.json', expectedRevision: f.scene.info().revision });
    assert.equal(result.source, '/scene.json');
    assert.equal(result.nodeCount, 2); assert.equal(result.rootId, 'loaded');
    assert.equal(result.createdIds, undefined, 'loading a large scene returns a compact summary');
    assert.equal(f.scene.info().rootId, 'loaded');
    f.scene.select({ id: 'part' }); assert.equal(f.scene.info().selectedId, 'part');
    f.scene.select({ id: null }); assert.equal(f.scene.info().selectedId, null);
    f.scene.undo(); assert.equal(f.scene.info().rootId, 'root');
    f.scene.redo(); assert.equal(f.scene.info().rootId, 'loaded');
    const invalid = fixture({ loadPrefab: async () => ({ root: { id: 7 } }) });
    await assert.rejects(invalid.scene.load({ url: '/bad.json' }));
    assert.equal(invalid.scene.info().rootId, 'root'); assert.equal(invalid.scene.info().canUndo, false);
});

test('late loads reject intervening edits, cancellation, mode changes and editor disposal', async () => {
    const next = { root: { id: 'loaded' } };
    let finish, signal;
    const f = fixture({ loadPrefab: (_url, options) => { signal = options.signal; return new Promise(resolve => { finish = resolve; }); } });
    let pending = f.scene.load({ url: '/scene.json' });
    f.scene.update({ id: 'wall', patch: { name: 'Keep this edit' } }); finish(next);
    await assert.rejects(pending, /revision conflict/); assert.equal(f.scene.get({ id: 'wall' }).node.name, 'Keep this edit');
    const abort = new AbortController(); pending = f.scene.load({ url: '/scene.json' }, { signal: abort.signal });
    abort.abort(); finish(next); await assert.rejects(pending, { name: 'AbortError' }); assert.equal(signal.aborted, true);
    pending = f.scene.load({ url: '/scene.json' }); await f.scene.setMode({ mode: 'play' }); finish(next);
    await assert.rejects(pending, /edit mode/); await f.scene.setMode({ mode: 'edit' });
    pending = f.scene.load({ url: '/scene.json' }); f.service.dispose(); assert.equal(signal.aborted, true);
    finish(next); await assert.rejects(pending, { name: 'AbortError' });
    f.service.activate(); pending = f.scene.load({ url: '/scene.json' }); assert.equal(signal.aborted, false);
    finish(next); await pending; assert.equal(f.scene.info().rootId, 'loaded');
});
