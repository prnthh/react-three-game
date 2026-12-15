export const sceneAgentKnowledge = {
    purpose: "Inspect and edit a prefab in the running editor. The API and inspector share undo history.",
    concepts: {
        node: "A scene object with a unique ID, keyed components and optional children.",
        componentKey: "The instance key on a node can differ from its registered component type. Patch by key.",
        revision: "The document version used to guard edits. On conflicts, inspect the affected nodes again.",
        material: "The first named declaration with settings defines the material. A name alone references it.",
        liveState: "Captures show mounted objects. JSON exports contain authored values.",
    },
    workflow: [
        { intent: "Check mode, revision and save method.", methods: ["info"] },
        { intent: "Find IDs and component keys.", methods: ["search", "getMany"] },
        { intent: "Check available properties and resources.", methods: ["components", "assets", "materials"] },
        { intent: "Validate related edits and commit the same batch in Edit mode.", methods: ["setMode", "validate", "batch"] },
        { intent: "Inspect placement after assets mount.", methods: ["look", "capture"] },
        { intent: "Save through the host or export the document.", methods: ["save", "export", "exportJSON"] },
    ],
    rules: [
        "Y is up. Rotations are XYZ Euler radians. World edits require position, rotation and scale together.",
        "Scene-scoped components belong on the outer root. Standard materials need lighting.",
        "Use the current revision for a batch. Reacquire the editor API after navigation.",
    ],
};

function method(args: string, description: string) {
    return { args, description, async: false };
}

function asyncMethod(args: string, description: string) {
    return { args, description, async: true };
}

export const sceneApiOperations = {
    info: method('', 'Read mode, revision, root ID, selection, history and save method.'),
    help: method('', 'List methods and examples.'),
    analyze: method('', 'Inspect document counts and authoring hints.'),
    components: method('{names?, properties?}', 'List component types or request named schemas and defaults.'),
    commands: method('', 'Read supported batch operations and their schemas.'),
    assets: asyncMethod('{type?, query?, offset?, limit?}', 'Search the host asset catalog.'),
    materials: method('{ids?, offset?, limit?}', 'List shared material names or read definitions by ID.'),

    search: method('{query?, component?, parentId?, recursive?, groupsOnly?, offset?, limit?}',
        'Find nodes by name, ID, type or parent. Results include component keys and transforms.'),
    find: method('{query?, component?, parentId?, recursive?, groupsOnly?}', 'Require exactly one search match.'),
    get: method('{id, depth?, resolved?}', 'Read a node and optional descendants. Check truncated for partial results.'),
    getMany: method('{ids, depth?, limit?, resolved?}', 'Read several nodes. Set resolved to include defaults.'),
    bounds: method('{id}', 'Read live world bounds after mounting. Empty subtrees have null bounds.'),

    validate: method('{expectedRevision, commands}', 'Check a batch without applying it.'),
    batch: method('{expectedRevision, commands}', 'Apply related edits atomically as one undo step in Edit mode.'),
    create: method('{parentId, node, expectedRevision?}', 'Add a node or subtree.'),
    update: method('{id, patch?, transform?, components?, expectedRevision?}', 'Edit metadata, transform and components together.'),
    remove: method('{id, expectedRevision?}', 'Remove a subtree.'),
    replace: method('{id, node, expectedRevision?}', 'Replace a subtree.'),
    replaceAll: method('{prefab, expectedRevision?}', 'Replace the document.'),
    move: method('{id, parentId, expectedRevision?}', 'Reparent a node, keeping its local transform.'),
    transform: method('{id, space?, position?, rotation?, scale?, expectedRevision?}', 'Set a local or world transform.'),
    setComponent: method('{id, key, component, expectedRevision?}', 'Add or replace a component. Use null to remove it.'),
    patchComponent: method('{id, key, properties, unset?, expectedRevision?}', 'Change fields on an existing component.'),
    duplicate: method('{id, newId, parentId?, expectedRevision?}', 'Copy a subtree or reference a packed owner.'),
    undo: method('{expectedRevision?}', 'Undo the latest editor action.'),
    redo: method('{expectedRevision?}', 'Redo an undone action.'),

    pack: method('{id, expectedRevision?}', 'Make a child node reusable. Edits to its contents update copies.'),
    packMany: method('{ids, reuse?, expectedRevision?}',
        'Pack disjoint subtrees. Reuse compares structure and settings, ignoring IDs, names and placement. Custom ID references stay unchanged.'),
    unpack: asyncMethod('{id, expectedRevision?}', 'Unpack an owner or make a reference independent.'),
    exportPrefab: method('{id}', 'Export a reusable subtree without its placement transform or flags.'),
    load: asyncMethod('{url, expectedRevision?}, {signal?}?', 'Load fresh JSON as one undo step. Intervening edits cancel replacement.'),

    setMode: asyncMethod('{mode: "edit" | "play"}', 'Switch modes without resetting live state.'),
    reset: asyncMethod('', 'Remount from the current document, preserving authored edits and history.'),
    select: method('{id}', 'Select an unlocked node or pass null to clear selection.'),
    look: method('{id}', 'Frame a mounted node in the editor.'),
    getCamera: method('', 'Read the editor camera position and orbit target.'),
    setCamera: method('{position, target}', 'Move the editor view without editing the document.'),
    capture: asyncMethod('{mode?, fov?, position?, target?, helpers?}', 'Capture a PNG. Set helpers to false to hide guides.'),
    downloadGLB: asyncMethod('{filename?}', 'Download live geometry as GLB.'),
    downloadScreenshot: asyncMethod('{filename?}', 'Download a PNG.'),
    export: method('', 'Return the authored prefab and revision.'),
    exportJSON: method('', 'Return the authored JSON string without saving.'),
    save: asyncMethod('{expectedRevision?}', 'Save through the configured host callback in Edit mode.'),
};

export type SceneApiOperation = keyof typeof sceneApiOperations;
