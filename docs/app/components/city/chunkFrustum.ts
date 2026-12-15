import { Frustum, Matrix4, type Box3, type Camera, type Group, type Object3D } from 'three';

type Project = (object: Object3D, camera: Camera, order: number, list: unknown, clipping: unknown) => void;
type Pipeline = { project: Project };
const projections = new WeakMap<Pipeline, { bounds: Map<Object3D, Box3>; restore(): void }>();

/** Skip offscreen subtrees. Three still owns child traversal, layer checks and draw order. */
export function registerChunkBounds(renderer: object, group: Group, bounds: Box3) {
    const pipeline = (renderer as { drawingPipeline?: Pipeline }).drawingPipeline;
    if (!pipeline) return;
    let state = projections.get(pipeline);
    if (!state) {
        const boxes = new Map<Object3D, Box3>();
        const clip = new Matrix4(), frustum = new Frustum();
        const original = pipeline.project;
        const project: Project = function (this: Pipeline, object, camera, order, list, clipping) {
            if (!object.visible) return;
            const box = 'isGroup' in object && boxes.get(object);
            if (box && !('isArrayCamera' in camera)) {
                clip.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).multiply(object.matrixWorld);
                frustum.setFromProjectionMatrix(clip, camera.coordinateSystem, camera.reversedDepth);
                if (!frustum.intersectsBox(box)) return;
            }
            original.call(this, object, camera, order, list, clipping);
        };
        pipeline.project = project;
        projections.set(pipeline, state = { bounds: boxes, restore() {
            if (pipeline.project === project) pipeline.project = original;
        } });
    }
    state.bounds.set(group, bounds);
    return () => {
        if (state.bounds.delete(group) && !state.bounds.size) {
            state.restore();
            projections.delete(pipeline);
        }
    };
}
