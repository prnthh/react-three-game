# React Three Game

Render a JSON scene in React Three Fiber, edit it visually, and add behavior with React components.

[Web editor](https://prnth.com/react-three-game/editor) · [Starter app](https://github.com/prnthh/react-three-game-starter) · [Examples](docs/README.md) · [API map](docs/ARCHITECTURE.md)

## Render a cube

Use React 19, React DOM 19 and a WebGPU-capable browser. In Next.js, make the canvas module a client component.

```sh
npm install react-three-game @react-three/fiber @react-three/drei three three-text
```

```tsx
import { GameCanvas, PrefabRoot, type Prefab } from 'react-three-game/viewer';

const level: Prefab = {
  root: {
    id: 'world',
    children: [{
      id: 'cube',
      components: {
        shape: { type: 'Geometry', properties: { geometryType: 'box' } },
        paint: { type: 'Material', properties: { name: 'coral', color: '#ef806a' } },
      },
    }],
  },
};

export default function App() {
  return <div style={{ height: '100vh' }}>
    <GameCanvas camera={{ position: [3, 2, 5] }}>
      <ambientLight intensity={2} />
      <PrefabRoot data={level} />
    </GameCanvas>
  </div>;
}
```

Each node has a unique ID. The keys `shape` and `paint` identify component instances. Their `type` selects the registered component. Keep IDs and keys stable when passing edited JSON to React.

## Edit the same scene

Replace the canvas with the editor inside the same sized container. It includes its own canvas.

```tsx
import { PrefabEditor } from 'react-three-game/editor';

export function Editor() {
  return <div style={{ height: '100vh' }}><PrefabEditor prefab={level} /></div>;
}
```

The editor UI calls the same [JavaScript scene API](docs/public/editor-scene-for-agents.md) available in the browser console. Run `window.scene.info()` and `window.scene.help()` to inspect the mounted editor. Edits from either path share undo history.

Use **Save Prefab** for a JSON download. If your app supplies `onSaveScene`, call `await window.scene.save()` for host persistence.

## Where to go next

| Task | Start here |
| --- | --- |
| Reuse objects, share materials or load a file | [Prefabs](docs/PREFABS.md) |
| Add behavior in React | [Custom components](docs/COMPONENTS.md) |
| Set up a sky, fog or shadows | [Lighting](docs/LIGHTING.md) |
| Edit a scene from the browser | [Scene API](docs/public/editor-scene-for-agents.md) |
| Add inspectors and tools | [Editor extensions](docs/editor-systems.md) |

## Node CLI

With Node 22 or newer, inspect the installed schemas and validate a command file before applying it. The [Scene API guide](docs/public/editor-scene-for-agents.md) includes a command example.

```sh
npx rtg components Geometry Material
npx rtg schema
npx rtg validate level.json commands.json
npx rtg apply level.json commands.json edited.json
npx rtg convert edited.json level.glb
```
