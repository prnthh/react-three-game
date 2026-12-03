import { physics } from "./world";
import { STANCE_TIMING, THROW_DURATION, THROW_RELEASE, crouchOffset, type ClientActor, type Command } from "./protocol";

function approachStance(amount: number, active: boolean, dt: number, enter: number, exit: number) {
  return active ? Math.min(1, amount + dt / enter) : Math.max(0, amount - dt / exit);
}
function updateCrouch(a: ClientActor, command: Command, dt: number) {
  const blockedStanding = a.crouchAmount > 0 && physics.blocked([a.x, a.y, a.z], 1.8);
  a.crouching = command.crouch || blockedStanding;
  a.crouchAmount = approachStance(a.crouchAmount, a.crouching, dt, STANCE_TIMING.crouch, STANCE_TIMING.stand);
}

function updateAim(a: ClientActor, command: Command, dt: number) {
  const weaponBusy = a.throwing > 0 || a.reload > 0;
  a.aiming = command.aim && !weaponBusy;
  a.aimAmount = approachStance(a.aimAmount, a.aiming, dt, STANCE_TIMING.aimIn, STANCE_TIMING.aimOut);
}

function fullyStanding(a: ClientActor) {
  return !a.crouching && a.crouchAmount === 0;
}

/** One set of movement restrictions for human inputs, bot commands and future prediction. */
function movementSpeed(a: ClientActor, command: Command) {
  const canSprint = command.forward > 0.5 && command.forward >= Math.abs(command.right)
    && fullyStanding(a) && a.aimAmount === 0 && !command.aim && !command.fire
    && a.reload === 0 && a.throwing === 0;
  if (command.sprint && canSprint) return 7;
  // Speed follows stance progress instead of snapping on the first input tick.
  return Math.min(4.6 + (1.8 - 4.6) * a.crouchAmount,
    4.6 + (2.7 - 4.6) * a.aimAmount, a.throwing > 0 ? 2.7 : 4.6);
}

type MovementEvents = { startThrow(): void; releaseThrow(): void };

/** Handle reload/throw intent before movement so stance and speed see the resolved state. */
function updateActorWeapons(a: ClientActor, command: Command, dt: number, events?: MovementEvents) {
  if (command.grenade && a.grenades > 0 && a.throwing === 0 && a.reload === 0) {
    a.grenades--; a.throwing = THROW_DURATION; a.shield = 0;
    events?.startThrow();
  }
  if (a.throwing > 0) {
    const before = a.throwing;
    a.throwing = Math.max(0, before - dt);
    if (before > THROW_DURATION - THROW_RELEASE && a.throwing <= THROW_DURATION - THROW_RELEASE) {
      events?.releaseThrow();
    }
  }
  if (command.reload && a.throwing === 0 && a.ammo < 30 && a.reload === 0) a.reload = 1.7;
}

export function stepMovement(a: ClientActor, command: Command, dt: number, events?: MovementEvents) {
  a.yaw = command.yaw;
  a.pitch = command.pitch;
  if (a.reload > 0) {
    a.reload -= dt;
    if (a.reload <= 0) {
      a.reload = 0;
      a.ammo = 30;
    }
  }
  updateCrouch(a, command, dt);
  updateActorWeapons(a, command, dt, events);
  updateAim(a, command, dt);
  const speed = movementSpeed(a, command);
  const norm = Math.max(1, Math.hypot(command.forward, command.right));
  const sin = Math.sin(command.yaw), cos = Math.cos(command.yaw);
  const vx = ((-sin * command.forward + cos * command.right) * speed) / norm;
  const vz = ((-cos * command.forward - sin * command.right) * speed) / norm;
  const beforeX = a.x, beforeZ = a.z;
  if (command.jump && fullyStanding(a) && a.grounded) a.vy = 4;
  a.vy -= 12 * dt;
  const motion = physics.move([a.x, a.y, a.z], 1.8 - crouchOffset(a), [vx, a.vy, vz], dt);
  [a.x, a.y, a.z] = motion.position;
  a.vy = motion.velocity[1]; a.grounded = motion.grounded;
  a.speed = Math.hypot(a.x - beforeX, a.z - beforeZ) / dt;
  a.moving = a.speed > 0.12;
}

