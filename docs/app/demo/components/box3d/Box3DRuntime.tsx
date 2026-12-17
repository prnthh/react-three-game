import { createContext, useContext, useLayoutEffect } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { createNodeComponentType, getSceneComponentRegistry, PrefabEditorMode, SceneContext, useGameEvents, useSceneComponents } from 'react-three-game/viewer';
import { CHARACTER_PHYSICS } from '../characterPhysics';
import { ColliderOutlines } from './ColliderOutlines';
import { Box3DWorld } from './Box3DWorld';

export const ColliderOutlinesContext = createContext(false);

const BOX3D_WORLD = createNodeComponentType<Box3DWorld>('Box3DWorld');

export function useBox3D() {
    return useSceneComponents(BOX3D_WORLD)[0]?.value;
}

export function Box3DRuntime({ children }: { children?: React.ReactNode }) {
    const scene = useThree(state => state.scene);
    const mode = useContext(SceneContext)?.mode ?? PrefabEditorMode.Play;
    const events = useGameEvents();
    const world = useBox3D();
    const outlines = useContext(ColliderOutlinesContext);
    useLayoutEffect(() => {
        const physics = new Box3DWorld(events);
        const registry = getSceneComponentRegistry(scene);
        const removeWorld = registry.register('box3d', BOX3D_WORLD, physics);
        const removeCharacterPhysics = registry.register('box3d', CHARACTER_PHYSICS, physics);
        return () => {
            registry.batch(() => { removeCharacterPhysics(); removeWorld(); });
            physics.dispose();
        };
    }, [scene, events]);
    useFrame((_, delta) => {
        if (mode === PrefabEditorMode.Play && world?.active) world.step(delta);
    }, -1);
    return <>{children}{outlines && world && <ColliderOutlines world={world} />}</>;
}
