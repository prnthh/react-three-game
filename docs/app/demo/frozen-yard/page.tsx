"use client";

import { useDemoPerf } from '../../components/useDemoPerf';
import { DemoDebugLog, useDemoDebug } from '../../components/DemoDebugLog';
import Link from 'next/link';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { addAfterEffect, useFrame, useThree } from '@react-three/fiber';
import { normalizePrefab } from 'react-three-game/core';
import { AssetRuntimeProvider, GameCanvas, PrefabRoot, useAssetRuntime, usePrefabPreparation, SKINNED_MESH_COMPONENT, useGameObject } from 'react-three-game/viewer';
import { AgXToneMapping, BufferGeometry, Float32BufferAttribute, OrthographicCamera } from 'three';
import { BASE_PATH, withBasePath } from '../../basePath';
import { NavigationMesh, type NavmeshData, type Point } from './navigation';
import { Walker } from './walker';
import composition from '../../../public/models/frozen-yard/composition.json';

const starts: Point[] = [[0, .025, 5], [2, .025, 0], [-7, .025, 7]];

const walkers = starts.map((position, index) => ({
    id: `walker-${index}`, name: `Remilio-${index + 1}`,
    components: {
        transform: { type: 'Transform', properties: { position } },
        model: { type: 'SkinnedMesh', properties: { filename: 'models/fps/pockit-remilio.glb', animationState: 'idle' } },
    },
}));

const yard = normalizePrefab({
    id: 'frozen-yard', name: 'Frozen Yard',
    root: { id: 'root', children: [
        { id: 'scenery', components: {
            model: { type: 'Model', properties: { filename: 'models/frozen-yard/scene.glb' } },
        } },
        ...walkers,
    ] },
});

function Camera() {
    const { camera, size } = useThree();
    useLayoutEffect(() => {
        const c = camera as OrthographicCamera;
        const width = Math.max(composition.width, composition.width / composition.aspect * size.width / size.height);
        c.left = -width / 2; c.right = width / 2;
        c.top = width * size.height / size.width / 2; c.bottom = -c.top;
        c.position.fromArray(composition.position); c.lookAt(composition.target[0], composition.target[1], composition.target[2]); c.updateProjectionMatrix();
    }, [camera, size]);
    return null;
}
function WalkerDriver({ navigation, index, paused }: { navigation: NavigationMesh; index: number; paused: boolean }) {
    const owner = useGameObject(walkers[index].id);
    const walker = useMemo(() => new Walker(navigation, starts[index], .72 + index * .07, 713 + index * 51), [navigation, index]);
    useFrame((_, delta) => {
        const object = owner.transform;
        const model = owner.getComponent(SKINNED_MESH_COMPONENT);
        if (!object || !model) return;
        if (!paused) walker.update(delta);
        object.position.set(...walker.position);
        object.rotation.y = walker.heading;
        model.setAnimationState(!paused && walker.moving ? 'walk' : 'idle');
    });
    return null;
}

function WalkableArea({ navigation }: { navigation: NavigationMesh }) {
    const geometry = useMemo(() => {
        const g = new BufferGeometry();
        g.setAttribute('position', new Float32BufferAttribute(navigation.data.vertices.flat(), 3));
        g.setIndex(navigation.data.triangles.flat()); g.computeVertexNormals(); return g;
    }, [navigation]);
    useEffect(() => () => geometry.dispose(), [geometry]);
    return <mesh geometry={geometry} position={[0, .04, 0]} name="Navigation preview"><meshBasicMaterial color="#67e4cf" transparent opacity={.34} depthWrite={false} side={2} /></mesh>;
}
function FirstYardFrame({ onReady }: { onReady: () => void }) {
    useLayoutEffect(() => {
        const unsubscribe = addAfterEffect(() => {
            unsubscribe();
            onReady();
        });
        return unsubscribe;
    }, [onReady]);
    return null;
}

function NavigationTiming({ start, visible }: { start: { current: number }; visible: boolean }) {
    useLayoutEffect(() => {
        if (!start.current) return;
        performance.measure(visible ? 'RTG show paths' : 'RTG hide paths', { start: start.current });
        start.current = 0;
    }, [start, visible]);
    return null;
}

export default function FrozenYard() {
    return <AssetRuntimeProvider><Yard /></AssetRuntimeProvider>;
}

function Yard() {
    const runtime = useAssetRuntime();
    const debug = useDemoDebug();
    const perf = useDemoPerf(debug);
    const [error, setError] = useState('');
    const [ready, setReady] = useState(false);
    const toggleStart = useRef(0);
    const [paused, setPaused] = useState(false), [showNavigation, setShowNavigation] = useState(false);
    const prepare = useCallback(async (signal: AbortSignal) => {
        const paths = fetch(withBasePath('/models/frozen-yard/navmesh.json'), { signal }).then(response => {
            if (!response.ok) throw Error('Could not load walking paths');
            return response.json() as Promise<NavmeshData>;
        });
        const [data] = await Promise.all([paths, runtime.preparePrefab(yard, { basePath: BASE_PATH, signal })]);
        return new NavigationMesh(data);
    }, [runtime]);
    const navigation = usePrefabPreparation(prepare, 'loading', status => {
        if (status.phase === 'error') setError(String(status.error));
    });

    return <main style={{ height: '100dvh', width: '100%', background: '#55585b', color: '#e5e2d9', overflow: 'hidden' }}>
        <GameCanvas orthographic shadows="percentage" dpr={[1, 1.5]} camera={{ near: .1, far: 160 }} glConfig={{ antialias: true }} onCreated={({ gl }) => { gl.toneMapping = AgXToneMapping; gl.toneMappingExposure = 1.05; }}>
            <color attach="background" args={['#55585b']} />
            {debug && <DemoDebugLog demo="yard" />}
            {perf.sampler}
            <Camera />
            <hemisphereLight args={['#bbc6dc', '#8b8177', 2.1]} />
            <directionalLight position={[-10, 18, 12]} intensity={2.0} color="#fff0d9" castShadow shadow-mapSize={[2048, 2048]} shadow-camera-left={-26} shadow-camera-right={26} shadow-camera-top={26} shadow-camera-bottom={-26} shadow-camera-near={.1} shadow-camera-far={80} shadow-normalBias={.025} />
            {navigation && <PrefabRoot data={yard} basePath={BASE_PATH}>
                {!ready && <FirstYardFrame onReady={() => {
                    if (debug) performance.measure('RTG navigation → scenery', { start: 0 });
                    setReady(true);
                }} />}
                {walkers.map(({ id }, index) =>
                    <WalkerDriver key={id} index={index} navigation={navigation} paused={paused} />)}
            </PrefabRoot>}
            {debug && navigation && <NavigationTiming start={toggleStart} visible={showNavigation} />}
            {navigation && showNavigation && <WalkableArea navigation={navigation} />}
        </GameCanvas>
        <header style={{ position: 'absolute', top: 28, left: 32, textShadow: '0 2px 8px #111', pointerEvents: 'none' }}>
            <h1 style={{ fontSize: 23, letterSpacing: '.22em', margin: 0 }}>FROZEN YARD</h1>
            <p style={{ fontSize: 11, letterSpacing: '.16em', opacity: .75, marginTop: 7 }}>A WINTER WALK THROUGH THE OLD WORKS</p>
        </header>
        <nav aria-label="Scene controls" style={{ position: 'absolute', bottom: 24, left: 24, display: 'flex', gap: 20, padding: '12px 18px', background: '#25292cdd', border: '1px solid #ffffff20', fontSize: 12 }}>
            <Link href="/">← Examples</Link>
            <button disabled={!ready} onClick={() => setPaused(!paused)} aria-pressed={paused}>{paused ? 'Resume walkers' : 'Pause walkers'}</button>
            <button disabled={!ready} onClick={() => {
                if (debug) toggleStart.current = performance.now();
                setShowNavigation(!showNavigation);
            }} aria-pressed={showNavigation}>{showNavigation ? 'Hide walking area' : 'Show walking area'}</button>
        </nav>
        {!ready && !error && <p role="status" style={{ position: 'absolute', top: '48%', width: '100%', textAlign: 'center' }}>Loading the yard…</p>}
        {error && <p role="alert" style={{ position: 'absolute', top: 100, left: 32 }}>{error}</p>}
        {perf.overlay}
    </main>;
}
