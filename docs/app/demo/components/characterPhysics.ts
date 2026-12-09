import { createNodeComponentType } from 'react-three-game/viewer';
import type { Position } from 'react-three-game/physics';

export type CharacterBody = {
    readonly position: Position;
    step(x: number, z: number, jumpSpeed: number, dt: number): void;
    cameraDistance(origin: Position, direction: Position, distance: number): number;
    dispose(): void;
};

export type CharacterPhysics = {
    status(): string | null;
    createCharacter(position: Position, radius: number, height: number, pushForce: number): CharacterBody;
};

export const CHARACTER_PHYSICS = createNodeComponentType<CharacterPhysics>('CharacterPhysics');
