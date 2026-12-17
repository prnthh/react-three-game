import type { SkinnedMeshHandle } from 'react-three-game/viewer';

export function resetLocomotion(model: Pick<SkinnedMeshHandle, 'setAnimationState'>) {
    model.setAnimationState('idle');
}

export function playLocomotion(
    model: Pick<SkinnedMeshHandle, 'getAction' | 'setAnimationState' | 'animationState'>,
    speed: number, forward: number, right: number, running: boolean, firstPerson: boolean,
    jumpProgress: number | null = null,
) {
    const jump = jumpProgress === null ? null : model.getAction('jump');
    if (jump && jumpProgress !== null) {
        // Box3D drives the entire in-place clip, even if a platform shortens the flight.
        if (model.animationState !== 'jump') model.setAnimationState('jump');
        jump.paused = true;
        jump.time = jumpProgress * jump.getClip().duration;
        return;
    }

    if (speed <= .15) {
        resetLocomotion(model);
        return;
    }

    // A follow-camera character turns into its direction of travel.
    let clip = 'walk';
    if (running && model.getAction('run')) {
        clip = 'run';
    } else if (firstPerson && !forward && right) {
        const strafe = right < 0 ? 'walkLeft' : 'walkRight';
        if (model.getAction(strafe)) clip = strafe;
    }
    const reverse = firstPerson && forward < 0;
    model.setAnimationState(clip);
    // Reverse just this looping action, preserving its phase when direction changes.
    model.getAction(clip)?.setEffectiveTimeScale(reverse ? -1 : 1);
}
