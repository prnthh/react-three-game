import { lazy, Suspense, useCallback, useRef } from 'react';
import type { FrameSample } from './FrameSampler';

const Graph = lazy(() => import('./FrameGraph'));
const Sampler = lazy(() => import('./FrameSampler'));

export function useDemoPerf(enabled: boolean, onSample?: (sample: FrameSample) => void) {
    const graph = useRef<((sample: FrameSample) => void) | null>(null);
    const record = useCallback((sample: FrameSample) => {
        graph.current?.(sample);
        onSample?.(sample);
    }, [onSample]);
    const panel = enabled && <Suspense fallback={null}><Graph ref={graph} /></Suspense>;
    return {
        sampler: enabled && <Suspense fallback={null}><Sampler onSample={record} /></Suspense>,
        graph: panel,
        overlay: panel && <aside className="metal-terminal right-3 top-3 z-50 w-52 px-3 py-2 pointer-events-none" style={{ position: "absolute" }}>{panel}</aside>,
    };
}
