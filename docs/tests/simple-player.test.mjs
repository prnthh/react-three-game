import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { BackSide, DoubleSide, Bone, Layers, Mesh, Object3D, CatmullRomCurve3, LineCurve3, Vector3 } from 'three';
import { createRagdollSettings } from 'react-three-game/core';
import { b3, CapsuleMover } from 'react-three-game/physics';
import { CharacterControllerComponent } from '../app/demo/controller-workshop/components/CharacterControllerComponent.tsx';
import { Box3DWorld } from '../app/demo/components/box3d/Box3DWorld.ts';
import { createRagdoll } from '../app/demo/components/box3d/Box3DRagdollComponent.tsx';
import village from '../public/prefabs/village/village.json' with { type: 'json' };
import { platformProgress, samplePlatformPath } from '../app/demo/controller-workshop/components/MovingPlatformComponent.tsx';
import workshop from '../app/demo/controller-workshop/scene.json' with { type: 'json' };
import killbox from '../public/prefabs/killbox/killbox.json' with { type: 'json' };
import { createPlatformSupport } from '../app/demo/components/box3d/platformSupport.ts';
import { headLayer, setBodyShadowSide, setHeadShadowLayer } from '../app/demo/controller-workshop/components/firstPersonBody.ts';
import { colliderEdges } from '../app/demo/components/box3d/ColliderOutlines.tsx';

test('first-person clothing casts from back faces without altering shared materials', () => {
    const root = new Object3D(), shirt = new Mesh(), sleeve = new Mesh();
    const material = shirt.material;
    material.side = DoubleSide;
    sleeve.material = [material];
    root.add(shirt, sleeve);
    const restore = setBodyShadowSide(root);
    assert.equal(material.shadowSide, null);
    assert.equal(shirt.material.shadowSide, BackSide);
    assert.equal(shirt.material.side, DoubleSide);
    assert.equal(shirt.material, sleeve.material[0]);
    restore();
    assert.equal(shirt.material, material);
    assert.equal(sleeve.material[0], material);
});

test('first-person head meshes and attachments still cast shadows and return in Edit mode', () => {
    const root = new Object3D(), head = new Bone(), camera = new Layers(), sun = new Layers();
    sun.enable(headLayer);
    head.name = 'mixamorigHead';
    const hat = new Mesh(), face = new Mesh(), shirt = new Mesh();
    face.name = 'Head_mesh_1';
    shirt.name = 'Shirt_mesh';
    face.layers.enable(4);
    head.add(hat);
    root.add(head, face, shirt);
    const restore = setHeadShadowLayer(root);
    for (const part of [hat, face, shirt]) {
        assert.ok(part.visible && sun.test(part.layers));
        assert.equal(camera.test(part.layers), part === shirt);
    }
    restore();
    assert.equal(face.layers.mask, 17);
    assert.ok(camera.test(hat.layers));
});

test('jump animation follows an accepted takeoff, ignores midair presses and ends on contact', t => {
    const world = new Box3DWorld();
    t.after(() => world.dispose());
    world.createBox([10, .5, 10], { position: [0, -.5, 0] });
    const actor = world.createCharacter([0, 1, 0], .35, 1.8, 0);
    const step = (jump = 0) => actor.step(0, 0, jump, 1 / 60);
    for (let i = 0; i < 30; i++) {
        step();
        assert.equal(actor.jumpProgress, null);
    }
    step(5);
    assert.ok(actor.jumpProgress > 0 && actor.jumpProgress < .05);
    for (let i = 0; i < 29; i++) step(i === 20 ? 5 : 0);
    assert.ok(Math.abs(actor.jumpProgress - .5) < .02);
    for (let i = 0; i < 40; i++) step();
    assert.equal(actor.jumpProgress, null);
});

describe('Controller jump momentum', () => {
    function setup(t) {
        const world = new Box3DWorld();
        t.after(() => world.dispose());
        world.createBox([20, .5, 20], { position: [0, -.5, 0] });
        const actor = world.createCharacter([0, 1, 0], .35, 1.8, 0);
        for (let i = 0; i < 30; i++) actor.step(0, 0, 0, 1 / 60);
        return { world, actor };
    }

    test('a running jump coasts through key release and resumes ground control on landing', t => {
        const { actor } = setup(t);
        actor.step(0, -8, 0, 1 / 60);
        const start = actor.position[2];
        actor.step(0, 0, 5, 1 / 60);
        for (let i = 1; i < 30; i++) actor.step(0, i < 15 ? -2 : 0, 0, 1 / 60);
        assert.ok(Math.abs(actor.position[2] - start + 4) < .01);
        for (let i = 0; i < 40; i++) actor.step(0, 0, 0, 1 / 60);
        const landed = actor.position[2];
        assert.ok(Math.abs(landed - start + 8) < .2);
        actor.step(0, 0, 0, 1 / 60);
        assert.equal(actor.position[2], landed);
    });

    test('air steering limits reversal across substep rates and can be disabled', t => {
        for (const hz of [60, 120]) {
            const { actor } = setup(t);
            actor.step(0, -8, 5, 1 / hz);
            const start = actor.position[2];
            for (let i = 0; i < hz / 4; i++) actor.step(0, 8, 0, 1 / hz, 4);
            assert.ok(Math.abs(actor.position[2] - start + 1.875) < .01);
            for (let i = 0; i < hz / 4; i++) actor.step(8, 0, 0, 1 / hz, 0);
            assert.equal(actor.position[0], 0);
            assert.ok(Math.abs(actor.position[2] - start + 3.625) < .01);
        }
    });

    test('a wall clips the blocked axis and preserves the slide along it', t => {
        const { world, actor } = setup(t);
        world.createBox([10, 3, .25], { position: [0, 3, -2] });
        actor.step(3, -6, 5, 1 / 60);
        for (let i = 1; i < 30; i++) actor.step(0, 0, 0, 1 / 60);
        assert.ok(Math.abs(actor.position[0] - 1.5) < .01);
        assert.ok(Math.abs(actor.position[2] + 1.4) < .02);
        const z = actor.position[2];
        actor.step(0, 6, 0, 1 / 60);
        assert.ok(actor.position[2] > z, 'can steer away immediately after contact');
    });
});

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
    test('a relative 3D path carries a rider along straight and curved routes', t => {
        const start = new Vector3(10, .85, -4.5);
        const end = new Vector3(-5, 3, 4);
        const line = new LineCurve3(new Vector3(), end);
        const curve = new CatmullRomCurve3([new Vector3(), new Vector3(0, 2, 3), end]);
        const point = new Vector3();
        assert.deepEqual(samplePlatformPath(line, .5, start, point).toArray(), [7.5, 2.35, -2.5]);
        for (const path of [line, curve]) {
            const world = new Box3DWorld();
            t.after(() => world.dispose());
            const platform = world.createBox([1.5, .15, 1.5], {
                position: start.toArray(), type: b3.b3BodyType.b3_kinematicBody,
            });
            const player = world.createCharacter([10, 2, -4.5], .35, 1.8, 0);
            for (let i = 0; i < 30; i++) player.step(0, 0, 0, 1 / 60);
            for (let i = 1; i <= 480; i++) {
                samplePlatformPath(path, i / 480, start, point);
                world.setTarget(platform, { position: point.toArray(), quaternion: [0, 0, 0, 1] });
                world.step(1 / 120);
                player.step(0, 0, 0, 1 / 120);
                const [x, y, z] = player.renderPosition;
                assert.ok(Math.hypot(x - point.x, y - point.y - 1.05, z - point.z) < .02);
            }
            assert.ok(point.distanceTo(start.clone().add(end)) < 1e-6);
        }
    });

    const timing = { speed: 2, playback: 'pingPong', easing: 'linear', startDelay: 0, returnDelay: 0, returnDuration: 0 };

    test('workshop keeps its smooth 24 second trip and longer paths preserve speed', () => {
        const platform = workshop.root.children.find(node => node.id === 'moving-platform').components.movement;
        const settings = { ...timing, easing: 'smooth', ...platform.properties };
        const length = Math.hypot(...settings.offset);
        assert.equal(length, 20);
        for (const t of [0, 3, 6, 12, 18, 24, 27]) {
            const progress = platformProgress(t, length, settings);
            assert.ok(Math.abs(progress - (.5 - .5 * Math.cos(Math.PI * t / 12))) < 1e-6);
            assert.equal(platformProgress(t * 2, length * 2, settings), progress);
        }
    });

    test('Once holds at the endpoint and Ping Pong honors asymmetric return timing', () => {
        const once = { ...timing, playback: 'once', startDelay: 1 };
        assert.equal(platformProgress(.5, 4, once), 0);
        assert.equal(platformProgress(2, 4, once), .5);
        assert.equal(platformProgress(100, 4, once), 1);
        assert.equal(platformProgress(1, 0, timing), 0);
        const loop = { ...timing, returnDelay: 1, returnDuration: 4 };
        assert.equal(platformProgress(2.5, 4, loop), 1);
        assert.equal(platformProgress(5, 4, loop), .5);
        assert.equal(platformProgress(8, 4, loop), .5);
    });

    test('both Killbox lifts preserve boarding events, travel times, pauses and return', () => {
        const lifts = killbox.root.children.filter(node => node.components?.movement?.type === 'MovingPlatform');
        assert.equal(lifts.length, 2);
        for (const lift of lifts) {
            const settings = lift.components.movement.properties;
            assert.equal(settings.activation, 'event');
            assert.equal(settings.triggerEntityId, 'player');
            const sensor = killbox.root.children.find(node => node.id === lift.id + '-sensor');
            assert.equal(settings.eventName, sensor.components.physics.properties.sensorEnterEventName);
            const length = Math.hypot(...settings.offset);
            const at = time => platformProgress(time, length, settings);
            const up = length / 5;
            assert.equal(at(.5), 0);
            assert.equal(at(1 + up / 2), .5);
            assert.equal(at(2 + up), 1);
            assert.ok(Math.abs(at(4.25 + up) - .5) < 1e-6);
            assert.equal(at(5.6 + up), null);
        }
    });

    for (const fps of [30, 60, 90, 120, 144, 165]) test(`rider stays aligned at peak platform speed at ${fps} FPS`, t => {
        const world = new Box3DWorld();
        t.after(() => world.dispose());
        // Sample the middle of the workshop's 20 m traverse, where it moves fastest.
        const xAt = time => 10 * Math.cos(time * Math.PI / 12);
        const start = xAt(5);
        const platform = world.createBox([1.5, .15, 1.5], {
            position: [start, .85, 0], type: b3.b3BodyType.b3_kinematicBody,
        });
        const player = world.createCharacter([start, 2, 0], .35, 1.8, 0);
        for (let i = 0; i < 30; i++) player.step(0, 0, 0, 1 / 60);
        for (let frame = 1; frame <= fps; frame++) {
            const x = xAt(5 + frame / fps);
            world.setTarget(platform, { position: [x, .85, 0], quaternion: [0, 0, 0, 1] });
            world.step(1 / fps);
            player.step(0, 0, 0, 1 / fps);
            const simulated = b3.b3Body_GetPosition([0, 0, 0], platform);
            assert.ok(Math.abs(player.renderPosition[0] - x) < .0001);
            assert.ok(Math.abs(player.position[0] - simulated[0]) < .0001);
        }
        player.step(0, 0, 5, 1 / fps);
        assert.ok(Math.abs(player.planarVelocity[0] + 10 * Math.PI / 12) < .01);
        assert.deepEqual(player.renderPosition, player.position);
    });

    test('the workshop player rides without walking and inherits takeoff speed', t => {
        const world = new Box3DWorld();
        t.after(() => world.dispose());
        const platform = world.createBox([1.5, .15, 1.5], {
            position: [10, .85, -4.5], type: b3.b3BodyType.b3_kinematicBody,
        });
        const player = world.createCharacter([10, 2, -4.5], .35, 1.8, 0);
        const dt = 1 / 60;
        for (let i = 0; i < 30; i++) player.step(0, 0, 0, dt);
        for (let i = 1; i <= 90; i++) {
            const x = 10 - i * 2 * dt;
            world.setTarget(platform, { position: [x, .85, -4.5], quaternion: [0, 0, 0, 1] });
            world.step(dt);
            player.step(0, 0, 0, dt);
            assert.ok(Math.abs(player.position[0] - x) < .01);
            assert.ok(Math.abs(player.position[1] - 1.9) < .02);
            assert.ok(Math.abs(player.planarVelocity[0]) < .01);
        }
        player.step(0, 0, 5, dt);
        assert.ok(player.jumpProgress !== null);
        for (let i = 1; i < 30; i++) player.step(0, 0, 0, dt);
        assert.ok(Math.abs(player.position[0] - 6) < .01);
    });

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

test('Box3D debug geometry uses the live shapes for all six collider choices', t => {
    const world = new Box3DWorld();
    t.after(() => world.dispose());
    const vertices = new Float32Array([-1, 0, -1, 1, 0, -1, 0, 0, 1, 0, 2, 0]);
    world.createBox([1, 2, 3]);
    world.createSphere(1, {});
    world.createCapsule(.5, 1, {});
    world.createConvex(b3.b3CreateCylinder(1, 1, 0, 16), {});
    world.createConvex(b3.b3CreateHull(vertices), {});
    world.createTerrain(vertices, new Uint32Array([0, 1, 2]), .5);
    const bodies = [...world.colliders()];
    assert.equal(bodies.length, 6);
    for (const { body, collider } of bodies) {
        const edges = colliderEdges(collider);
        assert.ok(edges.attributes.position.count >= 6);
        assert.ok(edges.attributes.position.array.every(Number.isFinite));
        edges.dispose();
        world.removeBody(body);
    }
    assert.equal([...world.colliders()].length, 0);
});
