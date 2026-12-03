import { ColliderWorld, type Position as Vec } from "react-three-game/physics";
import type { WorldBox } from "react-three-game/core";

export class PhysicsWorld<T extends WorldBox = WorldBox> extends ColliderWorld<T> {
  constructor(boxes: readonly T[], rooms: readonly WorldBox[] = []) {
    super(boxes, { radius: 0.36, volumes: rooms, sphereRadii: [0.42, 0.25] });
  }
  roomAt(point: Vec) { return this.volumeAt(point); }
  /** Gameplay owns ballistic velocity and restitution; native sphere casts find impacts. */
  projectile(origin: Vec, velocity: Vec, dt: number) {
    const position: Vec = [...origin], next: Vec = [...velocity];
    let remaining = dt;
    for (let bounce = 0; bounce < 4 && remaining > 1e-6; bounce++) {
      const delta = next.map(v => v * remaining) as Vec;
      const { fraction, normal } = this.castSphere(position, 0.09, delta);
      for (let i = 0; i < 3; i++) position[i] += delta[i] * fraction;
      if (!normal) break;
      const n: Vec = normal;
      const speed = next.reduce((sum, v, i) => sum + v * n[i], 0);
      for (let i = 0; i < 3; i++) { position[i] += n[i] * 0.0001; if (speed < 0) next[i] -= 1.45 * speed * n[i]; }
      if (n[1] > 0.65) { next[0] *= Math.exp(-dt * 5); next[2] *= Math.exp(-dt * 5); }
      remaining *= 1 - fraction;
    }
    return { position, velocity: next };
  }
}
