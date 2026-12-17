'use client';

import { registerComponent } from 'react-three-game/viewer';
import type { Prefab } from 'react-three-game/core';
import { PrefabEditor, registerComponentEditor } from 'react-three-game/editor';
import { useState } from 'react';
import InteriorMap from './components/InteriorMapComponent';
import InteriorInspector from './components/InteriorMapComponent.editor';
import { Box3DRuntime } from '../components/box3d/Box3DRuntime';
import { Box3DPhysicsComponent } from '../components/box3d/Box3DPhysicsComponent';
import { Box3DRagdollComponent } from '../components/box3d/Box3DRagdollComponent';
import { Box3DTerrainComponent, Box3DTerrainRuntime } from '../components/box3d/Box3DTerrainComponent';
import { CharacterControllerComponent } from '../controller-workshop/components/CharacterControllerComponent';
import { PlayerStatus, PlayerStatusContext } from '../components/PlayerStatus';
import villageScene from '../../../public/prefabs/village/village.json';
import { BASE_PATH } from '../../basePath';

registerComponent(InteriorMap);
registerComponentEditor(InteriorMap, InteriorInspector);
registerComponent(Box3DPhysicsComponent);
registerComponent(Box3DRagdollComponent);
registerComponent(CharacterControllerComponent);
registerComponent(Box3DTerrainComponent);

export default function VillageDemo() {
    const [playerStatus, setPlayerStatus] = useState<string | null>(null);
    return <main className="relative h-screen w-screen">
        <PlayerStatusContext.Provider value={setPlayerStatus}>
            <PrefabEditor basePath={BASE_PATH} prefab={villageScene as Prefab}
                canvasProps={{ camera: { position: [24, 20, 32], fov: 50, far: 250 } }}>
                <color attach="background" args={['#bed2ce']} />
                <ambientLight intensity={1.8} />
                <directionalLight position={[6, 18, 10]} intensity={2.5} />
                <Box3DRuntime><Box3DTerrainRuntime /></Box3DRuntime>
            </PrefabEditor>
        </PlayerStatusContext.Provider>
        <PlayerStatus message={playerStatus} />
    </main>;
}
