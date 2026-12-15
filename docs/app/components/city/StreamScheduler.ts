import { Box3, Frustum, Matrix4, Vector3, type Camera, type Object3D } from 'three';

export interface StreamEntry {
    bounds: readonly Box3[];
    phase: 'cold' | 'preparing' | 'settled';
    mount(): void;
}
export interface StreamPlacement {
    host: Object3D;
    entries: readonly StreamEntry[];
}

export class StreamScheduler {
    private pending = new Map<StreamPlacement, Set<StreamEntry>>();
    private preparing = new Set<StreamEntry>();
    private eye = new Vector3();
    private localEye = new Vector3();
    private frustum = new Frustum();
    private clip = new Matrix4();
    private world = new Box3();

    register(placement: StreamPlacement) {
        const cold = new Set(placement.entries.filter(entry => entry.phase === 'cold'));
        if (cold.size) this.pending.set(placement, cold);
        for (const entry of placement.entries) if (entry.phase === 'preparing') this.preparing.add(entry);
        return () => {
            this.pending.delete(placement);
            for (const entry of placement.entries) this.preparing.delete(entry);
        };
    }
    canMount() {
        if (!this.pending.size) return false;
        for (const entry of this.preparing) if (entry.phase !== 'preparing') this.preparing.delete(entry);
        return this.preparing.size < 2;
    }
    update(camera: Camera) {
        if (!this.canMount()) return;
        camera.getWorldPosition(this.eye);
        let best = Infinity;
        let chosen: StreamEntry | undefined, owner: StreamPlacement | undefined;
        for (const [placement, entries] of this.pending) {
            placement.host.updateWorldMatrix(true, false);
            const matrix = placement.host.matrixWorld;
            this.localEye.setFromMatrixPosition(matrix);
            const translated = this.clip.makeTranslation(this.localEye).equals(matrix);
            this.localEye.subVectors(this.eye, this.localEye);
            this.clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(matrix);
            this.frustum.setFromProjectionMatrix(this.clip, camera.coordinateSystem, camera.reversedDepth);
            // A chunk can span both sides of an empty street. Rank its closest mesh.
            for (const entry of entries) for (const box of entry.bounds) {
                const distance = translated ? box.distanceToPoint(this.localEye)
                    : this.world.copy(box).applyMatrix4(matrix).distanceToPoint(this.eye);
                if (distance >= best) continue;
                const score = this.frustum.intersectsBox(box) ? distance : 2 * distance;
                if (score < best) {
                    best = score;
                    chosen = entry;
                    owner = placement;
                }
            }
        }
        if (!chosen || !owner) return;
        const entries = this.pending.get(owner)!;
        entries.delete(chosen);
        if (!entries.size) this.pending.delete(owner);
        this.preparing.add(chosen);
        chosen.phase = 'preparing';
        chosen.mount();
    }
}
