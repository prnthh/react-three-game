# Prefabs

Start with the [cube example](../README.md). A prefab has one `root`. Give each node a unique string `id`, optional `components`, and optional `children`. A child's `Transform` is local to its parent. Rotations use radians.

## Compose an inline prefab

Add this node to the cube example's root children. The first `Material` with a name and settings defines that material in document order. A name alone references it. Edit the first declaration to update every user.

```json
{
  "id": "ball",
  "components": {
    "pose": { "type": "Transform", "properties": { "position": [2, 0, 0] } },
    "shape": { "type": "Geometry", "properties": { "geometryType": "sphere", "args": [0.5] } },
    "paint": { "type": "Material", "properties": { "name": "coral" } }
  }
}
```

Keep IDs, component keys and parents stable when passing edited JSON to `<PrefabRoot data={level} />`. Look up a type with `findComponent(node, 'Geometry')` or an instance with `node.components?.shape`.

For frequent edits, create `const store = createPrefabStore(level)` once and render `<PrefabRoot store={store} />`. Use `store.getState().updateNode(id, update)` with an immutable updater. Wrap related edits in `store.getState().batch(() => { … })` to publish once.

## Reuse an assembly

Set `packed: true` on the source node. On a second node add `{ "type": "PrefabRef", "properties": { "prefabId": "cube" } }` with the source ID. Set the second node's own `Transform` to position it. Edits to the packed contents apply to its copies.

## Load a prefab

Inside `GameCanvas`, use `<PrefabInstance id="room" source="/room.json" />`. Give each placement a distinct ID. For in-memory data, use `source={normalizePrefab(level)}` with a stable normalized snapshot. Use `onStatus` to observe loading, compilation, activation and errors.

In JSON, use a `PrefabRef` with `properties.url` for a separate file. Set `basePath` on the host for relative assets.

## Schedule subtree changes

Inside `GameCanvas`, keep each `ScheduledGroup` mounted and toggle `active`. Inactive groups hide immediately and unmount their children on a later turn. Removing the boundary itself bypasses the queue.

```tsx
<NodeMountBudget nodesPerFrame={1}>
  {rooms.map(room => (
    <ScheduledGroup key={room.id} active={room.visible}>
      <PrefabInstance id={room.id} source={room.url} />
    </ScheduledGroup>
  ))}
</NodeMountBudget>
```

One group counts as one change, regardless of its size. The [city demo](app/components/city/CityStream.tsx) uses `useNodeBudget(1)` directly to schedule its own spatial partitions.

Set `instanced: true` on each eligible `Geometry` or rigid `Model` to batch it. Use `InstanceSettings.batchCellSize` on the scene root to adjust the batch grid.
