/** Fixed-step match lifecycle, actor updates and scoring limits. */
import { fire, advanceGrenades, launchGrenade, ageEvents } from "./combat";
import { RIFLE, GRENADE } from "../shared/tuning";
import { stepMovement } from "../shared/movement";
import { physics, spawnPoints, type SpawnPoint } from "../shared/world";
import { DURATION, STEP, HEALTH_RULES,
  aimPitch, advanceGait,
  type ClientActor, type Command, type Shot, type Grenade, type Explosion } from "../shared/protocol";

export { fire, applyDamage } from "./combat";
export { wallDistance, blocks, type Vec, type Block } from "../shared/world";
export { LIMIT, DURATION, STEP, HEALTH_RULES, THROW_DURATION, THROW_RELEASE, STANCE_TIMING,
  crouchOffset, eyeHeight, aimPitch, advanceGait, idleCommand, GAITS } from "../shared/protocol";
export type { Command, Shot, Grenade, Explosion, ImpactMaterial } from "../shared/protocol";
export type Actor = ClientActor & { lastDamageTick: number; throwYaw: number; throwPitch: number };
export type Match = {
  spawnPoints: SpawnPoint[];
  grenades: Grenade[];
  explosions: Explosion[];
  nextGrenade: number;
  actors: Actor[];
  scores: [number, number];
  time: number;
  tick: number;
  shots: Shot[];
  feed: string[];
  winner: number | null;
  seed: number;
};
function spawn(a: Actor, m: Match) {
  const points = m.spawnPoints.filter(point => point.team === a.team);
  const slot = m.actors.filter(actor => actor.team === a.team && actor.id < a.id).length;
  const point = points[slot % points.length];
  [a.x, a.y, a.z] = point.position;
  a.vy = 0; a.grounded = physics.move([a.x, a.y, a.z], 1.8, [0, 0, 0], 0).grounded;
  a.yaw = point.yaw;
  a.pitch = 0;
  a.gait.state = "idle"; a.gait.phase = 0; a.gait.steps = 0;
  a.hp = HEALTH_RULES.max;
  a.lastDamageTick = m.tick;
  a.ammo = RIFLE.magazineSize;
  a.reload = 0;
  a.cooldown = 0;
  a.recoilPitch = 0;
  a.respawn = 0;
  a.shield = HEALTH_RULES.spawnShield;
  a.speed = 0;
  a.moving = false;
  a.crouching = a.aiming = false;
  a.crouchAmount = a.aimAmount = 0;
  a.grenades = GRENADE.perLife; a.throwing = 0; a.throwYaw = a.throwPitch = 0;
}
export function createMatch(seed = 317, points: readonly SpawnPoint[] = spawnPoints): Match {
  for (const team of [0, 1]) {
    if (!points.some(point => point.team === team)) throw new Error(`Map needs an enabled spawn point for team ${team}`);
  }
  const m: Match = {
    spawnPoints: structuredClone([...points]),
    actors: [], grenades: [], explosions: [], nextGrenade: 0,
    scores: [0, 0],
    time: DURATION,
    tick: 0,
    shots: [],
    feed: [],
    winner: null,
    seed,
  };
  const names = [
    "YOU",
    "KITE",
    "MICA",
    "PATCH",
    "ONYX",
    "ECHO",
    "WISP",
    "NOVA",
  ];
  for (let id = 0; id < 8; id++) {
    const a: Actor = {
      gait: { state: "idle", phase: 0, steps: 0 },
      x: 0, z: 0, y: 0, vy: 0, yaw: 0, pitch: 0, hp: HEALTH_RULES.max, ammo: RIFLE.magazineSize,
      reload: 0, cooldown: 0, respawn: 0, shield: 0,
      crouching: false, crouchAmount: 0, aimAmount: 0, aiming: false, grenades: GRENADE.perLife, throwing: 0, throwYaw: 0, throwPitch: 0,
      lastDamageTick: 0, lastKiller: -1, recoilPitch: 0, speed: 0,
      id,
      name: names[id],
      team: id < 4 ? 0 : 1,
      kills: 0,
      deaths: 0,
      moving: false,
      grounded: true,
    };
    spawn(a, m);
    m.actors.push(a);
  }
  return m;
}
export function blocked(x: number, z: number, r = 0.36, y = 0) {
  return physics.blocked([x, y, z], 1.8, r);
}
/** Controllers provide intent only. The same rules execute every actor's command. */
type ReadonlyState<T> = { readonly [Key in keyof T]: ReadonlyState<T[Key]> };
export type ControllerMatch = ReadonlyState<Match>;
export type ControllerActor = ReadonlyState<Actor>;
export interface ActorController {
  command(match: ControllerMatch, actor: ControllerActor, dt: number): Command;
}
/** Timers run before input, and a respawn consumes this actor's tick. */
function advanceActorTimers(m: Match, a: Actor, dt: number, manualRespawn: boolean | undefined): boolean {
  a.cooldown = Math.max(0, a.cooldown - dt);
  a.recoilPitch *= Math.exp(-RIFLE.recoilRecovery * dt);
  a.shield = Math.max(0, a.shield - dt);
  if (a.hp <= 0) {
    a.respawn = Math.max(0, a.respawn - dt);
    if (manualRespawn ?? a.respawn === 0) spawn(a, m);
    return false;
  }
  return true;
}

function stepActor(m: Match, a: Actor, inputs: ReadonlyMap<number, Command>, dt: number, human: boolean) {
  const command = inputs.get(a.id);
  if (!advanceActorTimers(m, a, dt, human ? command?.respawn === true : undefined)) return;
  if (!command) throw new Error(`Missing command for actor ${a.id}`);
  stepMovement(a, command, dt, {
    startThrow() { a.throwYaw = command.yaw; a.throwPitch = aimPitch(command.pitch, a.recoilPitch); },
    releaseThrow() { launchGrenade(m, a); },
  });
  if (command.fire) fire(m, a, command.yaw, command.pitch, RIFLE.hipSpread + (RIFLE.aimedSpread - RIFLE.hipSpread) * a.aimAmount);
}

/** Runs after every damage source; recovery never executes on replay snapshots. */
function recoverHealth(m: Match, dt: number) {
  for (const actor of m.actors) {
    if (actor.hp <= 0 || actor.hp >= HEALTH_RULES.max) continue;
    if ((m.tick - actor.lastDamageTick) * STEP <= HEALTH_RULES.regenDelay) continue;
    actor.hp = Math.min(HEALTH_RULES.max, actor.hp + HEALTH_RULES.regenPerSecond * dt);
  }
}

/** Tick order is gameplay behavior: actors resolve in slot order, then gait and grenades. */
export function stepMatch(m: Match, inputs: ReadonlyMap<number, Command>, dt = STEP, humans?: { has(id: number): boolean }) {
  if (m.winner !== null) return;
  m.tick++;
  m.time = Math.max(0, m.time - dt);
  ageEvents(m.shots, dt, 0.12);
  for (const actor of m.actors) stepActor(m, actor, inputs, dt, humans?.has(actor.id) === true);
  for (const a of m.actors) {
    if (a.hp > 0 && a.grounded) advanceGait(a.gait, a.speed, dt);
    else { a.gait.state = "idle"; a.gait.phase = 0; }
  }
  advanceGrenades(m, dt);
  recoverHealth(m, dt);
  if (m.time === 0)
    m.winner =
      m.scores[0] === m.scores[1] ? 2 : m.scores[0] > m.scores[1] ? 0 : 1;
}
