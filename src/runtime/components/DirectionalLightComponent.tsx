import { Group, Vector3 } from 'three';
import { useStore } from '@react-three/fiber';
import { CascadedDirectionalLight, shadowPresets } from '../lighting/CascadedDirectionalLight.js';
import type { Component, ComponentViewProps } from "../../core/ComponentRegistry.js";

import { subscribeFrame } from '../scene/frame.js';

import { useLayoutEffect, useMemo, useRef, type RefObject } from "react";

import { Object3D } from "three";

import type { DirectionalLight } from "three";

import { createNodeComponentType, useNode, useRegisterNodeComponent, useSceneComponents } from "../scene/SceneContext.js";

import { createFollowState, stepCameraFollow, EditorLightGizmo, ShadowCameraHelper, shadowDefaults, shadowProps, useShadowMapResolution } from "./lightUtils.js";

export const DIRECTIONAL_LIGHT_COMPONENT = createNodeComponentType<RefObject<DirectionalLight | null>>('DirectionalLight');

export const SHADOW_ONLY_LAYER = createNodeComponentType<number>('ShadowOnlyLayer');

type Quality = keyof typeof shadowPresets | 'custom';

export const directionalLightDefaults = {
    shadowQuality: 'balanced' as Quality,
    color: '#ffffff',
    intensity: 2.5,
    ...shadowDefaults,
    followCamera: false,
    followCameraStep: 8,
    followCameraInterval: 0.25,
    castShadow: true,
    ...shadowPresets.balanced,
    shadowCameraLayers: 1,
    shadowCameraTop: 5,
    shadowCameraBottom: -5,
    shadowCameraLeft: -5,
    shadowCameraRight: 5,
    targetOffset: [0, -5, 0] as [number, number, number],
};

export type DirectionalLightValues = typeof directionalLightDefaults;

export type DirectionalLightProperties = Partial<DirectionalLightValues>;

function DirectionalLightView({ properties, children }: ComponentViewProps<DirectionalLightProperties>) {
    const editMode = useNode(node => node.editMode);
    const isSelected = useNode(node => node.isSelected);
    const extraLayers = useSceneComponents(SHADOW_ONLY_LAYER);
    const cascaded = properties.castShadow && properties.shadowCascades > 1;
    const lightProps = {
        color: properties.color,
        intensity: properties.intensity,
        ...shadowProps(properties),
        "shadow-camera-layers-mask": extraLayers.reduce((mask, entry) => mask | (1 << entry.value), properties.shadowCameraLayers),
        "shadow-camera-top": properties.shadowCameraTop,
        "shadow-camera-bottom": properties.shadowCameraBottom,
        "shadow-camera-left": properties.shadowCameraLeft,
        "shadow-camera-right": properties.shadowCameraRight,
    };
    const directionalLightRef = useRef<DirectionalLight>(null);
    useRegisterNodeComponent(DIRECTIONAL_LIGHT_COMPONENT, directionalLightRef);
    const target = useMemo(() => new Object3D(), []);
    useShadowMapResolution(directionalLightRef, properties.shadowMapSize);
    const rig = useRef<Group>(null);
    const store = useStore();
    const { followCameraInterval, followCameraStep } = properties;
    const followCamera = !cascaded && properties.followCamera;
    useLayoutEffect(() => {
        rig.current?.position.set(0, 0, 0);
        if (directionalLightRef.current) directionalLightRef.current.shadow.needsUpdate = true;
        if (!followCamera) return;
        const follow = createFollowState(), cameraPosition = new Vector3(), offset = new Vector3();
        return subscribeFrame(store, ({ camera }, delta) => {
            const root = rig.current;
            if (!root) return;
            camera.getWorldPosition(cameraPosition);
            if (!stepCameraFollow(follow, delta, cameraPosition.x, cameraPosition.z,
                Math.max(0.01, followCameraInterval), Math.max(0.01, followCameraStep))) return;
            if (root.parent) {
                root.parent.getWorldPosition(offset);
                offset.x += follow.x;
                offset.z += follow.z;
                root.parent.worldToLocal(offset);
            } else offset.set(follow.x, 0, follow.z);
            root.position.copy(offset);
            if (directionalLightRef.current) directionalLightRef.current.shadow.needsUpdate = true;
        });
    }, [store, followCamera, followCameraInterval, followCameraStep]);

    const Light = cascaded ? CascadedDirectionalLight : 'directionalLight';
    const cascadeProps = cascaded
        ? {
            cascades: properties.shadowCascades,
            maxFar: properties.shadowDistance,
            cascadeResolutionScale: properties.shadowCascadeResolutionScale,
        } : {};
    return (
        <group ref={rig}>
            <Light
                key={cascaded ? properties.shadowMapSize : undefined}
                {...cascadeProps}
                ref={directionalLightRef}
                {...lightProps}
                target={target}
            >
                {children}
                {editMode ? (
                    <EditorLightGizmo
                        color={properties.color}
                        selected={isSelected}
                        targetOffset={properties.targetOffset}
                    />
                ) : null}
                {editMode && isSelected && (
                    <>
                        {/* Target indicator */}
                        <mesh position={properties.targetOffset}>
                            <sphereGeometry args={[0.2, 8, 6]} />
                            <meshBasicMaterial color={properties.color} wireframe opacity={0.5} transparent />
                        </mesh>
                        {/* Direction line */}
                        <line>
                            <bufferGeometry>
                                <bufferAttribute
                                    attach="attributes-position"
                                    args={[new Float32Array([0, 0, 0, properties.targetOffset[0], properties.targetOffset[1], properties.targetOffset[2]]), 3]}
                                />
                            </bufferGeometry>
                            <lineBasicMaterial color={properties.color} opacity={0.6} transparent />
                        </line>
                    </>
                )}
            </Light>

            {editMode && isSelected && properties.castShadow && !cascaded && <ShadowCameraHelper light={directionalLightRef} />}
            <primitive object={target} position={properties.targetOffset} />

        </group>
    );
}

export const qualityOptions = [
    { value: 'low', label: 'Low' }, { value: 'balanced', label: 'Balanced' },
    { value: 'high', label: 'High' }, { value: 'custom', label: 'Custom' },
] as const;

function presetDefault(field: keyof typeof shadowPresets.balanced) {
    return ({ shadowQuality = 'balanced' }: { shadowQuality?: Quality }) =>
        shadowPresets[shadowQuality === 'custom' ? 'balanced' : shadowQuality][field];
}

const DirectionalLightComponent: Component<DirectionalLightProperties> = {
    name: 'DirectionalLight',
    renderWhenDisabled: true,
    description: "Add sunlight-like parallel rays aimed from this node toward targetOffset. Shadows follow the camera by default. Choose a quality preset and set shadowDistance in meters.",
    category: 'lighting',
    View: DirectionalLightView,
    properties: {
        color: { type: 'color', default: directionalLightDefaults.color },
        intensity: { default: directionalLightDefaults.intensity },
        followCamera: { type: 'boolean', default: false, label: 'Follow camera', description: 'For single-map shadows, move the light and target with the camera in grid steps.' },
        followCameraStep: { default: directionalLightDefaults.followCameraStep, min: 0.01, step: 1, description: 'Shared X/Z step size in world units when Follow camera is enabled.' },
        followCameraInterval: { default: directionalLightDefaults.followCameraInterval, min: 0.01, step: 0.05, description: 'Seconds between camera position samples when Follow camera is enabled.' },
        castShadow: { type: 'boolean', default: directionalLightDefaults.castShadow },
        shadowQuality: {
            type: 'select', default: directionalLightDefaults.shadowQuality,
            description: 'Sets cascade defaults. Explicit map size, count, distance and scale override the preset.',
            options: [...qualityOptions],
        },
        shadowMapSize: { default: presetDefault('shadowMapSize') },
        shadowBias: { default: directionalLightDefaults.shadowBias },
        shadowNormalBias: { default: directionalLightDefaults.shadowNormalBias },
        shadowIntensity: { default: directionalLightDefaults.shadowIntensity, min: 0, max: 1, step: 0.05 },
        shadowRadius: { default: directionalLightDefaults.shadowRadius, min: 0, step: 0.25 },
        shadowCascades: { default: presetDefault('shadowCascades'), min: 1, max: 4, step: 1 },
        shadowCascadeResolutionScale: { default: presetDefault('shadowCascadeResolutionScale'), min: 0.5, max: 1, step: 0.05 },
        shadowDistance: { default: presetDefault('shadowDistance'), min: 1 },
        shadowAutoUpdate: { type: 'boolean', default: directionalLightDefaults.shadowAutoUpdate },
        shadowCameraLayers: { default: directionalLightDefaults.shadowCameraLayers, min: 0, step: 1, description: "Layer bitmask rendered into the shadow map." },
        shadowCameraNear: { default: directionalLightDefaults.shadowCameraNear },
        shadowCameraFar: { default: directionalLightDefaults.shadowCameraFar },
        shadowCameraTop: { default: directionalLightDefaults.shadowCameraTop },
        shadowCameraBottom: { default: directionalLightDefaults.shadowCameraBottom },
        shadowCameraLeft: { default: directionalLightDefaults.shadowCameraLeft },
        shadowCameraRight: { default: directionalLightDefaults.shadowCameraRight },
        targetOffset: { description: "Aim point relative to this node, in local scene units; the node transform also rotates this offset.", type: 'vector3', default: directionalLightDefaults.targetOffset },
    },
};

export default DirectionalLightComponent;
