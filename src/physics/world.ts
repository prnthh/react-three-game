import { type b3HullData, type b3MeshData, type b3ShapeId } from 'box3d.js/inline';
import { b3, capsule, StaticCollisionWorld } from "./box3d.js";
import type { WorldBox, WorldMeshCollider } from '../core/collision.js';

type Vec = [number, number, number];

const solidFilter = { ...b3.b3DefaultQueryFilter(), maskBits: BigInt(1) };
const roomFilter = { ...b3.b3DefaultQueryFilter(), maskBits: BigInt(2) };
const accept = () => true;
/** Compiled static solids and query volumes, independent of actor and replay state. */
export class ColliderWorld<T extends WorldBox = WorldBox> extends StaticCollisionWorld {
  private hulls: b3HullData[] = [];
  private meshes: b3MeshData[] = [];
  private solids = new Map<number, T>();
  private rooms = new Map<number, number>();
  private hitSpheres = new Map<number, b3ShapeId>();
  private disposed = false;
  constructor(boxes: readonly T[], { radius = 0.36, volumes = [], sphereRadii = [] }: {
    radius?: number; volumes?: readonly WorldBox[]; sphereRadii?: readonly number[];
  } = {}) {
    super(radius);
    try {
      boxes.forEach(box => this.solids.set(this.addSolid(box, BigInt(1)).index1, box));
      volumes.forEach((room, index) => this.rooms.set(this.addHull(room, BigInt(2)).index1, index));
      // Fixed local-space hit volumes. They never participate in world queries.
      const body = sphereRadii.length ? b3.b3CreateBody(this.world, b3.b3DefaultBodyDef()) : null;
      const shape = b3.b3DefaultShapeDef(); shape.filter.categoryBits = BigInt(4);
      for (const radius of sphereRadii) this.hitSpheres.set(radius,
        b3.b3CreateSphereShape(body!, shape, { center: [0, 0, 0], radius }));
      b3.b3World_RebuildStaticTree(this.world);
    } catch (error) { this.dispose(); throw error; }
  }
  private addSolid(box: WorldBox | WorldMeshCollider, categoryBits: bigint) {
    if (!('shape' in box) || box.shape === 'convex') return this.addHull(box, categoryBits);
    const mesh = b3.b3CreateMesh(new Float32Array(box.vertices.flat()), new Uint32Array(box.indices));
    if (!mesh) throw new Error('Box3D could not build the authored collision mesh');
    this.meshes.push(mesh);
    const body = b3.b3DefaultBodyDef(); body.position = box.p;
    const shape = b3.b3DefaultShapeDef(); shape.filter.categoryBits = categoryBits;
    return b3.b3CreateMeshShape(b3.b3CreateBody(this.world, body), shape, mesh, [1, 1, 1]);
  }
  private addHull(box: WorldBox, categoryBits: bigint) {
    const hull = b3.b3CreateHull(new Float32Array(box.vertices.flat()));
    if (!hull) throw new Error('Box3D could not build the authored collider hull');
    this.hulls.push(hull);
    const body = b3.b3DefaultBodyDef(); body.position = box.p;
    const shape = b3.b3DefaultShapeDef(); shape.filter.categoryBits = categoryBits;
    return b3.b3CreateHullShape(b3.b3CreateBody(this.world, body), shape, hull);
  }
  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    super.dispose();
    this.hulls.forEach(hull => b3.b3DestroyHull(hull));
    this.hulls.length = 0;
    this.meshes.forEach(mesh => b3.b3DestroyMesh(mesh));
    this.meshes.length = 0;
  }
  ray(origin: Vec, direction: Vec, max = 100, hit?: { block?: T; normal?: Vec }) {
    if (hit) { hit.block = undefined; hit.normal = undefined; }
    if (max <= 0) return max;
    const result = b3.b3World_CastRayClosest(this.world, origin, direction.map(v => v * max) as Vec, solidFilter);
    if (!result.hit) return max;
    if (hit) { hit.block = this.solids.get(result.shapeId.index1); hit.normal = [...result.normal]; }
    return result.fraction * max;
  }
  hitSphere(origin: Vec, direction: Vec, center: Vec, radius: number, max: number, hit?: { normal?: Vec }) {
    const sphere = this.hitSpheres.get(radius);
    if (!sphere) throw new Error(`Missing query sphere for radius ${radius}`);
    const result = b3.b3Shape_RayCast(sphere, origin.map((v, i) => v - center[i]) as Vec,
      direction.map(v => v * max) as Vec);
    if (hit && result.hit && result.fraction < 1) hit.normal = [...result.normal];
    return result.hit ? result.fraction * max : max;
  }
  volumeAt(point: Vec) {
    let room = -1;
    b3.b3World_OverlapShape(this.world, point, [0, 0, 0], 0, roomFilter, (id: b3ShapeId) => {
      const index = this.rooms.get(id.index1);
      if (index !== undefined && (room < 0 || index < room)) room = index;
      return true;
    });
    return room;
  }
  blocked(origin: Vec, height = 1.8, radius = this.radius) {
    let blocked = false;
    // Keep resting floor contact outside the clearance probe.
    const points = [0, radius + 0.02, 0, 0, Math.max(radius + 0.02, height - radius), 0];
    b3.b3World_OverlapShape(this.world, origin, points, radius - 0.005, solidFilter, () => { blocked = true; return false; });
    return blocked;
  }
  walkable(origin: Vec, destination: Vec, height = 1.8) {
    if (this.blocked(origin, height, 0.4)) return false;
    const mover = capsule(height, 0.4);
    return b3.b3World_CastMover(this.world, origin, mover, destination.map((v, i) => v - origin[i]) as Vec, solidFilter, accept) >= 1;
  }
  castSphere(origin: Vec, radius: number, delta: Vec): { fraction: number; normal: Vec | null } {
    let fraction = 1, normal: Vec | null = null;
    b3.b3World_CastShape(this.world, origin, [0, 0, 0], radius, delta, solidFilter,
      (_id: b3ShapeId, _point: Vec, n: Vec, t: number) => {
        if (t <= fraction) { fraction = t; normal = [...n]; }
        return t;
      });
    return { fraction, normal };
  }
}
