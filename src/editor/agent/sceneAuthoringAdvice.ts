import { nodesInDocumentOrder, type PrefabState } from '../../core/prefab.js';

export type SceneAuthoringAdvice = { code: string; message: string; count: number; nodeIds: string[] };

/** Document heuristics only: no renderer traversal, asset loads or estimated FPS. */
export function analyzeSceneAuthoring(state: PrefabState) {
    const pointShadows: string[] = [];
    const boxShapes = new Set<string>(), models = new Set<string>();
    let activeNodes = 0, meshNodes = 0, boxNodes = 0, modelNodes = 0, instancingRequested = 0;
    for (const node of nodesInDocumentOrder(state, { activeOnly: true })) {
        activeNodes++;
        let model = false, instanced = false;
        for (const component of Object.values(node.components ?? {})) {
            if (!component) continue;
            const { type, properties: p } = component;
            if (type === 'Geometry' || type === 'Model') instanced ||= p.instanced === true;
            if ((type === 'Geometry' || type === 'BufferGeometry') && p.visible !== false) {
                meshNodes++;
                if (type === 'Geometry' && (p.geometryType ?? 'box') === 'box') {
                    boxNodes++;
                    boxShapes.add(JSON.stringify([p.args?.[0] ?? 1, p.args?.[1] ?? 1, p.args?.[2] ?? 1]));
                }
            }
            if (type === 'Model' && p.filename) { model = true; models.add(p.filename); }
            if (type === 'PointLight' && p.castShadow && p.shadowAutoUpdate !== false) pointShadows.push(node.id);
        }
        if (model) modelNodes++;
        if (instanced) instancingRequested++;
    }
    const advisories: SceneAuthoringAdvice[] = [];
    const advise = (code: string, message: string, nodeIds: string[]) => {
        advisories.push({ code, message, count: nodeIds.length, nodeIds: nodeIds.slice(0, 8) });
    };
    if (pointShadows.length >= 2) {
        advise('live-point-shadows', 'Multiple PointLights request continuously updated shadows (six faces per light). For static content consider shadowAutoUpdate:false with explicit invalidation after changes. Keep live shadows for moving casters/lights. Host code may override these authored settings.', pointShadows);
    }
    const rootChildren = state.childIdsById[state.rootId];
    if (rootChildren.length > 50) {
        advise('flat-hierarchy', 'Group related pieces under named parents with stable IDs and local transforms. Grouping alone does not reduce draw calls.', rootChildren);
    }
    return {
        scope: 'authored document; not measured rendering performance',
        stats: { activeNodes, meshNodes, boxNodes, distinctBoxSizes: boxShapes.size,
            instancingRequested, modelNodes, distinctModelUrls: models.size,
            materialDefinitions: Object.keys(state.materials).length, livePointShadows: pointShadows.length },
        advisories,
    };
}
