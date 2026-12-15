import type { Component } from "../../core/ComponentRegistry.js";

export type TransformProperties = {
    position?: [number, number, number];
    rotation?: [number, number, number];
    scale?: [number, number, number];
};

export const defaultTransform: Required<TransformProperties> = {
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
};

const TransformComponent: Component<TransformProperties> = {
    name: 'Transform',
    category: 'transform',
    description: "Place, rotate or scale this node and its descendants relative to its parent. Y is up; rotations use XYZ Euler radians.",
    exclusive: 'transform',
    properties: {
        position: { description: "Local xyz position relative to the parent.", type: 'vector3', default: defaultTransform.position },
        rotation: { description: "Local XYZ Euler angles in radians.", type: 'vector3', default: defaultTransform.rotation },
        scale: { description: "Local xyz multipliers; also scales descendants.", type: 'vector3', default: defaultTransform.scale },
    }
};

export default TransformComponent;
