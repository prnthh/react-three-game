import test from 'node:test';
import assert from 'node:assert/strict';
import { act, createElement as h, useLayoutEffect } from 'react';
import { createRoot, extend } from '@react-three/fiber';
import { Group } from 'three';
import { NodeMountBudget, ScheduledGroup } from '../../src/runtime/prefabs/NodeMountBudget.tsx';

test('scheduled groups hide immediately, release fairly and cancel reversed changes', async t => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    extend({ Group });
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ gl: { domElement: canvas, render() {}, setSize() {}, setPixelRatio() {} },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(() => act(async () => root.unmount()));
    const events = [];
    function Child({ name }) {
        useLayoutEffect(() => {
            events.push('+' + name);
            return () => { events.push('-' + name); };
        }, [name]);
        return h('group', { name });
    }
    let store;
    const render = active => act(async () => {
        store = root.render(h(NodeMountBudget, { nodesPerFrame: 1 }, [...'abcde'].map(name =>
            h(ScheduledGroup, { key: name, active: active.includes(name) }, h(Child, { name })))));
    });
    let frame = 0;
    const advance = () => act(async () => store.getState().advance(++frame, false));
    await render('ab');
    await advance();
    await advance();
    const a = store.getState().scene.getObjectByName('a');
    await render('cde');
    assert.equal(a.parent.visible, false);
    await advance();
    await advance();
    await advance();
    assert.deepEqual(events, ['+a', '+b', '+c', '+d', '-a']);
    await render('bcd');
    await advance();
    assert.equal(store.getState().scene.getObjectByName('b').parent.visible, true);
    assert.deepEqual(events, ['+a', '+b', '+c', '+d', '-a'], 'pending release and mount were cancelled');
    await render('');
    for (let i = 0; i < 3; i++) await advance();
    assert.deepEqual(events.slice(-3), ['-b', '-c', '-d']);
});
