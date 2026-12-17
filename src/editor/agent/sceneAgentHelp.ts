export const sceneAgentHelp = {
    purpose: "Inspect and edit a prefab in the running editor. The API and inspector share undo history.",
    concepts: {
        node: "A scene object with a unique ID, keyed components and optional children.",
        componentKey: "The instance key on a node can differ from its registered component type. Patch by key.",
        revision: "The document version used to guard edits. On conflicts, inspect the affected nodes again.",
        material: "The first named declaration with settings defines the material. A name alone references it.",
        liveState: "Captures show mounted objects. JSON exports contain authored values.",
    },
    workflow: [
        { intent: "Check mode, revision and save method.", methods: ["scene.info"] },
        { intent: "Find IDs and component keys.", methods: ["scene.search", "scene.getMany"] },
        { intent: "Check available properties and resources.", methods: ["scene.components", "scene.assets", "scene.materials"] },
        { intent: "Validate related edits and commit the same batch in Edit mode.", methods: ["scene.setMode", "scene.validate", "scene.batch"] },
        { intent: "Inspect placement after assets mount.", methods: ["scene.look", "scene.capture"] },
        { intent: "Save through the host or export the document.", methods: ["scene.save", "scene.export", "scene.exportJSON"] },
    ],
    rules: [
        "Y is up. Rotations are XYZ Euler radians. World edits require position, rotation and scale together.",
        "Scene-scoped components belong on the outer root. Standard materials need lighting.",
        "Use the current revision for a batch. Reacquire the editor API after navigation.",
    ],
    methods: {
        info: 'scene.info() — Read mode, revision, root ID, selection, history and save method.',
        help: 'scene.help() — List methods and examples.',
        analyze: 'scene.analyze() — Inspect document counts and authoring hints.',
        components: 'scene.components({names?, properties?}) — List component types or request named schemas and defaults.',
        commands: 'scene.commands() — Read supported batch operations and their schemas.',
        assets: 'await scene.assets({type?, query?, offset?, limit?}) — Search the host asset catalog.',
        materials: 'scene.materials({ids?, offset?, limit?}) — List shared material names or read definitions by ID.',

        search: 'scene.search({query?, component?, parentId?, recursive?, groupsOnly?, offset?, limit?}) — Find nodes by name, ID, type or parent. Results include component keys and transforms.',
        find: 'scene.find({query?, component?, parentId?, recursive?, groupsOnly?}) — Require exactly one search match.',
        get: 'scene.get({id, depth?, resolved?}) — Read a node and optional descendants. Check truncated for partial results.',
        getMany: 'scene.getMany({ids, depth?, limit?, resolved?}) — Read several nodes. Set resolved to include defaults.',
        bounds: 'scene.bounds({id}) — Read live world bounds after mounting. Empty subtrees have null bounds.',

        validate: 'scene.validate({expectedRevision, commands}) — Check a batch without applying it.',
        batch: 'scene.batch({expectedRevision, commands}) — Apply related edits atomically as one undo step in Edit mode.',
        create: 'scene.create({parentId, node, expectedRevision?}) — Add a node or subtree.',
        update: 'scene.update({id, patch?, transform?, components?, expectedRevision?}) — Edit metadata, transform and components together.',
        remove: 'scene.remove({id, expectedRevision?}) — Remove a subtree.',
        replace: 'scene.replace({id, node, expectedRevision?}) — Replace a subtree.',
        replaceAll: 'scene.replaceAll({prefab, expectedRevision?}) — Replace the document.',
        move: 'scene.move({id, parentId, expectedRevision?}) — Reparent a node, keeping its local transform.',
        transform: 'scene.transform({id, space?, position?, rotation?, scale?, expectedRevision?}) — Set a local or world transform.',
        setComponent: 'scene.setComponent({id, key, component, expectedRevision?}) — Add or replace a component. Use null to remove it.',
        patchComponent: 'scene.patchComponent({id, key, properties, unset?, expectedRevision?}) — Change fields on an existing component.',
        duplicate: 'scene.duplicate({id, newId?, parentId?, expectedRevision?}) — Copy beside the source with generated IDs, or supply newId for a deterministic copy.',
        reorder: 'scene.reorder({ids, targetId, position, expectedRevision?}) — Move selected subtrees before or inside a target in hierarchy order.',
        open: 'scene.open({prefab, expectedRevision?}) — Open a document with a fresh undo history. Use replaceAll for an undoable replacement.',
        undo: 'scene.undo({expectedRevision?}) — Undo the latest editor action.',
        redo: 'scene.redo({expectedRevision?}) — Redo an undone action.',

        pack: 'scene.pack({id, expectedRevision?}) — Make a child node reusable. Edits to its contents update copies.',
        packMany: 'scene.packMany({ids, reuse?, expectedRevision?}) — Pack disjoint subtrees. Reuse compares structure and settings, ignoring IDs, names and placement. Custom ID references stay unchanged.',
        unpack: 'await scene.unpack({id, expectedRevision?}) — Unpack an owner or make a reference independent.',
        exportPrefab: 'scene.exportPrefab({id}) — Export a reusable subtree without its placement transform or flags.',
        load: 'await scene.load({url, expectedRevision?}, {signal?}?) — Load fresh JSON as one undo step. Intervening edits cancel replacement.',

        setMode: 'await scene.setMode({mode: "edit" | "play"}) — Switch modes without resetting live state.',
        reset: 'await scene.reset() — Remount from the current document, preserving authored edits and history.',
        select: 'scene.select({id, additive?}) — Select an unlocked node or pass null to clear selection.',
        look: 'scene.look({id}) — Frame a mounted node in the editor.',
        getCamera: 'scene.getCamera() — Read the editor camera position and orbit target.',
        setCamera: 'scene.setCamera({position, target}) — Move the editor view without editing the document.',
        capture: 'await scene.capture({mode?, fov?, position?, target?, helpers?}) — Capture a PNG. Set helpers to false to hide guides.',
        downloadGLB: 'await scene.downloadGLB({filename?}) — Download live geometry as GLB.',
        downloadScreenshot: 'await scene.downloadScreenshot({filename?}) — Download a PNG.',
        export: 'scene.export() — Return the authored prefab and revision.',
        exportJSON: 'scene.exportJSON() — Return the authored JSON string without saving.',
        save: 'await scene.save({expectedRevision?}) — Save through the configured host callback in Edit mode.',
    },
    start: ['scene.info()', 'scene.search({ query: "wall", limit: 20 })', 'scene.commands()'],
    example: `async function place(id, position) {
    const batch = { expectedRevision: scene.info().revision, commands: [{ op: "transform", id, position }] };
    scene.validate(batch);
    scene.batch(batch);
    scene.look({ id });
    return scene.capture({ helpers: false });
}`,
};
