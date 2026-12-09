import {
  type Quat,
  type V3,
  FWD,
  RIGHT,
  UP,
  add,
  addScaled,
  clamp,
  cross,
  dot,
  len,
  norm,
  qAxisAngle,
  qFromYawPitchRoll,
  qinvrot,
  qmul,
  qnorm,
  qrot,
  scale,
  v3,
} from "./math";
import type { PlaneSpec } from "./specs";
import { type World, buildingAt, isWater, surfaceHeight } from "./world";

// Feel constants
export const G = 9.81;
const CL0 = 0.25;
const CL_ALPHA = 5.0; // per rad
const STALL_ALPHA = 0.27; // ~15.5 deg
const CL_FLAP = 0.3; // per notch
const CD_FLAP = 0.025;
const CD_GEAR = 0.02;
const CD_SPOILER = 0.07;
const SPOILER_LIFT_LOSS = 0.45;
const PITCH_STABILITY = 3.0;
const YAW_STABILITY = 2.5;
const ROT_RESPONSE = 5;
const ROLLING_FRICTION = 0.025;
const BRAKE_FRICTION = 0.5;
const BELLY_FRICTION = 0.7;
const MAX_SINK_GEAR = 9; // m/s: harder than this destroys the plane
const MAX_SINK_BELLY = 4;
const WING_LOSS_ROLL = 0.5; // share of the roll rate pulling towards the missing wing
export const GEAR_TIME = 2.5;
export const FLAP_TIME = 1.5;

export interface Controls {
  pitch: number; // +1 pull up
  roll: number; // +1 roll right
  yaw: number; // +1 nose right
  throttle: number; // 0..1
  brake: boolean;
  fire: boolean;
  rocket: boolean;
}

export type DeathReason = "building" | "ground" | "water" | "shot" | "collision";

export interface Plane {
  id: number;
  spec: PlaneSpec;
  team: 0 | 1;
  pos: V3;
  vel: V3;
  q: Quat;
  omega: V3;
  ctl: Controls;
  flaps: number; // selected notch 0..2
  flapPos: number; // actual 0..2
  gearDown: boolean;
  gearPos: number; // 0 up .. 1 down
  spoilers: boolean;
  spoilerPos: number;
  onGround: boolean;
  belly: boolean;
  alive: boolean;
  hp: number;
  engineDead: boolean;
  onFire: boolean;
  wingL: boolean;
  wingR: boolean;
  wingFire: number; // seconds of fire left at the broken wing root
  alpha: number;
  stalled: boolean;
  speed: number;
  gLoad: number;
  ammo: number;
  rockets: number;
  gunCd: number;
  rocketCd: number;
  deathReason: DeathReason | null;
}

export interface PlaneHooks {
  explode(p: Plane, reason: DeathReason): void;
  wingBreak(p: Plane, side: "L" | "R"): void;
}

let nextId = 1;

export function createPlane(spec: PlaneSpec, team: 0 | 1, pos: V3, yaw: number, speed: number): Plane {
  const q = qFromYawPitchRoll(yaw, 0);
  const airborne = speed > 1;
  return {
    id: nextId++,
    spec,
    team,
    pos: { ...pos },
    vel: scale(qrot(q, FWD), speed),
    q,
    omega: v3(),
    ctl: { pitch: 0, roll: 0, yaw: 0, throttle: airborne ? 0.8 : 0, brake: false, fire: false, rocket: false },
    flaps: airborne ? 0 : 1,
    flapPos: airborne ? 0 : 1,
    gearDown: !airborne,
    gearPos: airborne ? 0 : 1,
    spoilers: false,
    spoilerPos: 0,
    onGround: !airborne,
    belly: false,
    alive: true,
    hp: 100,
    engineDead: false,
    onFire: false,
    wingL: true,
    wingR: true,
    wingFire: 0,
    alpha: 0,
    stalled: false,
    speed,
    gLoad: 1,
    ammo: spec.ammo,
    rockets: spec.rockets,
    gunCd: 0,
    rocketCd: 0,
    deathReason: null,
  };
}

export const planeForward = (p: Plane) => qrot(p.q, FWD);
export const planeUp = (p: Plane) => qrot(p.q, UP);
export const planeRight = (p: Plane) => qrot(p.q, RIGHT);

export function toggleGear(p: Plane) {
  if (p.onGround) return; // never retract while standing on the wheels
  p.gearDown = !p.gearDown;
}
export function cycleFlaps(p: Plane) {
  p.flaps = (p.flaps + 1) % 3;
}
export function toggleSpoilers(p: Plane) {
  p.spoilers = !p.spoilers;
}

function breakWing(p: Plane, side: "L" | "R", hooks: PlaneHooks) {
  if (side === "L" ? !p.wingL : !p.wingR) return;
  if (side === "L") p.wingL = false;
  else p.wingR = false;
  p.wingFire = 25;
  p.hp = Math.min(p.hp, 60);
  hooks.wingBreak(p, side);
}

/** Wing tip / mid-wing sample points in world space. */
export function wingPoint(p: Plane, side: "L" | "R", frac: number): V3 {
  const s = side === "L" ? -1 : 1;
  return add(p.pos, qrot(p.q, v3(s * p.spec.span * 0.5 * frac, p.spec.wingY * 0.5, p.spec.sweep * frac * 0.5)));
}

function checkBuildings(p: Plane, world: World, hooks: PlaneHooks): boolean {
  if (p.pos.y > world.maxBuildingTop + p.spec.span) return false;
  const f = planeForward(p);
  const half = p.spec.length * 0.5;
  const body = [p.pos, addScaled(p.pos, f, half), addScaled(p.pos, f, -half)];
  for (const pt of body) {
    if (buildingAt(world, pt.x, pt.y, pt.z)) {
      hooks.explode(p, "building");
      return true;
    }
  }
  for (const side of ["L", "R"] as const) {
    if (side === "L" ? !p.wingL : !p.wingR) continue;
    for (const frac of [1, 0.6]) {
      const pt = wingPoint(p, side, frac);
      if (buildingAt(world, pt.x, pt.y, pt.z)) {
        breakWing(p, side, hooks);
        break;
      }
    }
  }
  return false;
}

/** Advance one plane by dt seconds. */
export function stepPlane(p: Plane, dt: number, world: World, hooks: PlaneHooks) {
  if (!p.alive) return;
  const s = p.spec;
  const c = p.ctl;

  // Moving parts
  p.gearPos = clamp(p.gearPos + ((p.gearDown ? 1 : -1) * dt) / GEAR_TIME, 0, 1);
  p.flapPos += clamp(p.flaps - p.flapPos, -dt / FLAP_TIME, dt / FLAP_TIME);
  p.spoilerPos = clamp(p.spoilerPos + (p.spoilers ? 1 : -1) * dt * 2.5, 0, 1);
  if (p.wingFire > 0) p.wingFire -= dt;
  if (p.onFire) p.hp -= dt * 2;
  if (p.hp <= 0) {
    p.engineDead = true;
    p.onFire = true;
  }

  const fwd = planeForward(p);
  const right = planeRight(p);
  const V = len(p.vel);
  const vb = qinvrot(p.q, p.vel);
  const u = Math.max(-vb.z, 0.1);
  const alpha = V > 1 ? Math.atan2(-vb.y, u) : 0;
  const beta = V > 1 ? Math.atan2(vb.x, u) : 0;
  const rho = 1.225 * Math.exp(-Math.max(0, p.pos.y) / 8500);
  const qd = 0.5 * rho * V * V;
  const wings = (p.wingL ? 1 : 0) + (p.wingR ? 1 : 0);
  const liftFrac = wings === 2 ? 1 : wings === 1 ? 0.6 : 0.08;
  const clMax = CL0 + p.flapPos * CL_FLAP + CL_ALPHA * STALL_ALPHA;

  let cl = CL0 + p.flapPos * CL_FLAP + CL_ALPHA * alpha;
  p.stalled = false;
  if (alpha > STALL_ALPHA) {
    cl = clMax * Math.max(0.35, 1 - (alpha - STALL_ALPHA) * 2.5);
    p.stalled = !p.onGround;
  } else if (alpha < -STALL_ALPHA) {
    cl = -clMax * 0.7 * Math.max(0.35, 1 + (alpha + STALL_ALPHA) * 2.5);
  }
  cl *= liftFrac * (1 - SPOILER_LIFT_LOSS * p.spoilerPos);
  const wave = V > 280 ? ((V - 280) * (V - 280)) / 3000 : 0;
  const sa = Math.sin(alpha);
  const sb = Math.sin(beta);
  const cd =
    s.cd0 * (1 + wave) +
    s.kInduced * cl * cl +
    p.gearPos * CD_GEAR +
    p.flapPos * CD_FLAP +
    p.spoilerPos * CD_SPOILER +
    (2 - wings) * 0.03 +
    sa * sa * 1.0 +
    sb * sb * 0.6;

  let force = v3(0, -s.mass * G, 0);
  let liftN = 0;
  if (V > 0.5) {
    const vd = scale(p.vel, 1 / V);
    const liftDir = norm(cross(right, vd));
    liftN = qd * s.wingArea * cl;
    force = addScaled(force, liftDir, liftN);
    force = addScaled(force, vd, -qd * s.wingArea * cd);
    force = addScaled(force, right, -qd * s.wingArea * 0.8 * sb);
  }
  if (!p.engineDead) {
    const fade = s.propVmax > 0 ? Math.max(0.1, 1 - (0.75 * V) / s.propVmax) : 1;
    force = addScaled(force, fwd, s.thrust * c.throttle * fade * Math.sqrt(rho / 1.225));
  }
  p.gLoad = liftN / (s.mass * G);
  p.vel = addScaled(p.vel, force, dt / s.mass);
  p.pos = addScaled(p.pos, p.vel, dt);

  // Rotation: rate command, limited by airspeed, g and available lift
  const eff = clamp((V / (1.2 * s.vStall)) ** 2, 0, 1) * (p.hp <= 0 ? 0.5 : 1);
  const liftRate = V > 5 ? (0.85 * qd * s.wingArea * clMax * liftFrac) / (s.mass * V) : 0;
  const pitchLimit = Math.min(s.pitchRate * eff, (s.gMax * G) / Math.max(V, 20), Math.max(liftRate, 0.15));
  const alphaTrim = p.onGround
    ? 0
    : clamp(((s.mass * G) / Math.max(qd * s.wingArea, 1) - CL0 - p.flapPos * CL_FLAP) / CL_ALPHA, -0.03, 0.17);
  let tx = c.pitch * pitchLimit - PITCH_STABILITY * (alpha - alphaTrim) * eff;
  let ty = -c.yaw * s.yawRate * eff - beta * YAW_STABILITY * eff;
  let tz = -c.roll * s.rollRate * eff * (wings === 2 ? 1 : 0.6);
  if (!p.wingL) tz += WING_LOSS_ROLL * s.rollRate * eff;
  if (!p.wingR) tz -= WING_LOSS_ROLL * s.rollRate * eff;
  if (wings === 0) {
    tx -= 0.8;
    tz += 2.5;
  }
  if (p.stalled) tz += Math.sin(p.pos.y * 0.7 + p.pos.x * 0.3) * 0.6;
  const k = 1 - Math.exp(-ROT_RESPONSE * dt);
  p.omega.x += (tx - p.omega.x) * k;
  p.omega.y += (ty - p.omega.y) * k;
  p.omega.z += (tz - p.omega.z) * k;
  const w = len(p.omega);
  if (w > 1e-6) p.q = qnorm(qmul(p.q, qAxisAngle(scale(p.omega, 1 / w), w * dt)));

  if (checkBuildings(p, world, hooks)) return;

  // Ground and water
  const gh = surfaceHeight(p.pos.x, p.pos.z);
  const wheels = p.gearPos > 0.9;
  const clearance = wheels ? s.gearH : s.bellyH;
  if (p.pos.y - clearance <= gh) {
    const f2 = planeForward(p);
    const r2 = planeRight(p);
    const u2 = planeUp(p);
    if (!p.onGround) {
      const hs = Math.hypot(p.vel.x, p.vel.z);
      let slope = 0;
      if (hs > 1) {
        const ahead = surfaceHeight(p.pos.x + (p.vel.x / hs) * 6, p.pos.z + (p.vel.z / hs) * 6);
        slope = (ahead - gh) / 6;
      }
      const sink = -p.vel.y + Math.max(0, slope) * hs;
      if (isWater(p.pos.x, p.pos.z)) return hooks.explode(p, "water");
      if (sink > MAX_SINK_GEAR || f2.y < -0.2 || u2.y < 0.3) return hooks.explode(p, "ground");
      if (!wheels) {
        if (sink > MAX_SINK_BELLY) return hooks.explode(p, "ground");
        p.belly = true;
        p.hp = Math.min(p.hp, 45);
        p.onFire = true;
      } else if (sink > 5) {
        p.hp -= (sink - 5) * 10;
      }
      if (r2.y < -0.3) breakWing(p, "R", hooks);
      else if (r2.y > 0.3) breakWing(p, "L", hooks);
    }
    p.onGround = true;
    p.pos.y = gh + clearance;
    if (p.vel.y < 0) p.vel.y = 0;
    // Tyres grip sideways; brakes and friction slow the roll
    const side = dot(p.vel, r2);
    p.vel = addScaled(p.vel, r2, -side * (1 - Math.exp(-8 * dt)));
    const weightOnWheels = clamp(1 - liftN / (s.mass * G), 0, 1);
    const mu = p.belly ? BELLY_FRICTION : c.brake ? BRAKE_FRICTION : ROLLING_FRICTION;
    const hs = Math.hypot(p.vel.x, p.vel.z);
    if (hs > 0) {
      const drop = Math.min(hs, mu * G * weightOnWheels * dt);
      p.vel.x -= (p.vel.x / hs) * drop;
      p.vel.z -= (p.vel.z / hs) * drop;
    }
    // Keep the wheels on the ground: level the wings, steer with the rudder
    let yaw = Math.atan2(-f2.x, -f2.z);
    yaw -= c.yaw * 0.6 * clamp(hs / 8, 0, 1) * dt;
    const pitch = clamp(Math.asin(clamp(f2.y, -1, 1)), 0, 0.24);
    p.q = qFromYawPitchRoll(yaw, pitch);
    p.omega.z = 0;
    if (pitch <= 0 && p.omega.x < 0) p.omega.x = 0;
  } else {
    p.onGround = false;
    p.belly = false;
  }
  p.alpha = alpha;
  p.speed = V;
}
