import { beginGroupTransform } from "./groupTransform.js";
import { SharedCanvas } from "./assets/AssetBrowser.js";
import { resolveGameObject } from '../runtime/scene/gameObject.js';
import { createPrefabDocumentApi } from '../core/prefabDocumentApi.js';
import { importCollisionModel } from '../core/modelPrefab.js';
import { renderSceneCapture, withSceneCapture } from '../runtime/rendering/sceneCapture.js';
import { createEditorToolController, EditorToolsContext } from "./tools/EditorTools.js";
import { loadAssetManifest } from '../runtime/assets/assetManifest.js';
import { downloadURL } from '../browser/index.js';
import { isExternalPath, withBasePath } from '../runtime/assets/assetPaths.js';
import { OrbitControls, TransformControls, useHelper } from "@react-three/drei";
import { createContext, startTransition, useContext, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, forwardRef, useImperativeHandle } from "react";
import { Box3, BoxHelper, Group, Mesh, MeshBasicMaterial, PerspectiveCamera, Plane, Vector2, Vector3 } from "three";
import type { Color, Intersection, Material, Object3D, Sprite, Texture } from "three";
import { useFrame, useThree, type RootState } from "@react-three/fiber";
import { getNextComponentKey } from "../core/ComponentRegistry.js";
import type { GameObject, Prefab } from "../core/types.js";
import GameCanvas from "../runtime/GameCanvas.js";
import PrefabRoot from "../runtime/prefabs/PrefabRoot.js";
import { EditorSelection } from "./selection.js";
import { AssetRuntimeProvider } from "../runtime/assets/AssetRuntime.js";
import type { AssetRuntime } from "../runtime/assets/AssetRuntime.js";
import { createPrefabRegistry, PrefabEditorMode } from "../runtime/scene/SceneContext.js";
import type { PrefabApi, Scene } from "../runtime/scene/SceneContext.js";
import { createNode } from "../core/prefab.js";
import EditorUI from "./EditorUI.js";
import { createSceneAgent, type SceneAgentHost, type SceneCaptureOptions } from "./agent/sceneAgent.js";
import { exposeSceneAgent } from "./agent/sceneAgentBridge.js";
import { SceneToolsPanel } from './agent/SceneToolsPanel.js';
import { base, toolbar } from "./ui/styles.js";
import { exportGLB as exportGLBFile, focusCameraOnObject } from "./documentIO.js";
import { loadDroppedAssets } from "./assets/index.js";
import { resolveManifestAssetPath } from "../runtime/assets/assetLoaders.js";
import { createPrefabStore } from "../core/prefabStore.js";
import { PrefabStoreProvider } from "../runtime/prefabs/PrefabStoreContext.js";
import { createPrefabHistory } from "../core/prefabHistory.js";
import { createPrefabApi } from "../runtime/prefabs/prefabApi.js";
import { GameEventsProvider } from "../runtime/scene/GameEvents.js";
import type { OrbitControls as OrbitControlsImpl, TransformControls as TransformControlsImpl } from 'three-stdlib';
import type { DecomposeModelOptions, DecomposedPrefabNodes } from "./modelPrefab.js";
import { EditorContext, EditorRefContext, type PrefabEditorRef } from "./EditorContext.js";

type Vec3 = [number, number, number];
const DROP_POINTER = new Vector2();
const DROP_GROUND = new Plane(new Vector3(0, 1, 0), 0);
const DROP_INTERSECTIONS: Intersection<Object3D>[] = [];
const EDITOR_CAMERA_MOVE_SPEED = 8;
const EDITOR_CAMERA_FAST_MULTIPLIER = 3;
const EDITOR_CAMERA_KEYS = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD']);
function loadModelManifest(basePath: string) {
    return loadAssetManifest(basePath).then(manifest => manifest.models).catch(() => []);
}

function raycastDropPosition(event: DragEvent, state: RootState, target: Vector3) {
    const bounds = state.gl.domElement.getBoundingClientRect();
    DROP_POINTER.set(
        ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
        -((event.clientY - bounds.top) / bounds.height) * 2 + 1,
    );
    state.raycaster.setFromCamera(DROP_POINTER, state.camera);
    DROP_INTERSECTIONS.length = 0;
    state.raycaster.intersectObject(state.scene, true, DROP_INTERSECTIONS);

    for (let index = 0; index < DROP_INTERSECTIONS.length; index += 1) {
        const intersection = DROP_INTERSECTIONS[index];
        if (resolveGameObject(intersection.object, intersection.instanceId)) {
            target.copy(intersection.point);
            return true;
        }
    }

    return state.raycaster.ray.intersectPlane(DROP_GROUND, target) !== null;
}

function createModelNode(filename: string, name: string) {
    return createNode(name, { model: { type: 'Model', properties: { filename } } });
}

type TransformProperties = Partial<Record<'position' | 'rotation' | 'scale', Vec3>>;

function updateTransform(node: GameObject, patch: (current: TransformProperties) => TransformProperties): GameObject {
    const entry = Object.entries(node.components ?? {}).find(([, component]) => component?.type === 'Transform');
    const key = entry?.[0] ?? getNextComponentKey(node, 'Transform');
    const properties = entry?.[1]?.properties ?? {};
    return {
        ...node,
        components: {
            ...node.components,
            [key]: { type: 'Transform', properties: { ...properties, ...patch(properties) } },
        },
    };
}

function offsetNodePosition(node: GameObject, offset: Vec3): GameObject {
    return updateTransform(node, ({ position = [0, 0, 0] }) => ({
        position: [position[0] + offset[0], position[1] + offset[1], position[2] + offset[2]],
    }));
}

function DropPreview({ previewRef }: { previewRef: React.RefObject<Sprite | null>; }) {
    return <sprite ref={previewRef} visible={false} scale={[0.75, 0.75, 0.75]} raycast={() => null}>
        <spriteMaterial color="#48dff2" opacity={0.72} transparent depthTest={false} />
    </sprite>;
}

function isObjectAttachedToRoot(root: Object3D | null | undefined, object: Object3D | null | undefined) {
    if (!root || !object) return false;

    let current: Object3D | null = object;
    while (current) {
        if (current === root) return true;
        current = current.parent;
    }

    return false;
}

export function getPrefabAssetRef(assetRef: string, folder: "models" | "textures" | "sound") {
    const normalized = assetRef.replace(/^\.\//, '').replace(/^\//, '');
    if (isExternalPath(assetRef) || normalized.startsWith(`${folder}/`)) return assetRef;
    return `${folder}/${assetRef}`;
}

function SelectionHelper({ object }: { object: Object3D | null; }) {
    const target = useMemo(() => object ? { current: object } : null, [object]);
    useHelper(target, BoxHelper, "cyan");
    return null;
}

function isEditableKeyboardTarget(target: EventTarget | null) {
    const element = target instanceof HTMLElement ? target : null;
    return element?.isContentEditable || element?.tagName === 'INPUT'
        || element?.tagName === 'TEXTAREA' || element?.tagName === 'SELECT';
}

/** WASD translates the editor camera and orbit target together, preserving the current view angle. */
function EditorCameraKeyboardControls({ controlsRef }: { controlsRef: React.RefObject<OrbitControlsImpl | null>; }) {
    const pressed = useRef(new Set<string>());
    const forward = useRef(new Vector3());
    const right = useRef(new Vector3());
    const movement = useRef(new Vector3());
    const fast = useRef(false);

    useEffect(() => {
        const keydown = (event: KeyboardEvent) => {
            if (isEditableKeyboardTarget(event.target)) return;
            fast.current = event.shiftKey;
            if (!EDITOR_CAMERA_KEYS.has(event.code)) return;
            event.preventDefault();
            pressed.current.add(event.code);
        };
        const keyup = (event: KeyboardEvent) => {
            pressed.current.delete(event.code);
            fast.current = event.shiftKey;
        };
        const clear = () => { pressed.current.clear(); fast.current = false; };
        window.addEventListener('keydown', keydown);
        window.addEventListener('keyup', keyup);
        window.addEventListener('blur', clear);
        return () => {
            window.removeEventListener('keydown', keydown);
            window.removeEventListener('keyup', keyup);
            window.removeEventListener('blur', clear);
        };
    }, []);

    useFrame((_, frameDelta) => {
        const controls = controlsRef.current;
        if (!controls || pressed.current.size === 0) return;

        /* ── View-relative movement ────────────────────────────────────── */
        const ahead = Number(pressed.current.has('KeyW')) - Number(pressed.current.has('KeyS'));
        const across = Number(pressed.current.has('KeyD')) - Number(pressed.current.has('KeyA'));
        if (ahead === 0 && across === 0) return;
        controls.object.getWorldDirection(forward.current);
        right.current.set(1, 0, 0).applyQuaternion(controls.object.quaternion);
        movement.current.copy(forward.current).multiplyScalar(ahead).addScaledVector(right.current, across).normalize();

        /* ── Keep OrbitControls centered on the translated view ───────── */
        const distance = EDITOR_CAMERA_MOVE_SPEED
            * (fast.current ? EDITOR_CAMERA_FAST_MULTIPLIER : 1)
            * Math.min(frameDelta, 0.1);
        movement.current.multiplyScalar(distance);
        controls.object.position.add(movement.current);
        controls.target.add(movement.current);
        controls.update();
    });

    return null;
}

function useRuntimeObject(nodeId: string, prefab: PrefabApi) {
    const subscribe = useCallback(
        (notify: () => void) => prefab.subscribeObject(nodeId, notify),
        [nodeId, prefab],
    );
    const getSnapshot = useCallback(
        () => prefab.getObject(nodeId),
        [nodeId, prefab],
    );

    return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function RegisteredObject({ id, prefab, children }: { id: string; prefab: PrefabApi; children: (object: Object3D) => React.ReactNode; }) {
    const object = useRuntimeObject(id, prefab);
    return object ? children(object) : null;
}

export type { EditorContextType, PrefabEditorRef } from "./EditorContext.js";
export { EditorContext, EditorRefContext, useEditorContext, useEditorRef } from "./EditorContext.js";

export interface PrefabEditorProps {
    basePath?: string;
    /** Document to edit. Passing a different value reloads the editor. */
    prefab: Prefab;
    /** Editor mode input. Passing a different value updates the editor mode. */
    mode?: PrefabEditorMode;
    onPointerEvent?: React.ComponentProps<typeof PrefabRoot>["onPointerEvent"];
    showUI?: boolean;
    /** Expose the headless page API. Enabled by default in editors, independent of showUI. */
    agentTools?: boolean;
    /** Optional host persistence adapter. Agent saves never trigger a file dialog. */
    onSaveScene?: (prefab: Prefab) => void | Promise<void>;
    /** Host-owned starter document for the New Prefab menu action. Defaults to an empty prefab. */
    createPrefab?: () => Prefab;
    /** Reset host-owned game state before the live prefab subtree remounts. */
    onResetScene?: () => void | Promise<void>;
    enableWindowDrop?: boolean;
    /** Optional game/plugin model importer. Return null to keep the model as an asset reference. */
    importModel?: (model: Object3D, options: DecomposeModelOptions) => DecomposedPrefabNodes | null;
    canvasProps?: Omit<React.ComponentProps<typeof GameCanvas>, 'children'>;
    children?: React.ReactNode;
}

export type PrefabEditorProviderProps = Omit<PrefabEditorProps, 'showUI' | 'canvasProps'>;

function useEditorState({ basePath = "", prefab, mode: providedMode = PrefabEditorMode.Edit, onPointerEvent, enableWindowDrop = true, importModel, agentTools = true, onSaveScene, onResetScene }: PrefabEditorProviderProps) {
    const [mode, setMode] = useState<PrefabEditorMode>(providedMode);
    const [runtimeVersion, setRuntimeVersion] = useState(0);
    const [selectedIds, setSelectedIds] = useState<string[]>([]);
    const selectedId = selectedIds.at(-1) ?? null;
    const setSelectedId = useCallback((id: string | null) => setSelectedIds(id === null ? [] : [id]), []);
    const [transformMode, setTransformMode] = useState<"translate" | "rotate" | "scale">("translate");
    const [scaleSnap, setScaleSnap] = useState(0);
    const [positionSnap, setPositionSnap] = useState(0.5);
    const [rotationSnap, setRotationSnap] = useState(Math.PI / 4);
    const [prefabStore] = useState(() => createPrefabStore(prefab));
    const [prefabRegistry] = useState(createPrefabRegistry);
    const [history] = useState(() => createPrefabHistory(prefabStore));
    const { canUndo, canRedo } = useSyncExternalStore(history.subscribe, history.getSnapshot, history.getSnapshot);
    const providedPrefabRef = useRef(prefab);
    const runtimeRef = useRef<AssetRuntime | null>(null);
    const canvasStateRef = useRef<RootState | null>(null);
    const dropPreviewRef = useRef<Sprite | null>(null);
    const modelManifestRef = useRef<string[]>([]);
    const dropPositionRef = useRef(new Vector3());
    const hasDropPositionRef = useRef(false);
    const controlsRef = useRef<OrbitControlsImpl | null>(null);
    const transformControlsRef = useRef<TransformControlsImpl | null>(null);
    const isEditMode = mode === PrefabEditorMode.Edit;
    const editModeRef = useRef(isEditMode);
    editModeRef.current = isEditMode;
    const [editorTools] = useState(() => createEditorToolController(id => prefabStore.getState().nodesById[id], () => editModeRef.current));
    const activeTool = useSyncExternalStore(editorTools.subscribe, editorTools.getSnapshot, editorTools.getSnapshot);
    useLayoutEffect(() => { editorTools.validate(); }, [editorTools, isEditMode]);
    useEffect(() => editorTools.connect(), [editorTools]);
    useEffect(() => prefabStore.subscribe(editorTools.validate), [prefabStore, editorTools]);
    useEffect(() => () => editorTools.end(), [editorTools]);

    useEffect(() => {
        let active = true;
        void loadModelManifest(basePath).then(files => {
            if (active) modelManifestRef.current = files;
        });
        return () => { active = false; };
    }, [basePath]);
    const activeTransform = useRef<(() => void) | null>(null);
    const cancelTransform = useCallback(() => activeTransform.current?.(), []);

    const prefabValue = useMemo(() => createPrefabApi(prefabStore, prefabRegistry, basePath), [basePath, prefabRegistry, prefabStore]);
    const document = useMemo(() => createPrefabDocumentApi(prefabStore), [prefabStore]);
    const { getObject } = prefabValue;
    const { update } = document;
    const getRoot = useCallback(() => prefabValue.root, [prefabValue]);
    useLayoutEffect(() => history.connect(), [history]);
    useLayoutEffect(() => history.setEnabled(isEditMode), [history, isEditMode]);

    const setSelection = useCallback((nodeId: string | null, additive = false) => {
        if (editorTools.getSnapshot()) return;
        const nextNode = nodeId ? prefabStore.getState().nodesById[nodeId] : null;
        if (nextNode?.locked) {
            return;
        }

        const root = prefabStore.getState().rootId;
        if (additive && nodeId && nodeId !== root) {
            setSelectedIds(ids => ids.includes(nodeId)
                ? ids.filter(id => id !== nodeId)
                : [...ids.filter(id => id !== root), nodeId]);
        } else setSelectedId(nodeId);
    }, [prefabStore, editorTools, setSelectedId]);

    const updateMode = useCallback((nextMode: PrefabEditorMode) => {
        if (nextMode === PrefabEditorMode.Play) { setSelectedId(null); editorTools.end(); }
        setMode(nextMode);
    }, [editorTools]);

    const resetScene = useCallback(async () => {
        editorTools.end();
        await onResetScene?.();
        cancelTransform();
        setSelectedId(null);
        setRuntimeVersion(version => version + 1);
        await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }, [cancelTransform, onResetScene, editorTools]);

    const toggleMode = () => {
        startTransition(() => updateMode(isEditMode ? PrefabEditorMode.Play : PrefabEditorMode.Edit));
    };

    const loadPrefab = useCallback((nextPrefab: Prefab) => {
        editorTools.end();
        cancelTransform();
        prefabStore.getState().replacePrefab(nextPrefab);
        setSelectedId(null);
        history.clear();
    }, [cancelTransform, history, prefabStore, editorTools]);

    useLayoutEffect(() => {
        if (providedPrefabRef.current === prefab) return;
        providedPrefabRef.current = prefab;
        loadPrefab(prefab);
    }, [loadPrefab, prefab]);

    useEffect(() => {
        updateMode(providedMode);
    }, [providedMode, updateMode]);

    useEffect(() => prefabStore.subscribe(
        state => state.nodesById,
        nodes => setSelectedIds(ids => ids.every(id => nodes[id] && !nodes[id].locked)
            ? ids : ids.filter(id => nodes[id] && !nodes[id].locked)),
    ), [prefabStore]);

    const undo = useCallback(() => {
        editorTools.cancelInteraction();
        cancelTransform();
        history.undo();
    }, [cancelTransform, history, editorTools]);
    const redo = useCallback(() => {
        editorTools.cancelInteraction();
        cancelTransform();
        history.redo();
    }, [cancelTransform, history, editorTools]);

    useEffect(() => {
        if (!isEditMode) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (!(e.ctrlKey || e.metaKey)) return;
            if (e.key === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
            else if ((e.shiftKey && e.key === 'z') || e.key === 'y') { e.preventDefault(); redo(); }
        };
        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isEditMode, redo, undo]);

    const clearSelection = useCallback(async () => {
        setSelection(null);
        await new Promise<void>(resolve => {
            requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
    }, [setSelection]);

    const handleFocusNode = useCallback((nodeId: string) => {
        editorTools.cancelInteraction();
        const object = getObject(nodeId);
        const controls = controlsRef.current;
        const camera = controls?.object;

        if (!object || !controls || !camera) return;

        focusCameraOnObject(object, camera, controls.target, () => controls.update?.());
    }, [getObject, editorTools]);

    const saveTransforms = (targets: { id: string; object: Object3D }[]) => document.batch(() => {
        for (const { id, object } of targets) {
            update(id, node => updateTransform(node, () => ({
                position: object.position.toArray(),
                rotation: [object.rotation.x, object.rotation.y, object.rotation.z],
                scale: object.scale.toArray(),
            })));
        }
    });

    const toRootLocalPosition = useCallback((worldPosition: Vector3): Vec3 => {
        const point = worldPosition.clone();
        const root = getRoot();
        if (root) {
            root.updateWorldMatrix(true, false);
            root.worldToLocal(point);
        }
        return [point.x, point.y, point.z];
    }, [getRoot]);

    const addParsedModel = useCallback((
        model: Object3D,
        filename: string,
        file: File,
        position: Vec3,
        replaceId?: string,
    ) => {
        const runtime = runtimeRef.current;
        const path = getPrefabAssetRef(filename, 'models');
        runtime?.registerModel(withBasePath(basePath, path), model);
        const modelName = file.name.replace(/\.[^.]+$/, '');
        const modelIdPrefix = modelName.replace(/[^\w-]+/g, '-') || 'model';
        const textureRefs = new Map<string, Texture>();
        const decomposed = (importModel ?? importCollisionModel)(model, {
            idPrefix: modelIdPrefix,
            getTexturePath: (texture, usage) => {
                const key = `embedded/${modelIdPrefix}/${usage}/${texture.uuid}`;
                textureRefs.set(key, texture);
                return key;
            },
        });
        if (!decomposed) {
            if (!replaceId) {
                const node = offsetNodePosition(createModelNode(path, modelName), position);
                document.add(node);
                setSelectedId(node.id);
            }
            return;
        }

        textureRefs.forEach((texture, texturePath) => {
            runtime?.registerTexture(withBasePath(basePath, texturePath), texture);
        });
        const node = offsetNodePosition({
            ...decomposed.root,
            name: modelName || decomposed.root.name,
        }, position);
        {
            const s = prefabStore.getState();
            if (replaceId && s.nodesById[replaceId]) s.replaceNode(replaceId, node);
            else s.addChild(s.rootId, node);
        }
        setSelectedId(node.id);
    }, [basePath, importModel, prefabStore, document]);

    const addImageNode = useCallback((filename: string, file: File, position: Vec3) => {
        const path = getPrefabAssetRef(filename, 'textures');
        const name = file.name.replace(/\.[^.]+$/, '');
        const materialName = `material-${crypto.randomUUID()}`;
        const node = offsetNodePosition(createNode(name, {
            geometry: { type: 'Geometry', properties: { geometryType: 'plane', args: [1, 1] } },
            material: { type: 'Material', properties: {
                name: materialName, materialType: 'basic', texture: path, transparent: true,
            } },
        }), position);
        {
            const s = prefabStore.getState();
            s.addChild(s.rootId, node);
        }
        setSelectedId(node.id);
    }, [prefabStore]);

    // Dragging only supplies a world position. Asset suspension belongs to the
    // Model component, so dropped and JSON-authored models behave identically.
    useEffect(() => {
        if (!enableWindowDrop || !isEditMode) return;

        function clearDropPreview() {
            hasDropPositionRef.current = false;
            const preview = dropPreviewRef.current;
            if (preview) preview.visible = false;
            canvasStateRef.current?.invalidate();
        }

        function handleDragOver(e: DragEvent) {
            e.preventDefault();
            e.stopPropagation();
            const canvasState = canvasStateRef.current;
            if (!canvasState) return;
            const position = dropPositionRef.current;
            if (!raycastDropPosition(e, canvasState, position)) return;
            hasDropPositionRef.current = true;
            const preview = dropPreviewRef.current;
            if (preview) {
                preview.position.copy(position);
                preview.visible = true;
            }
            canvasState.invalidate();
        }

        function handleDrop(e: DragEvent) {
            e.preventDefault();
            e.stopPropagation();

            const runtime = runtimeRef.current;
            const canvasState = canvasStateRef.current;
            const worldPosition = dropPositionRef.current;
            if (canvasState) {
                hasDropPositionRef.current = raycastDropPosition(
                    e,
                    canvasState,
                    worldPosition,
                ) || hasDropPositionRef.current;
            }
            if (!runtime || !hasDropPositionRef.current) {
                clearDropPreview();
                return;
            }
            const position = toRootLocalPosition(worldPosition);
            const pendingModels = new Map<File, string>();
            const pendingModelPaths = new Map<File, string>();

            const loading = loadDroppedAssets(e.dataTransfer, {
                onModelLoadStart: (_source, filename, file) => {
                    const manifestPath = resolveManifestAssetPath(modelManifestRef.current, filename);
                    const path = manifestPath ?? getPrefabAssetRef(filename, 'models');
                    const node = offsetNodePosition(createModelNode(path, file.name.replace(/\.[^.]+$/, '')), position);
                    pendingModels.set(file, node.id);
                    pendingModelPaths.set(file, path);
                    document.add(node);
                    setSelectedId(node.id);
                    clearDropPreview();
                },
                onModelLoaded: (model, filename, file) => {
                    const path = pendingModelPaths.get(file) ?? filename;
                    addParsedModel(model, path, file, position, pendingModels.get(file));
                },
                onTextureLoadStart: (_source, filename, file) => {
                    addImageNode(filename, file, position);
                    clearDropPreview();
                },
                onTextureLoaded: (texture, filename) => {
                    const path = getPrefabAssetRef(filename, 'textures');
                    runtime.registerTexture(withBasePath(basePath, path), texture);
                },
                onLoadError: error => {
                    console.error('Drop asset error:', error);
                },
            });
            const clearPreview = () => {
                clearDropPreview();
            };
            void loading.then(clearPreview, error => {
                console.error('Drop asset error:', error);
                clearPreview();
            });
        }

        function handleDragLeave(e: DragEvent) {
            if (e.clientX > 0 && e.clientY > 0 && e.clientX < window.innerWidth && e.clientY < window.innerHeight) return;
            clearDropPreview();
        }

        window.addEventListener('dragover', handleDragOver);
        window.addEventListener('dragleave', handleDragLeave);
        window.addEventListener('drop', handleDrop);
        return () => {
            window.removeEventListener('dragover', handleDragOver);
            window.removeEventListener('dragleave', handleDragLeave);
            window.removeEventListener('drop', handleDrop);
            clearDropPreview();
        };
    }, [addImageNode, addParsedModel, basePath, enableWindowDrop, isEditMode, document, toRootLocalPosition]);

    const sceneValue = useMemo<Scene>(() => ({
        editable: true,
        get root() { return prefabValue.root; },
        mode,
    }), [mode, prefabValue]);

    const agentHost: SceneAgentHost = {
        loadAssetManifest: () => loadAssetManifest(basePath),
        loadPrefab: async (url, options) => {
            if (options?.fresh) {
                const response = await fetch(withBasePath(basePath, url), { cache: 'no-store', signal: options.signal });
                if (!response.ok) throw new Error(`Failed to load scene (${response.status}): ${url}`);
                return await response.json() as Prefab;
            }
            const runtime = runtimeRef.current;
            if (!runtime) throw new Error('Editor asset runtime is not ready.');
            return runtime.readPrefab(withBasePath(basePath, url));
        },
        getBounds: id => {
            const object = getObject(id);
            if (!object) throw new Error('Node has no mounted render object yet.');
            object.updateWorldMatrix(true, true);
            const box = new Box3().setFromObject(object);
            if (box.isEmpty()) return null;
            return { min: box.min.toArray(), max: box.max.toArray(), size: box.getSize(new Vector3()).toArray(), center: box.getCenter(new Vector3()).toArray() };
        },
        mode: () => mode,
        setMode: async next => {
            updateMode(next as PrefabEditorMode);
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
        },
        resetScene,
        setSelection,
        getView: () => {
            const camera = canvasStateRef.current?.get().camera;
            if (!camera) throw new Error('Editor canvas is not ready.');
            const position = camera.getWorldPosition(new Vector3());
            const target = controlsRef.current?.target ?? position.clone().add(camera.getWorldDirection(new Vector3()));
            return { position: position.toArray(), target: target.toArray() };
        },
        setView: ({ position, target }) => {
            const camera = canvasStateRef.current?.get().camera;
            if (!camera) throw new Error('Editor canvas is not ready.');
            camera.position.fromArray(position);
            if (camera.parent) camera.parent.worldToLocal(camera.position);
            camera.lookAt(...target);
            controlsRef.current?.target.fromArray(target);
            controlsRef.current?.update();
            camera.updateMatrixWorld();
        },
        selectedId: () => selectedId,
        transaction: history.transaction,
        beforeCommit: () => { editorTools.cancelInteraction(); cancelTransform(); },
        undo, redo,
        history: history.getSnapshot,
        canSave: () => Boolean(onSaveScene),
        save: async document => { await onSaveScene?.(document); },
        focusNode: id => {
            if (!getObject(id)) throw new Error('Node has no mounted render object yet.');
            handleFocusNode(id);
        },
        captureView: async (options: SceneCaptureOptions = {}) => {
            // Let React/R3F commit the latest batch, then render immediately before capture.
            await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
            const renderer = canvasStateRef.current?.get().gl;
            if (!renderer) throw new Error('Editor canvas is not ready.');
            return withSceneCapture(renderer, async () => {
                const state = canvasStateRef.current?.get();
                const canvas = state?.gl.domElement;
                if (!state || state.gl !== renderer || !canvas || !canvas.width || !canvas.height) throw new Error('Editor canvas is not ready.');
                const camera = state.camera;
                const cameraPosition = camera.position.clone();
                const cameraQuaternion = camera.quaternion.clone();
                const perspective = camera instanceof PerspectiveCamera ? camera : null;
                const fov = perspective?.fov;
                const replacements = new Map<Mesh, Material | Material[]>();
                const temporaryMaterials: Material[] = [];
                const hiddenHelpers = new Map<Object3D, boolean>();

                try {
                    if (options.helpers === false) state.scene.traverse(object => {
                        if (object.userData.editorHelper === true || /Helper$/.test(object.type)
                            || (object as Object3D & { isTransformControlsRoot?: boolean }).isTransformControlsRoot) {
                            hiddenHelpers.set(object, object.visible);
                            object.visible = false;
                        }
                    });
                    if (options.position) {
                        camera.position.fromArray(options.position);
                        if (camera.parent) camera.parent.worldToLocal(camera.position);
                    }
                    if (options.position || options.target) {
                        const target = options.target
                            ? new Vector3().fromArray(options.target)
                            : controlsRef.current?.target.clone() ?? camera.getWorldPosition(new Vector3()).add(camera.getWorldDirection(new Vector3()));
                        camera.lookAt(target);
                    }
                    if (options.fov !== undefined) {
                        if (!perspective) throw new Error('fov is only supported by a perspective camera.');
                        perspective.fov = options.fov;
                        perspective.updateProjectionMatrix();
                    }
                    if (options.mode !== undefined && options.mode !== 'default') {
                        state.scene.traverse(object => {
                            if (!(object instanceof Mesh)) return;
                            replacements.set(object, object.material);
                            const convert = (source: Material) => {
                                const surface = source as Material & {
                                    color?: Color;
                                    map?: Texture | null;
                                    alphaMap?: Texture | null;
                                    vertexColors?: boolean;
                                };
                                const material = new MeshBasicMaterial({
                                    color: surface.color?.clone(),
                                    map: surface.map ?? null,
                                    alphaMap: surface.alphaMap ?? null,
                                    transparent: source.transparent,
                                    opacity: source.opacity,
                                    alphaTest: source.alphaTest,
                                    side: source.side,
                                    depthTest: source.depthTest,
                                    depthWrite: source.depthWrite,
                                    vertexColors: surface.vertexColors ?? false,
                                    wireframe: options.mode === 'wireframe',
                                });
                                material.toneMapped = false;
                                temporaryMaterials.push(material);
                                return material;
                            };
                            object.material = Array.isArray(object.material) ? object.material.map(convert) : convert(object.material);
                        });
                    }
                    camera.updateMatrixWorld();
                    await renderSceneCapture(state.gl, state.scene, camera);
                    const dataUrl = canvas.toDataURL('image/png');
                    if (!dataUrl.startsWith('data:image/png;base64,')) throw new Error('Canvas capture failed.');
                    return { mimeType: 'image/png', dataUrl, width: canvas.width, height: canvas.height };
                } finally {
                    hiddenHelpers.forEach((visible, object) => { object.visible = visible; });
                    replacements.forEach((material, object) => { object.material = material; });
                    temporaryMaterials.forEach(material => material.dispose());
                    camera.position.copy(cameraPosition);
                    camera.quaternion.copy(cameraQuaternion);
                    if (perspective && fov !== undefined) {
                        perspective.fov = fov;
                        perspective.updateProjectionMatrix();
                    }
                    camera.updateMatrixWorld();
                }
            });
        },
        exportGLB: async filename => {
            await clearSelection();
            const root = getRoot();
            if (!root) throw new Error('Editor scene is not ready for GLB export.');
            await exportGLBFile(root, { filename });
        },
        screenshot: async filename => {
            await clearSelection();
            const image = await agentHost.captureView();
            downloadURL(image.dataUrl, filename);
        },
    };
    const agentHostRef = useRef(agentHost);
    useLayoutEffect(() => { agentHostRef.current = agentHost; });
    const [sceneAgent] = useState(() => createSceneAgent(prefabStore, () => agentHostRef.current));
    useLayoutEffect(() => {
        sceneAgent.activate();
        return () => sceneAgent.dispose();
    }, [sceneAgent]);
    useEffect(() => {
        if (!agentTools) return;
        return exposeSceneAgent(window, sceneAgent.scene);
    }, [agentTools, sceneAgent]);

    const editorRefValue = useMemo<PrefabEditorRef>(() => ({
        ...prefabValue,
        ...document,
        ...sceneValue,
        scene: sceneAgent.scene,
        load: loadPrefab,
    }), [sceneAgent, loadPrefab, prefabValue, document, sceneValue]);

    return {
        basePath, prefabStore, prefabValue, sceneValue, editorRefValue, runtimeRef, runtimeVersion, resetScene,
        editorTools, activeTool, agentTools,
        isEditMode, selectedIds, selectedId, setSelection, onPointerEvent, getRoot,
        canvasStateRef, dropPreviewRef, controlsRef, transformControlsRef,
        transformMode, setTransformMode, scaleSnap, setScaleSnap,
        positionSnap, setPositionSnap, rotationSnap, setRotationSnap,
        handleFocusNode, saveTransforms, activeTransform, toggleMode, canUndo, canRedo,
    };
}

const EditorStateContext = createContext<ReturnType<typeof useEditorState> | null>(null);
function useEditorStateContext() {
    const state = useContext(EditorStateContext);
    if (!state) throw new Error('Editor scene and panel require PrefabEditorProvider');
    return state;
}

/** Owns editing state independently of the canvas and HTML layout. */
export const PrefabEditorProvider = forwardRef<PrefabEditorRef, PrefabEditorProviderProps>((props, ref) => {
    const state = useEditorState(props);
    useImperativeHandle(ref, () => state.editorRefValue, [state.editorRefValue]);
    return <GameEventsProvider>
        <PrefabStoreProvider store={state.prefabStore}>
            <AssetRuntimeProvider runtimeRef={state.runtimeRef}>
                <EditorStateContext.Provider value={state}>
                    <EditorRefContext.Provider value={state.editorRefValue}>
                        <EditorToolsContext.Provider value={state.editorTools}>
                            <EditorContext.Provider value={{
                                createPrefab: props.createPrefab,
                                transformMode: state.transformMode, setTransformMode: state.setTransformMode,
                                scaleSnap: state.scaleSnap, setScaleSnap: state.setScaleSnap,
                                positionSnap: state.positionSnap, setPositionSnap: state.setPositionSnap,
                                rotationSnap: state.rotationSnap, setRotationSnap: state.setRotationSnap,
                                onFocusNode: state.isEditMode ? state.handleFocusNode : undefined,
                            }}>{props.children}<SharedCanvas /></EditorContext.Provider>
                        </EditorToolsContext.Provider>
                    </EditorRefContext.Provider>
                </EditorStateContext.Provider>
            </AssetRuntimeProvider>
        </PrefabStoreProvider>
    </GameEventsProvider>;
});

function SelectionControls({ object, space, onStart, onPreview, onCancel, onCommit }: {
    object: Object3D;
    space: 'world' | 'local';
    onStart?: () => void;
    onPreview?: () => void;
    onCancel?: () => void;
    onCommit: () => void;
}) {
    const { activeTransform, controlsRef, transformControlsRef, selectedIds,
        transformMode, positionSnap, rotationSnap, scaleSnap } = useEditorStateContext();
    const [version, setVersion] = useState(0);
    const changed = useRef(false);
    useLayoutEffect(() => () => activeTransform.current?.(), [activeTransform, selectedIds, transformMode, object]);

    return <TransformControls key={version} ref={transformControlsRef} object={object}
        mode={transformMode} space={space}
        translationSnap={positionSnap > 0 ? positionSnap : undefined}
        rotationSnap={rotationSnap > 0 ? rotationSnap : undefined}
        scaleSnap={scaleSnap > 0 ? scaleSnap : undefined}
        onMouseDown={() => {
            const controls = transformControlsRef.current;
            onStart?.();
            changed.current = false;
            activeTransform.current = () => {
                activeTransform.current = null;
                controls?.reset();
                onCancel?.();
                controls?.detach();
                if (controlsRef.current) controlsRef.current.enabled = true;
                // A cancelled pointer sequence needs fresh controls for the next drag.
                setVersion(value => value + 1);
            };
        }}
        onObjectChange={() => {
            if (!activeTransform.current) return;
            changed.current = true;
            onPreview?.();
        }}
        onMouseUp={() => {
            if (!activeTransform.current) return;
            activeTransform.current = null;
            if (changed.current) onCommit();
            else onCancel?.();
        }}
    />;
}

function GroupGizmo() {
    const { selectedIds, prefabValue, getRoot, transformControlsRef,
        transformMode, saveTransforms } = useEditorStateContext();
    const [pivot] = useState(() => new Group());
    const drag = useRef<ReturnType<typeof beginGroupTransform>>(null);
    const point = useMemo(() => new Vector3(), []);

    // Track the selection while idle, including inspector edits, undo and late mounts.
    useFrame(() => {
        if (drag.current || !pivot.parent) return;
        pivot.position.set(0, 0, 0);
        let count = 0;
        for (const id of selectedIds) {
            const object = prefabValue.getObject(id);
            if (!object || !isObjectAttachedToRoot(getRoot(), object)) break;
            pivot.position.add(object.getWorldPosition(point));
            count++;
        }
        const controls = transformControlsRef.current;
        if (!controls) return;
        if (count !== selectedIds.length) { controls.detach(); return; }
        pivot.parent.worldToLocal(pivot.position.multiplyScalar(1 / count));
        pivot.quaternion.identity();
        pivot.scale.setScalar(1);
        if (!controls.visible) controls.attach(pivot);
    });
    return <>
        <primitive object={pivot} />
        {selectedIds.map(id => <RegisteredObject key={id} id={id} prefab={prefabValue}>
            {object => <SelectionHelper object={object} />}
        </RegisteredObject>)}
        <SelectionControls object={pivot} space="world"
            onStart={() => {
                const targets = selectedIds.flatMap(id => {
                    const object = prefabValue.getObject(id);
                    return object && isObjectAttachedToRoot(getRoot(), object) ? [{ id, object }] : [];
                });
                if (targets.length === selectedIds.length) drag.current = beginGroupTransform(targets, pivot);
            }}
            onPreview={() => drag.current?.preview(transformMode)}
            onCancel={() => {
                drag.current?.restore();
                drag.current = null;
            }}
            onCommit={() => {
                if (drag.current) saveTransforms(drag.current.roots);
                drag.current = null;
            }}
        />
    </>;
}

/** R3F content: mount inside your GameCanvas. */
export function PrefabEditorScene({ children }: { children?: React.ReactNode; }) {
    const {
        basePath, prefabStore, prefabValue, sceneValue, isEditMode, selectedIds, selectedId, runtimeVersion,
        setSelection, onPointerEvent, getRoot, canvasStateRef,
        dropPreviewRef, controlsRef, transformMode, saveTransforms, activeTool,
    } = useEditorStateContext();
    const get = useThree(state => state.get);
    const ToolViewport = activeTool?.definition.Viewport;
    // Keep editor controls on the canvas camera even while a scene camera is
    // still active during the Play -> Edit render, before its layout cleanup.
    const [editorCamera] = useState(() => get().camera);
    useLayoutEffect(() => {
        const state = get();
        canvasStateRef.current = state;
        return () => { canvasStateRef.current = null; };
    }, [get, canvasStateRef]);
    useLayoutEffect(() => {
        if (!isEditMode) return;
        const state = get();
        const previous = state.onPointerMissed;
        state.set({
            onPointerMissed: event => {
                if (event.button === 0) setSelection(null);
                previous?.(event);
            }
        });
        return () => state.set({ onPointerMissed: previous });
    }, [get, isEditMode, setSelection]);
    return <>
        {isEditMode ? <gridHelper args={[10, 10]} position={[0, -0.001, 0]} /> : null}
        <EditorSelection key={runtimeVersion} store={prefabStore} selectedIds={selectedIds} enabled={isEditMode} onSelect={setSelection}>
            <PrefabRoot
                store={prefabStore}
                editMode={isEditMode}
                onPointerEvent={onPointerEvent}
                basePath={basePath}
                prefab={prefabValue}
            >
                {children}
            </PrefabRoot>
        </EditorSelection>
        <DropPreview previewRef={dropPreviewRef} />

        {isEditMode && (
            <>
                <OrbitControls ref={controlsRef} camera={editorCamera} enableDamping={false} makeDefault />
                <EditorCameraKeyboardControls controlsRef={controlsRef} />
                {ToolViewport && <ToolViewport key={activeTool!.key} camera={editorCamera} controlsRef={controlsRef} />}
                {selectedIds.length > 1 && !activeTool && <GroupGizmo />}
                {selectedIds.length === 1 && selectedId && !activeTool && (
                    <RegisteredObject id={selectedId} prefab={prefabValue}>
                        {object => isObjectAttachedToRoot(getRoot(), object) ? (
                            <>
                                <SelectionHelper object={object} />
                                <SelectionControls
                                    object={object}
                                    space={transformMode === "translate" ? "world" : "local"}
                                    onCommit={() => saveTransforms([{ id: selectedId, object }])}
                                />
                            </>
                        ) : null}
                    </RegisteredObject>
                )}
            </>
        )}
    </>;
}

/** HTML controls: mount beside the canvas under the same provider. */
export function PrefabEditorPanel({ sceneApiGuideUrl, sceneToolsPanel }: { sceneApiGuideUrl?: string; sceneToolsPanel?: React.ReactNode } = {}) {
    const { isEditMode, toggleMode, resetScene, transformMode, setTransformMode, selectedIds, selectedId, setSelection, canUndo, canRedo, activeTool, agentTools } = useEditorStateContext();
    const ToolPanel = activeTool?.definition.Panel;
    return (
        <>
            <div
                style={{
                    ...toolbar.panel,
                    left: "50%",
                    right: "auto",
                    transform: "translateX(-50%)",
                    justifyContent: "center",
                }}
            >
                {isEditMode && selectedId && !activeTool && (["translate", "rotate", "scale"] as const).map(mode =>
                    <button key={mode} type="button" aria-pressed={mode === transformMode}
                        style={{ ...base.btn, fontWeight: mode === transformMode ? 700 : 400 }}
                        onClick={() => setTransformMode(mode)}>
                        {{ translate: "Move", rotate: "Rotate", scale: "Scale" }[mode]}
                    </button>)}
                <button type="button" style={base.btn} disabled={!!activeTool} onClick={toggleMode} aria-label={isEditMode ? "Play" : "Edit"}>
                    {isEditMode ? "▶" : "⏸"}
                </button>
                <button type="button" style={base.btn} aria-label="Reset scene" disabled={!!activeTool} onClick={() => { void resetScene().catch(console.error); }}>↺</button>
            </div>
            {isEditMode && (ToolPanel ? <ToolPanel key={activeTool!.key} canUndo={canUndo} canRedo={canRedo} /> :
                <EditorUI
                    selectedIds={selectedIds}
                    selectedId={selectedId}
                    setSelectedId={setSelection}
                    canUndo={canUndo}
                    canRedo={canRedo}
                />
            )}
            {agentTools && (sceneToolsPanel === undefined ? <SceneToolsPanel guideUrl={sceneApiGuideUrl} /> : sceneToolsPanel)}
        </>
    );
}

/** Convenient complete editor; the provider/scene/panel are also independently composable. */
const PrefabEditor = forwardRef<PrefabEditorRef, PrefabEditorProps>(({ canvasProps, showUI = true, children, ...props }, ref) =>
    <PrefabEditorProvider {...props} ref={ref}>
        <GameCanvas camera={{ position: [0, 5, 15] }} {...canvasProps}>
            <PrefabEditorScene>{children}</PrefabEditorScene>
        </GameCanvas>
        {showUI && <PrefabEditorPanel />}
    </PrefabEditorProvider>
);
PrefabEditor.displayName = "PrefabEditor";
export default PrefabEditor;
