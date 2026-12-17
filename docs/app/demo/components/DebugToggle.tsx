import { useEffect, type Dispatch, type SetStateAction } from 'react';

export function DebugToggle({ label, shortcut, active, toggle }: {
    label: string; shortcut: string; active: boolean; toggle: Dispatch<SetStateAction<boolean>>;
}) {
    useEffect(() => {
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.code !== 'Key' + shortcut || event.defaultPrevented || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
            if (event.target instanceof HTMLElement && (event.target.isContentEditable || event.target.matches('input, textarea, select'))) return;
            toggle(visible => !visible);
        };
        window.addEventListener('keydown', onKeyDown);
        return () => window.removeEventListener('keydown', onKeyDown);
    }, [shortcut, toggle]);

    return <button type="button" aria-pressed={active} aria-keyshortcuts={shortcut} onClick={() => toggle(!active)}
        className="flex items-center gap-2 rounded-md bg-zinc-950/90 px-3 py-2 font-medium shadow hover:bg-zinc-800">
        <span className={`size-2 rounded-full ${active ? 'bg-teal-300' : 'bg-zinc-500'}`} />
        {label}
        <kbd aria-hidden="true" className="ml-auto rounded border border-white/30 px-1">{shortcut}</kbd>
    </button>;
}
