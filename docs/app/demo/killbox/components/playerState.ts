import { createNodeComponentType } from "react-three-game/viewer";
import type { RefObject } from "react";
import type { b3BodyId } from "box3d.js/inline";

export interface FirstPersonPlayerRef { getBody(): b3BodyId | null }

export type PlayerControllerProperties = {
    radius?: number;
    halfHeightOfCylinder?: number;
    maxSpeed?: number;
    jumpSpeed?: number;
    cameraHeight?: number;
};

export type PlayerRegistration = Required<PlayerControllerProperties> & {
    runtime: RefObject<FirstPersonPlayerRef | null>;
    getPosition(): [number, number, number];
};

export const PLAYER_CONTROLLER_COMPONENT = createNodeComponentType<PlayerRegistration>("KillboxPlayer");

