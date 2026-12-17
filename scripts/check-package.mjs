// Verify the distributable itself, without the source loader used by unit tests.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const root = resolve('.');
const directory = mkdtempSync(join(tmpdir(), 'rtg-package-'));
const run = (command, args, cwd = directory) => execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
try {
    const [packed] = JSON.parse(run('npm', ['pack', '--ignore-scripts', '--json', '--cache', join(directory, 'npm-cache'), '--pack-destination', directory], root));
    run('tar', ['-xzf', join(directory, packed.filename)]);
    const packageRoot = join(directory, 'package');
    // Reuse installed dependencies, but resolve react-three-game to the packed files.
    symlinkSync(join(root, 'node_modules'), join(packageRoot, 'node_modules'), 'dir');
    mkdirSync(join(directory, 'node_modules'));
    symlinkSync(packageRoot, join(directory, 'node_modules/react-three-game'), 'dir');
    const manifest = JSON.parse(readFileSync(join(packageRoot, 'package.json'), 'utf8'));
    assert.deepEqual(Object.keys(manifest.bin), ['rtg']);
    assert.match(run(process.execPath, [join(packageRoot, manifest.bin.rtg), '--help']), /rtg apply/);
    writeFileSync(join(directory, 'scene.json'), '{"root":{"id":"root"}}');
    writeFileSync(join(directory, 'commands.json'), '{"commands":[{"op":"update","id":"root","patch":{"name":"Packed"}}]}');
    run(process.execPath, [join(packageRoot, manifest.bin.rtg), 'apply', 'scene.json', 'commands.json', 'edited.json']);
    assert.equal(JSON.parse(readFileSync(join(directory, 'edited.json'), 'utf8')).root.name, 'Packed');
    assert.equal(run(process.execPath, ['--input-type=module', '-e', `
        import { evaluateSceneCommands } from 'react-three-game/core';
        import { convert, registerBuiltInComponents } from 'react-three-game/node';
        import { b3, ColliderWorld, compilePrefabColliders } from 'react-three-game/physics';
        if (typeof evaluateSceneCommands !== 'function' || typeof convert !== 'function') throw new Error('Missing public API');
        registerBuiltInComponents();
        const { prefab } = evaluateSceneCommands({ root: { id: 'root' } }, { commands: [{
            op: 'add', parentId: 'root', node: { id: 'box', components: { geometry: { type: 'Geometry', properties: {} } } }
        }] });
        if (prefab.root.children[0].id !== 'box') throw new Error('Built-in contracts unavailable');
        const world = new ColliderWorld(compilePrefabColliders({ root: { id: 'root', components: {
            floor: { type: 'BoxCollider', properties: { size: [4, 1, 4] } }
        } } }));
        try {
            const distance = world.ray([0, 2, 0], [0, -1, 0]);
            if (typeof b3.b3GetVersion !== 'function' || Math.abs(distance - 1.5) > 1e-4) throw new Error('Packed Box3D collision unavailable');
        } finally {
            world.dispose();
        }
        console.log('ok');
    `]).trim(), 'ok');
    writeFileSync(join(directory, 'consumer.mts'), `
        import { createPrefabStore, evaluateSceneCommands, type Prefab, type SceneCommandBatch } from 'react-three-game/core';
        import { convert } from 'react-three-game/node';
        import { useEditorRef, EditorSelection, registerEditorTool, registerEditorNodePreset, useEditorToolSession, attachPointerTool, NumberField, UnsettableField, type FieldDefinition, type ComponentEditorProps } from 'react-three-game/editor';
        import { useComponentActive, useGameEvent, type Component, type ComponentContext, usePrefab } from 'react-three-game/viewer';
        const definition: Component<{ speed?: number }> = {
            name: 'ConsumerBehavior', category: 'misc', exclusive: 'consumer-behavior',
            properties: { speed: { default: 1 } },
            View({ properties, enabled, children }) {
                const active: boolean = useComponentActive(enabled);
                const speed: number = properties.speed;
                useGameEvent('click', payload => { const id: string | undefined = payload.nodeId; });
                return children ?? null;
            },
        };
        function ConsumerEditor({ properties, update }: ComponentEditorProps<{ speed?: number }>) {
            const speed: number = properties.speed;
            update({ speed: undefined });
            return null;
        }
        // @ts-expect-error Data is not a rendering role; coexistence uses exclusive.
        const invalidSlot: Component['slot'] = 'data';
        // @ts-expect-error Behavior belongs in the View, not renderer lifecycle callbacks.
        const invalidSetup: Component['setup'] = () => {};
        // @ts-expect-error Reusable subtrees belong in packed nodes.
        const legacyDefinitions: Prefab['prefabs'] = {};
        function useEditorScene() {
            const editor = useEditorRef();
            const scene: NonNullable<Window['scene']> = editor.scene;
            // @ts-expect-error Editor mutations go through editor.scene.
            editor.update('cube', (node: Prefab['root']) => node);
            return scene;
        }
        // @ts-expect-error Runtime prefab handles do not mutate authored data.
        const runtimeUpdate: ReturnType<typeof usePrefab>['update'] = () => {};
        const renderingRole: Component['slot'] = 'geometry';
        const optionalFields = [{ name: 'exposure', label: 'Exposure', type: 'number', allowUnset: true, initialValue: 1 }] satisfies FieldDefinition<{ exposure?: number }>[];
        // @ts-expect-error Initial values must match the input type.
        const invalidInitial: FieldDefinition<{ exposure?: number }> = { name: 'exposure', label: 'Exposure', type: 'number', initialValue: false };
        const optionalNumber: Parameters<typeof NumberField<{ exposure?: number }>>[0] = {
            name: 'exposure', label: 'Exposure', allowUnset: true, values: {},
            onChange(patch) { const exposure: number | undefined = patch.exposure; },
        };
        const customOptional: Parameters<typeof UnsettableField<number>>[0] = {
            label: 'Exposure', value: undefined, initialValue: 1, allowUnset: true, children: null,
            onChange(value) { const exposure: number | undefined = value; },
        };
        const selectNode: Parameters<typeof EditorSelection>[0]['onSelect'] = id => {};

        registerEditorNodePreset({ id: 'custom', label: 'Custom', category: 'Game', create: () => ({ id: 'custom-node' }) });
        registerEditorTool({ id: 'custom.edit', label: 'Custom edit', supports: () => true,
            createSettings: () => ({ radius: 1 }), Viewport: () => null, Panel: () => null });
        function CustomPanel() {
            const session = useEditorToolSession<{ radius: number }>('custom.edit');
            session.setSettings({ radius: 2 });
            // @ts-expect-error Tool settings must retain their declared types.
            session.setSettings({ radius: 'invalid' });
            return null;
        }
        const bindPointer: typeof attachPointerTool = attachPointerTool;
        const input: Prefab = { root: { id: 'root' } };
        const store = createPrefabStore(input);
        store.getState().updateNode('root', node => ({ ...node, name: 'Edited' }));
        store.subscribe(state => state.rootId, id => id.toUpperCase());
        const batch: SceneCommandBatch = { commands: [{ op: 'update', id: 'root', patch: { name: 'Edited' } }] };
        const result: Prefab = evaluateSceneCommands(input, batch).prefab;
        const bytes: Promise<ArrayBuffer> = convert(result, { from: 'scene', to: 'glb' });
        // @ts-expect-error The published API must retain its concrete return type.
        const invalid: number = evaluateSceneCommands(input, batch).prefab;
    `);
    run(process.execPath, [join(root, 'node_modules/typescript/bin/tsc'), '--noEmit', '--strict', '--skipLibCheck', '--target', 'ES2022', '--module', 'NodeNext', '--moduleResolution', 'NodeNext', 'consumer.mts']);
    console.log('Packed CLI, public imports, and NodeNext TypeScript consumer passed.');
} catch (error) {
    if (error.stdout) process.stderr.write(error.stdout);
    if (error.stderr) process.stderr.write(error.stderr);
    throw error;
} finally {
    rmSync(directory, { recursive: true, force: true });
}
