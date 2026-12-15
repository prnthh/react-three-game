import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useThree } from '@react-three/fiber';
import { Group } from 'three';
import { PlacementGroup } from './PlacementGroup.js';
import type { WebGPURenderer } from 'three/webgpu';
import { AssetBoundary } from '../assets/AssetBoundary.js';
import { MeshInstanceProvider, useMeshInstanceRevision } from '../rendering/MeshInstanceProvider.js';
import { compileInSlices } from '../rendering/compileInSlices.js';
import type { PrefabState } from '../../core/prefab.js';
import { PrefabRoot } from './PrefabRoot.js';
import type { PrefabInstanceProps } from './PrefabInstance.js';
import { PrefabEditorMode, SceneContext } from '../scene/SceneContext.js';
import { readInstanceSettings } from '../components/InstanceSettingsComponent.js';

type InstanceContentProps = Pick<PrefabInstanceProps, 'id' | 'basePath' | 'onStatus' | 'children' | 'static'> & {
    document: PrefabState;
    enabledDuringCompile?: boolean;
    yieldBeforeFirstSlice?: boolean;
};

export function PreparedPrefabInstance({ group, batchCellSize, ...props }: InstanceContentProps & {
    group?: Group;
    /** Pass null to batch across the entire placement. */
    batchCellSize?: number | null;
}) {
    const container = useMemo(() => {
        if (group) return group;
        if (!props.static) return new Group();
        const placement = new PlacementGroup();
        placement.matrixAutoUpdate = false;
        return placement;
    }, [group, props.static]);
    const parentScene = useContext(SceneContext);
    const cellSize = batchCellSize === undefined && !parentScene
        ? readInstanceSettings(props.document.nodesById[props.document.rootId])?.batchCellSize : batchCellSize;
    const editing = parentScene?.mode === PrefabEditorMode.Edit;
    return <primitive object={container} visible={false} dispose={null}>
        <MeshInstanceProvider isolated static={props.static && !editing} spatialCellSize={cellSize}>
            <AssetBoundary atomic onError={error => props.onStatus?.({ phase: 'error', error })}>
                <InstanceView {...props} container={container} editing={editing} />
            </AssetBoundary>
        </MeshInstanceProvider>
    </primitive>;
}

function InstanceView({
    id, basePath, children, document, static: isStatic, enabledDuringCompile, yieldBeforeFirstSlice, onStatus, container, editing,
}: InstanceContentProps & { container: Group; editing: boolean }) {
    const [compiled, setCompiled] = useState(false);
    const gl = useThree(state => state.gl);
    const camera = useThree(state => state.camera);
    const scene = useThree(state => state.scene);
    const invalidate = useThree(state => state.invalidate);
    const revision = useMeshInstanceRevision(!compiled);
    useLayoutEffect(() => {
        if (compiled && isStatic && !editing && container instanceof PlacementGroup) return container.sleep();
    }, [compiled, isStatic, editing, container]);
    const report = useRef(onStatus);
    report.current = onStatus;

    useEffect(() => {
        // Compile the materialized batches after their first frame, not the source meshes.
        if (compiled || revision === 0) return;
        const controller = new AbortController();
        report.current?.({ phase: 'compiling' });
        void compileInSlices(gl as unknown as WebGPURenderer, container, camera, scene, {
            signal: controller.signal,
            yieldBeforeFirstSlice,
        }).then(() => {
            if (controller.signal.aborted) return;
            setCompiled(true);
        }).catch(error => {
            if (!controller.signal.aborted) report.current?.({ phase: 'error', error });
        });
        return () => controller.abort();
    }, [camera, compiled, container, gl, document, revision, scene, yieldBeforeFirstSlice]);

    useEffect(() => {
        container.visible = compiled;
        invalidate();
        if (compiled) report.current?.({ phase: 'active' });
    }, [compiled, container, invalidate, document]);

    return <PrefabRoot id={id} data={document} basePath={basePath} enabled={compiled || !!enabledDuringCompile}>{children}</PrefabRoot>;
}
