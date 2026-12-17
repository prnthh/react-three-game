import { createNodeComponentType } from 'react-three-game/viewer';
import type { Position } from 'react-three-game/physics';

export const DEFAULT_AIR_ACCELERATION = 6;

export type CharacterBody = {
    readonly position: Position;
    /** Presentation pose, including movement since the last fixed physics tick. */
    readonly renderPosition: Position;
    /** Local movement excludes the displacement of the supporting platform. */
    readonly planarVelocity: Position;
    /** Null outside an accepted jump. Takeoff is 0, the apex is .5. */
    readonly jumpProgress: number | null;
    step(x: number, z: number, jumpSpeed: number, dt: number, airAcceleration?: number): void;
    cameraDistance(origin: Position, direction: Position, distance: number): number;
    dispose(): void;
};

export type CharacterPhysics = {
    status(): string | null;
    createCharacter(position: Position, radius: number, height: number, pushForce: number): CharacterBody;
};

export const CHARACTER_PHYSICS = createNodeComponentType<CharacterPhysics>('CharacterPhysics');
