import type { b3BodyDef, b3BodyId, b3HullData, b3MeshData, b3Quat, b3ShapeDef, b3ShapeId, b3Transform } from 'box3d.js/inline';
import { b3, CapsuleMover, type Position } from 'react-three-game/physics';
import type { ContactEventPayload, GameEvents } from 'react-three-game/viewer';
import { createPlatformSupport } from './platformSupport';
import { DEFAULT_AIR_ACCELERATION, type CharacterBody, type CharacterPhysics } from '../characterPhysics';

const GRAVITY = -9.81;
const STEP = 1 / 60;
const { b3_staticBody: STATIC, b3_dynamicBody: DYNAMIC, b3_kinematicBody: KINEMATIC } = b3.b3BodyType;
const UPRIGHT: b3Quat = [0, 0, 0, 1];
export const SOLID = BigInt(1), PLAYER = BigInt(2), SENSOR = BigInt(4);

type BodyOptions = Partial<b3BodyDef> & {
    nodeId?: string;
    object?: ContactEventPayload['sourceObject'];
    sensor?: boolean;
    ragdoll?: boolean;
    category?: bigint;
    sensorEnter?: string;
    sensorExit?: string;
    collisionEnter?: string;
    collisionExit?: string;
    density?: number;
    friction?: number;
    restitution?: number;
};
export type ColliderShape =
    | { type: 'box'; halfSize: Position }
    | { type: 'sphere'; radius: number }
    | { type: 'capsule'; radius: number; halfCylinder: number }
    | { type: 'hull'; hull: b3HullData }
    | { type: 'mesh'; mesh: b3MeshData };

type BodyInfo = Pick<BodyOptions, 'nodeId' | 'object' | 'ragdoll' | 'sensorEnter' | 'sensorExit' | 'collisionEnter' | 'collisionExit'> & {
    body: b3BodyId;
    shape: b3ShapeId;
    collider: ColliderShape | null;
};
type MoverContact = (shape: b3ShapeId, normal: Position, point: Position) => void;
const shapeKey = (shape: b3ShapeId) => `${shape.index1}:${shape.generation}`;

export class Box3DWorld implements CharacterPhysics {
    readonly world = b3.b3CreateWorld({ ...b3.b3DefaultWorldDef(), gravity: [0, GRAVITY, 0] });
    private readonly terrain = new Map<string, string | null>();
    private readonly shapeData = new Map<number, () => void>();
    private readonly bodies = new Map<number, BodyInfo>();
    private readonly nodes = new Map<string, b3BodyId>();
    private readonly shapes = new Map<string, BodyInfo>();
    private readonly retiredShapes = new Set<string>();
    private readonly targets = new Map<b3BodyId, b3Transform>();
    private readonly eventBuffer = b3.createEventsBuffer();
    private readonly sensorEvent = b3.createSensorTouchEvent();
    private readonly contactEvent = b3.createContactTouchEvent();
    constructor(private readonly events?: GameEvents) {}
    private clock = 0;
    private staticTreeDirty = false;
    active = true;
    terrainMetrics = { ready: false, active: 0, prepared: 0, updateMs: 0 };

    setTerrainStatus(id: string, status: string | null) { this.terrain.set(id, status); }
    removeTerrain(id: string) { this.terrain.delete(id); }
    status() {
        for (const status of this.terrain.values()) if (status) return status;
        return null;
    }

    private createBody(collider: ColliderShape, createShape: (body: b3BodyId, shape: b3ShapeDef) => b3ShapeId, {
        nodeId, object, ragdoll, sensor = false, category = sensor ? SENSOR : SOLID, sensorEnter, sensorExit, collisionEnter, collisionExit,
        density = 1000, friction = .5, restitution = 0, ...options
    }: BodyOptions) {
        const body = b3.b3CreateBody(this.world, { ...b3.b3DefaultBodyDef(), ...options });
        const shape = b3.b3DefaultShapeDef();
        shape.baseMaterial.friction = friction;
        shape.baseMaterial.restitution = restitution;
        shape.density = density;
        shape.filter.categoryBits = category;
        shape.isSensor = sensor;
        shape.enableSensorEvents = Boolean(this.events);
        shape.enableContactEvents = Boolean(collisionEnter || collisionExit);
        let shapeId: b3ShapeId;
        try { shapeId = createShape(body, shape); }
        catch (error) { b3.b3DestroyBody(body); throw error; }
        const info = { body, shape: shapeId, collider: category === PLAYER ? null : collider, nodeId, object, ragdoll, sensorEnter, sensorExit, collisionEnter, collisionExit };
        this.bodies.set(body.index1, info);
        this.shapes.set(shapeKey(shapeId), info);
        if (nodeId) this.nodes.set(nodeId, body);
        if (options.type === DYNAMIC && options.isAwake === false) b3.b3Body_SetAwake(body, false);
        if (!options.type || options.type === STATIC) this.staticTreeDirty = true;
        return body;
    }

    createBox(halfSize: Position, options: BodyOptions = {}) {
        return this.createBody({ type: 'box', halfSize: [...halfSize] }, (body, shape) => b3.b3CreateBoxShape(body, shape, ...halfSize), options);
    }

    createCapsule(radius: number, halfCylinder: number, options: BodyOptions) {
        return this.createBody({ type: 'capsule', radius, halfCylinder }, (body, shape) => b3.b3CreateCapsuleShape(body, shape,
            { center1: [0, -halfCylinder, 0], center2: [0, halfCylinder, 0], radius }), options);
    }

    createSphere(radius: number, options: BodyOptions) {
        return this.createBody({ type: 'sphere', radius }, (body, shape) => b3.b3CreateSphereShape(body, shape, { center: [0, 0, 0], radius }), options);
    }

    createConvex(hull: b3HullData | null, options: BodyOptions) {
        if (!hull) throw new Error('Box3D could not build the convex collider.');
        try {
            const body = this.createBody({ type: 'hull', hull }, (body, shape) => b3.b3CreateHullShape(body, shape, hull), options);
            this.shapeData.set(body.index1, () => b3.b3DestroyHull(hull));
            return body;
        } catch (error) { b3.b3DestroyHull(hull); throw error; }
    }

    createTerrain(positions: Float32Array, indices: Uint32Array, friction: number, options?: BodyOptions) {
        const mesh = b3.b3CreateMesh(positions, indices);
        if (!mesh) throw new Error('Box3D could not build the triangle collider.');
        try {
            const body = this.createBody({ type: 'mesh', mesh }, (body, shape) => b3.b3CreateMeshShape(body, shape, mesh, [1, 1, 1]), { ...options, friction });
            this.shapeData.set(body.index1, () => b3.b3DestroyMesh(mesh));
            return body;
        } catch (error) { b3.b3DestroyMesh(mesh); throw error; }
    }

    // The controller draws its own capsule only when the camera is outside it.
    colliders() { return this.bodies.values(); }

    getBody(nodeId: string) { return this.nodes.get(nodeId) ?? null; }
    bodyInfo(body: b3BodyId) { return this.bodies.get(body.index1); }
    setTarget(body: b3BodyId, pose: b3Transform) { this.targets.set(body, pose); }

    // Contacts return a fresh handle, while targets are keyed by the original body.
    renderTarget(body: b3BodyId) {
        const info = this.bodyInfo(body);
        return info && this.targets.get(info.body);
    }

    ray(origin: Position, translation: Position, accept: (body: b3BodyId) => boolean, maskBits = SOLID) {
        let hit: { body: b3BodyId; fraction: number } | null = null;
        b3.b3World_CastRay(this.world, origin, translation, { ...b3.b3DefaultQueryFilter(), maskBits },
            (shape: b3ShapeId, _point: Position, _normal: Position, fraction: number) => {
                const body = b3.b3Shape_GetBody(shape);
                if (!accept(body)) return -1;
                hit = { body, fraction };
                return fraction;
            });
        return hit as { body: b3BodyId; fraction: number } | null;
    }

    removeBody(body: b3BodyId) {
        if (!this.active || !b3.b3Body_IsValid(body)) return;
        if (b3.b3Body_GetType(body) === STATIC) this.staticTreeDirty = true;
        const info = this.bodies.get(body.index1);
        if (info) {
            const key = shapeKey(info.shape);
            if (this.events) this.retiredShapes.add(key);
            else this.shapes.delete(key);
            if (info.nodeId && this.nodes.get(info.nodeId) === body) this.nodes.delete(info.nodeId);
        }
        this.bodies.delete(body.index1);
        this.targets.delete(body);
        b3.b3DestroyBody(body);
        this.shapeData.get(body.index1)?.();
        this.shapeData.delete(body.index1);
    }

    step(delta: number) {
        if (this.status()) { this.clock = 0; return; }
        if (this.staticTreeDirty) {
            b3.b3World_RebuildStaticTree(this.world);
            this.staticTreeDirty = false;
        }
        this.clock += Math.min(delta, .1);
        const steps = Math.floor((this.clock + 1e-9) / STEP);
        if (!steps) return;
        // The target is sampled at render time. Include the fractional step when deriving
        // velocity so a frame spanning one or two ticks produces the same takeoff speed.
        for (const [body, target] of this.targets) b3.b3Body_SetTargetTransform(body, target, this.clock, true);
        for (let i = 0; i < steps; i++) {
            b3.b3World_Step(this.world, STEP, 4);
            if (this.events) this.publishEvents(this.events);
        }
        this.clock = Math.max(0, this.clock - steps * STEP);
    }

    private publishEvents(events: GameEvents) {
        const buffer = b3.getEvents(this.eventBuffer, this.world);
        const emit = (sourceId: b3ShapeId, targetId: b3ShapeId, type: 'sensorEnter' | 'sensorExit' | 'collisionEnter' | 'collisionExit') => {
            const source = this.shapes.get(shapeKey(sourceId));
            if (!source?.nodeId) return;
            const target = this.shapes.get(shapeKey(targetId));
            const names = { sensorEnter: 'sensor:enter', sensorExit: 'sensor:exit', collisionEnter: 'collision:enter', collisionExit: 'collision:exit' } as const;
            const payload: ContactEventPayload = {
                sourceEntityId: source.nodeId, sourceNodeId: source.nodeId, sourceObject: source.object,
                targetEntityId: target?.nodeId ?? null, targetNodeId: target?.nodeId ?? null, targetObject: target?.object,
            };
            events.emit(names[type], payload);
            if (source[type] && source[type] !== names[type]) events.emit(source[type], payload);
        };
        for (let i = 0; i < b3.getNumSensorBeginEvents(buffer); i++) {
            const hit = b3.getSensorBeginEventAt(this.sensorEvent, buffer, i);
            emit(hit.sensorShapeId, hit.visitorShapeId, 'sensorEnter');
        }
        for (let i = 0; i < b3.getNumSensorEndEvents(buffer); i++) {
            const hit = b3.getSensorEndEventAt(this.sensorEvent, buffer, i);
            emit(hit.sensorShapeId, hit.visitorShapeId, 'sensorExit');
        }
        for (let i = 0; i < b3.getNumContactBeginEvents(buffer); i++) {
            const hit = b3.getContactBeginEventAt(this.contactEvent, buffer, i);
            emit(hit.shapeIdA, hit.shapeIdB, 'collisionEnter');
            emit(hit.shapeIdB, hit.shapeIdA, 'collisionEnter');
        }
        for (let i = 0; i < b3.getNumContactEndEvents(buffer); i++) {
            const hit = b3.getContactEndEventAt(this.contactEvent, buffer, i);
            emit(hit.shapeIdA, hit.shapeIdB, 'collisionExit');
            emit(hit.shapeIdB, hit.shapeIdA, 'collisionExit');
        }
        for (const key of this.retiredShapes) this.shapes.delete(key);
        this.retiredShapes.clear();
    }

    dispose() {
        if (!this.active) return;
        this.active = false;
        b3.b3DestroyWorld(this.world);
        this.shapeData.forEach(release => release());
        this.shapeData.clear();
        b3.destroyEventsBuffer(this.eventBuffer);
        this.nodes.clear();
        this.bodies.clear();
        this.shapes.clear();
        this.targets.clear();
        this.retiredShapes.clear();
        this.terrain.clear();
    }

    createMover(radius: number, pushForce: number) {
        const mover = new CapsuleMover(this.world, radius);
        const pushes = new Map<number, { body: b3BodyId; point: Position; normal: Position; speed: number }>();
        const bodyVelocity: Position = [0, 0, 0];
        return (feet: Position, height: number, velocity: Position, dt: number, onContact?: MoverContact) => {
            pushes.clear();
            const [x, , z] = velocity;
            const collectPush: MoverContact = (shape, normal, point) => {
                onContact?.(shape, normal, point);
                const speed = -(x * normal[0] + z * normal[2]);
                if (pushForce <= 0 || speed <= 0 || Math.abs(normal[1]) > .65) return;
                const body = b3.b3Shape_GetBody(shape);
                if (b3.b3Body_GetType(body) !== DYNAMIC || (pushes.get(body.index1)?.speed ?? 0) >= speed) return;
                pushes.set(body.index1, { body, point, normal, speed });
            };
            const motion = mover.move(feet, height, velocity, dt, undefined, pushForce > 0 || onContact ? collectPush : undefined);
            for (const { body, point, normal, speed } of pushes.values()) {
                b3.b3Body_GetWorldPointVelocity(bodyVelocity, body, point);
                const closingSpeed = speed + bodyVelocity[0] * normal[0] + bodyVelocity[2] * normal[2];
                const impulse = Math.min(pushForce * dt, b3.b3Body_GetMass(body) * closingSpeed);
                if (impulse > 0) b3.b3Body_ApplyLinearImpulse(body, [-normal[0] * impulse, 0, -normal[2] * impulse], point, true);
            }
            return motion;
        };
    }

    createCharacter(center: Position, radius: number, height: number, pushForce: number): CharacterBody {
        const move = this.createMover(radius, pushForce);
        const support = createPlatformSupport();
        const platformVelocity: Position = [0, 0, 0];
        const planarVelocity: Position = [0, 0, 0];
        let floor: b3BodyId | null = null;
        const findFloor: MoverContact = (shape, normal) => {
            if (normal[1] > .65) floor = b3.b3Shape_GetBody(shape);
        };
        const world = this;
        const halfHeight = height / 2;
        const body = pushForce > 0 ? this.createCapsule(radius, halfHeight - radius, {
            position: center, type: KINEMATIC, category: PLAYER, friction: 0,
        }) : null;
        let feet: Position = [center[0], center[1] - halfHeight, center[2]];
        let grounded = false;
        let vy = 0;
        let launchSpeed = 0;
        const query = { ...b3.b3DefaultQueryFilter(), maskBits: SOLID };
        return {
            position: center,
            get renderPosition() {
                const target = support.body && world.renderTarget(support.body);
                return target ? support.project(center, target) : center;
            },
            planarVelocity,
            get jumpProgress() {
                // Hold the landing pose on long drops and follow early impacts.
                if (grounded || launchSpeed <= 0) return null;
                return Math.min(1, (1 - vy / launchSpeed) / 2);
            },
            step: (x, z, jumpSpeed, dt, airAcceleration = DEFAULT_AIR_ACCELERATION) => {
                const carry = support.carry(feet);
                let [vx, , vz] = planarVelocity;
                if (grounded) {
                    launchSpeed = jumpSpeed;
                    vy = jumpSpeed;
                }
                if (grounded && (!jumpSpeed || (vx === 0 && vz === 0))) {
                    // Keep ground controls immediate, including moving and jumping together from rest.
                    vx = x;
                    vz = z;
                } else if (x || z) {
                    // Coast without input. Releasing sprint alone shouldn't brake an airborne body.
                    const scale = Math.max(1, Math.hypot(vx, vz) / Math.hypot(x, z));
                    const dx = x * scale - vx, dz = z * scale - vz;
                    const change = Math.hypot(dx, dz);
                    if (change > 0) {
                        const fraction = Math.min(1, Math.max(0, airAcceleration) * dt / change);
                        vx += dx * fraction;
                        vz += dz * fraction;
                    }
                }
                const jumping = grounded && jumpSpeed > 0;
                if (jumping && support.body) {
                    b3.b3Body_GetWorldPointVelocity(platformVelocity, support.body, feet);
                    vx += platformVelocity[0];
                    vy += platformVelocity[1];
                    vz += platformVelocity[2];
                }
                vy += GRAVITY * dt;
                floor = null;
                const motion = move(feet, height, [vx, vy, vz], dt, findFloor);
                const moved = carry.lengthSq() > 0 || motion.position.some((value, i) => value !== feet[i]);
                feet = motion.position;
                // Carry the slide along a wall, never the velocity into it.
                planarVelocity[0] = motion.velocity[0];
                planarVelocity[2] = motion.velocity[2];
                // A slope can redirect horizontal movement upward. Keep only jump or fall velocity.
                vy = vy > 0
                    ? Math.max(0, Math.min(vy, motion.velocity[1]))
                    : Math.min(0, Math.max(vy, motion.velocity[1]));
                grounded = !jumping && motion.grounded;
                support.capture(grounded ? floor : null);
                center[0] = feet[0];
                center[1] = feet[1] + halfHeight;
                center[2] = feet[2];
                if (body && moved) b3.b3Body_SetTransform(body, center, UPRIGHT);
            },
            cameraDistance: (origin, direction, distance) => {
                const [x, y, z] = direction;
                const hit = b3.b3World_CastRayClosest(this.world, origin, [x * distance, y * distance, z * distance], query);
                return hit.hit ? hit.fraction * distance : distance;
            },
            dispose: () => { if (body) this.removeBody(body); },
        };
    }

}
