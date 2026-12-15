import { sceneAgentKnowledge, sceneApiOperations, type SceneApiOperation } from './sceneAgentKnowledge.js';

/** JS presentation of the shared editor knowledge. Schemas stay discoverable at runtime. */
export const sceneAgentHelp = {
    ...sceneAgentKnowledge,
    workflow: sceneAgentKnowledge.workflow.map(step => ({ intent: step.intent, methods: step.methods.map(name => 'scene.' + name) })),
    methods: Object.fromEntries(Object.entries(sceneApiOperations).map(([name, operation]) => [
        name, `${operation.async ? 'await ' : ''}scene.${name}(${operation.args}) — ${operation.description}`,
    ])) as Record<SceneApiOperation, string>,
    start: ['scene.info()', 'scene.search({ query: "wall", limit: 20 })', 'scene.commands()'],
    example: `async function place(id, position) {
    const batch = { expectedRevision: scene.info().revision, commands: [{ op: "transform", id, position }] };
    scene.validate(batch);
    scene.batch(batch);
    scene.look({ id });
    return scene.capture({ helpers: false });
}`,
};
