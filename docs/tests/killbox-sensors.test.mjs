import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { b3 } from 'react-three-game/physics';
import { createGameEvents } from 'react-three-game/viewer';
import { Box3DWorld, PLAYER } from '../app/demo/components/box3d/Box3DWorld.ts';

const prefab = JSON.parse(readFileSync(new URL('../public/prefabs/killbox/killbox.json', import.meta.url)));

test('each lift has its own boarding sensor that detects the kinematic player', t => {
    const lifts = prefab.root.children.filter(node => node.components?.movement?.type === 'MovingPlatform' &&
        node.components.movement.properties.activation === 'event');
    assert.equal(lifts.length, 2);
    const eventNames = lifts.map(node => node.components.movement.properties.eventName);
    assert.equal(new Set(eventNames).size, lifts.length);
    for (const lift of lifts) {
        const event = lift.components.movement.properties.eventName;
        const sensor = prefab.root.children.find(node => node.components?.physics?.properties.sensorEnterEventName === event);
        assert.ok(sensor, 'activation event has an authored sensor');
        assert.equal(sensor.components.physics.type, 'Box3DPhysics');
        assert.equal(sensor.components.physics.properties.sensor, true);
        assert.equal(lift.components.box3dPhysics.properties.type, 'kinematicPosition');
        assert.notEqual(lift.components.box3dPhysics.properties.sensor, true);

        const events = createGameEvents();
        const world = new Box3DWorld(events);
        t.after(() => world.dispose());
        world.createBox(sensor.components.geometry.properties.args.map(size => size / 2), {
            nodeId: sensor.id,
            position: sensor.components.transform.properties.position,
            sensor: true, sensorEnter: event,
        });
        const [x, y, z] = lift.components.transform.properties.position;
        const player = world.createCapsule(.35, .45, {
            nodeId: 'player', position: [x, y + .85, z],
            type: b3.b3BodyType.b3_kinematicBody, category: PLAYER,
        });
        const entered = [], exited = [];
        events.on(event, payload => entered.push(payload));
        events.on('sensor:exit', payload => exited.push(payload));
        world.step(1 / 60);
        assert.equal(entered.length, 1);
        assert.equal(entered[0].sourceNodeId, sensor.id);
        assert.equal(entered[0].targetNodeId, 'player');
        b3.b3Body_SetTransform(player, [x, y + 10, z], [0, 0, 0, 1]);
        world.step(1 / 60);
        assert.equal(exited.length, 1);
        assert.equal(exited[0].targetNodeId, 'player');
    }
});
