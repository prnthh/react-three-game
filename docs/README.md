# Rendering and authoring examples

Start with the [inline prefab walkthrough](../README.md#1-render-an-inline-prefab):
render a cube, edit it, pack copies, add behavior, then save. For browser-driven
scene edits, follow the [Scene API guide](public/editor-scene-for-agents.md).

These routes are host applications built with React Three Game. Their game loops,
controllers, world layout and narrative policies live in each demo's source.
The library supplies shared loading and residency mechanisms.

Run `npm run dev` from the repository root. The docs webpack configuration resolves library imports to source; `npm run build` builds the published library. Verify production with `npm --prefix docs run build`.

Demo behavior, scene fixtures, and executable documentation examples are tested in
`docs/tests`. Run `npm test --workspace docs` from the repository root, or `npm test`
from this directory. Library regressions belong in the root `tests` directories.

The Examples menu goes from viewing and components to physics, gameplay and streaming.
Keep short game-system connections inline when that makes
the example easier to copy. Extract behavior when it becomes useful across scenes.
Components stay in the demo that owns them and may be imported by other demos.

| Demo | Pattern |
| --- | --- |
| [Viewer](app/viewer/page.tsx) | A Rotator scene shared with the component editor. |
| [Asset Viewer](app/demo/assetviewer/page.tsx) | Browse the shared asset manifest, with loading and error states. |
| [Custom Component](app/demo/customcomponent/page.tsx) | Minimal scene shared with Viewer; Rotator and Squish are registered for editing. |
| [Village](app/demo/village/page.tsx) | Two villages on a terrain road with enterable buildings. Box3D drives the player, terrain collision, pushable props, and jointed ragdolls. |
| [Parkour](app/demo/parkour/page.tsx) | Concrete passage course with local lighting, player movement and procedural concrete. |
| [Point n Click](app/demo/stage/page.tsx) | Inline interaction/dialogue/transition flow; shared component registration with its editor. |
| [Relay Yard FPS](app/demo/fps/page.tsx) | Authored map and gameplay prefabs, authoritative simulation, snapshot-driven views and replay; includes a map editor. |
| [Terrain workshop](app/demo/terrain/page.tsx) | Registered painting tools, demo-owned player controls and an explicit terrain collider budget. |
| [Killbox FPS](app/demo/killbox/page.tsx) | Player, NPC and weapon-system integration. The page composes its gameplay systems. |
| [Streamed World](app/demo/grassworld/README.md) | Terrain windows, colliders, vegetation and a reusable water component. |


Also available: [general editor](app/editor/page.tsx),
[home city composition](app/components/DemoApp.tsx), and the [Scene API guide](public/editor-scene-for-agents.md).

The home viewer loads [the authored Sector 09 prefab](public/prefabs/brutalist-city/game-level.json). Its demo-owned
[`DistrictRoute`](app/components/DistrictRouteComponent.tsx) defines the
three-district route. Traveling down the boulevard takes you from Sector 09 through the East Bank Waterworks and Winter Garden Conservatory before the route repeats. Each new district loads from its own prefab URL. The camera district and its two neighbors stay resident. Crossing a boundary replaces one district. The library supplies authored lighting and
[spatial culling](PREFABS.md#automatically-stream-static-scenery). Edit and
save the home scene and its standalone kit prefabs directly.

Open [the home demo in debug mode](http://localhost:3000/?debug) and filter the
Chrome console for `[city-profile]`. Each active one-second interval emits a JSON
record with ready cell counts by tile, the slowest cell’s elapsed time and the
longest browser-reported long animation frame. Zero means none reached the
browser’s 50 ms threshold. Null means the browser lacks that measurement.
`tileActivations` gives the tile coordinate and elapsed milliseconds from placement
loading to activation, including dependency discovery, partitioning and the wait
for its first ready cell. A prefab with no cells activates when its resident content is ready.
The Perf button independently enables the live graph. The
[parkour benchmark](app/demo/parkour/README.md#benchmarking-a-run) uses the same
frame interval measurements and adds live and replay simulation timing.

For per-cell details,
see `City cell` entries in Chrome DevTools’ Performance **Timings** track.
Each entry identifies its tile and cell and shows the elapsed time for mounting and shader warmup.

Author small scenes inline. Pack assemblies for repetition within a scene; export
a separate prefab file when sharing across scenes. Saved demo documents live in
`public/prefabs` and can be edited directly.

Keep specialized demo components under their demo. Interior mapping and the parkour controller register their own components.

See the [documentation map](ARCHITECTURE.md#documentation-map) for library guides.
Demo-specific setup and implementation notes belong beside each demo.

## Asset catalog

Asset pickers and `scene.assets()` read `public/manifest.json` relative to the
host's `basePath`. After adding assets, run
`npm run generate-manifests --workspace docs` from the repository root. See
[prefab directory conventions](public/prefabs/README.md) for saved scenes and
[asset preview integration](editor-systems.md#asset-previews) for custom hosts.

## Headless export

```sh
npm i -g react-three-game
rtg convert public/prefabs/brutalist-city/brutalist-skywalk.json skywalk.glb public
rtg convert skywalk.glb skywalk.json
```

Run from `docs/`. The commands specify the input, output, and public asset directory.
See the [CLI walkthrough](../README.md#node-cli) for document edits.
