import { ColliderWorld, type Position } from "react-three-game/physics";
export type { Position } from "react-three-game/physics";
export type SurfaceOrientation = { center: Position; halfSize: Position; quaternion: [number, number, number, number] };
export type Surface = {
    minX: number; maxX: number; minZ: number; maxZ: number; top: number; bottom?: number;
    orientation?: SurfaceOrientation;
};
/** Movement needs queries, not ownership of a particular physics engine. */
export type CollisionQueries = Pick<CollisionWorld, 'move' | 'wallAt' | 'canStand'>;
export const PLAYER_RADIUS = 0.3;
export function sameNormal(a: [number, number] | null, b: [number, number] | null) {
    return !!a && !!b && a[0] * b[0] + a[1] * b[1] > 0.9999;
}
export function resolveWallVelocity(vx: number, vz: number, [nx, nz]: [number, number], preserveSpeed: boolean): [number, number] {
    const speed = Math.hypot(vx, vz), inward = Math.min(0, vx * nx + vz * nz);
    vx -= nx * inward; vz -= nz * inward;
    const projected = Math.hypot(vx, vz);
    const scale = preserveSpeed && projected > 1e-6 ? speed / projected : 1;
    return [vx * scale, vz * scale];
}

/** Static collision world independent of player and replay state. Box3D owns broad phase, casts and contact solving. */
export class CollisionWorld extends ColliderWorld {
    constructor(surfaces: readonly Surface[]) {
        super([], { radius: PLAYER_RADIUS });
        for (const surface of surfaces) {
            const bottom = surface.bottom ?? -10000;
            const half: Position = surface.orientation?.halfSize ?? [
                (surface.maxX - surface.minX) / 2, (surface.top - bottom) / 2, (surface.maxZ - surface.minZ) / 2,
            ];
            const center: Position = surface.orientation?.center ?? [
                (surface.minX + surface.maxX) / 2, (surface.top + bottom) / 2, (surface.minZ + surface.maxZ) / 2,
            ];
            this.addBox(center, half, surface.orientation?.quaternion);
        }
    }
}
