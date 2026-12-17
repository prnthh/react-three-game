# Run the examples

From the repository root run `npm ci`, then `npm run dev`. Open the local URL printed by Next.js in a WebGPU browser.

[First scene](../README.md) · [API and source map](ARCHITECTURE.md) · [Scene API](public/editor-scene-for-agents.md)

Start with `/viewer` and `/demo/customcomponent`. Both render [the same prefab](app/demo/customcomponent/scene.ts). In the editor, select **Box · Y**, change **Rotation Speed**, then press **Play**.

| Local route | Example source | What to try |
| --- | --- | --- |
| `/viewer` | [GameCanvas and PrefabRoot](app/viewer/page.tsx) | Orbit the animated scene. |
| `/editor` | [Editor provider, scene and panel](app/editor/page.tsx) | Edit the starter cube. [Loading and saving](app/editor/README.md) |
| `/demo/customcomponent` | [Component registration](app/demo/customcomponent/page.tsx) | Compare [Rotator](app/demo/customcomponent/components/RotatorComponent.tsx) in Edit and Play. |
| `/demo/assetviewer` | [Asset manifest and previews](app/demo/assetviewer/page.tsx) | Select a model or texture to preview it in the shared canvas. |
| `/demo/musicvideo` | [Cutscene director](app/demo/musicvideo/page.tsx) | Press Play to run the [timeline](app/demo/musicvideo/README.md) with audio. |
| `/demo/stage` | [Game events and scene changes](app/demo/stage/page.tsx) | Click to move or start dialogue in Detective Oni. |
| `/demo/controller-workshop` | [Controller Workshop](app/demo/controller-workshop/page.tsx) | Press Play and click the viewport for mouse look. WASD moves, Shift runs, Space jumps, and Esc releases the mouse. |
| `/demo/terrain` | [Terrain and physics](app/demo/terrain/page.tsx) | Select a landscape tile and [paint its materials](app/demo/terrain/README.md). |
| `/demo/village` | [Custom inspector and physics](app/demo/village/page.tsx) | Inspect a building or press Play to walk around. |
| `/demo/grassworld` | [Streamed terrain](app/demo/grassworld/page.tsx) | Move the ball to shift the [terrain window](app/demo/grassworld/README.md). |
| `/demo/fps` | [Gameplay components](app/demo/fps/page.tsx) | Choose Edit Map to open the [map editor](app/demo/fps/editor/page.tsx). |
| `/demo/killbox` | [External prefab references](app/demo/killbox/page.tsx) | Inspect the player prefab and switch to Play. |
| `/demo/parkour?debug` | [Gameplay profiling](app/demo/parkour/page.tsx) | [Record and replay a run](app/demo/parkour/README.md#benchmarking-a-run). |
| `/?debug` | [City streaming](app/components/city/CityStream.tsx) | Watch tile loads on the performance graph. |
| `/demo/frozen-yard?debug` | [Model preparation and skinned meshes](app/demo/frozen-yard/page.tsx) | Pause the walkers and toggle the walking area. |

To add the [lazy performance graph](app/components/useDemoPerf.tsx), call `const perf = useDemoPerf(enabled)`. Render `{perf.sampler}` inside the canvas and `{perf.overlay}` in the surrounding DOM. Use `perf.graph` for a custom panel.

CPU and GPU are sampled. Pink shows the largest frame interval per sample. Purple spans come from `performance.measure('RTG …', { start })` and city tile loads. Record a reload in Chrome Performance to compare these spans with the main thread. The first frame callback can precede asset readiness.

To edit the city, open `/editor?map=/prefabs/brutalist-city/game-level.json`.

Run `npm test` for library and demo tests, `npm run test:package` for the published API and CLI, or `npm run build --workspace docs` to build the examples.
