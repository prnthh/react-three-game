# API and source map

Import from the public package paths below. The links open their export lists.

| Package | Starting points |
| --- | --- |
| [react-three-game/viewer](../src/viewer/index.ts) | `GameCanvas`, `PrefabRoot`, `PrefabInstance`, `useGameObject`, `useGameEvents`. Also exported by the package root. |
| [react-three-game/core](../src/core/index.ts) | `Prefab`, `createPrefabStore`, `normalizePrefab`, `evaluateSceneCommands` |
| [react-three-game/editor](../src/editor/index.ts) | `PrefabEditor`, `registerComponentEditor`, `registerEditorTool`, `createSceneTools` |
| [react-three-game/physics](../src/physics/index.ts) | `compilePrefabColliders`, `ColliderWorld`, `CapsuleMover` |
| [react-three-game/headless](../src/headless/index.tsx) | `createHeadlessScene`, `exportPrefabToGLB` |
| [react-three-game/node](../src/node/index.ts) | `convert` for JSON and GLB |
| [react-three-game/browser](../src/browser/index.tsx) | `BrowserRuntime`, download helpers |

## Find a change

- **JSON and edits** — [document types](../src/core/types.ts), [store actions](../src/core/prefabStore.ts), [scene commands](../src/core/sceneCommands.ts).
- **Rendering** — [prefab entry](../src/runtime/prefabs/PrefabRoot.tsx), [node composition](../src/runtime/prefabs/PrefabNode.tsx), [built-in components](../src/runtime/components/index.ts).
- **Scheduling** — [mount and unmount budget](../src/runtime/prefabs/NodeMountBudget.tsx), [city streaming](app/components/city).
- **Editor** — [host](../src/editor/PrefabEditor.tsx), [inspectors](../src/editor/components), [browser API](../src/editor/agent/sceneAgent.ts), [tool schemas](../src/editor/agent/sceneTools.ts).
- **Verification** — [library tests](../tests), [demo tests](tests), [running examples](README.md).
