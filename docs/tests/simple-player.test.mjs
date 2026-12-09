import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { Object3D } from 'three';
import { createRagdollSettings } from 'react-three-game/core';
import { b3, CapsuleMover } from 'react-three-game/physics';
import { CharacterControllerComponent } from '../app/demo/components/CharacterControllerComponent.tsx';
import { Box3DWorld } from '../app/demo/components/box3d/Box3DWorld.ts';
import { createRagdoll } from '../app/demo/components/box3d/Box3DRagdollComponent.tsx';
import village from '../public/prefabs/village/village.json' with { type: 'json' };
import { createPlatformSupport } from '../app/demo/killbox/components/platformSupport.ts';

describe('Village Box3D physics', () => {
    test('the player can walk on terrain, push a sleeping box, and stop at a wall', t => {
        const player = village.root.children.find(node => node.id === 'player').components.player;
        assert.equal(player.type, CharacterControllerComponent.name);
        const radius = player.properties.radius ?? CharacterControllerComponent.properties.radius.default;
        const height = player.properties.height ?? CharacterControllerComponent.properties.height.default;
        const world = new Box3DWorld();
        t.after(() => world.dispose());
        world.createTerrain(new Float32Array([-10, 0, -10, -10, 0, 10, 10, 0, 10, 10, 0, -10]),
            new Uint32Array([0, 1, 2, 0, 2, 3]), .8);
        world.createBox([10, 2, .25], { position: [0, 2, -5] });
        const carton = world.createBox([.25, .4, .3], {
            type: b3.b3BodyType.b3_dynamicBody, position: [0, .4, -1], isAwake: false, friction: .8,
        });
        assert.equal(b3.b3Body_IsAwake(carton), false);
        const character = world.createCharacter([0, height / 2 + .02, 0], radius, height, player.properties.pushForce);
        let woke = false;
        for (let i = 0; i < 120; i++) {
            character.step(0, -player.properties.speed, 0, 1 / 60);
            world.step(1 / 60);
            woke ||= b3.b3Body_IsAwake(carton);
        }
        assert.ok(woke, 'contact wakes the box');
        const [, , boxZ] = b3.b3Body_GetPosition([0, 0, 0], carton);
        assert.ok(boxZ < -1.5 && boxZ > -4.75, `box moved forward and stayed inside the wall: ${boxZ}`);
        const [, y, z] = character.position;
        assert.ok(Math.abs(y - height / 2) < .02, `terrain supports the capsule: ${y}`);
        assert.ok(z > -4.75 + radius - .01, `wall blocks the capsule: ${z}`);
    });

    test('seated ragdolls fall as jointed bodies and release their joints on removal', t => {
        const world = new Box3DWorld();
        t.after(() => world.dispose());
        world.createBox([10, .5, 10], { position: [0, -.5, 0] });
        const mount = new Object3D();
        mount.position.y = .8;
        const rig = createRagdollSettings(1.02, .16, 1.15, 0, true);
        const bodies = createRagdoll(world, mount, rig, true, [0, 0, -.3], [0, 0, 0]);
        assert.equal(bodies.size, 11);
        assert.equal(b3.b3World_GetCounters(world.world).jointCount, 10);
        for (let i = 0; i < 180; i++) world.step(1 / 60);
        for (const body of bodies.values()) {
            const [x, y, z] = b3.b3Body_GetPosition([0, 0, 0], body);
            assert.ok(y >= 0 && y < .65 && Math.abs(x) < 2 && Math.abs(z) < 2);
        }
        bodies.forEach(body => world.removeBody(body));
        assert.equal(b3.b3World_GetCounters(world.world).jointCount, 0);
    });
});

describe('Moving platform support', () => {
    for (const fps of [20, 60, 144]) test(`lift carries the player up, down and sideways at ${fps} FPS`, t => {
        const world = new Box3DWorld();
        t.after(() => world.dispose());
        const platform = world.createBox([1, .05, 1], { type: b3.b3BodyType.b3_kinematicBody });
        const mover = new CapsuleMover(world.world, .35);
        const position = [0, .85, 0];
        const support = createPlatformSupport();
        support.capture(platform);
        let height = 0, x = 0;
        const delta = 1 / fps;
        let clock = 0;
        for (const speed of [5, 0, -17.2, 0, 5]) {
            for (let frame = 0; frame < fps; frame++) {
                height += speed * delta;
                x += delta;
                clock += delta;
                world.setTarget(platform, { position: [x, height, 0], quaternion: [0, 0, 0, 1] });
                world.step(delta);
                support.carry(position);
                while (clock + 1e-9 >= 1 / 60) {
                    let groundedOn = null;
                    const motion = mover.move([position[0], position[1] - .8, position[2]], 1.6, [0, -9.81 / 60, 0], 1 / 60,
                        undefined, (shape, normal) => { if (normal[1] > .65) groundedOn = b3.b3Shape_GetBody(shape); });
                    position[0] = motion.position[0];
                    position[1] = motion.position[1] + .8;
                    position[2] = motion.position[2];
                    support.capture(motion.grounded ? groundedOn : null);
                    clock -= 1 / 60;
                }
                const platformPosition = b3.b3Body_GetPosition([0, 0, 0], platform);
                assert.ok(Math.abs(position[1] - platformPosition[1] - .85) < .02, 'player stays on the lift up and down');
                assert.ok(Math.abs(position[0] - platformPosition[0]) < .01, 'horizontal carry');
                assert.equal(support.body?.index1, platform.index1);
            }
        }
        assert.ok(Math.abs(b3.b3Body_GetPosition([0, 0, 0], platform)[1] - height) < .02);
        support.clear();
        const start = [...position];
        world.setTarget(platform, { position: [x, height - 1, 0], quaternion: [0, 0, 0, 1] });
        world.step(1 / 60);
        support.carry(position);
        assert.deepEqual(position, start, 'jumping detaches from the lift');
    });
});
