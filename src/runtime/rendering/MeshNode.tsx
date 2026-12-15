import { useRef, type PropsWithChildren } from 'react';
import type { Mesh } from 'three';
import { MeshInstanceSource } from './MeshInstanceProvider.js';
import type { MeshProperties } from './meshProperties.js';

export function MeshNode({ properties, children }: PropsWithChildren<{ properties: MeshProperties }>) {
    const mesh = useRef<Mesh>(null);
    const visible = properties.visible !== false;
    return <>
        <mesh
            ref={mesh}
            visible={visible}
            frustumCulled={properties.frustumCulled !== false}
            castShadow={visible && properties.castShadow !== false}
            receiveShadow={visible && properties.receiveShadow !== false}
        >
            {children}
        </mesh>
        {properties.instanced === true && visible && <MeshInstanceSource source={mesh} properties={properties} />}
    </>;
}
