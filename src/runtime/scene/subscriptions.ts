/** A stale cleanup must leave a replacement subscription set intact. */
export function subscribeKey<K, L>(listeners: Map<K, Set<L>>, key: K, listener: L) {
    let group = listeners.get(key);
    if (!group) listeners.set(key, group = new Set());
    group.add(listener);
    return () => {
        if (group.delete(listener) && !group.size && listeners.get(key) === group) listeners.delete(key);
    };
}
