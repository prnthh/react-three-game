"use client";

import { useEffect } from "react";
import {
    useGameObject,
    useNode,
    type Component,
    type ComponentViewProps,
} from "react-three-game/viewer";
import { useBox3D } from "../../components/box3d/Box3DRuntime";
import { b3 } from "react-three-game/physics";
import { Quaternion, Vector3 } from "three";

import { INTERACTION_ENTER_EVENT, INTERACTION_EXIT_EVENT } from "../stage";

export type InteractionColliderProperties = {
    sensorRadius?: number;
    sensorHalfHeight?: number;
    enterEventName?: string;
    exitEventName?: string;
};

const DEFAULT_ENTER_EVENT = INTERACTION_ENTER_EVENT;
const DEFAULT_EXIT_EVENT = INTERACTION_EXIT_EVENT;

function InteractionColliderView({ properties, children }: ComponentViewProps<InteractionColliderProperties>) {
    const api = useBox3D();
    const { editMode } = useNode();
    const gameObject = useGameObject();
    const runtimeNodeId = gameObject.id;

    useEffect(() => {
        if (editMode) return;
        const object = gameObject.transform;
        if (!api?.active || !object) return;

        object.updateWorldMatrix(true, false);
        const position = object.getWorldPosition(new Vector3());
        const quaternion = object.getWorldQuaternion(new Quaternion());
        const hull = b3.b3CreateCylinder(Math.max(properties.sensorHalfHeight, 0.05),
            Math.max(properties.sensorRadius, 0.05), 0, 16);
        const body = api.createConvex(hull, {
            nodeId: runtimeNodeId,
            object,
            position: position.toArray(),
            rotation: quaternion.toArray(),
            sensor: true,
            sensorEnter: properties.enterEventName.trim() || DEFAULT_ENTER_EVENT,
            sensorExit: properties.exitEventName.trim() || DEFAULT_EXIT_EVENT,
        });
        return () => api.removeBody(body);
    }, [api, editMode, gameObject, runtimeNodeId, properties.enterEventName, properties.exitEventName, properties.sensorHalfHeight, properties.sensorRadius]);

    return <>{children}</>;
}

const InteractionCollider: Component<InteractionColliderProperties> = {
    name: "InteractionCollider",
    category: 'physics',
    View: InteractionColliderView,
    properties: {
        sensorRadius: { default: 0.8, min: 0.05, step: 0.05 },
        sensorHalfHeight: { default: 1, min: 0.05, step: 0.05 },
        enterEventName: { type: "string", default: DEFAULT_ENTER_EVENT },
        exitEventName: { type: "string", default: DEFAULT_EXIT_EVENT },
    },
};

export default InteractionCollider;
