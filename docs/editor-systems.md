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

## Browser scene tools

The editor exposes `window.scene` by default. Use one agent-enabled editor per window. Set `agentTools={false}` to disable the bridge. For a custom client, see [createSceneTools](../src/editor/agent/sceneTools.ts) and the [demo chat integration](app/components/agent/README.md).
