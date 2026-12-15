'use client';

import { useDemoPerf } from '../../components/useDemoPerf';
import { useMemo, useRef } from 'react';
import { DemoDebugLog, useDemoDebug } from '../../components/DemoDebugLog';
import { createParkourProfile, ParkourProfile } from './profiling';
import { registerComponent, PrefabEditorMode, type Prefab } from 'react-three-game/viewer';
import { PrefabEditor } from 'react-three-game/editor';
import { BASE_PATH } from '../../basePath';
import ParkourHUD from './components/ParkourHUD';
import course from '../../../public/prefabs/parkour-course.json';
import { CharacterComponent } from './components/CharacterComponent';
import { CollisionSurfaceComponent } from './components/CollisionSurfaceComponent';
import { ConcreteSurfaceComponent } from './components/ConcreteSurfaceComponent';
import WeatheredGeometryComponent from './components/WeatheredGeometryComponent';

registerComponent(CharacterComponent);
registerComponent(CollisionSurfaceComponent);
registerComponent(ConcreteSurfaceComponent);
registerComponent(WeatheredGeometryComponent);

export default function ParkourPage() {
    const resetAt = useRef(0);
    const debug = useDemoDebug();
    const perf = useDemoPerf(debug);
    const profile = useMemo(() => debug ? createParkourProfile() : null, [debug]);
    return <main style={{ height: '100vh', display: 'flex', flexDirection: 'column', background: '#18180f', color: '#ddd7bd' }}>
        <div id="parkour-canvas" style={{ flex: 1, minHeight: 0, position: 'relative' }}>
            <ParkourHUD>
                <ParkourProfile.Provider value={profile}>
                    <PrefabEditor prefab={course as Prefab} mode={PrefabEditorMode.Play} basePath={BASE_PATH}
                        onResetScene={debug ? () => { resetAt.current = performance.now(); } : undefined}>
                        {perf.sampler}
                        {profile && <DemoDebugLog demo="parkour" resetAt={resetAt} readDetails={profile.read} />}
                    </PrefabEditor>
                </ParkourProfile.Provider>
            </ParkourHUD>
        </div>
        {perf.overlay}
    </main>;
}
