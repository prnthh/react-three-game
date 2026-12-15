import { createContext, useContext, useLayoutEffect, useCallback, useState, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { useNodeBudget } from 'react-three-game/viewer';
import { StreamScheduler, type StreamPlacement } from './StreamScheduler';

type Register = (placement: StreamPlacement, release?: () => void) => () => void;
const StreamContext = createContext<Register | null>(null);

export function CityStream({ children }: { children: ReactNode }) {
    const [scheduler] = useState(() => new StreamScheduler());
    const enqueue = useNodeBudget(1);
    const get = useThree(state => state.get);
    const mount = useCallback(() => scheduler.update(get().camera), [scheduler, get]);
    useFrame(() => {
        if (scheduler.canMount()) enqueue('mount', mount);
    }, -0.5);
    const register = useCallback<Register>((placement, release) =>
        release ? enqueue('unmount', release) : scheduler.register(placement), [enqueue, scheduler]);
    return <StreamContext.Provider value={register}>{children}</StreamContext.Provider>;
}

export function useStreamPlacement(placement: StreamPlacement | null, release?: () => void) {
    const register = useContext(StreamContext);
    useLayoutEffect(() => {
        if (!register) throw Error('A city placement needs a CityStream parent.');
        if (placement) return register(placement, release);
    }, [placement, register, release]);
}
