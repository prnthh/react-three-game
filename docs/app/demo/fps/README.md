# Relay Yard

Open `/demo/fps`. A playable, original 4v4 team-deathmatch blockout: you and three Remilio bots against four Milady bots. First to 40 kills or the highest score after five minutes wins. After the death replay, press F to respawn. Firing cancels spawn protection.

WASD moves, mouse looks, left button fires, right button aims, Shift sprints forward, Space jumps, hold C crouches, G throws a grenade, R reloads, and Escape pauses. Requires WebGPU. Touch controls use the left 40% of the screen for a floating movement joystick and the right side for drag look, with bottom-right action buttons. Pushing the joystick near its edge engages sprint, with a small release threshold to prevent flicker. The pause icon sits at the top center. Fire, aim and crouch are held; jump, reload and grenade are single presses. Release/cancel or pause clears held controls. Pressing aim cancels sprint, and pressing sprint cancels aim. The canceled action requires a fresh press or, on touch, a fresh push into the sprint zone. Desktop uses mouse capture when available and automatically falls back to drag look when capture is unavailable.

The 86 × 50 m rooftop connects a western chiller terrace to an eastern water-tower court. Ramps at both ends lead onto the service deck. The workshop and communications building each have two rooms, end entrances and courtyard exits. Containers break the center lane's sightlines; perimeter alleys connect the spawns. Bots sweep their view while patrolling flank waypoints. They sprint on long clear legs and walk on approach or while investigating a sighting. They engage visible opponents inside a 110-degree view cone and search the last observed position for about three seconds after losing sight. Teammates block shots and are protected from friendly damage.

## Boundaries

```text
fakeserver/
  authority.ts       # Player slots, command validation, ticks and snapshots
  match.ts           # Spawn, respawn, health recovery and tick order
  combat.ts          # Hitscan, grenades, damage and kill scoring
  bot/controller.ts  # Perception, search, targeting and movement intent
  bot/navigation.ts  # Grid paths and waypoint clearance
shared/
  map.ts             # Pure scene-to-collider/spawn compilation
  world.ts           # Shared immutable query world for the local game
  tuning.ts          # Match, health, movement, weapons, bot and replay settings
  movement.ts        # Movement and stance rules for authority and prediction
  protocol.ts        # Commands, snapshots and shared pose calculations
scene.ts             # Authored map/gameplay document composition
components/          # Prefab views, effects, controls and host systems
session.ts           # Client sessions, local loopback and replay
```

The authority assigns controllers and owns gameplay outcomes. Humans and bots
produce the same command shape, and match rules resolve the results. Actor order and random-number consumption affect
determinism. Static map collision uses the same Box3D capsule solver as parkour through `react-three-game/physics`. A Node process and the browser can each call `new ColliderWorld(compilePrefabColliders(prefab))` on the same prefab JSON. Dispose the world when unloading the map.

`map.json` owns scenery, collision and spawn markers; `gameplay.json` owns
manager/player bindings and actor slots. `scene.ts` composes them while preserving
IDs and rejecting duplicates. The compiler expands packed references and applies
parent transforms, including nonuniform scale, reflection and shear. Use acyclic packed prefab references for map compilation. The editor loads the
authored documents for editing; the match owns physics. Export map edits and start a new
match to apply them.

`shared/protocol.ts` owns command and snapshot types.
`MatchAuthority` validates sequenced input for assigned actor IDs, consumes action
edges once, expires stale held input, and publishes owned snapshots. Snapshots
omit AI navigation and random state. The loopback connection provides command exchange and copied snapshots within
the browser process.

`page.tsx` owns the session and mounts one advancement driver, the input/menu/audio
bridge and `PrefabRoot`. Registered FPS component views resolve the manager by
scoped node ID and project snapshots onto their nodes. Bindings control their consumers independently of the host lifetime. The player controller moves its node;
its authored Camera and held equipment follow as children.

The local host advances from render time at 60 Hz and pauses with the menu.
`LocalSession` runs the authority in the browser process. Its `PredictedSession` client also accepts a transport that returns the latest available authority snapshot. Each input represents one fixed tick and carries a sequence number. While acknowledgements are in flight, the client advances the local actor with the shared movement rules. Each newer snapshot restores authority state, discards acknowledged inputs and reapplies outstanding movement. A death or respawn clears prediction history. Prediction retains up to 120 inputs. After a longer outage it resumes once the authority covers the missing history.

Recordings and killcams use the authority frame sink. Playback reads those frames directly, including corrected movement and gameplay events.

## Assets

Pockit characters come from the existing local Pockit projects, corresponding to <https://pockit.world/milady>:

- `pockit-remilio.glb`: `pockit.world/public/remilio/remilio.glb`; Remilio Maker rig with embedded idle, walk and run clips. The workshop uses `walkLeft` and `walkRight` embedded from `Left Strafe Walk.fbx` and `Right Strafe Walk.fbx` in `pockit.world/public/remilio/animation/`. The `jump` clip uses frames 23–39 of `Jump.fbx` at 30 fps, with upward hip travel capped at standing height. Box3D drives the jump arc and animation timing.
- `pockit-milady.glb`: `pockit.world/public/models/human/pockit/milady.glb`; includes the blink clip only. Idle, walk and run clips are retargeted from the Remilio rig.
- `relay-carbine.glb`: original decorative game model created with Blender MCP. Editable source is `docs/public/models/fps/relay-carbine.blend`.
- `relay-grenade.glb`: original Blender-authored grenade, shared by held and thrown views. Editable source is `docs/public/models/fps/relay-grenade.blend`.

The containers, workbenches, communications cabinets, and antenna use Blender-authored GLBs (`relay-container`, `relay-cargo`, `relay-desk`, `relay-equipment`, `relay-antenna-mast`, `relay-antenna-dish`). Their editable asset scenes are in `docs/public/models/fps/relay-environment.blend`. Map nodes use `Model` for visuals and independent `MeshCollider` components imported from the GLBs’ `_convcolonly` proxy meshes. After exporting assets, run `npm run build && node scripts/import-fps-colliders.mjs` from the repository root; `--check` verifies the map is current. The authority consumes serialized map collision data. `BoxCollider` and `MeshCollider` define solidity. The optional `FPSSurface` component controls impact material and radar visibility for every collider on its node. Concrete and visible are the defaults.

The map uses simple PBR surfaces and locally generated gunshot audio.

## Model collision authoring

The map uses imported collision-only model proxies. See the library's
[collision import conventions](../../../COMPONENTS.md#model-collision-authoring)
for suffixes, emitted components and runtime ownership. Bake colliders into the
map for the authority to load as collision data.

## Animation and grenade presentation

Locomotion phase and foot-contact counters advance at authority ticks and are copied into each actor snapshot, including the unseen first-person body. Both footstep events and visible poses read that saved timing. Contact markers are sampled from the shipped walk/run foot plants; retargeted Milady preserves their phase. At the rendered 1.8 m character height, the planted feet travel backward at about 1.6 m/s walking and 5.2 m/s running. Full ADS uses walk speed (1.6 m/s), normal movement uses run speed (5.2 m/s), and forward sprint uses the run clip at about 1.35× playback speed (7 m/s). Changes in speed preserve the footstep phase between walk and run. Playback scales with actual movement speed each authority tick, with independent mixers and crossfades between idle, walk and run. `animation.ts` adapts world-space bone rotations between the different bind poses while preserving target limb lengths. Clips are cached per model; horizontal root motion is removed so the simulation retains control of movement. Pausing freezes animation playback.

External action animations live in `/models/fps/animations/`: `crouch.fbx`, `crouch-aim.fbx`, `throw.fbx`, and `death.fbx` supply full-body actions. They load through FBXLoader and stay separate from both GLBs. Native Remilio tracks bind directly; Milady retargeting preserves authored vertical displacement to align crouching and dying with the ground. Death plays once over two seconds, then holds until respawn. Moving crouch retains the crouch idle pose.

Crouch/aim state and throw timers replicate in snapshots. Crouching reduces speed to 40% of walking pace and lowers camera, muzzle and hit volumes by 0.55 m. Each life supplies two grenades. G starts the 2.2-second throw; the release marker is 0.8 seconds, sampled from the hand's forward swing. Rules own projectile velocity, gravity, swept box collisions, bounce, a 2.5-second fuse, and distance-scaled blast damage within 6 m. Walls block blast damage and teammates are protected; self-damage is possible. Death cancels an unreleased throw. Bots use the same command and occasionally throw toward visible enemies when teammates are clear. Grenade/explosion views use a fixed mesh pool; sounds use the existing positional occlusion/reverb path. The first-person grenade uses a simple windup presentation.

## Profiling

Profile authority rules and the local snapshot adapter headlessly in Node. Use
Chrome to measure scene loading, frame intervals and rendering with the same
viewport, camera and match seed across runs. Repeat each comparison to establish
normal variation.

Actor and snapshot buffers are retained between ticks. Shots own copied endpoint
arrays. Bot target selection uses a linear nearest-target scan and 20% distance
hysteresis.

## Surfaces and decals

The map uses shared tiled materials for concrete, metal, asphalt and checker
flooring. Labels and floor marks are children of their target meshes. See
[surface mapping and decals](../../../COMPONENTS.md#surface-mapping-and-decals)
for the reusable component contracts.

The original SVG texture/decal assets in `/textures/fps/` regenerate with `node scripts/generate-fps-surfaces.mjs`. Existing checker textures and ground normals are reused. Add new assets to the picker with `node docs/public/generate-manifest.mjs`.

## Spatial audio

All actors emit gunshots and grounded, animation-contact-driven footsteps. Client snapshot ticks deduplicate shot cues; footsteps ignore jumps, teleports, death and paused updates. Indoor tile and outdoor grit use different synthesized samples. The camera drives the Web Audio listener; HRTF panners provide world-space direction and inverse-distance falloff. Samples are cached, distant sounds are culled, concurrent voices are capped at 24, and a master compressor limits overlapping gunfire. Pausing stops active voices and unmounting closes the context. Deploy/resume and active mouse presses unlock audio. Wall and crate occlusion uses three map-box visibility rays per audible cue, low-pass filtering and attenuation. Open doorways transmit direct sound. Two shared short convolution reverbs represent the buildings; their returns fade with listener room changes. The reverb send inherits source distance and occlusion, and pause discards all tails. Occlusion is sampled at cue playback against the static map.

## Controllers

`ActorController.command(match, actor, dt)` supplies the same `Command` for every actor. `MatchAuthority` assigns player-input controllers to human slots and seeded `BotController` instances to the rest, samples their reusable command buffers, then advances `stepMatch` with a complete actor-command map. Bot route planning, target selection, limited turning and analog movement throttle live in the bot controller. Bots wait to face a target before firing; all actors use the same weapon spread. Bot navigation randomness is separate from weapon randomness. The controller parity regression checks 1,200 ticks against the player command boundary, including resulting combat state, retained command buffers and read-only world access.

Bullet impacts are resolved by the authority alongside hitscan damage. Shot snapshots carry the actual endpoint, impacted material (`metal`, `concrete`, `ground`, `body`, or `none`) and victim ID. Clients synthesize and spatialize a single material-specific impact per shot, including impacts on the local actor; sky misses stay silent. Surface sounds are nudged 2.5 cm toward the incoming ray to avoid self-occlusion at the wall boundary. Listener orientation follows the camera each frame, so HRTF left/right changes as you turn. Impact effects use synthesized samples.

The authority validates shots and publishes hit events. Clients own sample choice, audio mixing, occlusion and spatialization.

## Weapon visuals

`components/CombatEffects.tsx` owns bounded client-only combat presentation: 32 layered flash slots, 160 glow/tracer/spark slots, 128 smoke/dust slots, and 64 fading surface marks, rendered as four instanced batches. TSL reads per-instance opacity; textures are small procedural canvas masks. Two shared, shadowless point lights supply brief muzzle illumination. Both character guns and the first-person gun register a muzzle socket, so visual shots originate at the barrel while authority keeps its aim-ray hit detection. The view weapon's recoil updates every frame.

Shots drive brief varied flash petals and a white core, light muzzle smoke, fast short tracers clamped to the hit endpoint, material-specific sparks/dust and flat surface marks. Hits produce material-specific impacts. Effects have their own lifetime and shot cursor, independent of the HUD refresh and short-lived snapshot tracer list; effect cursors preserve their position through pause and resume. Dust uses ordinary depth testing. Particles, lights, textures and decals belong to client presentation.

Weapon recoil is gameplay state: authority accumulates vertical kick on accepted shots, includes the existing kick in the hit ray, recovers it at fixed ticks, and clears it on respawn. Snapshots include `recoilPitch`. Clients send raw look intent and render camera pitch as raw input plus replicated recoil. Visual weapon kick remains a cosmetic client effect. Bots traverse the same recoil rules as human slots.

Small overhead indicators identify each character’s team. Combat particle materials use Three's `MeshBasicNodeMaterial` and TSL for per-instance opacity. Texture masks are canvas-generated and particle motion is CPU-updated in fixed-capacity presentation pools.

## Authority and replay

Snapshot schema 4 includes raw vertical aim (`pitch`), an owned gait state (walk/run/idle, cycle phase, cumulative contacts), and continuous `crouchAmount` / `aimAmount` transition progress. Playback validates the recording schema before loading frames. Positions, heading, aim stance, recoil, ammunition, health, deaths/respawn, throw timing, projectiles, shots and explosion results come from authority. Bots aim vertically at the target's current stance and share player movement/fire rules. Conflicting sprint/fire/aim/crouch intent is resolved in those rules. Remote gun pitch uses saved aim plus recoil. Live mouse sensitivity and key mapping remain client input collection; only immediate local look is predicted. Replay view ignores device input entirely. Crouch animation sampling uses saved simulation time.

`MatchAuthority(seed, humanActorIds, saveFrame?)` emits an owned snapshot initially and after every authority tick when a sink is supplied. `LocalSession(seed, saveFrame?)` exposes that same optional hook. Supplying a sink enables recording; the demo records every authority frame from tick zero through match end. Save the emitted frames to capture transient shots and explosions. Playback uses saved authoritative outcomes.

```ts
const recording = createRecording();
const live = new LocalSession(317, frame => recording.frames.push(frame));
// Persist JSON.stringify(recording) using a file/stream adapter when needed.
const playback = new ReplaySession(JSON.parse(JSON.stringify(recording)));
// Supply playback wherever the scene currently accepts a ClientSession.
```

`ReplaySession` reuses scene snapshot buffers, ignores input, supports pause and sequential playback, and validates format/world/schema/contiguous ticks. It caps playback advancement to 100 ms per render to preserve the short event window after stalls. Tests compare saved outcomes tick-by-tick and check shot/footstep delivery at different render rates. The demo uses it for the automatic killcam described below. The FPS demo retains snapshots for the current match and serializes them on save. Bump the world/recording version when incompatible map or presentation assets change. Gameplay results and locomotion/contact timing are authoritative. Each playback generates its cosmetic particle placement, fades and synthesized sound variation.

## Killcam

The demo uses `KillcamSession`, a small presentation wrapper around `LocalSession`. The live view stays with the fallen player for two seconds. The replay then shows up to five seconds before the lethal hit plus those two seconds afterward. Damage records `lastKiller` for bullets and grenades, supplying the replay viewpoint. On death, the client plays the killer’s first-person recording and holds the final post-death frame. Self-kills use the player’s own view. The authority continues to advance bots and match time while the human waits for F. A new life clears held actions and restores the authored spawn facing.

The viewed actor's body is hidden and their weapon, aim, ADS, recoil, HUD and positional audio become the first-person presentation. Actor 0 has a world model so the killer can see the victim. View epochs reset sound/event cursors, particle pools, surface marks and reverb tails across timeline switches. Headless tests verify attribution, the lethal frame, ongoing live simulation, input isolation, pause, safe return and respawn.

The viewed actor's full animated world body and world rifle remain in the sun's shadow pass. Their meshes use layer 1 while the first-person camera sees layer 0; the shadow camera includes both. Switching killcam viewpoints restores the previous actor's normal visibility and makes the newly viewed actor shadow-only. The world rifle supplies the weapon shadow, reusing the character rig and gameplay pose.

## Authoring spawn points

Open `/demo/fps/editor` (or **Edit Map** from the game menu), then expand **Map → Spawn Points**. This editor exports only the map document; save/export it as `map.json` in this demo folder. Move/rotate a spawn node using its Transform; Y rotation determines facing. Its `FPSSpawnPoint` component has a team selector for Alpha / Remilio or Bravo / Milady. Editor-only teal/coral body outlines and forward arrows show position and facing; selected markers turn white. These markers supply spawn metadata. Duplicate nodes with unique IDs to add points, or disable unwanted nodes. Both teams need at least one enabled point. Spawn groups support nested translation, scale and Y rotation. Keep their X/Z rotations at zero so characters stay upright.

The match authority compiles these markers when loading the map and uses the team’s authored point order for both initial placement and respawns (wrapping when there are fewer points than actors). Export/save editor changes back to the map document, then load a new match to apply them. Spawn placement follows authored order deterministically. Spawn configuration stays on the authority; clients and killcams receive the resulting actor transforms through existing snapshots.

## Gameplay rules

Edit the gameplay defaults in [shared/tuning.ts](shared/tuning.ts). For example, changing `RIFLE.magazineSize` updates spawning ammo, reloads, prediction and the HUD. Change `BOT.viewDegrees` for the full view cone or `BOT.sprintDistance` for the remaining route distance at which bots slow to a walk. Set `MOVEMENT.walkSpeed`, `runSpeed`, and `sprintSpeed` to tune movement. The `GAITS` speeds and foot-contact phases describe the shipped clips and determine playback cadence.

For new behavior, put stance and movement rules in `shared/movement.ts`, weapon hits and damage in `fakeserver/combat.ts`, and bot decisions in `fakeserver/bot/controller.ts`. The controller produces the same commands as human input. Its route finder in `bot/navigation.ts` checks the map for clearance. `fakeserver/match.ts` determines when each rule runs within a tick.

Snapshots and recording callbacks receive owned copies, including nested gait
state and shot endpoints. Serialization copies the declared public fields explicitly. Compiled world data
and rule constants are shared locally, separately from gameplay snapshots.

## Verification

`docs/tests/fps.test.mjs` covers wall and friendly shot occlusion, spawn shields, ammunition, score termination, navigation through doors, collision, reload, respawn and a deterministic full bot match. Run with the existing `npm test` command.

### Profile a saved session

Press **Y** during a match to save the full session so far. The pause menu and match results also offer **Save full session**. After a death replay, press **F** to respawn.

Open `/demo/fps?profile=1`, choose the session JSON and select **Run profile**. The browser re-simulates the saved inputs with the current build and renders from the player's viewpoint. The live overlay shows FPS and sampled CPU/GPU frame times. The end report includes average FPS, p95 frame interval, slow-frame count, and simulation timings. Use **Run again** to repeat at the same viewport size.
