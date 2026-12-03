// Run after npm run build. Bake Blender collision markers into the shared scene JSON.
// The server reads serialized colliders; it never needs the render assets or a GPU.
import { readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadGLBScene, decomposeModelToPrefabNodes, walkPrefabWorldTransforms, compileMeshCollider } from '../dist/core/index.js';
const root = new URL('../', import.meta.url);
const mapPath = new URL('docs/app/demo/fps/map.json', root);
const document = JSON.parse(await readFile(mapPath, 'utf8'));
const cache = new Map();
let count = 0;
// Bake each proxy into model-local coordinates so compound shapes still move together.
function modelColliders(root) {
    const components = {};
    walkPrefabWorldTransforms({ id: 'model', root }, (node, matrix) => {
        for (const collider of Object.values(node.components ?? {})) {
            if (collider.type !== 'MeshCollider') continue;
            const key = `imported-collider-${Object.keys(components).length + 1}`;
            const { p, vertices, indices, shape } = compileMeshCollider(matrix, collider.properties);
            const positions = vertices.flatMap(vertex => vertex.map((value, axis) => value + p[axis]));
            components[key] = { type: 'MeshCollider', properties: { positions, indices, shape } };
        }
    });
    return components;
}
async function visit(node) {
    const model = Object.values(node.components ?? {}).find(c => c.type === 'Model');
    const filename = model?.properties.filename;
    if (filename?.startsWith('/models/fps/relay-')) {
        if (!cache.has(filename)) {
            const scene = await loadGLBScene(await readFile(new URL(`docs/public${filename}`, root)));
            cache.set(filename, modelColliders(decomposeModelToPrefabNodes(scene).root));
        }
        const colliders = cache.get(filename);
        for (const key of Object.keys(node.components)) {
            if (/^imported-collider-\d+$/.test(key)) delete node.components[key];
        }
        Object.assign(node.components, colliders);
        if (Object.keys(colliders).length) count++;

        // Migrate maps baked by the old importer, retaining authored children such as decals.
        if (node.children) {
            node.children = node.children.filter(child => child.id !== `${node.id}-imported-collision-0`);
            if (!node.children.length) delete node.children;
        }
    }
    for (const child of node.children ?? []) await visit(child);
}
await visit(document.root);
const output = JSON.stringify(document, null, 2) + '\n';
if (process.argv.includes('--check')) {
    if (output !== await readFile(mapPath, 'utf8')) throw new Error('FPS collision data is stale; run node scripts/import-fps-colliders.mjs');
} else await writeFile(mapPath, output);
console.log(`${count} model placements have imported collision data in ${fileURLToPath(mapPath)}`);
