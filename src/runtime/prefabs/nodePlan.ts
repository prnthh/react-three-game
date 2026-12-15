import { defaultTransform } from '../components/TransformComponent.js';
import { createContext } from 'react';
import { RESERVED_USER_DATA_KEYS, type ComponentData, type GameObject } from "../../core/types.js";
import { getComponent, resolveComponentProperties, type Component, type GeometryModifier } from "../../core/ComponentRegistry.js";

/** A host can use engine definitions without changing the application's registry. */
export const ComponentLookupContext = createContext(getComponent);

type CompositionComponent = {
    key: string;
    View: NonNullable<Component["View"]>;
    component: Component;
    properties: ComponentData["properties"];
    geometryModifiers?: GeometryModifier[];
};

const slots = { leaf: 0, object: 1, geometry: 2, material: 3 };
const slotOrder = (component: Component) => component.slot ? slots[component.slot] : 0;

export function analyzeNodeComponents(node: GameObject, lookup = getComponent, scope: 'node' | 'scene' = 'node') {
    const composition: CompositionComponent[] = [];
    const modifiers: GeometryModifier[] = [];
    let emitClickEvent = false;
    let clickEventName: string | null = null;
    let transform = defaultTransform;
    let userData: Record<string, unknown> | undefined;
    // Share the scale with modifiers even when Transform comes last in the JSON.
    const context = { scale: transform.scale };

    for (const [key, component] of Object.entries(node.components ?? {})) {
        if (!component?.type) continue;
        const definition = lookup(component.type);
        if (!definition) throw new Error(`Unknown component "${component.type}" on node "${node.id}"`);
        if ((definition.scope === 'scene') !== (scope === 'scene')) continue;
        const properties = resolveComponentProperties(definition, component.properties);

        if (component.type === "Transform") {
            transform = {
                position: properties.position ?? defaultTransform.position,
                rotation: properties.rotation ?? defaultTransform.rotation,
                scale: properties.scale ?? defaultTransform.scale,
            };
            context.scale = transform.scale;
        }
        if (component.type === 'Data' && !userData) {
            const data = properties.data;
            if (data && typeof data === 'object' && !Array.isArray(data)) {
                userData = Object.fromEntries(Object.entries(data).filter(([key, value]) =>
                    key.trim() && !RESERVED_USER_DATA_KEYS.has(key) && value !== undefined));
            }
        }
        if (definition.modifyGeometry) {
            modifiers.push({ type: component.type, modify: definition.modifyGeometry, properties, context });
        }
        if (!definition.View) continue;

        composition.push({
            key,
            View: definition.View,
            component: definition,
            properties,
            geometryModifiers: definition.slot === 'geometry' ? modifiers : undefined,
        });

        if (!emitClickEvent && 'emitClickEvent' in definition.properties && properties.emitClickEvent) {
            emitClickEvent = true;
            const name = properties.clickEventName;
            clickEventName = typeof name === 'string' ? name.trim() || null : null;
        }
    }

    composition.sort((a, b) => slotOrder(a.component) - slotOrder(b.component));
    return { composition, transform, userData, emitClickEvent, clickEventName };
}
