import { BOT, MOVEMENT } from "../../shared/tuning";
import { routeTo, followRoute } from "./navigation";
export { routeTo, followRoute, walkableSegment } from "./navigation";
import { mapFeatures } from "../../shared/world";
import { wallDistance, eyeHeight, STEP, idleCommand,
  type Actor, type ActorController, type ControllerMatch, type ControllerActor } from "../match";

const VIEW_CONE_COS = Math.cos(BOT.viewDegrees / 2 * Math.PI / 180);

function visible(a: Actor, b: Actor, crouching?: boolean) {
  const sourceY = a.y + eyeHeight(crouching === undefined ? a : { crouching });
  const dx = b.x - a.x,
    dz = b.z - a.z,
    dy = b.y + eyeHeight(b) - sourceY,
    d = Math.hypot(dx, dy, dz);
  const cosPitch = Math.cos(a.pitch);
  const forwardDistance = -cosPitch * (dx * Math.sin(a.yaw) + dz * Math.cos(a.yaw)) + dy * Math.sin(a.pitch);
  if (forwardDistance < d * VIEW_CONE_COS) return false;
  return (
    d < 0.001 || wallDistance([a.x, sourceY, a.z], [dx / d, dy / d, dz / d], d) >= d - 0.01
  );
}
export class BotController implements ActorController {
  private readonly output = idleCommand();
  private seed: number;
  private readonly route: [number, number][] = [];
  private repath = 0;
  private patrolIndex = 0;
  private lastSeenX = 0;
  private lastSeenZ = 0;
  private trackedTarget = -1;
  private seenFor = 0;
  private lostFor = 1;
  private reaction = 0.45;
  private aimYaw = 0;
  private aimPitch = 0;
  constructor(seed = 317) { this.seed = seed; }
  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }
  private trackEnemy(m: ControllerMatch, a: ControllerActor, enemy: ControllerActor | undefined, dt: number) {
    if (enemy && this.trackedTarget !== enemy.id) {
      this.trackedTarget = enemy.id; this.seenFor = 0; this.lostFor = 1;
      this.reaction = BOT.reactionMin + this.random() * BOT.reactionVariation;
    }
    if (enemy) {
      this.lastSeenX = enemy.x; this.lastSeenZ = enemy.z;
      if (this.lostFor > BOT.trackingGrace) this.seenFor = 0;
      this.lostFor = 0; this.seenFor += dt;
      // Coherent aim error, rather than a new random direction every tick.
      // Bots aim near the chest and have imperfect tracking; recoil still applies normally.
      const time = m.tick * STEP, phase = a.id * 2.39;
      this.aimYaw = Math.atan2(-(enemy.x - a.x), -(enemy.z - a.z))
        + Math.sin(time * 1.7 + phase) * 0.035 + Math.sin(time * 3.1 + phase) * 0.012;
      this.aimPitch = Math.atan2(enemy.y + eyeHeight(enemy) - 0.25 - a.y - eyeHeight(a), Math.hypot(enemy.x - a.x, enemy.z - a.z))
        + Math.sin(time * 1.3 + phase) * 0.018;
    } else {
      if (this.lostFor === 0) this.repath = 0;
      this.lostFor += dt;
    }
    const tracking = this.lostFor <= BOT.trackingGrace;
    const desiredPitch = tracking ? this.aimPitch : 0;
    this.output.pitch = a.pitch + (desiredPitch - a.pitch) * (1 - Math.exp(-6 * dt));
    return tracking;
  }

  private updateSearchRoute(a: ControllerActor, dt: number) {
    this.repath -= dt;
    if (this.repath > 0) return;
    let x = this.lastSeenX, z = this.lastSeenZ;
    if (this.trackedTarget < 0 || this.lostFor > BOT.memorySeconds) {
      const points = mapFeatures.flanks;
      if (!points.length) { this.route.length = 0; return; }
      let index = (a.id + this.patrolIndex) % points.length;
      if (Math.hypot(a.x - points[index][0], a.z - points[index][2]) < BOT.patrolArrivalDistance) {
        this.patrolIndex++;
        index = (index + 1) % points.length;
      }
      x = points[index][0]; z = points[index][2];
    }
    routeTo(a.x, a.z, x, z, this.route);
    this.repath = BOT.repathMin + this.random() * BOT.repathVariation;
  }

  /** Tactical intent only; transition timing belongs to the shared actor rules. */
  private chooseCombatStance(a: ControllerActor, enemy: ControllerActor) {
    const distanceSquared = (enemy.x - a.x) ** 2 + (enemy.z - a.z) ** 2;
    this.output.aim = true;
    // Hysteresis is a target-distance preference, not another stance state machine.
    // Test the proposed eye height so crouching cannot hide the target behind cover.
    this.output.crouch = distanceSquared > (a.crouching ? BOT.standDistance : BOT.crouchDistance) ** 2
      && visible(a, enemy, true);
    if (this.output.crouch) this.output.forward = this.output.right = 0;
  }

  private steer(a: ControllerActor, dt: number, movementYaw: number) {
    const command = this.output;
    const desiredYaw = command.yaw;
    const turn = Math.atan2(Math.sin(desiredYaw - a.yaw), Math.cos(desiredYaw - a.yaw));
    command.yaw = a.yaw + Math.max(-BOT.turnRate * dt, Math.min(BOT.turnRate * dt, turn * (1 - Math.exp(-8 * dt))));
    // Analog steering preserves route direction while the bot turns its view.
    const delta = movementYaw - command.yaw;
    const forward = command.forward, right = command.right;
    const throttle = command.aim ? BOT.aimedThrottle : 1;
    command.forward = (forward * Math.cos(delta) + right * Math.sin(delta)) * throttle;
    command.right = (-forward * Math.sin(delta) + right * Math.cos(delta)) * throttle;
    command.yaw = Math.atan2(Math.sin(command.yaw), Math.cos(command.yaw));
    command.fire &&= Math.abs(turn) < BOT.firingTolerance;
  }

  command(m: ControllerMatch, a: ControllerActor, dt: number) {
    const command = this.output;
    command.forward = command.right = command.pitch = 0;
    command.fire = command.reload = command.jump = command.aim = command.sprint = command.crouch = command.grenade = false;
    command.yaw = a.yaw;
    if (a.hp <= 0 || m.winner !== null) {
      this.route.length = 0; this.repath = 0; this.patrolIndex = 0;
      this.trackedTarget = -1; this.seenFor = 0; this.lostFor = 1;
      return command;
    }
    let enemy: ControllerActor | undefined;
    let nearest = Infinity;
    let retained: ControllerActor | undefined;
    for (const candidate of m.actors) {
      if (candidate.team === a.team || candidate.hp <= 0 || !visible(a, candidate)) continue;
      const distance = (candidate.x - a.x) ** 2 + (candidate.z - a.z) ** 2;
      if (candidate.id === this.trackedTarget) retained = candidate;
      if (distance < nearest) { nearest = distance; enemy = candidate; }
    }
    // Switch only for a materially closer target; avoid tick-to-tick heading flicker.
    if (retained && (retained.x - a.x) ** 2 + (retained.z - a.z) ** 2 <= nearest * 1.44)
      enemy = retained;
    const tracking = this.trackEnemy(m, a, enemy, dt);
    let movementYaw = a.yaw;
    if (enemy) {
      movementYaw = command.yaw = this.aimYaw;
      const burstTime = this.seenFor - this.reaction;
      command.fire = burstTime >= 0 && burstTime % BOT.burstInterval < BOT.burstDuration;
      command.forward = Math.hypot(enemy.x - a.x, enemy.z - a.z) > BOT.approachDistance ? 1 : 0;
      command.right = Math.sin(m.time + a.id) > 0.4 ? 0.4 : -0.4;
      this.chooseCombatStance(a, enemy);
    } else if (tracking) {
      command.yaw = this.aimYaw;
    } else {
      this.updateSearchRoute(a, dt);
      const dest = followRoute(a, this.route);
      if (dest) {
        movementYaw = Math.atan2(a.x - dest[0], a.z - dest[1]);
        // Run longer patrol legs between cover. Walk the final approach and investigate sightings slowly.
        command.sprint = (this.trackedTarget < 0 || this.lostFor > BOT.memorySeconds)
          && Math.hypot(dest[0] - a.x, dest[1] - a.z) > BOT.sprintDistance;
        command.forward = command.sprint ? 1 : MOVEMENT.walkSpeed / MOVEMENT.runSpeed;
      }
      // Sweep around the route heading while walking, or around the last sighting on arrival.
      const searchHeading = dest ? movementYaw : this.trackedTarget >= 0 ? this.aimYaw : 0;
      command.yaw = searchHeading + Math.sin(m.tick * STEP * BOT.scanRadiansPerSecond + a.id * 2.39) * (dest ? BOT.scanWhileMoving : BOT.scanWhileStill);
    }
    command.reload = a.ammo === 0;
    this.steer(a, dt, movementYaw);
    if (enemy && command.fire && a.grenades > 0 && a.throwing === 0 && m.tick % 180 === a.id * 17) {
      const distance = Math.hypot(enemy.x - a.x, enemy.z - a.z);
      command.grenade = distance > BOT.grenadeMinRange && distance < BOT.grenadeMaxRange
        && !m.actors.some(friend => friend.team === a.team
          && Math.hypot(friend.x - enemy.x, friend.z - enemy.z) < BOT.grenadeFriendlyClearance);
      if (command.grenade) { command.pitch = 0.18; command.fire = false; }
    }
    return command;
  }
}
