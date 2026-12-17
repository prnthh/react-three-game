import type { ComponentEditorProps } from "../../core/ComponentRegistry.js";
import { BooleanField, ColorField, SelectInput, NumberField, NumberInput, Vector3Input } from "../ui/Input.js";
import { LightSection, ShadowSection } from "./lightUtils.editor.js";
import { colors } from "../ui/styles.js";
import { shadowPresets } from '../../runtime/lighting/CascadedDirectionalLight.js';
import { normalizeShadowMapSize } from '../../runtime/components/lightUtils.js';
import { qualityOptions, type DirectionalLightValues, type DirectionalLightProperties } from "../../runtime/components/DirectionalLightComponent.js";

function ShadowFrustumField({ values, onChange }: { values: DirectionalLightValues; onChange: (values: Partial<DirectionalLightValues>) => void }) {
    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ fontSize: 10, textTransform: 'uppercase', letterSpacing: '0.06em', color: colors.textMuted, textAlign: 'left' }}>Shadow Frustum</div>
            <div style={{ display: 'flex', gap: 8 }}>
                <NumberInput
                    value={values.shadowCameraTop}
                    onChange={v => onChange({ shadowCameraTop: v })}
                    step={0.5}
                    style={{ width: 62, minWidth: 62, textAlign: 'center' }}
                    label="Top"
                />
                <NumberInput
                    value={values.shadowCameraBottom}
                    onChange={v => onChange({ shadowCameraBottom: v })}
                    step={0.5}
                    style={{ width: 62, minWidth: 62, textAlign: 'center' }}
                    label="Bottom"
                />
                <NumberInput
                    value={values.shadowCameraLeft}
                    onChange={v => onChange({ shadowCameraLeft: v })}
                    step={0.5}
                    style={{ width: 62, minWidth: 62, textAlign: 'center' }}
                    label="Left"
                />
                <NumberInput
                    value={values.shadowCameraRight}
                    onChange={v => onChange({ shadowCameraRight: v })}
                    step={0.5}
                    style={{ width: 62, minWidth: 62, textAlign: 'center' }}
                    label="Right"
                />
            </div>
        </div>
    );
}

function DirectionalLightComponentEditor({ properties: values, update }: ComponentEditorProps<DirectionalLightProperties>) {
    const cascaded = values.shadowCascades > 1;
    const preset = values.shadowQuality === 'custom' ? undefined : shadowPresets[values.shadowQuality];
    const quality = preset && preset.shadowCascades === values.shadowCascades &&
        preset.shadowMapSize === values.shadowMapSize && preset.shadowCascadeResolutionScale === values.shadowCascadeResolutionScale
        ? values.shadowQuality : 'custom';
    function changeQuality(value: string) {
        const shadowQuality = value as DirectionalLightValues['shadowQuality'];
        // Custom starts from the current settings. Choosing a preset clears authored overrides.
        const custom = shadowQuality === 'custom';
        update({ shadowQuality, shadowCascades: custom ? values.shadowCascades : undefined,
            shadowDistance: custom ? values.shadowDistance : undefined, shadowMapSize: custom ? values.shadowMapSize : undefined,
            shadowCascadeResolutionScale: custom ? values.shadowCascadeResolutionScale : undefined });
    }
    return <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <LightSection title="Light">
            <ColorField name="color" label="Color" values={values} onChange={update} />
            <NumberField name="intensity" label="Intensity" values={values} onChange={update} min={0} step={0.1} fallback={2.5} />
            <Vector3Input label="Target Offset" value={values.targetOffset} onChange={targetOffset => update({ targetOffset })} snap={0.5} />
        </LightSection>
        <ShadowSection values={values} update={update} summary={<>
            <SelectInput label="Shadow Quality" value={quality} options={[...qualityOptions]} onChange={changeQuality} />
            {cascaded && <NumberField name="shadowDistance" label="Shadow Distance (m)" values={values} onChange={update} min={1} step={1} commitOnBlur />}
        </>} updatePolicy={<>
            <NumberField name="shadowCascades" label="Cascades (1 = off)" values={values} onChange={update} min={1} max={4} step={1} commitOnBlur />
            {cascaded ? <>
                <NumberField name="shadowCascadeResolutionScale" label="Map size multiplier" values={values} onChange={update} min={0.5} max={1} step={0.05} commitOnBlur />
                <small>Near to far in pixels · {Array.from({ length: Math.min(4, values.shadowCascades) }, (_, i) =>
                    Math.round(normalizeShadowMapSize(values.shadowMapSize) * values.shadowCascadeResolutionScale ** i)).join(' → ')}</small>
            </> : <>
                <BooleanField name="shadowAutoUpdate" label="Update Every Frame" values={values} onChange={update} fallback={true} />
                <BooleanField name="followCamera" label="Follow camera" values={values} onChange={update} fallback={false} />
                {values.followCamera && <>
                    <NumberField name="followCameraStep" label="Step size (X/Z)" values={values} onChange={update} min={0.01} step={1} fallback={8} />
                    <NumberField name="followCameraInterval" label="Update interval (s)" values={values} onChange={update} min={0.01} step={0.05} fallback={0.25} />
                </>}
            </>}
        </>}>
            <NumberField name="shadowCameraLayers" label="Layer mask" values={values} onChange={update} min={0} step={1} fallback={1} />
            {!cascaded && <ShadowFrustumField values={values} onChange={update} />}
        </ShadowSection>
    </div>;
}

export default DirectionalLightComponentEditor;
