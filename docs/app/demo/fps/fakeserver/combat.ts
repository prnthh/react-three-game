import { wallDistance, physics, type Vec, type Block } from "../shared/world";
import { crouchOffset, eyeHeight, aimPitch, type ImpactMaterial } from "../shared/protocol";
import { LIMIT, HEALTH_RULES, RIFLE, GRENADE } from "../shared/tuning";
import type { Actor, Match } from "./match";

function random(m: Match) {
  m.seed = (Math.imul(m.seed, 1664525) + 1013904223) >>> 0;
  return m.seed / 4294967296;
}

export function fire(
  m: Match,
  a: Actor,
  yaw: number,
  pitch: number,
  spread = 0,
) {
  if (
    a.hp <= 0 ||
    a.reload > 0 ||
    a.throwing > 0 ||
    a.cooldown > 0 ||
    a.ammo <= 0 ||
    m.winner !== null
  )
    return;
  a.ammo--;
  a.cooldown = RIFLE.shotInterval;
  a.shield = 0;
  // Raw look input cannot overwrite authoritative weapon kick. Apply the current
  // offset to this shot, then accumulate kick for subsequent shots and the view.
  pitch = aimPitch(pitch, a.recoilPitch);
  a.recoilPitch = Math.min(RIFLE.maxRecoil, a.recoilPitch + RIFLE.recoilPerShot);
  yaw += (random(m) - 0.5) * spread;
  pitch += (random(m) - 0.5) * spread;
  const dir: Vec = [
      -Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch),
    ],
    from: Vec = [a.x, a.y + eyeHeight(a), a.z];
  const surface: { block?: Block; normal?: Vec } = {};
  let distance = wallDistance(from, dir, RIFLE.range, surface),
    victim: Actor | undefined,
    head = false;
  const impact: ImpactMaterial = surface.block?.impact ?? "none";
  for (const b of m.actors) {
    if (b === a || b.hp <= 0) continue;
    for (const [height, radius, isHead] of [
      [1.1, 0.42, false],
      [1.65, 0.25, true],
    ] as const) {
      const near = physics.hitSphere(from, dir, [b.x, b.y + height - crouchOffset(b), b.z], radius, distance, surface);
      if (near > 0 && near < distance) { distance = near; victim = b; head = isHead; }
    }
  }
  const hit = !!victim && applyDamage(m, a, victim, head ? RIFLE.headDamage : RIFLE.bodyDamage) > 0;

  m.shots.push({
    impact: victim ? "body" : impact,
    victim: victim?.id ?? -1,
    normal: surface.normal,
    from,
    to: from.map((v, i) => v + dir[i] * distance) as Vec,
    team: a.team,
    age: 0,
    hit,
    shooter: a.id,
    tick: m.tick,
  });
}
/** Shared damage/scoring path for hitscan and authoritative explosions. */
export function applyDamage(m: Match, source: Actor, victim: Actor, amount: number): number {
  if (!Number.isFinite(amount) || amount <= 0 || victim.hp <= 0 || victim.shield > 0
      || (source !== victim && source.team === victim.team)) return 0;
  const applied = Math.min(victim.hp, amount);
  victim.hp -= applied;
  victim.lastDamageTick = m.tick;
  if (victim.hp === 0) killActor(m, source, victim);
  return applied;
}

function killActor(m: Match, source: Actor, victim: Actor) {
  victim.lastKiller = source.id;
  victim.deaths++; victim.respawn = HEALTH_RULES.respawnDelay; victim.throwing = 0; victim.speed = 0;
  if (source !== victim) { source.kills++; m.scores[source.team]++; }
  m.feed.unshift(`${source.name}  ›  ${victim.name}`);
  m.feed.length = Math.min(m.feed.length, 5);
  if (m.scores[source.team] >= LIMIT) m.winner = source.team;
}

export function launchGrenade(m: Match, a: Actor) {
  const horizontal = Math.cos(a.throwPitch) * GRENADE.launchSpeed;
  m.grenades.push({ id: m.nextGrenade++, owner: a.id, x: a.x, y: a.y + eyeHeight(a), z: a.z,
    vx: -Math.sin(a.throwYaw) * horizontal, vz: -Math.cos(a.throwYaw) * horizontal,
    vy: Math.sin(a.throwPitch) * GRENADE.launchSpeed + GRENADE.upwardBoost, fuse: GRENADE.fuseSeconds });
}

export function advanceGrenades(m: Match, dt: number) {
  ageEvents(m.explosions, dt, 0.4);
  let count = 0;
  for (const g of m.grenades) {
    g.fuse -= dt;
    g.vy -= GRENADE.gravity * dt;
    const motion = physics.projectile([g.x, g.y, g.z], [g.vx, g.vy, g.vz], dt);
    [g.x, g.y, g.z] = motion.position;
    [g.vx, g.vy, g.vz] = motion.velocity;
    if (g.fuse > 0) { m.grenades[count++] = g; continue; }
    m.explosions.push({ id: g.id, x: g.x, y: g.y, z: g.z, age: 0 });
    const owner = m.actors.find(a => a.id === g.owner)!;
    for (const victim of m.actors) {
      const dx = victim.x - g.x, dy = victim.y + eyeHeight(victim) * 0.6 - g.y, dz = victim.z - g.z;
      const d = Math.hypot(dx, dy, dz);
      if (d < GRENADE.blastRadius && (d < 0.001 || wallDistance([g.x, g.y, g.z], [dx / d, dy / d, dz / d], d) >= d - 0.01))
        applyDamage(m, owner, victim, Math.ceil(GRENADE.maxDamage * (1 - d / GRENADE.blastRadius)));
    }
  }
  m.grenades.length = count;
}

/** Compact transient events in place; presentation may retain their collection references. */
export function ageEvents<T extends { age: number }>(events: T[], dt: number, lifetime: number) {
  let count = 0;
  for (const event of events) {
    event.age += dt;
    if (event.age < lifetime) events[count++] = event;
  }
  events.length = count;
}
