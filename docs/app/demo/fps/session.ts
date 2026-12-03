/** Client sessions and the single-player loopback host. Replays never invoke authority. */
import { connectLocalMatch, type TickProfile } from "./fakeserver/authority";
import { DEATH_DURATION, KILLCAM_LOOKBACK } from "./shared/tuning";
import { idleCommand, STEP, copySnapshot, emptySnapshot, type Command, type MatchSnapshot } from "./shared/protocol";

import { PredictedSession, type ClientSession } from "./prediction";
export type { ClientSession } from "./prediction";

export class LocalSession extends PredictedSession {
  constructor(seed = 317, saveFrame?: (frame: MatchSnapshot) => void, viewActorId = 0, profile?: TickProfile, recordInput?: (command: Command) => void) {
    super(connectLocalMatch(seed, viewActorId, saveFrame, profile, recordInput), viewActorId);
  }
}

/** Version the authored world as well as the snapshot schema. No AI or RNG replay required. */
export const RECORDING_WORLD = "relay-yard-v2";
export type MatchRecording = { version: 1; world: typeof RECORDING_WORLD; step: number; frames: MatchSnapshot[] };
export const createRecording = (): MatchRecording => ({ version: 1, world: RECORDING_WORLD, step: STEP, frames: [] });

/** Plays saved authoritative results through the existing scene-facing interface.
 * A streaming/file sink can replace the in-memory recording without touching rules.
 * No seeking yet: sequential playback preserves animation and event cursors.
 */
export class ReplaySession implements ClientSession {
  readonly predictLook = false;
  readonly state = emptySnapshot();
  readonly previous = emptySnapshot();
  alpha = 1;
  private index = 0;
  private accumulator = 0;
  private readonly frames: MatchSnapshot[];
  constructor(recording: MatchRecording) {
    if (recording.version !== 1 || recording.world !== RECORDING_WORLD || recording.step !== STEP || !recording.frames.length)
      throw new Error("Unsupported or empty match recording");
    recording.frames.forEach((frame, i) => {
      if (frame.version !== 4 || !Number.isSafeInteger(frame.tick) || (i > 0 && frame.tick !== recording.frames[i - 1].tick + 1))
        throw new Error("Recording must contain contiguous version 4 authority frames");
    });
    this.frames = recording.frames.map(frame => copySnapshot(frame, emptySnapshot(), frame.acknowledged));
    copySnapshot(this.frames[0], this.state, this.frames[0].acknowledged); copySnapshot(this.state, this.previous, this.state.acknowledged);
  }
  get finished() { return this.index === this.frames.length - 1; }
  advance(dt: number, _input: Command, playing: boolean) {
    if (!playing || this.finished) { this.alpha = 1; this.accumulator = 0; return; }
    if (!Number.isFinite(dt) || dt < 0) return;
    // Less than the 120 ms shot window: rendering cannot skip a recorded shot.
    // Slow playback under a long stall is preferable to dropping replay events.
    this.accumulator += Math.min(dt, 0.1);
    while (this.accumulator >= STEP && !this.finished) {
      copySnapshot(this.state, this.previous, this.state.acknowledged);
      const frame = this.frames[++this.index];
      copySnapshot(frame, this.state, frame.acknowledged);
      this.accumulator -= STEP;
    }
    this.alpha = this.finished ? 1 : this.accumulator / STEP;
  }
}


export type SessionRecording = MatchRecording & {
  seed: number; playerId: number; viewActorId: number; commands: Command[];
};

const killcamTicks = Math.round(KILLCAM_LOOKBACK / STEP);
const aftermathTicks = Math.round(DEATH_DURATION / STEP);

/** Local client presentation switches timelines; the live authority never rewinds. */
export class KillcamSession implements ClientSession {
  readonly state = emptySnapshot();
  readonly previous = emptySnapshot();
  readonly #live: LocalSession;
  private readonly frames: MatchSnapshot[] = [];
  private replay: ReplaySession | null = null;
  private readonly commands: Command[] = [];
  private respawnRequested = false;
  get awaitingRespawn() { return this.replay?.finished === true; }
  requestRespawn() {
    if (this.awaitingRespawn && this.liveState.winner === null) this.respawnRequested = true;
  }
  private deathFrame: number | null = null;
  private finalHoldTime = 0;
  private readonly finalHold: MatchSnapshot[] = [];
  private deaths = 0;
  private killer = 0;
  private readonly neutral = idleCommand();
  viewEpoch = 0;
  alpha = 1;
  constructor(readonly seed = 317, readonly playerId = 0, profile?: TickProfile) {
    this.#live = new LocalSession(seed, frame => {
      this.frames.push(frame);
    }, playerId, profile, command => this.commands.push(command));
    copySnapshot(this.#live.state, this.state); copySnapshot(this.state, this.previous);
  }
  /** Capture a stable boundary while the live authority continues ticking. */
  fullRecording(): SessionRecording {
    return { ...createRecording(), seed: this.seed, playerId: this.playerId, viewActorId: this.playerId,
      frames: this.frames.slice(), commands: this.commands.slice() };
  }
  get liveState() { return this.#live.state; }
  get killcam() { return this.replay !== null; }
  get viewActorId() { return this.replay ? this.killer : this.playerId; }
  get showingDeath() { return this.deathFrame !== null; }
  get predictLook() { return !this.replay && !this.showingDeath; }
  advance(dt: number, input: Command, playing: boolean, maxFrameDelta = 0.1) {
    if (!Number.isFinite(dt) || dt < 0) return;
    const liveActor = this.#live.state.actors.find(actor => actor.id === this.playerId)!;
    const wasDead = liveActor.hp <= 0;
    const matchWasOver = this.liveState.winner !== null;
    this.neutral.yaw = liveActor.yaw; this.neutral.pitch = liveActor.pitch;
    this.neutral.respawn = this.respawnRequested;
    this.#live.advance(dt, this.replay || liveActor.hp <= 0 ? this.neutral : input, playing, Math.min(0.1, maxFrameDelta));
    const player = this.#live.state.actors.find(actor => actor.id === this.playerId)!;
    if (wasDead && player.hp > 0) {
      this.respawnRequested = false;
      this.replay = null;
      this.viewEpoch++;
      Object.assign(input, idleCommand(), { yaw: player.yaw, pitch: player.pitch });
    }
    if (player.deaths > this.deaths) {
      this.deaths = player.deaths;
      // A render frame may contain several authority ticks after the lethal tick.
      let end = this.frames.length - 1;
      while (end > 0 && this.frames[end - 1].actors[this.playerId].deaths === player.deaths) end--;
      this.deathFrame = end;
      this.killer = player.lastKiller >= 0 ? player.lastKiller : this.playerId;
    }
    if (this.deathFrame !== null) {
      const last = this.deathFrame + aftermathTicks;
      // A match-ending kill freezes authority. Finish only the presentation of the fall,
      // keeping the full recording and its command stream at the real final tick.
      if (matchWasOver && playing) {
        this.finalHoldTime += Math.min(dt, 0.1);
        while (this.finalHoldTime >= STEP && this.frames.length + this.finalHold.length <= last) {
          const prev = this.finalHold.at(-1) ?? this.frames[this.frames.length - 1];
          const frame = copySnapshot(prev, emptySnapshot(), prev.acknowledged);
          frame.tick++;
          for (const actor of frame.actors) if (actor.hp <= 0) actor.respawn = Math.max(0, actor.respawn - STEP);
          frame.shots.length = frame.explosions.length = 0;
          this.finalHold.push(frame);
          this.finalHoldTime -= STEP;
        }
      }
      if (this.frames.length + this.finalHold.length > last) {
        const frames = this.frames.slice(Math.max(0, this.deathFrame - killcamTicks), last + 1).concat(this.finalHold);
        this.replay = new ReplaySession({ ...createRecording(), frames });
        this.deathFrame = null;
        this.finalHold.length = 0;
        this.finalHoldTime = 0;
        this.viewEpoch++;
      }
    } else {
      this.replay?.advance(dt, this.neutral, playing);
    }
    const view = this.replay ?? this.#live;
    const current = this.finalHold.at(-1) ?? view.state;
    const previous = this.finalHold.at(-2) ?? (this.finalHold.length ? view.state : view.previous);
    copySnapshot(current, this.state, current.acknowledged);
    copySnapshot(previous, this.previous, previous.acknowledged);
    this.alpha = view.alpha;
  }
}
