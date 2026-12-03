import type { FrameSample } from './FrameSampler';

export const windowMs = 15_000;

export function FrameGraph({ samples }: { samples: FrameSample[] }) {
    const last = samples.at(-1);
    const scale = Math.max(16.7, ...samples.map(s => Math.max(s.cpu, s.gpu ?? 0)));
    const line = (key: 'cpu' | 'gpu') => {
        let path = '', move = true;
        for (const sample of samples) {
            const value = sample[key];
            if (value === undefined) { move = true; continue; }
            const x = 160 * (1 - ((last?.time ?? 0) - sample.time) / windowMs);
            path += `${move ? 'M' : 'L'}${x.toFixed(1)} ${(38 - 36 * value / scale).toFixed(1)} `;
            move = false;
        }
        return path;
    };
    return <span className="relative block font-mono text-[11px] leading-tight tabular-nums">
        <span className="flex justify-between text-zinc-300"><span>Frame time</span><span>15 s</span></span>
        <svg viewBox="0 0 160 40" className="my-1 block w-full" aria-hidden="true">
            <path d="M0 2H160 M0 20H160 M0 38H160" stroke="#38404a" strokeWidth=".6" />
            <path d={line('cpu')} fill="none" stroke="#67e8f9" strokeWidth="1.6" />
            <path d={line('gpu')} fill="none" stroke="#fbbf24" strokeWidth="1.6" />
        </svg>
        <span className="flex justify-between gap-2"><span className="text-cyan-300">CPU {last ? last.cpu.toFixed(1) + ' ms' : '…'}</span>
            <span className="text-amber-300">GPU {last?.gpu !== undefined ? last.gpu.toFixed(1) + ' ms' : last ? 'n/a' : '…'}</span></span>
    </span>;
}
