import { useCallback, useMemo, useState } from 'react';
import type { ComponentEditorProps } from '../../core/ComponentRegistry.js';
import { FieldRenderer, Label, NumberInput, SelectInput } from '../ui/Input.js';
import type { FieldDefinition } from '../ui/Input.js';
import { useEditorRef } from '../EditorContext.js';
import { usePrefabStore } from "../../runtime/prefabs/PrefabStoreContext.js";
import { resolveMaterialProperties, getMaterialDefinition, samePrefabValue, MATERIAL_FIELDS } from '../../core/prefab.js';
import { collectSceneMaterials, shareMaterial } from './materialPicker.js';
import { base, colors } from '../ui/styles.js';
import type { MaterialComponentProperties, PrefabMaterial } from '../../core/types.js';
import { TexturePicker } from '../assets/AssetBrowser.js';
import { useRegisteredTexture } from "../../runtime/assets/AssetRuntime.js";
import { withBasePath } from "../../runtime/assets/assetPaths.js";

function Vector2Editor({
    label,
    value,
    onChange,
    min,
    max,
    step,
}: {
    label: string;
    value: [number, number] | undefined;
    onChange: (value: [number, number]) => void;
    min?: number;
    max?: number;
    step?: number;
}) {
    return (
        <div style={{ display: 'flex', gap: 2 }}>
            <div style={{ flex: 1 }}>
                <Label>{label} X</Label>
                <NumberInput
                    value={value?.[0] ?? 0}
                    onChange={x => onChange([x, value?.[1] ?? 0])}
                    min={min}
                    max={max}
                    step={step}
                    style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                />
            </div>
            <div style={{ flex: 1 }}>
                <Label>{label} Y</Label>
                <NumberInput
                    value={value?.[1] ?? 0}
                    onChange={y => onChange([value?.[0] ?? 0, y])}
                    min={min}
                    max={max}
                    step={step}
                    style={{ width: '100%', minWidth: 0, boxSizing: 'border-box' }}
                />
            </div>
        </div>
    );
}

function MaterialPreview({ material, basePath }: { material: PrefabMaterial; basePath: string }) {
    const materialType = material.materialType ?? 'standard';
    const texturePath = material.texture ? withBasePath(basePath, material.texture) : null;
    const localTexture = useRegisteredTexture(texturePath);
    const image = localTexture?.image;
    const drawPreview = useCallback((canvas: HTMLCanvasElement | null) => {
        if (!canvas) return;
        const ctx = canvas.getContext('2d');
        ctx?.clearRect(0, 0, canvas.width, canvas.height);
        if (!(image instanceof HTMLImageElement || image instanceof ImageBitmap || image instanceof HTMLCanvasElement)) return;
        const size = Math.min(image.width, image.height);
        ctx?.drawImage(image, (image.width - size) / 2, (image.height - size) / 2, size, size,
            0, 0, canvas.width, canvas.height);
    }, [image]);
    const opacity = material.transparent ? material.opacity ?? 1 : 1;

    return (
        <div style={{
            width: '100%',
            aspectRatio: '1.35 / 1',
            display: 'grid',
            placeItems: 'center',
            overflow: 'hidden',
            backgroundColor: '#c8c8c8',
            backgroundImage: 'linear-gradient(45deg, #b4b4b4 25%, transparent 25%), linear-gradient(-45deg, #b4b4b4 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #b4b4b4 75%), linear-gradient(-45deg, transparent 75%, #b4b4b4 75%)',
            backgroundPosition: '0 0, 0 5px, 5px -5px, -5px 0',
            backgroundSize: '10px 10px',
            border: '1px solid ' + colors.borderFaint,
            boxSizing: 'border-box',
        }}>
            <div style={{
                position: 'relative',
                width: materialType === 'sprite' ? '48%' : '58%',
                aspectRatio: '1 / 1',
                overflow: 'hidden',
                borderRadius: materialType === 'sprite' ? 2 : '50%',
                backgroundColor: material.color ?? '#ffffff',
                backgroundImage: texturePath && !localTexture ? 'url(' + JSON.stringify(texturePath) + ')' : undefined,
                backgroundPosition: 'center',
                backgroundSize: 'cover',
                backgroundBlendMode: 'multiply',
                boxShadow: materialType === 'standard'
                    ? 'inset -8px -9px 12px rgba(0,0,0,0.38), inset 2px 2px 3px rgba(255,255,255,0.24)'
                    : 'inset 0 0 0 1px rgba(0,0,0,0.18)',
                opacity,
            }}>
                {localTexture && (
                    <canvas ref={drawPreview} width={160} height={160} style={{ width: '100%', height: '100%', mixBlendMode: 'multiply' }} />
                )}
                {materialType === 'standard' && (
                    <div style={{
                        position: 'absolute',
                        inset: 0,
                        background: 'radial-gradient(circle at 33% 27%, rgba(255,255,255,0.95), rgba(255,255,255,0.28) 16%, transparent 48%)',
                        opacity: Math.max(0.15, 1 - (material.roughness ?? 1) * 0.75),
                    }} />
                )}
            </div>
        </div>
    );
}

type MaterialEditorValues = PrefabMaterial & { textureFiltering?: string };

function MaterialComponentEditor({
    node,
    properties,
    update,
}: ComponentEditorProps<MaterialComponentProperties>) {
    const [customFilters, setCustomFilters] = useState(false);
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [materialError, setMaterialError] = useState('');
    const editor = useEditorRef();
    const { basePath } = editor;
    const materials = usePrefabStore(state => state.materials);
    const nodes = usePrefabStore(state => state.nodesById);
    const catalog = useMemo(() => collectSceneMaterials(nodes), [nodes]);
    const materialName = properties.name ?? '';
    const definition = getMaterialDefinition(properties);
    const material = materials[materialName] ?? definition ?? {};
    const canEditMaterial = !!definition;
    const replaceMaterial = (patch: Partial<MaterialComponentProperties>) =>
        update({ ...Object.fromEntries(MATERIAL_FIELDS.map(key => [key, undefined])), ...patch });
    const editorValues: MaterialEditorValues = resolveMaterialProperties({ ...material, name: materialName });
    const { materialType, texture: hasTexture, repeat: hasRepeat } = editorValues;
    const filtering = customFilters || !editorValues.generateMipmaps || editorValues.anisotropy !== 1 ||
        editorValues.minFilter !== 'LinearMipmapLinearFilter' ? 'custom' :
        editorValues.magFilter === 'NearestFilter' ? 'pixelated' : 'smooth';
    const isStandardMaterial = materialType === 'standard';
    const isSpriteMaterial = materialType === 'sprite';

    const fields: FieldDefinition<MaterialEditorValues>[] = [
        { name: 'name', type: 'string', label: 'Name' },
        {
            name: 'materialType',
            type: 'select',
            label: 'Material Type',
            options: [
                { value: 'standard', label: 'Standard' },
                { value: 'basic', label: 'Basic' },
                { value: 'sprite', label: 'Sprite' },
            ],
        },
        { name: 'color', type: 'color', label: 'Color' },
        { name: 'toneMapped', type: 'boolean', label: 'Tone Mapped' },
    ];

    if (!isSpriteMaterial) {
        fields.push({ name: 'wireframe', type: 'boolean', label: 'Wireframe' });
    }

    fields.push(
        { name: 'transparent', type: 'boolean', label: 'Transparent' },
        { name: 'opacity', type: 'number', label: 'Opacity', min: 0, max: 1, step: 0.01 },
    );

    if (isSpriteMaterial) {
        fields.push(
            { name: 'rotation', type: 'number', label: 'Rotation', step: 0.01 },
            { name: 'sizeAttenuation', type: 'boolean', label: 'Size Attenuation' },
            { name: 'depthTest', type: 'boolean', label: 'Depth Test' },
            { name: 'depthWrite', type: 'boolean', label: 'Depth Write' },
        );
    }

    if (isStandardMaterial) {
        fields.push(
            { name: 'metalness', type: 'number', label: 'Metalness', min: 0, max: 1, step: 0.01 },
            { name: 'roughness', type: 'number', label: 'Roughness', min: 0, max: 1, step: 0.01 },
            { name: 'diffuseRoughness', type: 'number', label: 'Diffuse roughness', min: 0, max: 1, step: 0.01 },
            { name: 'emissive', type: 'color', label: 'Emissive' },
            { name: 'emissiveIntensity', type: 'number', label: 'Emissive Intensity', min: 0, step: 0.1 },
            { name: 'transmission', type: 'number', label: 'Transmission', min: 0, max: 1, step: 0.01 },
            { name: 'thickness', type: 'number', label: 'Thickness', min: 0, step: 0.1 },
            { name: 'ior', type: 'number', label: 'IOR (Index of Refraction)', min: 1, max: 2.333, step: 0.01 },
        );
    }

    if (!isSpriteMaterial) {
        fields.push({
            name: 'side',
            type: 'select',
            label: 'Side',
            options: [
                { value: 'FrontSide', label: 'Front' },
                { value: 'BackSide', label: 'Back' },
                { value: 'DoubleSide', label: 'Double' },
            ],
        });
    }

    fields.push({
        name: 'texture',
        type: 'custom',
        label: 'Texture File',
        render: ({ value, onChange }) => (
            <TexturePicker value={value} onChange={onChange} basePath={basePath} />
        ),
    });

    if (hasTexture) {
        fields.push({ name: 'repeat', type: 'boolean', label: 'Repeat Texture' });

        if (hasRepeat) {
            fields.push({
                name: 'repeatCount',
                type: 'custom',
                label: 'Repeat (X, Y)',
                render: ({ value, onChange }: { value: [number, number] | undefined; onChange: (v: [number, number]) => void }) => (
                    <Vector2Editor label="Repeat" value={value} onChange={onChange} min={0.01} max={100} step={0.1} />
                ),
            });
        }

        fields.push({
            name: 'offset',
            type: 'custom',
            label: 'Offset (X, Y)',
            render: ({ value, onChange }: { value: [number, number] | undefined; onChange: (v: [number, number]) => void }) => (
                <Vector2Editor label="Offset" value={value} onChange={onChange} step={0.01} />
            ),
        });

        if (!isSpriteMaterial) {
            fields.push({
                name: 'normalMapTexture',
                type: 'custom',
                label: 'Normal Map',
                render: ({ value, onChange }) => (
                    <TexturePicker value={value} onChange={onChange} basePath={basePath} />
                ),
            });
        }

        if (!isSpriteMaterial && material.normalMapTexture) {
            fields.push({
                name: 'normalScale',
                type: 'custom',
                label: 'Normal Scale (X, Y)',
                render: ({ value, onChange }: { value: [number, number] | undefined; onChange: (v: [number, number]) => void }) => (
                    <Vector2Editor label="Normal" value={value} onChange={onChange} min={0} max={5} step={0.01} />
                ),
            });
            if (isStandardMaterial) fields.push({ name: 'parallaxScale', type: 'number', label: 'Parallax depth (normal map alpha)', min: 0, max: 0.1, step: 0.001 });
        }

        fields.push({
            name: 'textureFiltering', type: 'custom', label: 'Filtering',
            render: ({ onChangeMultiple }) => <SelectInput value={filtering}
                options={[{ value: 'smooth', label: 'Smooth' }, { value: 'pixelated', label: 'Pixelated' }, { value: 'custom', label: 'Custom' }]}
                onChange={value => {
                    setCustomFilters(value === 'custom');
                    if (value !== 'custom') onChangeMultiple({ generateMipmaps: true, anisotropy: 1,
                        minFilter: 'LinearMipmapLinearFilter', magFilter: value === 'pixelated' ? 'NearestFilter' : 'LinearFilter' });
                }} />,
        });
        if (filtering === 'custom') fields.push(
            { name: 'generateMipmaps', type: 'boolean', label: 'Generate Mipmaps' },
            { name: 'anisotropy', type: 'number', label: 'Anisotropic filtering', min: 1, max: 16, step: 1 },
            {
                name: 'minFilter',
                type: 'select',
                label: 'Min Filter',
                options: [
                    { value: 'LinearMipmapLinearFilter', label: 'Linear Mipmap Linear (Default)' },
                    { value: 'LinearFilter', label: 'Linear' },
                    { value: 'LinearMipmapNearestFilter', label: 'Linear Mipmap Nearest' },
                    { value: 'NearestFilter', label: 'Nearest' },
                    { value: 'NearestMipmapNearestFilter', label: 'Nearest Mipmap Nearest' },
                    { value: 'NearestMipmapLinearFilter', label: 'Nearest Mipmap Linear' },
                ],
            },
            {
                name: 'magFilter',
                type: 'select',
                label: 'Mag Filter',
                options: [
                    { value: 'LinearFilter', label: 'Linear (Default)' },
                    { value: 'NearestFilter', label: 'Nearest' },
                ],
            },
        );
    }

    const createMaterialEntry = () => {
        replaceMaterial({ name: crypto.randomUUID(), materialType: 'standard', color: '#ffffff' });
    };

    return <>
        <div style={base.label}>Material</div>
        <div style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
            gap: 4,
            maxHeight: 220,
            overflowY: 'auto',
            paddingRight: 2,
            marginBottom: 6,
            scrollbarWidth: 'thin',
            scrollbarColor: colors.borderFaint + ' transparent',
        }}>
            {catalog.map(item => {
                const { id, material: entry, label } = item;
                const selected = item.named ? id === materialName
                    : item.nodeId === node.id && samePrefabValue(item.material, definition ?? {});
                return (
                    <button
                        key={id}
                        type="button"
                        title={label}
                        aria-pressed={selected}
                        onClick={() => {
                            if (selected) return;
                            try {
                                shareMaterial(editor.scene, item.nodeId, item.componentKey, node.id);
                                setMaterialError('');
                            } catch (error) {
                                setMaterialError(error instanceof Error ? error.message : 'Could not share material.');
                            }
                        }}
                        style={{
                            ...base.btn,
                            minWidth: 0,
                            height: 'auto',
                            padding: 3,
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 3,
                            background: selected ? colors.accentBg : colors.bgLight,
                            borderColor: selected ? colors.accent : colors.border,
                        }}
                    >
                        <MaterialPreview material={entry} basePath={basePath} />
                        <span style={{
                            width: '100%',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                            textAlign: 'center',
                        }}>
                            {label}
                        </span>
                    </button>
                );
            })}
            <button
                type="button"
                title="New Material"
                onClick={createMaterialEntry}
                style={{
                    ...base.btn,
                    minWidth: 0,
                    minHeight: 70,
                    padding: 3,
                    display: 'grid',
                    placeItems: 'center',
                    background: colors.bgLight,
                    fontSize: 20,
                }}
            >
                +
            </button>
        </div>
        <FieldRenderer
            fields={[{ name: 'attach', type: 'string', label: 'Attach' }]}
            values={properties}
            onChange={update}
        />
        {canEditMaterial && <button
            type="button"
            style={{ ...base.header, borderRadius: base.btn.borderRadius, marginTop: 4 }}
            onClick={() => setSettingsOpen(open => !open)}
            aria-expanded={settingsOpen}
        >
            <span>Material Settings</span>
            <span>{settingsOpen ? '▼' : '▶'}</span>
        </button>}
        {materialError && <div role="alert" style={{ color: colors.danger }}>{materialError}</div>}
        {canEditMaterial && settingsOpen && (
            <div style={{ paddingTop: 4 }}>
                <FieldRenderer
                    fields={fields}
                    values={editorValues}
                    onChange={patch => {
                        const next = {
                            ...material,
                            ...(patch.materialType === 'sprite' && materialType !== 'sprite' ? {
                                transparent: true,
                                depthTest: false,
                                depthWrite: false,
                            } : null),
                            ...patch,
                        };
                        try {
                            update(next);
                            setMaterialError('');
                        } catch (error) {
                            setMaterialError(error instanceof Error ? error.message : 'Could not update material.');
                        }
                    }}
                />
            </div>
        )}
    </>;
}

export default MaterialComponentEditor;
