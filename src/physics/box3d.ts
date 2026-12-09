import Box3D, { type b3Capsule, type b3CollisionPlane, type b3ShapeId, type b3WorldId, type PlaneResultBuffer } from 'box3d.js/inline';

export const b3 = await Box3D();
export type Position = [number, number, number];
// Box3D's plane solver permits 5mm of penetration; keep that inside the collision skin.
const SKIN = 0.005;
const filter = { ...b3.b3DefaultQueryFilter(), maskBits: BigInt(1) };
const acceptShape = () => true;
export function capsule(height: number, radius: number, margin = 0): b3Capsule {
    return { center1: [0, radius, 0], center2: [0, Math.max(radius, height - radius), 0], radius: radius + SKIN + margin };
}
type Contact = (shape: b3ShapeId, normal: Position, point: Position) => void;

/** Capsule queries against the supplied Box3D world. Positions are at the feet. */
export class CapsuleMover {
    private readonly planeResult = b3.createPlaneResult();
    constructor(protected readonly world: b3WorldId, protected readonly radius: number) {}
    private contacts(position: Position, mover: b3Capsule, onContact?: Contact): b3CollisionPlane[] {
        const planes: b3CollisionPlane[] = [];
        const result = this.planeResult;
        b3.b3World_CollideMover(this.world, position, mover, filter, (shape: b3ShapeId, buffer: PlaneResultBuffer) => {
            for (let i = 0; i < buffer.count; i++) {
                b3.getPlaneResultAt(result, buffer, i);
                const normal: Position = [...result.plane.normal];
                planes.push({ plane: { normal, offset: result.plane.offset },
                    pushLimit: 1e10, push: 1, clipVelocity: true });
                if (onContact) {
                    const [x, y, z] = result.point;
                    onContact(shape, normal, [position[0] + x, position[1] + y, position[2] + z]);
                }
            }
            return true;
        });
        return planes;
    }
    canStand(position: Position, height: number) {
        let clear = true;
        b3.b3World_CastShape(this.world, position, [0, 1 - this.radius, 0], this.radius,
            [0, height - 1, 0], filter, (_shape: unknown, _point: Position, _normal: Position, fraction: number) => {
                if (fraction < 1) clear = false;
                return fraction;
            });
        return clear;
    }
    wallAt(position: Position, height: number, preferred: [number, number] | null = null): [number, number] | null {
        let wall: [number, number] | null = null;
        // Wall probes only need a normal, not allocated solver planes for every contact.
        b3.b3World_CollideMover(this.world, position, capsule(height, this.radius, 0.08), filter, (_shape: unknown, buffer: PlaneResultBuffer) => {
            for (let i = 0; i < buffer.count; i++) {
                const { plane: { normal: [nx, ny, nz] } } = b3.getPlaneResultAt(this.planeResult, buffer, i);
                if (Math.abs(ny) >= 1e-4) continue;
                if (!preferred || preferred[0] * nx + preferred[1] * nz > 0.9999) {
                    wall = [nx, nz];
                    return false;
                }
                if (!wall) wall = [nx, nz];
            }
            return true;
        });
        return wall;
    }
    /** Sweep the whole capsule along its 3D velocity, then solve the remaining motion at contact. */
    move(origin: Position, height: number, initialVelocity: Position, deltaTime: number,
        onWall?: (normal: [number, number], velocity: Position) => Position,
        onContact?: Contact) {
        let position: Position = [...origin], velocity: Position = [...initialVelocity];
        const mover = capsule(height, this.radius);
        let remaining = deltaTime;
        for (let iteration = 0; iteration < 8 && remaining > 1e-8; iteration++) {
            const planes = this.contacts(position, mover, onContact);
            for (const { plane } of planes) {
                const [nx, ny, nz] = plane.normal;
                if (onWall && Math.abs(ny) < 1e-4 && velocity[0] * nx + velocity[2] * nz < -1e-6) {
                    velocity = onWall([nx, nz], velocity);
                }
            }
            const desired = velocity.map(v => v * remaining) as Position;
            const delta = planes.length ? b3.b3SolvePlanes(desired, planes).delta : desired;
            const fraction = b3.b3World_CastMover(this.world, position, mover, delta, filter, acceptShape);
            position = position.map((v, i) => v + delta[i] * fraction) as Position;
            remaining *= 1 - fraction;
            if (remaining < 1e-8 || Math.hypot(...delta) < 1e-7) break;
        }
        mover.radius += 0.001;
        const contacts = this.contacts(position, mover, onContact);
        if (contacts.length) velocity = b3.b3ClipVector(velocity, contacts);
        const grounded = contacts.some(({ plane: { normal } }) => normal[1] > 0.65
            && initialVelocity.reduce((dot, v, i) => dot + v * normal[i], 0) <= 1e-5);
        return { position, velocity, grounded };
    }
}

/** Owns the static query world used by Parkour and FPS. */
export class StaticCollisionWorld extends CapsuleMover {
    constructor(radius: number) {
        super(b3.b3CreateWorld(b3.b3DefaultWorldDef()), radius);
    }
    protected addBox(center: Position, halfSize: Position, rotation: [number, number, number, number] = [0, 0, 0, 1]) {
        const body = b3.b3DefaultBodyDef();
        body.position = center;
        body.rotation = rotation;
        b3.b3CreateBoxShape(b3.b3CreateBody(this.world, body), b3.b3DefaultShapeDef(), ...halfSize);
    }
    dispose() { b3.b3DestroyWorld(this.world); }
}
