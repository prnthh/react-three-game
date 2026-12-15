import { useEffect, useImperativeHandle, useState, type Ref } from 'react';
import type { FrameSample } from './FrameSampler';

const windowMs = 15_000;

export default function FrameGraph({ ref }: { ref: Ref<(sample: FrameSample) => void> }) {
    const [samples, setSamples] = useState<FrameSample[]>([]);
    useImperativeHandle(ref, () => sample => {
        setSamples(prev => [...prev.filter(p => p.time > sample.time - windowMs), sample]);
    }, []);
    const [phases, setPhases] = useState<PerformanceEntry[]>([]);
    useEffect(() => {
        const observer = new PerformanceObserver(list => {
            const events = list.getEntries().filter(e => e.name.startsWith('RTG ') || e.name === 'City tile: loading → active');
            if (events.length) setPhases(prev => [...prev, ...events].slice(-60));
        });
        observer.observe({ type: 'measure', buffered: true });
        return () => observer.disconnect();
    }, []);
    const phase = phases.at(-1);
    const worst = samples.reduce((a, b) => (a?.peak ?? 0) > (b.peak ?? 0) ? a : b, samples[0]);
    const last = samples.at(-1);
    const x = (time: number) => 160 * (1 - ((last?.time ?? 0) - time) / windowMs);
    const scale = Math.max(16.7, ...samples.map(s => Math.max(s.cpu, s.gpu ?? 0, s.peak ?? 0)));
    const line = (key: 'cpu' | 'gpu' | 'peak') => {
        let path = '', move = true;
        for (const sample of samples) {
            const value = sample[key];
            if (value === undefined) { move = true; continue; }
            const time = key === 'peak' ? sample.peakAt || sample.time : sample.time;
            path += `${move ? 'M' : 'L'}${x(time).toFixed(1)} ${(38 - 36 * value / scale).toFixed(1)} `;
            move = false;
        }
        return path;
    };
    return <span className="relative block font-mono text-[11px] leading-tight tabular-nums">
        <span className="flex justify-between text-zinc-300"><span>Frame time</span><span>15 s</span></span>
        <svg viewBox="0 0 160 40" className="my-1 block w-full" aria-hidden="true">
            {phases.map((entry, i) => <rect key={i} x={x(entry.startTime)} y="0" height="40"
                width={Math.max(1, entry.duration * 160 / windowMs)} fill="#a78bfa" opacity=".35" />)}
            <path d="M0 2H160 M0 20H160 M0 38H160" stroke="#38404a" strokeWidth=".6" />
            <path d={line('peak')} fill="none" stroke="#fda4af" strokeWidth="1" />
            <path d={line('cpu')} fill="none" stroke="#67e8f9" strokeWidth="1.6" />
            <path d={line('gpu')} fill="none" stroke="#fbbf24" strokeWidth="1.6" />
        </svg>
        <span className="flex justify-between gap-2"><span className="text-cyan-300">CPU {last ? last.cpu.toFixed(1) + ' ms' : '…'}</span>
            <span className="text-amber-300">GPU {last?.gpu !== undefined ? last.gpu.toFixed(1) + ' ms' : last ? 'n/a' : '…'}</span></span>
        <span className="block text-rose-300">Max gap {worst?.peak ? worst.peak.toFixed(1) + ' ms' : '…'}{worst?.peakAt ? ' @ ' + (worst.peakAt / 1000).toFixed(2) + 's' : ''}</span>
        {phase && <span className="block text-violet-300">{phase.name.replace(/^RTG /, '')} {phase.duration.toFixed(1)} ms</span>}
    </span>;
}
