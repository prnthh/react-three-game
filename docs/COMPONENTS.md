# Add a component

Run `npx rtg components` to list built-ins. In a running editor, `window.scene.components()` also includes the app's registered types.

## Rotate a node

Register the definition before rendering the prefab in both your viewer and editor.

```tsx
import { useFrame } from '@react-three/fiber';
import { registerComponent, useComponentActive, useGameObject, type Component } from 'react-three-game/viewer';

const Spin: Component<{ speed: number }> = {
  name: 'Spin',
  properties: { speed: { default: 1, step: 0.1 } },
  View({ properties, enabled, children }) {
    const owner = useGameObject();
    const active = useComponentActive(enabled);
    useFrame((_, delta) => {
      const object = owner.transform;
      if (active && object) object.rotation.y += properties.speed * delta;
    });
    return <>{children}</>;
  },
};

registerComponent(Spin);
```

Add `"spin": { "type": "Spin", "properties": { "speed": 2 } }` to the cube's `components` in the [starter](../README.md). Play rotates it at two radians per second. Returning `children` keeps the mesh and descendants visible.

## Connect a host system

- Inside the prefab, `useGameObject(id).transform` reads a live Three object. It can be null before mount or after removal.
- Use `useGameEvents().emit(name, payload)` and `useGameEvent(name, handler)` for notifications.
- For a callable API, create a type with `createNodeComponentType`, publish a handle with `useRegisterNodeComponent`, and query it with `useSceneComponents`.
- See the [Rotator example](app/demo/customcomponent/components/RotatorComponent.tsx) and [editor extensions](editor-systems.md).

## Surface mapping and decals

Add `UVMapping` alongside `Geometry` and enable `repeat` on its material. For a projected image, add a child with `Decal` to a static, uninstanced mesh. Inspect fields with `npx rtg components UVMapping Decal`.

## Model collision authoring

Use `BoxCollider` or `MeshCollider` for collision. For imported assets, `importCollisionModel` recognizes `-col` (triangle mesh), `-convcol` (convex) and the hidden variants `-colonly` and `-convcolonly`. See [collision naming](../src/core/collision.ts) and [physics exports](../src/physics/index.ts).
