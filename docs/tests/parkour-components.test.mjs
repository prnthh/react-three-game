import { RunnerModels, createVisualRig, resetVisualGait, stepVisualGait } from '../app/demo/parkour/components/CharacterVisuals.tsx';
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import { BoxGeometry, AudioContext, Group, Mesh } from 'three';
import { roughenGeometry } from '../app/demo/parkour/components/WeatheredGeometryComponent.ts';
import { MeshStandardNodeMaterial } from 'three/webgpu';
import { applyProps, createRoot, extend } from '@react-three/fiber';
import { ConcreteSurfaceComponent, createConcreteSurfaceOverrides } from '../app/demo/parkour/components/ConcreteSurfaceComponent.tsx';
import { act, createElement as h } from 'react';
import { PrefabRoot, createPrefabStore, registerComponent, useSceneComponents } from 'react-three-game/viewer';
import { CollisionSurfaceComponent, COLLISION_SURFACE, resolveCollisionSurfaceSize, useCollisionWorld } from '../app/demo/parkour/components/CollisionSurfaceComponent.tsx';

describe('Geometry', () => {
    test('ruin displacement is repeatable, bounded and keeps seams closed without changing its source',()=>{
        const source=new BoxGeometry(2,2,2,3,3,3).toNonIndexed();
        const original=source.attributes.position.array.slice();
        const result=roughenGeometry(source,.1,17);
        assert.deepEqual(result.attributes.position.array,roughenGeometry(source,.1,17).attributes.position.array);
        assert.notDeepEqual(result.attributes.position.array,roughenGeometry(source,.1,18).attributes.position.array);
        assert.deepEqual(source.attributes.position.array,original);
        const seams=new Map();
        for(let i=0;i<original.length;i+=3){
            const key=Array.from(original.slice(i,i+3)).join(',');
            const displaced=Array.from(result.attributes.position.array.slice(i,i+3));
            if(seams.has(key))assert.deepEqual(displaced,seams.get(key));
            seams.set(key,displaced);
            displaced.forEach((v,j)=>assert.ok(Math.abs(v-original[i+j])<=.100001));
        }
        assert.ok(result.attributes.normal.array.every(Number.isFinite));
        const landing=roughenGeometry(source,.1,17,true).attributes.position.array;
        for(let i=0;i<original.length;i+=3)if(original[i+1]===1)assert.deepEqual(landing.slice(i,i+3),original.slice(i,i+3));
    });

    test('weathering compensates for scale and preserves grounded bases and landings',()=>{
        const source=new BoxGeometry(1,1,1,3,3,3).toNonIndexed();
        const original=source.attributes.position.array;
        const scale=[3,40,2];
        const result=roughenGeometry(source,.075,17,true,true,1,scale).attributes.position.array;
        for(let i=0;i<original.length;i+=3){
            for(let j=0;j<3;j++)assert.ok(Math.abs((result[i+j]-original[i+j])*scale[j])<.07501);
            if(Math.abs(original[i+1])===.5)assert.deepEqual(result.slice(i,i+3),original.slice(i,i+3));
        }
    });

     test('scalar displacement strength scales all axes uniformly and zero leaves vertices unchanged',()=>{
        const source=new BoxGeometry(1,1,1,3,3,3).toNonIndexed();
        const original=source.attributes.position.array;
        const normal=roughenGeometry(source,.05,17,false,false,1).attributes.position.array;
        const doubled=roughenGeometry(source,.05,17,false,false,2).attributes.position.array;
        const disabled=roughenGeometry(source,.05,17,false,false,0).attributes.position.array;
        assert.deepEqual(disabled,original);
        for(let i=0;i<original.length;i++)assert.ok(Math.abs(doubled[i]-original[i]-2*(normal[i]-original[i]))<1e-6);
    });
});

describe('Materials', () => {
    test('concrete variations share a shader while uniforms follow the current material', () => {
        const create = ({ weathering, scale, ...base }) => applyProps(new MeshStandardNodeMaterial(base), createConcreteSurfaceOverrides({ weathering, scale }));
        const first = create({ color: '#89816a', weathering: 1, scale: 1, roughness: 0.96 });
        const second = create({ color: '#334455', weathering: 0.2, scale: 3, roughness: 0.5 });
        assert.equal(first.customProgramCacheKey(), second.customProgramCacheKey());
        const references = new Set();
        first.colorNode.traverse(node => { if (node.constructor.type === 'ReferenceNode') references.add(node); });
        first.normalNode.traverse(node => { if (node.constructor.type === 'ReferenceNode') references.add(node); });
        assert.deepEqual([...references].map(node => node.property).sort(), ['material.color', 'material.userData.scale', 'material.userData.weathering']);
        for (const material of [first, second, first]) {
            for (const reference of references) {
                // Shadow passes can replace the frame material; the source mesh still owns our values.
                reference.updateReference({ object: { material }, material: {} });
                reference.update({ material });
                const expected = reference.property.split('.').reduce((value, key) => value[key], { material });
                assert.equal(reference.node.value, expected);
            }
        }
        first.dispose();
        second.dispose();
    });

    test('concrete surface effects leave base material settings untouched',()=>{
        const material = new MeshStandardNodeMaterial({ color: '#334455', roughness: 0.4 });
        applyProps(material, createConcreteSurfaceOverrides({ weathering: 0.2, scale: 3 }));
        assert.equal(material.color.getHexString(), '334455');
        assert.equal(material.roughness, 0.4);
        material.dispose();
    });
});

describe('Collision lifecycle', () => {
    extend({Group,Mesh});
    globalThis.IS_REACT_ACT_ENVIRONMENT=true;
    test('loading sibling prefab colliders preserves the active collision world', async t => {
        registerComponent(CollisionSurfaceComponent);
        const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
        const root = createRoot(canvas);
        await root.configure({ gl: { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas },
            size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
        t.after(async () => { await act(async () => root.unmount()); });
        const document = { root: { id: 'root', children: [{ id: 'floor', components: {
            collision: { type: 'CollisionSurface', properties: {} },
            geometry: { type: 'Geometry', properties: { geometryType: 'box', args: [10, 1, 10] } },
        } }] } };
        let world;
        function Probe() { world = useCollisionWorld(); return null; }
        const render = async sibling => act(async () => { root.render(h('group', null,
            h(PrefabRoot, { key: 'a', id: 'a', data: document }, h(Probe)),
            sibling && h(PrefabRoot, { key: 'b', id: 'b', data: document }))); });
        await render(false);
        assert.ok(world);
        const original = world;
        await render(true);
        assert.equal(world, original);
        await render(false);
        assert.equal(world, original);
    });
    test('disabling an area unregisters collisions without remounting its mesh subtree',async t=>{
     const previousWindow=globalThis.window;globalThis.window={addEventListener(){},removeEventListener(){}};
     AudioContext.setContext({createGain:()=>({connect(){}}),destination:{},listener:{}});
     registerComponent(CollisionSurfaceComponent);
     registerComponent({name:'CollisionLifecycleMesh',slot:'object',renderWhenDisabled:true,properties:{},View:({children})=>h('mesh',{name:'persistent-mesh'},children)});
     const canvas={width:100,height:100,style:{},addEventListener(){},removeEventListener(){}};
     const root=createRoot(canvas);
     await root.configure({gl:{render(){},setSize(){},setPixelRatio(){},domElement:canvas},size:{width:100,height:100,top:0,left:0},frameloop:'never'});
     t.after(async()=>{await act(async()=>root.unmount());globalThis.window=previousWindow;});
     const doc=createPrefabStore({root:{id:'world',children:[{id:'area',children:[{id:'box',components:{collision:{type:'CollisionSurface',properties:{}},mesh:{type:'CollisionLifecycleMesh',properties:{}}}}]}]}});
     let caps=[],store;function Probe(){caps=useSceneComponents(COLLISION_SURFACE);return null;}
     await act(async()=>{store=root.render(h(PrefabRoot,{store:doc},h(Probe)));});
     const mesh=store.getState().scene.getObjectByName('persistent-mesh');assert.ok(mesh);assert.equal(caps.length,1);
     for(const disabled of [true,false,true,false]) {
      await act(async()=>doc.getState().updateNode('area',n=>({...n,disabled})));
      assert.equal(store.getState().scene.getObjectByName('persistent-mesh'),mesh);
      assert.equal(caps.length,disabled?0:1);
     }
    });
});

test('collision dimensions come from the primitive independently of weathering',()=>{
    const node={id:'piece',components:{
        shape:{type:'Geometry',properties:{geometryType:'box',args:[2,6,4,3,8,3]}},
        damage:{type:'WeatheredGeometry',properties:{amount:.4,seed:3}},
    }};
    assert.deepEqual(resolveCollisionSurfaceSize(node),[2,6,4]);
    delete node.components.damage;
    assert.deepEqual(resolveCollisionSurfaceSize(node),[2,6,4]);
    node.components.shape.properties.geometryType='cylinder';
    assert.deepEqual(resolveCollisionSurfaceSize(node),null);
});

test('Remilio and the replay ghost animate independently at the same fixed tick rate', async t => {
    const { readFile } = await import('node:fs/promises');
    const { GLTFLoader } = await import('three/examples/jsm/loaders/GLTFLoader.js');
    const bytes = await readFile(new URL('../public/models/fps/pockit-remilio.glb', import.meta.url));
    const loader = new GLTFLoader();
    loader.register(parser => ({ name: 'skip-test-textures', beforeRoot() { parser.assignTexture = async () => null; } }));
    const gltf = await loader.parseAsync(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength), '');
    extend({ Group, Mesh });
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    const previousWindow = globalThis.window;
    globalThis.window = { addEventListener() {}, removeEventListener() {} };
    AudioContext.setContext({ createGain: () => ({ connect() {} }), destination: {}, listener: {} });
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ gl: { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); globalThis.window = previousWindow; });
    const visuals = { player: createVisualRig(), replay: createVisualRig() };
    registerComponent({ name: 'RunnerModelTest', properties: { editing: { default: false } },
        View: ({ properties }) => h(RunnerModels, { source: gltf.scene, animations: gltf.animations,
            visuals, editMode: properties.editing, firstPerson: !properties.editing }) });
    const render = editing => h(PrefabRoot, { data: { root: { id: 'runner', components: {
        character: { type: 'RunnerModelTest', properties: { editing } },
    } } }, editMode: editing });
    await act(async () => { root.render(render(false)); });
    const { player, replay } = visuals;
    assert.notEqual(player.root.current.parent, replay.root.current.parent);
    assert.equal(player.root.current.visible, true, 'the first-person body remains visible');
    assert.equal(replay.root.current.visible, false);
    const live = player.model.current, ghost = replay.model.current;
    assert.equal(live.object.getObjectByName('Head').visible, false);
    assert.equal(ghost.object.getObjectByName('Head').visible, true);
    const meshes = model => { const result = []; model.object.traverse(o => { if (o.isSkinnedMesh) result.push(o); }); return result; };
    const body = meshes(live)[0], echo = meshes(ghost)[0];
    assert.notEqual(body.skeleton, echo.skeleton);
    assert.notEqual(body.material, echo.material);
    assert.equal(echo.material.opacity, 0.3);
    const state = { grounded: true, crouched: false, velocity: [0, -13] };
    for (let i = 0; i < 20; i++) stepVisualGait(player, state, 1 / 120);
    assert.equal(live.animationState, 'run');
    assert.equal(ghost.animationState, 'idle');
    for (let i = 0; i < 20; i++) stepVisualGait(replay, state, 1 / 120);
    const bone = 'mixamorigLeftLeg';
    assert.deepEqual(live.getBone(bone).quaternion.toArray(), ghost.getBone(bone).quaternion.toArray());
    resetVisualGait(replay);
    assert.equal(ghost.animationState, 'idle');
    assert.equal(live.animationState, 'run');
    await act(async () => { root.render(render(true)); });
    assert.equal(player.root.current.visible, true);
    assert.equal(replay.root.current.position.x, 3);
    assert.equal(player.model.current.object.getObjectByName('Head').visible, true);
});

test('named concrete surfaces share resources and follow edits to the Material definition', async t => {
    extend({ Group, Mesh }); globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    registerComponent(ConcreteSurfaceComponent);
    const canvas = { width: 100, height: 100, style: {}, addEventListener() {}, removeEventListener() {} };
    const root = createRoot(canvas);
    await root.configure({ gl: { render() {}, setSize() {}, setPixelRatio() {}, domElement: canvas },
        size: { width: 100, height: 100, top: 0, left: 0 }, frameloop: 'never' });
    t.after(async () => { await act(async () => root.unmount()); });
    const document = createPrefabStore({ root: { id: 'world', children: [
        { id: 'definition', components: { material: { type: 'Material', properties: { name: 'concrete', color: '#334455', roughness: 0.4 } } } },
        ...['first', 'second'].map(id => ({ id, components: {
            surface: { type: 'ConcreteSurface', properties: { weathering: 0.5 } },
            geometry: { type: 'Geometry', properties: {} },
            material: { type: 'Material', properties: { name: 'concrete' } },
        } })),
    ] } });
    let store;
    await act(async () => { store = root.render(h(PrefabRoot, { store: document })); });
    const meshes = [];
    store.getState().scene.traverse(object => { if (object.isMesh) meshes.push(object); });
    assert.equal(meshes.length, 2);
    assert.equal(meshes[0].material, meshes[1].material);
    assert.equal(meshes[0].material.color.getHexString(), '334455');
    assert.equal(meshes[0].material.roughness, 0.4);
    assert.equal(meshes[0].material.userData.weathering, 0.5);
    await act(async () => document.getState().updateNode('definition', node => ({ ...node, components: {
        material: { type: 'Material', properties: { name: 'concrete', color: '#aa8866', roughness: 0.8 } },
    } })));
    assert.equal(meshes[0].material, meshes[1].material);
    assert.equal(meshes[0].material.color.getHexString(), 'aa8866');
    assert.equal(meshes[0].material.roughness, 0.8);
    assert.equal(meshes[0].material.userData.weathering, 0.5);
});
