import { useEffect, useMemo } from 'react';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import type { Component, ComponentViewProps } from '../../core/ComponentRegistry.js';

export interface SkyProperties {
    sunPosition: [number, number, number];
    size: number;
    turbidity: number;
    rayleigh: number;
    mieCoefficient: number;
    mieDirectionalG: number;
    cloudCoverage?: number;
    cloudDensity?: number;
    sunDisc: boolean;
}

// Uniform changes need a fresh capture without recompiling the sky shader.
function invalidateSky(sky: SkyMesh) {
    sky.userData.environmentVersion = (sky.userData.environmentVersion ?? 0) + 1;
}

function SkyView({ properties: p, children }: ComponentViewProps<SkyProperties>) {
    const sky = useMemo(() => new SkyMesh(), []);
    useEffect(() => () => { sky.geometry.dispose(); sky.material.dispose(); }, [sky]);
    return <><primitive object={sky} scale={p.size} onUpdate={invalidateSky}
        sunPosition-value={p.sunPosition} showSunDisc-value={p.sunDisc ? 1 : 0}
        turbidity-value={p.turbidity} rayleigh-value={p.rayleigh}
        mieCoefficient-value={p.mieCoefficient} mieDirectionalG-value={p.mieDirectionalG}
        cloudCoverage-value={sky.cloudCoverage && (p.cloudCoverage ?? 0.4)}
        cloudDensity-value={sky.cloudDensity && (p.cloudDensity ?? 0.4)}
    />{children}</>;
}

const SkyComponent: Component<SkyProperties> = {
    name: 'Sky', category: 'lighting', View: SkyView,
    description: 'Procedural atmospheric sky. Place beneath Environment to capture it for background and reflections. Sun position does not create a directional light.',
    properties: {
        sunPosition: { type: 'vector3', default: [0, 100, 100] },
        size: { default: 450, min: 1 },
        turbidity: { default: 8, min: 0, max: 20, step: 0.1 },
        rayleigh: { default: 1.2, min: 0, max: 4, step: 0.1 },
        mieCoefficient: { default: 0.005, min: 0, max: 0.1, step: 0.001 },
        mieDirectionalG: { default: 0.8, min: 0, max: 0.999, step: 0.01 },
        cloudCoverage: { default: 0.4, min: 0, max: 1, step: 0.01 },
        cloudDensity: { default: 0.4, min: 0, max: 1, step: 0.01 },
        sunDisc: { type: 'boolean', default: false },
    },
};
export default SkyComponent;
