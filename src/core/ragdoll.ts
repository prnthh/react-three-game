type Vec3 = [number, number, number];
const RAGDOLL_DENSITY = 1000;

export enum RagdollBodyPart {
    UpperBody = 0,
    Head = 1,
    UpperLeftArm = 2,
    LowerLeftArm = 3,
    UpperRightArm = 4,
    LowerRightArm = 5,
    Pelvis = 6,
    UpperLeftLeg = 7,
    LowerLeftLeg = 8,
    UpperRightLeg = 9,
    LowerRightLeg = 10,
}

type ShapeConfig = {
    args: Vec3;
    density: number;
    position: Vec3;
};

type JointConfig = {
    bodyA: RagdollBodyPart;
    bodyB: RagdollBodyPart;
    pivotA: Vec3;
    pivotB: Vec3;
    axisA: Vec3;
    axisB: Vec3;
    angle: number;
    twistAngle: number;
};

export type SkeletonJoint = {
    bodyPart: RagdollBodyPart;
    parentBodyPart: RagdollBodyPart | null;
};

export type RagdollSettings = {
    shapes: Map<RagdollBodyPart, ShapeConfig>;
    joints: JointConfig[];
    skeleton: SkeletonJoint[];
};

export function createRagdollSettings(
    scale = 1,
    angleA = Math.PI / 4,
    angleB = Math.PI / 4,
    twistAngle = 0,
    seated = false,
): RagdollSettings {
    const shouldersDistance = 0.45 * scale;
    const upperArmLength = 0.4 * scale;
    const lowerArmLength = 0.4 * scale;
    const upperArmSize = 0.15 * scale;
    const lowerArmSize = 0.15 * scale;
    const neckLength = 0.1 * scale;
    const headRadius = 0.2 * scale;
    const upperBodyLength = 0.6 * scale;
    const pelvisLength = 0.2 * scale;
    const pelvisSize = 0.25 * scale;
    const upperLegLength = 0.5 * scale;
    const upperLegSize = 0.15 * scale;
    const lowerLegSize = 0.15 * scale;
    const lowerLegLength = 0.5 * scale;

    const lowerLeftLegPos: Vec3 = [-shouldersDistance / 3, lowerLegLength / 2, 0];
    const lowerRightLegPos: Vec3 = [shouldersDistance / 3, lowerLegLength / 2, 0];
    const upperLeftLegPos: Vec3 = [-shouldersDistance / 3, lowerLeftLegPos[1] + lowerLegLength / 2 + upperLegLength / 2, 0];
    const upperRightLegPos: Vec3 = [shouldersDistance / 3, lowerRightLegPos[1] + lowerLegLength / 2 + upperLegLength / 2, 0];
    const pelvisPos: Vec3 = [0, upperLeftLegPos[1] + upperLegLength / 2 + pelvisLength / 2, 0];
    const upperBodyPos: Vec3 = [0, pelvisPos[1] + pelvisLength / 2 + upperBodyLength / 2, 0];
    const headPos: Vec3 = [0, upperBodyPos[1] + upperBodyLength / 2 + headRadius / 2 + neckLength, 0];
    const upperLeftArmPos: Vec3 = [-shouldersDistance / 2 - upperArmLength / 2, upperBodyPos[1] + upperBodyLength / 2, 0];
    const upperRightArmPos: Vec3 = [shouldersDistance / 2 + upperArmLength / 2, upperBodyPos[1] + upperBodyLength / 2, 0];
    const lowerLeftArmPos: Vec3 = [upperLeftArmPos[0] - lowerArmLength / 2 - upperArmLength / 2, upperLeftArmPos[1], 0];
    const lowerRightArmPos: Vec3 = [upperRightArmPos[0] + lowerArmLength / 2 + upperArmLength / 2, upperRightArmPos[1], 0];

    const shapes = new Map<RagdollBodyPart, ShapeConfig>([
        [RagdollBodyPart.LowerLeftLeg, { args: [lowerLegSize * 0.5, lowerLegLength * 0.5, lowerLegSize * 0.5], density: RAGDOLL_DENSITY, position: lowerLeftLegPos }],
        [RagdollBodyPart.LowerRightLeg, { args: [lowerLegSize * 0.5, lowerLegLength * 0.5, lowerLegSize * 0.5], density: RAGDOLL_DENSITY, position: lowerRightLegPos }],
        [RagdollBodyPart.UpperLeftLeg, { args: [upperLegSize * 0.5, upperLegLength * 0.5, upperLegSize * 0.5], density: RAGDOLL_DENSITY, position: upperLeftLegPos }],
        [RagdollBodyPart.UpperRightLeg, { args: [upperLegSize * 0.5, upperLegLength * 0.5, upperLegSize * 0.5], density: RAGDOLL_DENSITY, position: upperRightLegPos }],
        [RagdollBodyPart.Pelvis, { args: [shouldersDistance * 0.5, pelvisLength * 0.5, pelvisSize * 0.5], density: RAGDOLL_DENSITY, position: pelvisPos }],
        [RagdollBodyPart.UpperBody, { args: [shouldersDistance * 0.5, upperBodyLength * 0.5, lowerArmSize * 0.75], density: RAGDOLL_DENSITY, position: upperBodyPos }],
        [RagdollBodyPart.Head, { args: [headRadius * 0.6, headRadius * 0.7, headRadius * 0.6], density: RAGDOLL_DENSITY, position: headPos }],
        [RagdollBodyPart.UpperLeftArm, { args: [upperArmLength * 0.5, upperArmSize * 0.5, upperArmSize * 0.5], density: RAGDOLL_DENSITY, position: upperLeftArmPos }],
        [RagdollBodyPart.UpperRightArm, { args: [upperArmLength * 0.5, upperArmSize * 0.5, upperArmSize * 0.5], density: RAGDOLL_DENSITY, position: upperRightArmPos }],
        [RagdollBodyPart.LowerLeftArm, { args: [lowerArmLength * 0.5, lowerArmSize * 0.5, lowerArmSize * 0.5], density: RAGDOLL_DENSITY, position: lowerLeftArmPos }],
        [RagdollBodyPart.LowerRightArm, { args: [lowerArmLength * 0.5, lowerArmSize * 0.5, lowerArmSize * 0.5], density: RAGDOLL_DENSITY, position: lowerRightArmPos }],
    ]);

    const joints: JointConfig[] = [
        { bodyA: RagdollBodyPart.Head, bodyB: RagdollBodyPart.UpperBody, pivotA: [0, -headRadius - neckLength / 2, 0], pivotB: [0, upperBodyLength / 2, 0], axisA: [0, 1, 0], axisB: [0, 1, 0], angle: angleA, twistAngle },
        { bodyA: RagdollBodyPart.LowerLeftLeg, bodyB: RagdollBodyPart.UpperLeftLeg, pivotA: [0, lowerLegLength / 2, 0], pivotB: [0, -upperLegLength / 2, 0], axisA: [0, 1, 0], axisB: [0, 1, 0], angle: angleA, twistAngle },
        { bodyA: RagdollBodyPart.LowerRightLeg, bodyB: RagdollBodyPart.UpperRightLeg, pivotA: [0, lowerLegLength / 2, 0], pivotB: [0, -upperLegLength / 2, 0], axisA: [0, 1, 0], axisB: [0, 1, 0], angle: angleA, twistAngle },
        { bodyA: RagdollBodyPart.UpperLeftLeg, bodyB: RagdollBodyPart.Pelvis, pivotA: [0, upperLegLength / 2, 0], pivotB: [-shouldersDistance / 3, -pelvisLength / 2, 0], axisA: [0, 1, 0], axisB: [0, 1, 0], angle: angleA, twistAngle },
        { bodyA: RagdollBodyPart.UpperRightLeg, bodyB: RagdollBodyPart.Pelvis, pivotA: [0, upperLegLength / 2, 0], pivotB: [shouldersDistance / 3, -pelvisLength / 2, 0], axisA: [0, 1, 0], axisB: [0, 1, 0], angle: angleA, twistAngle },
        { bodyA: RagdollBodyPart.Pelvis, bodyB: RagdollBodyPart.UpperBody, pivotA: [0, pelvisLength / 2, 0], pivotB: [0, -upperBodyLength / 2, 0], axisA: [0, 1, 0], axisB: [0, 1, 0], angle: angleA, twistAngle },
        { bodyA: RagdollBodyPart.UpperBody, bodyB: RagdollBodyPart.UpperLeftArm, pivotA: [-shouldersDistance / 2, upperBodyLength / 2, 0], pivotB: [upperArmLength / 2, 0, 0], axisA: [1, 0, 0], axisB: [1, 0, 0], angle: angleB, twistAngle },
        { bodyA: RagdollBodyPart.UpperBody, bodyB: RagdollBodyPart.UpperRightArm, pivotA: [shouldersDistance / 2, upperBodyLength / 2, 0], pivotB: [-upperArmLength / 2, 0, 0], axisA: [1, 0, 0], axisB: [1, 0, 0], angle: angleB, twistAngle },
        { bodyA: RagdollBodyPart.LowerLeftArm, bodyB: RagdollBodyPart.UpperLeftArm, pivotA: [lowerArmLength / 2, 0, 0], pivotB: [-upperArmLength / 2, 0, 0], axisA: [1, 0, 0], axisB: [1, 0, 0], angle: angleA, twistAngle },
        { bodyA: RagdollBodyPart.LowerRightArm, bodyB: RagdollBodyPart.UpperRightArm, pivotA: [-lowerArmLength / 2, 0, 0], pivotB: [upperArmLength / 2, 0, 0], axisA: [1, 0, 0], axisB: [1, 0, 0], angle: angleA, twistAngle },
    ];

    if (seated) {
        // Fold the thighs forward about the hips, keeping both knee anchors coincident.
        const thighs = new Set([RagdollBodyPart.UpperLeftLeg, RagdollBodyPart.UpperRightLeg]);
        for (const [part, shape] of shapes) {
            if (thighs.has(part)) {
                shape.position[1] = lowerLegLength;
                shape.position[2] = upperLegLength / 2;
                [shape.args[1], shape.args[2]] = [shape.args[2], shape.args[1]];
            } else if (part === RagdollBodyPart.LowerLeftLeg || part === RagdollBodyPart.LowerRightLeg) {
                shape.position[2] = upperLegLength;
            } else {
                shape.position[1] -= upperLegLength;
            }
        }
        for (const joint of joints) {
            for (const [part, pivot] of [[joint.bodyA, joint.pivotA], [joint.bodyB, joint.pivotB]] as const) {
                if (thighs.has(part)) [pivot[1], pivot[2]] = [0, -pivot[1]];
            }
        }
    }

    const skeleton: SkeletonJoint[] = [
        { bodyPart: RagdollBodyPart.Pelvis, parentBodyPart: null },
        { bodyPart: RagdollBodyPart.UpperBody, parentBodyPart: RagdollBodyPart.Pelvis },
        { bodyPart: RagdollBodyPart.Head, parentBodyPart: RagdollBodyPart.UpperBody },
        { bodyPart: RagdollBodyPart.UpperLeftArm, parentBodyPart: RagdollBodyPart.UpperBody },
        { bodyPart: RagdollBodyPart.LowerLeftArm, parentBodyPart: RagdollBodyPart.UpperLeftArm },
        { bodyPart: RagdollBodyPart.UpperRightArm, parentBodyPart: RagdollBodyPart.UpperBody },
        { bodyPart: RagdollBodyPart.LowerRightArm, parentBodyPart: RagdollBodyPart.UpperRightArm },
        { bodyPart: RagdollBodyPart.UpperLeftLeg, parentBodyPart: RagdollBodyPart.Pelvis },
        { bodyPart: RagdollBodyPart.LowerLeftLeg, parentBodyPart: RagdollBodyPart.UpperLeftLeg },
        { bodyPart: RagdollBodyPart.UpperRightLeg, parentBodyPart: RagdollBodyPart.Pelvis },
        { bodyPart: RagdollBodyPart.LowerRightLeg, parentBodyPart: RagdollBodyPart.UpperRightLeg },
    ];

    return { shapes, joints, skeleton };
}
