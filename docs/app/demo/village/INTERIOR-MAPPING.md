# Interior mapping example

Open `/demo/village` and select a mapped cottage window under Orchard End or in the quarry. Each cottage's two window meshes look into one virtual room.

The component lives in `app/demo/village/components/InteriorMapComponent.tsx`. Register it before mounting a prefab:

```tsx
registerComponent(InteriorMapComponent);
```

A window node composes these components:

```json
{
  "geometry": { "type": "Geometry", "properties": { "castShadow": false, "geometryType": "plane", "args": [1.5, 1.55] } },
  "interior": { "type": "InteriorMap", "properties": {
    "texture": "/textures/interiors/room-atlas.webp",
    "roomSize": [7, 3.5, 5.5],
    "roomOffset": [-2, 0.17, 0],
    "roomRotation": [0, 0, 0],
    "color": "#ffffff"
  } }
}
```

Size the mesh to the visible opening. **Room Size** sets the virtual box dimensions independently of the mesh. Its front wall is centered at `[0, 0, 0]`, with the room extending toward −Z. The plane faces local +Z.

**Window Offset in Room** places the mesh origin in room coordinates. Give coplanar windows the same atlas and room size, then set their offsets from the same origin. For the cottage's right window, use `[2, 0.17, 0]`. **Window Rotation in Room** sets the angle of the aperture in XYZ Euler degrees. Y turns the aperture toward a side wall and X tilts it vertically. A quarter turn around Y can place a window on a side wall when its offset is on that wall, for example `[3.5, 0.17, -2]` with rotation `[0, 90, 0]`.

The shader transforms the camera ray into room coordinates, finds the room face behind the opening, and samples the lit atlas. Rays that miss the room leave the underlying surface visible. Add room geometry and colliders when the player needs to enter the interior. Existing windows default to zero offset and rotation.

The atlas has three columns (X, Y, Z) and two rows (positive faces at the top of the image, negative faces at the bottom). The +Z tile can be seen from other sides of the room.

The component supports both ordinary and instanced meshes.

Its `useSharedMaterialResource(key, create, { createInstanced })` callback creates
an instance-aware shader variant using the supplied inverse instance matrix.
Return a new material from the callback; the renderer disposes
variants when their batches unmount. Include shader inputs in the resource key.
The hook handles regrouping automatically. Ordinary custom materials can omit this option.
