# Terrain workshop

Open `/demo/terrain`, select a **Landscape** tile and choose **Paint terrain materials**. Drag to paint, then choose **Done**. Each stroke is one undo step, even across unlocked tiles with matching layers. Save the scene to keep the painted weights.

The [demo prefab](page.tsx) pairs each built-in `Terrain` mesh with a demo `Box3DTerrain` collider. `Transform` positions each tile. Height maps shape the ground, and weight maps blend the material layers. Press **Play** to walk with WASD and jump with Space.

## Generate the sample maps

Dev and build generate missing maps from [terrain-config.json](terrain-config.json). To replace the local maps with a different landscape, run this from the repository root and reload the page.

```sh
npm run generate-terrain --workspace docs -- --seed 12345 --offset-x 320 --offset-z=-160
```

Inspect the built-in fields with `npx rtg components Terrain`. See [editor tools](../../../editor-systems.md) and [terrain profiling](PERFORMANCE.md).
