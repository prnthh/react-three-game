# Light a scene

For a first scene, add `AmbientLight` or `HemisphereLight` for fill and a `DirectionalLight` for sunlight. Put each light on its own node so its `Transform` can be edited independently.

## Sky and reflections

Add this node to the [starter](../README.md) root's `children`.

```json
{
  "id": "environment",
  "components": {
    "env": { "type": "Environment", "properties": { "intensity": 0.6, "background": true } }
  },
  "children": [{
    "id": "sky",
    "components": { "sky": { "type": "Sky", "properties": { "sunPosition": [5, 8, 2] } } }
  }]
}
```

Edit `env.intensity` through the component's properties for reflections and lighting. Use `backgroundIntensity` for the visible background. Keep the same node IDs and keys. Changing `resolution` replaces the capture texture. Set `frames: 0` only for continuous capture.

## Image environment

Replace the sky child with a sphere using `Geometry` and a `Material` with `materialType: "basic"`, `side: "BackSide"` and `texture` set to your image path.

## Shadows and effects

Enable `shadows` on the root's `RenderSettings`, `castShadow` on the light and casting meshes, and `receiveShadow` on receivers. For directional shadows, make sure the shadow camera covers the subject.

Use `Fog` for distance haze and root `PostProcessing` for effects. Inspect the available settings with `npx rtg components DirectionalLight RenderSettings PostProcessing Fog`.
