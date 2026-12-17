import { getMaterialDefinition, compactPrefabMaterial, type PrefabNodeRecord } from '../../core/prefab.js';
import type { SceneAgent } from '../agent/sceneAgent.js';
import type { SceneCommand } from '../../core/sceneCommands.js';
import { findComponentEntry, type PrefabMaterial } from '../../core/types.js';

interface SceneMaterialEntry {
    /** Picker identity; unnamed entries become persistent named definitions when shared. */
    id: string;
    label: string;
    nodeId: string;
    componentKey: string;
    material: PrefabMaterial;
    named: boolean;
}

/** Unique authored materials, including inline definitions that have no reference ID yet.
 * Explicit IDs remain distinct assets even when their current settings happen to match.
 */
export function collectSceneMaterials(nodes: Record<string, PrefabNodeRecord>): SceneMaterialEntry[] {
    const entries: SceneMaterialEntry[] = [];
    const ids = new Set<string>();
    const signatures = new Set<string>();
    const candidates = Object.values(nodes).flatMap(node => Object.entries(node.components ?? {})
        .filter(([, component]) => component?.type === 'Material')
        .map(([key, component]) => ({ node, key, properties: component!.properties })));
    const reservedIds = new Set(candidates.map(entry => entry.properties.name).filter(Boolean));
    // Prefer explicit definitions when an identical inline material also exists.
    candidates.sort((a, b) => Number(!!b.properties.name) - Number(!!a.properties.name));
    for (const { node, key, properties } of candidates) {
        const definition = getMaterialDefinition(properties);
        if (properties.name && !definition) continue; // Reference, not another material.
        const material = definition ?? {};
        const signature = JSON.stringify(compactPrefabMaterial(material));
        const named = !!properties.name;
        if (named ? ids.has(properties.name) : signatures.has(signature)) continue;
        let id = properties.name || `inline:${encodeURIComponent(node.id)}:${encodeURIComponent(key)}`;
        while (!named && (ids.has(id) || reservedIds.has(id))) id += '_';
        ids.add(id); signatures.add(signature);
        const generatedId = typeof properties.name === 'string' && /^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(properties.name);
        entries.push({ id, label: named && !generatedId ? properties.name : node.name || node.id,
            nodeId: node.id, componentKey: key, material, named });
    }
    return entries;
}

/** Promote an inline definition and assign its reference in one undo step. */
export function shareMaterial(scene: SceneAgent, sourceId: string, key: string, targetId: string) {
    const { revision, nodes: [source, target] } = scene.getMany({ ids: [sourceId, targetId] });
    const component = source.components?.[key];
    const destination = findComponentEntry(target, 'Material');
    if (component?.type !== 'Material' || !destination) throw new Error('The material no longer exists.');
    const name = component.properties.name || crypto.randomUUID();
    const commands: SceneCommand[] = [];
    if (!component.properties.name) commands.push({
        op: 'patchComponent', id: sourceId, key,
        properties: { name, materialType: component.properties.materialType ?? 'standard' },
    });
    commands.push({ op: 'component', id: targetId, key: destination[0], component: { type: 'Material', properties: { name } } });
    scene.batch({ expectedRevision: revision, commands });
    return name;
}
