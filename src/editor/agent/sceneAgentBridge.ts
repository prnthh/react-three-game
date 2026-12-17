import type { SceneAgent } from './sceneAgent.js';

const announcedAgents = new WeakSet<object>();

/** Ordinary page JavaScript, accessible through Chrome DevTools or an embedding host. */
export function exposeSceneAgent(target: Pick<Window, 'scene'>, scene: SceneAgent) {
    if (target.scene) throw new Error('Only one PrefabEditor can expose window.scene per page.');
    target.scene = scene;
    if (typeof window !== 'undefined' && target === window && !announcedAgents.has(scene)) {
        announcedAgents.add(scene);
        console.info('[react-three-game] Scene ready: window.scene. Start with window.scene.help().');
    }
    return () => {
        if (target.scene === scene) delete target.scene;
    };
}
