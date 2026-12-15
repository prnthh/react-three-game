'use client';

import { useState, type ReactNode } from 'react';
import DemoApp from './DemoApp';
import { useDemoPerf } from './useDemoPerf';
import { useDemoDebug } from './DemoDebugLog';

export default function HomeHero({ children }: { children: ReactNode }) {
    const [panels, setPanels] = useState(true);
    const debug = useDemoDebug();
    const [open, setGraph] = useState<boolean>();
    const graph = open ?? debug;
    const perf = useDemoPerf(graph);

    return <main className="relative isolate flex h-screen w-full flex-col items-center justify-center px-4 text-zinc-900">
        <div className="absolute right-3 top-3 z-50 flex items-start gap-2 sm:right-5 sm:top-5">
            <button type="button" className="metal-button px-3" aria-controls="home-panels" aria-pressed={!panels}
                onClick={() => setPanels(!panels)}>{panels ? 'Hide UI' : 'Show UI'}</button>
            <button type="button" aria-expanded={graph} aria-label={graph ? 'Close performance graph' : 'Open performance graph'}
                onClick={() => setGraph(!graph)}
                className={graph ? 'metal-terminal w-48 max-w-[60vw] px-3 py-2 text-left' : 'metal-button px-3'}>
                {graph ? perf.graph : 'Perf'}
            </button>
        </div>
        <div id="home-panels" hidden={!panels}>{children}</div>
        <DemoApp profiling={debug}>{perf.sampler}</DemoApp>
    </main>;
}
