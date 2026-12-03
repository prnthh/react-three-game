/** FPS gameplay defaults. Distances are metres, durations are seconds, angles are radians unless named otherwise. */
export const LIMIT = 40,
  DURATION = 300,
  STEP = 1 / 60;
export const HEALTH_RULES = {
  max: 100, respawnDelay: 3, spawnShield: 1.5, regenDelay: 5, regenPerSecond: 25,
};
export const KILLCAM_LOOKBACK = 5;
export const DEATH_DURATION = 2;
export const THROW_DURATION = 2.2, THROW_RELEASE = 0.8;
export const STANCE_TIMING = { crouch: 0.16, stand: 0.14, aimIn: 0.16, aimOut: 0.12 };

/** Shared timing data; no renderer dependency. Contact events are saved with authority state. */
export const GAITS = {
  idle: { duration: 8.333333015441895, speed: 1, contacts: [] as number[] },
  walk: { duration: 1.0333333015441895, speed: 1.6, contacts: [0.33, 0.83] },
  run: { duration: 0.6333333253860474, speed: 5.2, contacts: [0.32, 0.82] },
};

export const MOVEMENT = {
  walkSpeed: GAITS.walk.speed, runSpeed: GAITS.run.speed, sprintSpeed: 7,
  gravity: 12, jumpSpeed: 4,
  crouchWalkMultiplier: 0.4, throwWalkMultiplier: 0.6,
  idleSpeed: 0.12, enterRunSpeed: 2.6, leaveRunSpeed: 2.3,
};

export const RIFLE = {
  magazineSize: 30, reloadSeconds: 1.7, shotInterval: 0.12, range: 100,
  bodyDamage: 34, headDamage: 70, hipSpread: 0.025, aimedSpread: 0.008,
  recoilPerShot: 0.009, maxRecoil: 0.1, recoilRecovery: 3.5,
};

export const GRENADE = {
  perLife: 2, launchSpeed: 12, upwardBoost: 3, gravity: 12,
  fuseSeconds: 2.5, blastRadius: 6, maxDamage: 140,
};

export const BOT = {
  viewDegrees: 110, memorySeconds: 3, trackingGrace: 0.25,
  reactionMin: 0.35, reactionVariation: 0.25, turnRate: 3.5,
  burstInterval: 0.9, burstDuration: 0.35, firingTolerance: 0.15,
  sprintDistance: 3, patrolArrivalDistance: 2, approachDistance: 14,
  crouchDistance: 11, standDistance: 9, aimedThrottle: 0.7,
  grenadeMinRange: 8, grenadeMaxRange: 18, grenadeFriendlyClearance: 5,
  repathMin: 0.65, repathVariation: 0.4,
  scanRadiansPerSecond: 1.45, scanWhileMoving: 0.72, scanWhileStill: 1.8,
};
