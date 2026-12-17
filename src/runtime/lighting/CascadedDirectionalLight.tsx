import { createContext, useContext, forwardRef, useImperativeHandle, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeElements } from '@react-three/fiber';
import { DirectionalLight, Matrix4, Vector4, type PerspectiveCamera } from 'three';
import { color, positionView, renderGroup, uniform, vec4 } from 'three/tsl';
import type { Node, NodeBuilder } from 'three/webgpu';
import { CSMShadowNode } from 'three/addons/csm/CSMShadowNode.js';

export const shadowPresets = {
    low: { shadowCascades: 2, shadowMapSize: 1024, shadowDistance: 24, shadowCascadeResolutionScale: 0.5 },
    balanced: { shadowCascades: 3, shadowMapSize: 2048, shadowDistance: 36, shadowCascadeResolutionScale: 0.5 },
    high: { shadowCascades: 4, shadowMapSize: 2048, shadowDistance: 48, shadowCascadeResolutionScale: 0.75 },
};

export type CascadedDirectionalLightProps = Omit<ThreeElements['directionalLight'], 'ref' | 'args'> & {
    cascades?: number;
    maxFar?: number;
    /** Fraction of the previous cascade's map width and height. */
    cascadeResolutionScale?: number;
    lightMargin?: number;
};

const cascadeColors = ['#36e5bd', '#ffb644', '#b68aff', '#ff6688'];
export type ShadowCascadeInfo = { color: string; distance: number; size: number };
export const ShadowCascadeDebugContext = createContext<{
    enabled: boolean;
    onChange: (ranges: ShadowCascadeInfo[]) => void;
} | null>(null);

// Three calls updateFrustums after cloning the lights, before allocating shadow textures.
// Resizing them after allocation leaves WebGPU bind groups pointing at destroyed textures.
class ScaledCSMShadowNode extends CSMShadowNode {
    resolutionScale = 1;
    ends = uniform(new Vector4(0, 0, 0, 0)).setGroup(renderGroup);
    supportsDebug = false;
    ranges: ShadowCascadeInfo[] = [];

    override setup(builder: NodeBuilder) {
        const shadow = super.setup(builder) as Node<'vec4'>;
        if (!this.supportsDebug) return shadow;
        // Use the same view-space depth as Three's CSM selection, including camera changes.
        let tint: Node<'vec4'> = vec4(1);
        const ends = [this.ends.x, this.ends.y, this.ends.z, this.ends.w];
        for (let i = this.cascades - 1; i >= 0; i--) {
            tint = positionView.z.negate().lessThanEqual(ends[i]).select(vec4(color(cascadeColors[i]), 1), tint);
        }
        return shadow.mul(tint);
    }

    override updateFrustums() {
        super.updateFrustums();
        const size = this.lights[0]?.shadow?.mapSize;
        if (!size) return;
        const { near, far } = this.camera as PerspectiveCamera;
        const span = Math.min(this.maxFar, far) - near;
        this.ranges = this.lights.map(({ shadow }, index) => {
            shadow?.mapSize.copy(size).multiplyScalar(this.resolutionScale ** index).round();
            return { color: cascadeColors[index], distance: near + span * this.breaks[index], size: shadow?.mapSize.x ?? 0 };
        });
    }
}

/** WebGPU directional light with camera-following shadows and owned cascade resources. */
export const CascadedDirectionalLight = forwardRef<DirectionalLight, CascadedDirectionalLightProps>(
    function CascadedDirectionalLight({
        cascades = shadowPresets.balanced.shadowCascades,
        maxFar = shadowPresets.balanced.shadowDistance,
        cascadeResolutionScale = shadowPresets.balanced.shadowCascadeResolutionScale,
        lightMargin = 25, ...props
    }, ref) {
        cascades = Math.max(1, Math.min(4, Math.round(cascades)));
        maxFar = Math.max(1, maxFar);
        const debug = useContext(ShadowCascadeDebugContext);
        const report = debug?.onChange;
        const camera = useThree(state => state.camera);
        // Three keys lighting pipelines by light identity. Reconfiguration needs a new light.
        const light = useMemo(() => {
            const sun = new DirectionalLight();
            sun.shadow.mapSize.setScalar(shadowPresets.balanced.shadowMapSize);
            return sun;
        }, [cascades, maxFar, lightMargin, cascadeResolutionScale]);
        const node = useRef<ScaledCSMShadowNode | null>(null);
        const reported = useRef<ShadowCascadeInfo[]>([]);
        const projection = useRef(new Matrix4());
        useImperativeHandle(ref, () => light, [light]);
        useLayoutEffect(() => {
            const csm = new ScaledCSMShadowNode(light, { cascades, maxFar, lightMargin, mode: 'practical' });
            csm.resolutionScale = Math.min(1, Math.max(0.5, cascadeResolutionScale));
            csm.supportsDebug = !!report;
            csm.fade = true;
            light.shadow.shadowNode = csm;
            node.current = csm;
            return () => {
                report?.([]);
                // Three's CSM dispose detaches its cascade lights but doesn't free their maps.
                csm.lights.forEach(cascade => cascade.shadow?.dispose());
                csm.dispose();
                light.dispose();
                node.current = null;
            };
        }, [light, cascades, maxFar, lightMargin, cascadeResolutionScale, report]);
        useFrame(() => {
            const csm = node.current;
            if (!csm?.camera) return; // Initialized by Three during shader setup.
            if (csm.camera !== camera || !projection.current.equals(camera.projectionMatrix)) {
                csm.camera = camera;
                projection.current.copy(camera.projectionMatrix);
                csm.updateFrustums();
            }
            if (report) csm.ranges.forEach(({ distance }, i) => {
                csm.ends.value.setComponent(i, debug?.enabled ? distance : 0);
            });
            if (report && reported.current !== csm.ranges) {
                reported.current = csm.ranges;
                report(csm.ranges);
            }
            csm.lights.forEach((cascade, index) => {
                const shadow = cascade.shadow;
                if (!shadow) return;
                shadow.camera.layers.mask = light.shadow.camera.layers.mask;
                shadow.autoUpdate = true; // Cascade transforms follow the camera.
                shadow.bias = light.shadow.bias * (index + 1);
                shadow.normalBias = light.shadow.normalBias;
                shadow.intensity = light.shadow.intensity;
                shadow.radius = light.shadow.radius;
            });
        });
        return <primitive object={light} {...props} castShadow shadow-autoUpdate />;
    },
);
