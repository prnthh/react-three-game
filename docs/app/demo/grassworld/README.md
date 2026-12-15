# Streamed world

Open `/demo/grassworld`. The [prefab](page.tsx) defines the ball, camera, water and lighting. [GrassWorld](GrassWorld.tsx) manages the terrain window and vegetation. See [scheduling subtree changes](../../../PREFABS.md#schedule-subtree-changes) for the library's mount and unmount budget.

## Reuse the water component

The implementation is [Water.tsx](components/Water.tsx). Import `WaterComponent`,
call `registerComponent(WaterComponent)`, then add `{type:'Water', properties:{level:0,size:100,speed:0.1}}`
to a node. It needs an `Environment`, its normal-map asset (or a `normalMap` URL),
and `GameCanvas glConfig={{antialias:false}}`. Keep the surface horizontal and add colliders separately where needed. `followCamera:true` keeps water under a travelling camera; its world-space waves stay anchored.
