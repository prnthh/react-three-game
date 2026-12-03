import { stepMovement } from "./shared/movement";
import { advanceGait, copyCommand, copySnapshot, emptySnapshot, idleCommand, STEP,
  type Command, type CommandPacket, type MatchConnection, type MatchSnapshot } from "./shared/protocol";

/** Scene-facing contract; a network client can supply this without exposing its authority. */
export interface ClientSession {
  readonly state: MatchSnapshot;
  readonly previous: MatchSnapshot;
  readonly alpha: number;
  readonly predictLook?: boolean;
  readonly viewActorId?: number;
  readonly viewEpoch?: number;
  advance(dt: number, input: Command, playing: boolean, maxFrameDelta?: number): void;
}

/** Rebuild only local movement from acknowledged authority state and outstanding inputs. */
export class PredictedSession implements ClientSession {
  readonly predictLook = true;
  private readonly incoming = emptySnapshot();
  private pending: CommandPacket[] = [];
  private lostThrough = -1;
  readonly state = emptySnapshot();
  readonly previous = emptySnapshot();
  alpha = 1;
  droppedTime = 0;
  private accumulator = 0;
  private sequence = 0;
  constructor(private readonly connection: MatchConnection, readonly viewActorId = 0) {
    this.connection.readSnapshot(this.state);
    this.sequence = this.state.acknowledged + 1;
    copySnapshot(this.state, this.previous, this.state.acknowledged);
  }
  private player() {
    return this.state.actors.find(actor => actor.id === this.viewActorId)!;
  }
  private predict(command: Command) {
    const actor = this.player();
    if (actor.hp <= 0) return;
    stepMovement(actor, command, STEP);
    if (actor.grounded) advanceGait(actor.gait, actor.speed, STEP);
  }
  private exchange(packet: CommandPacket) {
    this.pending.push(packet);
    // Bound the replay window during disconnection. Resume from a complete authority baseline.
    if (this.pending.length > 120) this.lostThrough = this.pending.shift()!.sequence;
    this.connection.exchange(packet, this.incoming);
    if (this.incoming.tick > this.state.tick && this.incoming.acknowledged >= this.state.acknowledged) {
      const previousPlayer = this.player();
      const incomingPlayer = this.incoming.actors.find(actor => actor.id === this.viewActorId)!;
      const lifeChanged = previousPlayer.deaths !== incomingPlayer.deaths || (previousPlayer.hp <= 0 && incomingPlayer.hp > 0);
      copySnapshot(this.incoming, this.state, this.incoming.acknowledged);
      if (lifeChanged) this.pending.length = 0;
      else {
        const firstPending = this.pending.findIndex(p => p.sequence > this.state.acknowledged);
        this.pending.splice(0, firstPending < 0 ? this.pending.length : firstPending);
      }
      if (this.state.acknowledged >= this.lostThrough && this.state.winner === null) {
        for (const pending of this.pending) this.predict(pending.command);
      }
    } else if (this.state.acknowledged >= this.lostThrough) {
      this.predict(packet.command);
    }
  }
  advance(dt: number, input: Command, playing: boolean, maxFrameDelta = 0.1) {
    if (!playing || this.state.winner !== null) {
      this.accumulator = 0; this.alpha = 1; return;
    }
    if (!Number.isFinite(dt) || dt < 0) return;
    const budget = Math.min(0.25, Math.max(STEP, Number.isFinite(maxFrameDelta) ? maxFrameDelta : 0.1));
    this.droppedTime += Math.max(0, dt - budget);
    this.accumulator += Math.min(dt, budget);
    while (this.accumulator >= STEP && this.state.winner === null) {
      copySnapshot(this.state, this.previous, this.state.acknowledged);
      const command = idleCommand();
      if (!copyCommand(input, command)) Object.assign(command, { yaw: this.player().yaw, pitch: this.player().pitch });
      const packet = { sequence: this.sequence++, command };
      this.exchange(packet);
      const player = this.player();
      if (this.previous.actors.find(actor => actor.id === this.viewActorId)!.hp <= 0 && player.hp > 0) {
        // Reset before the next catch-up tick can submit pre-death look/actions.
        Object.assign(input, idleCommand(), { yaw: player.yaw, pitch: player.pitch });
      }
      input.jump = input.reload = input.grenade = false;
      this.accumulator -= STEP;
    }
    this.alpha = this.state.winner === null ? this.accumulator / STEP : 1;
  }
}
