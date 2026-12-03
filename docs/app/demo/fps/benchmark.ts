import { LocalSession, RECORDING_WORLD, type SessionRecording } from "./session";
import { copyCommand, idleCommand, STEP, type Command } from "./shared/protocol";

import type { FrameSample } from "../../components/FrameSampler";

export type RunStats = {
  fps: number; ticks: number; frames: number; frameP95: number; slowFrames: number;
  cpuP95?: number; gpuP95?: number; sessionP95: number; controllersMean: number; rulesMean: number;
};

function p95(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0;
}

type InputTape = Pick<SessionRecording, "seed" | "playerId" | "commands">;

export function readInputTape(text: string): InputTape {
  const doc = JSON.parse(text);
  if (doc?.version !== 1 || doc.world !== RECORDING_WORLD || doc.step !== STEP ||
      !Number.isSafeInteger(doc.seed) || !Number.isInteger(doc.playerId) || doc.playerId < 0 || doc.playerId > 7 ||
      !Array.isArray(doc.commands) || !doc.commands.length || doc.frames?.[0]?.tick !== 0 ||
      doc.frames?.at(-1)?.tick !== doc.commands.length)
    throw new Error("Choose a full Relay Yard session saved with Y.");
  const commands = doc.commands.map((value: Command) => {
    const command = idleCommand();
    if (!copyCommand(value, command)) throw new Error("The recording contains an invalid input.");
    return command;
  });
  return { seed: doc.seed, playerId: doc.playerId, commands };
}

/** Run the full seeded match for each input tape. Device frame rate only controls presentation. */
export class BenchmarkSession {
  private readonly simulation: LocalSession;
  get state() { return this.simulation.state; }
  get previous() { return this.simulation.previous; }
  readonly predictLook = false;
  readonly killcam = false;
  alpha = 1;
  get viewActorId() { return this.clip.playerId; }
  get currentFps() {
    const recent = this.intervals.slice(-30);
    return recent.length ? recent.length * 1000 / recent.reduce((a, b) => a + b, 0) : 0;
  }
  private intervals: number[] = [];
  private costs: number[] = [];
  private renderCpu: number[] = [];
  private renderGpu: number[] = [];
  sampleRender(sample: FrameSample) {
    if (this.firstFrame || this.finished) return;
    this.renderCpu.push(sample.cpu);
    if (Number.isFinite(sample.gpu)) this.renderGpu.push(sample.gpu!);
  }
  private elapsed = 0;
  private firstFrame = true;
  private totals: { controllers: number; rules: number };
  constructor(readonly clip: InputTape) {
    this.totals = { controllers: 0, rules: 0 };
    this.simulation = new LocalSession(clip.seed, undefined, clip.playerId, (controllers, rules) => {
      this.totals.controllers += controllers;
      this.totals.rules += rules;
    });
  }
  get finished() { return this.simulation.state.tick >= this.clip.commands.length || this.state.winner !== null; }
  private tick() {
    this.simulation.advance(STEP, { ...this.clip.commands[this.simulation.state.tick] }, true);
  }
  advance(dt: number, _input: Command, playing: boolean) {
    if (!playing || this.finished || !Number.isFinite(dt) || dt <= 0) return;
    // Skip the transition from menu to game in frame pacing statistics.
    if (!this.firstFrame) this.intervals.push(dt * 1000);
    this.firstFrame = false;
    const start = performance.now();
    this.elapsed += Math.min(dt, 0.1);
    while (this.elapsed >= STEP && !this.finished) {
      this.tick();
      this.elapsed -= STEP;
    }
    this.alpha = Math.min(1, this.elapsed / STEP);
    this.costs.push(performance.now() - start);
  }
  stats(): RunStats {
    const ticks = this.state.tick;
    const totalMs = this.intervals.reduce((sum, ms) => sum + ms, 0);
    return { fps: totalMs ? this.intervals.length * 1000 / totalMs : 0, ticks, frames: this.intervals.length, frameP95: p95(this.intervals),
      slowFrames: this.intervals.filter(ms => ms > 17.2).length,
      cpuP95: this.renderCpu.length ? p95(this.renderCpu) : undefined,
      gpuP95: this.renderGpu.length ? p95(this.renderGpu) : undefined,
      sessionP95: p95(this.costs), controllersMean: this.totals.controllers / Math.max(1, ticks),
      rulesMean: this.totals.rules / Math.max(1, ticks) };
  }
}
