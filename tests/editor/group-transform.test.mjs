import test from 'node:test';
import assert from 'node:assert/strict';
import { Group, Vector3 } from 'three';
import { beginGroupTransform } from '../../src/editor/groupTransform.ts';

const xyz = object => object.getWorldPosition(new Vector3()).toArray();
function near(actual, expected) {
    actual.forEach((v, i) => assert.ok(Math.abs(v - expected[i]) < 1e-9, `${actual} != ${expected}`));
}
test('group previews use the shared pivot across parents and preserve selected subtrees', () => {
    const scene = new Group(), parent = new Group(), left = new Group(), right = new Group();
    const child = new Group(), pivot = new Group();
    scene.add(parent, right, pivot);
    parent.rotation.z = Math.PI / 2;
    parent.scale.setScalar(2);
    parent.add(left);
    left.position.y = 1;
    left.add(child);
    child.position.x = 1;
    right.position.x = 2;
    const drag = beginGroupTransform([left, right, child].map(object => ({ id: object.uuid, object })), pivot);
    assert.equal(drag.roots.length, 2);
    pivot.position.y = 3;
    drag.preview('translate');
    near(xyz(left), [-2, 3, 0]);
    near(xyz(right), [2, 3, 0]);
    near(xyz(child), [-2, 5, 0]);
    drag.restore();
    pivot.position.y = 0;
    pivot.rotation.z = Math.PI / 2;
    drag.preview('rotate');
    near(xyz(left), [0, -2, 0]);
    near(xyz(right), [0, 2, 0]);
    near(xyz(child), [-2, -2, 0]);
    drag.restore();
    pivot.rotation.z = 0;
    pivot.scale.x = 3;
    drag.preview('scale');
    drag.preview('scale');
    near(xyz(left), [-6, 0, 0]);
    near(xyz(right), [6, 0, 0]);
    near(left.scale.toArray(), [1, 3, 1]);
    near(right.scale.toArray(), [3, 1, 1]);
    drag.restore();
    near(xyz(left), [-2, 0, 0]);
    near(xyz(child), [-2, 2, 0]);
    near(right.scale.toArray(), [1, 1, 1]);
});

test('group rotation keeps a mirrored subtree aligned with its orbit', () => {
    const scene = new Group(), mirror = new Group(), node = new Group(), tip = new Group(), pivot = new Group();
    scene.add(mirror, pivot);
    mirror.scale.y = -1;
    mirror.add(node);
    node.position.x = 1;
    node.add(tip);
    tip.position.x = 1;
    const drag = beginGroupTransform([{ id: 'node', object: node }], pivot);
    pivot.rotation.z = Math.PI / 2;
    drag.preview('rotate');
    near(xyz(node), [0, 1, 0]);
    near(xyz(tip), [0, 2, 0]);
});
