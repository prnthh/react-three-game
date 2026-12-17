'use client';

import { useState } from 'react';
import { DebugToggle } from '../components/DebugToggle';
import prefab from './scene.json';
import { PrefabEditor, registerComponentEditor } from 'react-three-game/editor';
import { registerComponent, ShadowCascadeDebugContext, type ShadowCascadeInfo } from 'react-three-game/viewer';
import { BASE_PATH } from '../../basePath';
import { Box3DPhysicsComponent } from '../components/box3d/Box3DPhysicsComponent';
import { Box3DRuntime, ColliderOutlinesContext } from '../components/box3d/Box3DRuntime';
import { MovingPlatformEditor } from './components/MovingPlatformComponent.editor';
import { MovingPlatformComponent } from './components/MovingPlatformComponent';
import { CharacterControllerComponent } from './components/CharacterControllerComponent';

registerComponent(Box3DPhysicsComponent);
registerComponent(CharacterControllerComponent);
registerComponent(MovingPlatformComponent);
registerComponentEditor(MovingPlatformComponent, MovingPlatformEditor);

export default function ControllerWorkshop() {
    const [showOutlines, setShowOutlines] = useState(false);
    const [showCascades, setShowCascades] = useState(false);
    const [ranges, setRanges] = useState<ShadowCascadeInfo[]>([]);
    return <main className="relative h-screen w-screen" style={{ background: '#c3deed' }}>
        <ColliderOutlinesContext.Provider value={showOutlines}>
            <ShadowCascadeDebugContext.Provider value={{ enabled: showCascades, onChange: setRanges }}>
                <PrefabEditor basePath={BASE_PATH} prefab={prefab}
                    canvasProps={{ camera: { position: [5, 11, 24], fov: 50 }, shadows: true }}>
                    <Box3DRuntime />
                </PrefabEditor>
            </ShadowCascadeDebugContext.Provider>
        </ColliderOutlinesContext.Provider>
        <div className="absolute bottom-4 right-2 z-10 flex flex-wrap items-end gap-2 text-xs text-white"
            style={{ left: process.env.NODE_ENV === 'development' ? 68 : 16 }}>
            <DebugToggle label="Collider outlines" active={showOutlines} toggle={setShowOutlines} />
            <div className="flex flex-col gap-2">
                {showCascades && <div className="rounded-md bg-zinc-950/90 px-3 py-2 tabular-nums shadow">
                    {ranges.length === 0 && 'No active cascades'}
                    {ranges.map(({ color, distance, size }, index) =>
                        <div key={color} className="flex items-center gap-2 py-0.5">
                            <span className="size-2 rounded-sm" style={{ background: color }} />
                            <span>{index ? ranges[index - 1].distance.toFixed(1) : 0}–{distance.toFixed(1)} m</span>
                            <span className="ml-auto text-zinc-300">{size}²</span>
                        </div>)}
                </div>}
                <DebugToggle label="Shadow cascades" active={showCascades} toggle={setShowCascades} />
            </div>
        </div>
    </main>;
}
