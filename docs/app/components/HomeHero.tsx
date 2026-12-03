'use client';

import { useCallback, useState, type ReactNode } from 'react';
import DemoApp from './DemoApp';
import type { FrameSample } from './FrameSampler';

import { FrameGraph, windowMs } from './FrameGraph';

export default function HomeHero({ children }: { children: ReactNode }) {
    const [panels, setPanels] = useState(true);
    const [graph, setGraph] = useState(false);
    const [samples, setSamples] = useState<FrameSample[]>([]);
    const record = useCallback((sample: FrameSample) => {
        setSamples(previous => [...previous.filter(p => p.time > sample.time - windowMs), sample]);
    }, []);

    return <main className="relative isolate flex h-screen w-full flex-col items-center justify-center px-4 text-zinc-900">
        <div className="absolute right-3 top-3 z-50 flex items-start gap-2 sm:right-5 sm:top-5">
            <button type="button" className="metal-button px-3" aria-controls="home-panels" aria-pressed={!panels}
                onClick={() => setPanels(!panels)}>{panels ? 'Hide UI' : 'Show UI'}</button>
            <button type="button" aria-expanded={graph} aria-label={graph ? 'Close performance graph' : 'Open performance graph'}
                onClick={() => { setGraph(!graph); setSamples([]); }}
                className={graph ? 'metal-terminal w-48 max-w-[60vw] px-3 py-2 text-left' : 'metal-button px-3'}>
                {graph ? <FrameGraph samples={samples} /> : 'Perf'}
            </button>
        </div>
        <div id="home-panels" hidden={!panels}>{children}</div>
        <DemoApp onFrameSample={graph ? record : undefined} />
    </main>;
}
