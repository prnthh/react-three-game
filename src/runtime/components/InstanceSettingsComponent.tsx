import { createContext } from 'react';
import { resolveComponentProperties } from '../../core/ComponentRegistry.js';
import { findComponent, type GameObject } from '../../core/types.js';
import type { Component, ComponentViewProps } from '../../core/ComponentRegistry.js';
import { DEFAULT_SPATIAL_CELL_SIZE } from '../spatial/spatialCell.js';

export interface InstanceSettingsProperties { batchCellSize: number }
export const InstanceSettingsContext = createContext<InstanceSettingsProperties | null>(null);
function InstanceSettingsView({ properties, children }: ComponentViewProps<InstanceSettingsProperties>) {
    return <InstanceSettingsContext.Provider value={properties}>{children}</InstanceSettingsContext.Provider>;
}
const InstanceSettingsComponent: Component<InstanceSettingsProperties> = {
    name: 'InstanceSettings', scope: 'scene', exclusive: 'instance-settings', category: 'misc', View: InstanceSettingsView,
    description: 'Batch size for explicitly instanced meshes.',
    properties: {
        batchCellSize: { default: DEFAULT_SPATIAL_CELL_SIZE, min: 1, description: 'Spatial cell size for explicit mesh batches, in world units.' },
    },
};
export function readInstanceSettings(root: GameObject) {
    const entry = !root.disabled && !root.hidden && findComponent(root, 'InstanceSettings');
    return entry ? resolveComponentProperties(InstanceSettingsComponent, entry.properties as InstanceSettingsProperties) : null;
}
export default InstanceSettingsComponent;
