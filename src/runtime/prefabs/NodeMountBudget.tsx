import { createContext, useContext, useLayoutEffect, useMemo, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';

type Change = 'mount' | 'unmount';
type Task = () => void;

/** One budget per owner. Return the cancellation function from a layout effect. */
export function useNodeBudget(nodesPerFrame = 1) {
    const invalidate = useThree(state => state.invalidate);
    const budget = useMemo(() => {
        const mount = new Set<Task>(), unmount = new Set<Task>();
        let admissions = 0;
        return {
            enqueue(change: Change, task: Task) {
                const queue = change === 'mount' ? mount : unmount;
                queue.add(task);
                invalidate();
                return () => {
                    queue.delete(task);
                    if (!unmount.size) admissions = 0;
                };
            },
            flush(limit: number) {
                for (let i = 0; i < limit && (mount.size || unmount.size); i++) {
                    // Give incoming work priority without starving cleanup.
                    const release = unmount.size && (!mount.size || admissions >= 2);
                    const queue = release ? unmount : mount;
                    const task = queue.values().next().value!;
                    queue.delete(task);
                    admissions = release || !unmount.size ? 0 : admissions + 1;
                    task();
                }
                if (mount.size || unmount.size) invalidate();
            },
        };
    }, [invalidate]);
    const limit = Number.isFinite(nodesPerFrame) ? Math.max(1, Math.floor(nodesPerFrame)) : 1;
    useFrame(() => budget.flush(limit), -0.25);
    return budget.enqueue;
}

const MountBudgetContext = createContext<ReturnType<typeof useNodeBudget> | null>(null);
export const useHasNodeMountBudget = () => useContext(MountBudgetContext) !== null;

export function NodeMountBudget({ children, nodesPerFrame = 48 }: { children: ReactNode; nodesPerFrame?: number }) {
    const enqueue = useNodeBudget(nodesPerFrame);
    return <MountBudgetContext.Provider value={enqueue}>{children}</MountBudgetContext.Provider>;
}

export function useNodeMountAdmission(enabled = true, active = true) {
    const enqueue = useContext(MountBudgetContext);
    const [mounted, setMounted] = useState(active && (!enqueue || !enabled));
    useLayoutEffect(() => {
        if (mounted === active) return;
        if (!enqueue || !enabled) { setMounted(active); return; }
        return enqueue(active ? 'mount' : 'unmount', () => setMounted(active));
    }, [enqueue, enabled, active, mounted]);
    return enqueue && enabled ? mounted : active;
}

/** Keep this boundary mounted and toggle active to budget both directions. */
export function ScheduledGroup({ active, children }: { active: boolean; children: ReactNode }) {
    const mounted = useNodeMountAdmission(true, active);
    return mounted ? <group visible={active}>{children}</group> : null;
}
