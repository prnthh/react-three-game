export function DebugToggle({ label, active, toggle }: {
    label: string; active: boolean; toggle: (active: boolean) => void;
}) {
    return <button type="button" aria-pressed={active} onClick={() => toggle(!active)}
        className="flex items-center gap-2 rounded-md bg-zinc-950/90 px-3 py-2 font-medium shadow hover:bg-zinc-800">
        <span className={`size-2 rounded-full ${active ? 'bg-teal-300' : 'bg-zinc-500'}`} />
        {label}
    </button>;
}
