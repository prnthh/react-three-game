import { useEffect, useRef } from 'react';
import { addAfterEffect, useFrame, useThree } from '@react-three/fiber';
import type { WebGPURenderer } from 'three/webgpu';

export interface FrameSample { time: number; cpu: number; gpu?: number; peak?: number; peakAt?: number }

export default function FrameSampler({ onSample }: { onSample(sample: FrameSample): void }) {
    const renderer = useThree(state => state.gl) as unknown as WebGPURenderer;
    const begin = useRef<(() => void) | null>(null);
    useFrame(() => begin.current?.(), -Infinity);

    useEffect(() => {
        const backend = renderer.backend as typeof renderer.backend & { trackTimestamp: boolean };
        const previous = backend.trackTimestamp;
        const supported = renderer.hasFeature('timestamp-query');
        let active = true, pending = false, next = 0;
        let start: number | undefined;
        let previousFrame = 0, peak = 0, peakAt = 0;
        begin.current = () => {
            const now = performance.now();
            if (!previousFrame) performance.mark('RTG sampled runtime');
            else if (now - previousFrame > peak) {
                peak = now - previousFrame;
                peakAt = previousFrame;
            }
            previousFrame = now;
            if (now < next || pending) return;
            start = now;
            if (supported) backend.trackTimestamp = true;
        };
        const unsubscribe = addAfterEffect(() => {
            if (start === undefined) return;
            const time = performance.now(), cpu = time - start;
            const sample = { time, cpu, peak, peakAt };
            peak = 0;
            start = undefined;
            next = time + 250;
            if (!supported) {
                onSample(sample);
                return;
            }
            pending = true;
            void renderer.resolveTimestampsAsync().then(gpu => {
                if (active) onSample({ ...sample, gpu });
            }, () => { if (active) onSample(sample); }).finally(() => { pending = false; });
            backend.trackTimestamp = previous;
        });
        return () => { active = false; begin.current = null; unsubscribe(); backend.trackTimestamp = previous; };
    }, [renderer, onSample]);
    return null;
}
