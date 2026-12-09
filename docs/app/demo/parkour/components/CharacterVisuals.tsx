import { createRef, useCallback, useLayoutEffect } from 'react';
import { useGLTF } from '@react-three/drei';
import { createPortal, useThree } from '@react-three/fiber';
import { Box3, Group, Mesh, MeshStandardMaterial, Vector3, type AnimationClip, type Object3D } from 'three';
import { SKINNED_MESH_COMPONENT, useRegisterNodeComponent, useSharedMaterialResource, useSkinnedModel, type SkinnedMeshHandle } from 'react-three-game/viewer';
import { withBasePath } from '../../../basePath';
import { STANDING_HEIGHT, type ParkourState } from '../movement';

export function createVisualRig() {
    return { root: createRef<Group>(), pose: createRef<Group>(), model: createRef<SkinnedMeshHandle>() };
}
type VisualRig = ReturnType<typeof createVisualRig>;
export type RunnerVisuals = { player: VisualRig; replay: VisualRig };

/** Both mixers advance on the same fixed ticks as the runner they represent. */
export function stepVisualGait(rig: VisualRig, state: ParkourState, delta: number) {
    const model = rig.model.current;
    if (!model) return;
    const speed = Math.hypot(...state.velocity);
    const moving = state.grounded && !state.crouched && speed > 0.5;
    const clip = moving ? (speed < 2.6 ? 'walk' : 'run') : 'idle';
    model.setAnimationState(clip);
    const action = model.getAction(clip);
    if (action && moving) action.timeScale = Math.min(2, speed / (clip === 'walk' ? 1.6 : 5.2));
    model.update(delta);
}

export function resetVisualGait(rig: VisualRig) {
    const model = rig.model.current;
    model?.stop();
    model?.setAnimationState('idle', true);
    model?.update(0);
}

function prepareRunner(object: Object3D) {
    object.updateMatrixWorld(true);
    const bounds = new Box3().setFromObject(object);
    const scale = STANDING_HEIGHT / bounds.getSize(new Vector3()).y;
    const center = bounds.getCenter(new Vector3());
    object.scale.multiplyScalar(scale);
    object.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    object.traverse(part => {
        if (part instanceof Mesh) {
            part.castShadow = part.receiveShadow = true;
            part.frustumCulled = false;
        }
    });
}

type ModelProps = { visuals: RunnerVisuals; editMode: boolean; firstPerson: boolean };

export function RunnerModels({ visuals, editMode, firstPerson, source, animations }: ModelProps & {
    source: Object3D; animations: AnimationClip[];
}) {
    const scene = useThree(state => state.scene);
    const ghostMaterial = useSharedMaterialResource('parkour:remilio:ghost', () => new MeshStandardMaterial({
        color: '#67e8f9', emissive: '#22d3ee', emissiveIntensity: 0.35,
        transparent: true, opacity: 0.3, depthWrite: false,
    }));
    const prepareGhost = useCallback((object: Object3D) => {
        prepareRunner(object);
        object.traverse(part => {
            if (part instanceof Mesh) {
                part.material = ghostMaterial;
                part.castShadow = part.receiveShadow = false;
            }
        });
    }, [ghostMaterial]);
    const player = useSkinnedModel(source, { animations, prepare: prepareRunner })!;
    const replay = useSkinnedModel(source, { animations, prepare: prepareGhost })!;
    useRegisterNodeComponent(SKINNED_MESH_COMPONENT, player);
    useLayoutEffect(() => {
        visuals.player.model.current = player;
        visuals.replay.model.current = replay;
        for (const rig of [visuals.player, visuals.replay]) {
            resetVisualGait(rig);
            rig.root.current?.quaternion.identity();
            rig.pose.current?.rotation.set(0, 0, 0);
            rig.pose.current?.position.set(0, STANDING_HEIGHT / 2, 0);
        }
        return () => { visuals.player.model.current = visuals.replay.model.current = null; };
    }, [visuals, player, replay, editMode]);

    useLayoutEffect(() => {
        if (!firstPerson) return;
        // Remilio has separate head meshes. Keep the arms, torso and legs visible when looking down.
        const hidden: Object3D[] = [];
        player.object.traverse(part => {
            if (part.visible && /^(Brow|Ear|Eye|Hair|Head|Horn|Mouth|Neck)/.test(part.name)) {
                part.visible = false;
                hidden.push(part);
            }
        });
        return () => { for (const part of hidden) part.visible = true; };
    }, [firstPerson, player]);

    function body(rig: VisualRig, model: SkinnedMeshHandle, visible: boolean, offsetX: number) {
        return <group ref={rig.root} visible={visible} position={[offsetX, 0, 0]}>
            <group ref={rig.pose} position={[0, STANDING_HEIGHT / 2, 0]}>
                <group position-y={-STANDING_HEIGHT / 2} rotation-y={Math.PI}>
                    <primitive object={model.object} dispose={null} />
                </group>
            </group>
        </group>;
    }
    const ghost = body(visuals.replay, replay, editMode, editMode ? 3 : 0);
    return <>{body(visuals.player, player, true, 0)}{editMode ? ghost : createPortal(ghost, scene)}</>;
}

export default function CharacterVisuals(props: ModelProps) {
    const gltf = useGLTF(withBasePath('/models/fps/pockit-remilio.glb'));
    return <RunnerModels {...props} source={gltf.scene} animations={gltf.animations} />;
}
