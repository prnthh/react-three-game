# Scene API

Run JavaScript in the frame containing the mounted React Three Game editor. The inspector and API share a document and undo history.

## Inspect

```js
const scene = window.scene;
scene.info();
scene.help();
scene.search({ query: 'cube', limit: 20 });
```

Use the returned ID and component **key**. A key such as `paint` identifies one instance of a type such as `Material`. Use `nextOffset` to page through large results.

```js
scene.components({ names: ['Transform', 'Material'] });
scene.commands();
```

## Apply one undoable edit

This example targets the README cube. Substitute the ID and key you found in your scene. If the document changed while you were inspecting it, read the affected nodes again.

```js
if (scene.info().mode !== 'edit') await scene.setMode({ mode: 'edit' });
const { revision } = scene.info();
scene.get({ id: 'cube', resolved: true });
const batch = {
  expectedRevision: revision,
  commands: [
    { op: 'transform', id: 'cube', position: [0, 1, 0] },
    { op: 'patchComponent', id: 'cube', key: 'paint', properties: { color: '#35a9a0' } }
  ]
};
scene.validate(batch);
scene.batch(batch);
scene.look({ id: 'cube' });
await scene.capture({ helpers: false });
```

Validation throws on invalid input. On a revision conflict, inspect the new state and rebuild the edit. `scene.undo()` reverses the batch. Transforms default to local space. For `space: 'world'`, supply position, rotation and scale together.

## Reuse and save

- `scene.pack({ id })` makes an assembly reusable. Duplicate the packed owner to place a reference. `await scene.unpack({ id })` makes a reference independent.
- To change a shared material, patch its first named declaration. Use `scene.materials()` to find names.
- When asked to save, check `scene.info().saveMethod`. For `save`, call `await scene.save({ expectedRevision: scene.info().revision })`. For `exportJSON`, write the string from `scene.exportJSON()` to the intended file. Export alone leaves the file unchanged.

## WebMCP equivalents

| Task | Tool |
| --- | --- |
| Discover commands and inspect nodes | `scene_info` with `includeGuide: true`, `scene_search`, `scene_get` with `ids` |
| Find fields and resources | `scene_components`, `scene_materials`, `scene_assets` |
| Validate and apply | Call `scene_batch` with `expectedRevision`, `commands`, and `validateOnly: true`. Repeat with `validateOnly: false` to commit. |
| Verify placement | `scene_view` with `action: "focus"` and `id`, then `scene_capture` with `helpers: false` |
| Persist or export | `scene_save` with `action: "save"` or `"export"` |

## Edit a file

For a saved prefab with built-in types, put this in `commands.json` and run `npx rtg validate level.json commands.json`, then `npx rtg apply level.json commands.json edited.json`. Use `npx rtg schema` to inspect all operations.

```json
{"commands":[{"op":"transform","id":"cube","position":[0,1,0]}]}
```
