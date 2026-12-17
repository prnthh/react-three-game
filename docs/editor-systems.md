# Extend the editor

Start with [PrefabEditor](../README.md#edit-the-same-scene). Import the following APIs from `react-three-game/editor`.

| Task | API and example |
| --- | --- |
| Give a component custom controls | `registerComponentEditor(component, Inspector)` in [Village](app/demo/village/page.tsx) |
| Add a creation menu item | `registerEditorNodePreset` in [built-in presets](../src/editor/builtInNodePresets.ts) |
| Add an interactive tool | `registerEditorTool` in [editor registrations](../src/editor/components/editors.ts) |
| Handle viewport gestures | [attachPointerTool](../src/editor/tools/pointerTool.ts) |
| Use a custom layout | Compose `PrefabEditorScene` and `PrefabEditorPanel` under `PrefabEditorProvider` as in the [standalone editor](app/editor/page.tsx) |
| Inspect or edit a running document | [Scene API](public/editor-scene-for-agents.md) |

Register the [component definition](COMPONENTS.md) in both the game and the editor. Keep inspector imports in the editor entry point. Use `onSaveScene` for host persistence.

## Browser scene API

The hierarchy, inspector, and viewport use the [JavaScript scene API](public/editor-scene-for-agents.md). In the browser console, start with `window.scene.info()` and `window.scene.help()`.

In an editor extension, read `const { scene } = useEditorRef()` under `PrefabEditorProvider`. A forwarded editor ref exposes the same object at `ref.current.scene`. Use `scene.create({ parentId, node })`, `scene.patchComponent({ id, key, properties })`, or `scene.batch({ expectedRevision, commands })` for authored edits. The ref's `getObject(id)` remains available for live previews.

When updating an extension, replace direct calls such as `editor.update(...)` and `editor.add(...)` with scene methods. For file operations, use `scene.open({ prefab })` for a fresh document or `scene.replaceAll({ prefab })` for an undoable change.

Only one editor per window can expose `window.scene`. Set `agentTools={false}` on additional editors to disable their window binding. Their UI and React refs continue to work.
