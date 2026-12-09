import {
  type V3,
  add,
  addScaled,
  clamp,
  dist,
  dot,
  len,
  norm,
  qinvrot,
  qrot,
  scale,
  sub,
  v3,
} from "./math";
import {
  type Controls,
  type DeathReason,
  type Plane,
  type PlaneHooks,
  createPlane,
  planeForward,
  planeRight,
  planeUp,
  stepPlane,
  wingPoint,
} from "./flight";
import { ENEMY_SPEC, type PlaneSpec } from "./specs";
import {
  CITY,
  FLAT_H,
  FLEET_CENTER,
  RUNWAY,
  type World,
  buildingAt as worldBuildingAt,
  createWorld,
  surfaceHeight,
  terrainHeight,
} from "./world";

export type Mode = "free" | "combat";
export type Status = "playing" | "dead" | "won";

const SUBSTEP = 1 / 120;
const BULLET_SPEED = 850;
const GUN_INTERVAL = 0.07;
const GUN_DAMAGE = 9;
const ENEMY_GUN_DAMAGE = 5;
const AA_DAMAGE = 4;
const ROCKET_DAMAGE = 70;
const PLANE_HIT_RADIUS = 7;
const ENEMIES_TOTAL = 6;
const ENEMIES_AT_ONCE = 2;
const MAX_PARTICLES = 700;

export interface Bullet {
  pos: V3;
  vel: V3;
  life: number;
  team: 0 | 1;
  kind: "gun" | "rocket" | "aa";
}

export interface Ship {
  kind: "carrier" | "destroyer" | "patrol";
  pos: V3;
  heading: number;
  speed: number;
  len: number;
  width: number;
  height: number;
  hp: number;
  maxHp: number;
  alive: boolean;
  aaCd: number;
  sink: number;
}

export interface Debris {
  spec: PlaneSpec;
  side: "L" | "R";
  pos: V3;
  vel: V3;
  rot: V3;
  spin: V3;
  fire: number;
  resting: boolean;
}

export type ParticleKind = "fire" | "smoke" | "spark" | "splash";
export interface Particle {
  kind: ParticleKind;
  pos: V3;
  vel: V3;
  age: number;
  life: number;
  size: number;
  grow: number;
}

export interface GameEvent {
  type: "explosion" | "gun" | "rocket" | "wing" | "hit";
  pos: V3;
}

export class Game {
  world: World;
  mode: Mode;
  player: Plane;
  enemies: Plane[] = [];
  ships: Ship[] = [];
  bullets: Bullet[] = [];
  debris: Debris[] = [];
  particles: Particle[] = [];
  events: GameEvent[] = [];
  status: Status = "playing";
  time = 0;
  kills = 0;
  shipsSunk = 0;
  enemiesLeft = 0;
  message = "";
  messageT = 0;
  deadT = 0;
  private acc = 0;
  private hooks: PlaneHooks;

  constructor(mode: Mode, spec: PlaneSpec, world: World = createWorld()) {
    this.world = world;
    this.mode = mode;
    this.hooks = {
      explode: (p, reason) => this.explodePlane(p, reason),
      wingBreak: (p, side) => this.onWingBreak(p, side),
    };
    if (mode === "free") {
      this.player = createPlane(spec, 0, v3(RUNWAY.x, FLAT_H + spec.gearH, RUNWAY.z1 - 150), 0, 0);
    } else {
      this.player = createPlane(spec, 0, v3(-2500, 900, 7500), Math.atan2(4500, -6000) , Math.max(spec.vStall * 2.2, 90));
      this.enemiesLeft = ENEMIES_TOTAL;
    }
    this.spawnShips();
    if (mode === "combat") for (let i = 0; i < ENEMIES_AT_ONCE; i++) this.spawnEnemy();
  }

  private spawnShips() {
    const defs: Array<[Ship["kind"], number, number, number, number, number, number]> = [
      ["carrier", 0, 0, 260, 44, 22, 600],
      ["destroyer", -500, 420, 150, 18, 16, 320],
      ["destroyer", 520, -380, 150, 18, 16, 320],
      ["patrol", 380, 620, 70, 11, 9, 140],
      ["patrol", -620, -520, 70, 11, 9, 140],
    ];
    for (const [kind, dx, dz, l, w, h, hp] of defs) {
      this.ships.push({
        kind,
        pos: v3(FLEET_CENTER.x + dx, 0, FLEET_CENTER.z + dz),
        heading: 0.6,
        speed: 6,
        len: l,
        width: w,
        height: h,
        hp,
        maxHp: hp,
        alive: true,
        aaCd: Math.random() * 2,
        sink: 0,
      });
    }
  }

  private spawnEnemy() {
    const a = Math.random() * Math.PI * 2;
    const pos = v3(
      this.player.pos.x + Math.cos(a) * 3500,
      Math.max(700, this.player.pos.y + 300),
      this.player.pos.z + Math.sin(a) * 3500,
    );
    const yaw = Math.atan2(-(this.player.pos.x - pos.x), -(this.player.pos.z - pos.z));
    this.enemies.push(createPlane(ENEMY_SPEC, 1, pos, yaw, 110));
  }

  say(text: string, seconds = 3) {
    this.message = text;
    this.messageT = seconds;
  }

  // ---------- effects ----------
  private particle(kind: ParticleKind, pos: V3, vel: V3, life: number, size: number, grow: number) {
    if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
    this.particles.push({ kind, pos: { ...pos }, vel, age: 0, life, size, grow });
  }
  private jitter(m: number): V3 {
    return v3((Math.random() - 0.5) * m, (Math.random() - 0.5) * m, (Math.random() - 0.5) * m);
  }
  explosionAt(pos: V3, size: number, carry: V3 = v3()) {
    for (let i = 0; i < 26; i++) {
      this.particle("fire", add(pos, this.jitter(size)), add(scale(carry, 0.3), this.jitter(size * 4)), 0.8 + Math.random() * 0.9, size * 1.2, size * 2);
    }
    for (let i = 0; i < 18; i++) {
      this.particle("smoke", add(pos, this.jitter(size)), add(v3(0, 6, 0), this.jitter(size * 2)), 3 + Math.random() * 3, size * 1.5, size * 1.6);
    }
    for (let i = 0; i < 16; i++) {
      this.particle("spark", pos, add(scale(carry, 0.5), this.jitter(size * 14)), 0.6 + Math.random() * 0.8, size * 0.25, 0);
    }
    this.events.push({ type: "explosion", pos: { ...pos } });
  }

  private explodePlane(p: Plane, reason: DeathReason) {
    if (!p.alive) return;
    p.alive = false;
    p.deathReason = reason;
    this.explosionAt(p.pos, p.spec.length * 0.7, p.vel);
    if (reason === "water") {
      for (let i = 0; i < 20; i++) this.particle("splash", p.pos, v3((Math.random() - 0.5) * 30, 20 + Math.random() * 30, (Math.random() - 0.5) * 30), 1.5, 6, 6);
    }
    // Both wings fly off as burning wreckage
    for (const side of ["L", "R"] as const) {
      if (side === "L" ? p.wingL : p.wingR) this.addDebris(p, side);
    }
    if (p === this.player) {
      this.status = "dead";
      this.deadT = 0;
    } else {
      this.kills++;
      this.enemiesLeft = Math.max(0, this.enemiesLeft - 1);
      this.say("Inimigo abatido!");
    }
  }

  private addDebris(p: Plane, side: "L" | "R") {
    const s = side === "L" ? -1 : 1;
    this.debris.push({
      spec: p.spec,
      side,
      pos: wingPoint(p, side, 0.5),
      vel: add(scale(p.vel, 0.6), add(scale(planeRight(p), s * 8), this.jitter(6))),
      rot: v3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
      spin: this.jitter(8),
      fire: 30,
      resting: false,
    });
    if (this.debris.length > 8) this.debris.shift();
  }

  private onWingBreak(p: Plane, side: "L" | "R") {
    this.addDebris(p, side);
    const at = wingPoint(p, side, 0.6);
    for (let i = 0; i < 10; i++) this.particle("spark", at, add(scale(p.vel, 0.4), this.jitter(40)), 0.7, 1, 0);
    this.events.push({ type: "wing", pos: at });
    if (p === this.player) this.say(side === "L" ? "Asa esquerda partida!" : "Asa direita partida!", 4);
  }

  // ---------- weapons ----------
  private fireGuns(p: Plane, dt: number) {
    p.gunCd -= dt;
    p.rocketCd -= dt;
    if (!p.spec.armed) return;
    const f = planeForward(p);
    if (p.ctl.fire && p.gunCd <= 0 && p.ammo > 0) {
      p.gunCd = GUN_INTERVAL;
      p.ammo -= 2;
      const r = planeRight(p);
      for (const s of [-1, 1]) {
        const muzzle = add(add(p.pos, scale(r, s * p.spec.span * 0.18)), scale(f, 3));
        const spread = this.jitter(p.team === 1 ? 14 : 5);
        this.bullets.push({ pos: muzzle, vel: add(add(p.vel, scale(f, BULLET_SPEED)), spread), life: 1.8, team: p.team, kind: "gun" });
      }
      if (p === this.player) this.events.push({ type: "gun", pos: p.pos });
    }
    if (p.ctl.rocket && p.rocketCd <= 0 && p.rockets > 0) {
      p.rocketCd = 0.35;
      p.rockets--;
      const side = p.rockets % 2 === 0 ? 1 : -1;
      const muzzle = add(add(p.pos, scale(planeRight(p), side * p.spec.span * 0.25)), scale(planeUp(p), -0.8));
      this.bullets.push({ pos: muzzle, vel: add(p.vel, scale(f, 320)), life: 6, team: p.team, kind: "rocket" });
      this.events.push({ type: "rocket", pos: p.pos });
    }
  }

  private damagePlane(p: Plane, dmg: number, at: V3) {
    p.hp -= dmg;
    this.particle("spark", at, this.jitter(20), 0.3, 1.2, 0);
    if (p === this.player) this.events.push({ type: "hit", pos: at });
    if (p.hp < 30) p.onFire = true;
    if (p.hp <= -40) this.explodePlane(p, "shot");
  }

  private shipLocal(s: Ship, pt: V3) {
    const dx = pt.x - s.pos.x;
    const dz = pt.z - s.pos.z;
    const c = Math.cos(s.heading);
    const sn = Math.sin(s.heading);
    // ship forward is -Z rotated by heading about +Y
    return { along: -dx * sn - dz * c, across: dx * c - dz * sn };
  }
  shipContains(s: Ship, pt: V3) {
    if (pt.y > s.height - s.sink || pt.y < -2) return false;
    const l = this.shipLocal(s, pt);
    return Math.abs(l.along) < s.len / 2 && Math.abs(l.across) < s.width / 2;
  }

  private damageShip(s: Ship, dmg: number, at: V3) {
    if (!s.alive) return;
    s.hp -= dmg;
    if (s.hp <= 0) {
      s.alive = false;
      this.shipsSunk++;
      this.explosionAt(add(s.pos, v3(0, s.height * 0.6, 0)), s.len * 0.12);
      this.explosionAt(add(at, v3(0, 4, 0)), s.len * 0.08);
      this.say("Navio afundado!");
    }
  }

  private stepBullets(dt: number) {
    const planes = [this.player, ...this.enemies];
    for (const b of this.bullets) {
      b.life -= dt;
      const prev = b.pos;
      if (b.kind !== "rocket") b.vel.y -= 9.81 * dt;
      else {
        const d = norm(b.vel);
        b.vel = addScaled(b.vel, d, 120 * dt);
        if (Math.random() < 0.6) this.particle("smoke", b.pos, this.jitter(2), 1.2, 1.2, 2.5);
      }
      b.pos = addScaled(b.pos, b.vel, dt);
      if (b.life <= 0) continue;
      // planes
      for (const p of planes) {
        if (!p.alive || p.team === b.team) continue;
        // closest point of the step segment to the plane
        const seg = sub(b.pos, prev);
        const l2 = dot(seg, seg) || 1;
        const t = clamp(dot(sub(p.pos, prev), seg) / l2, 0, 1);
        const cp = addScaled(prev, seg, t);
        if (dist(cp, p.pos) < PLANE_HIT_RADIUS + (b.kind === "rocket" ? 4 : 0)) {
          const dmg = b.kind === "rocket" ? 200 : b.kind === "aa" ? AA_DAMAGE : b.team === 0 ? GUN_DAMAGE : ENEMY_GUN_DAMAGE;
          this.damagePlane(p, dmg, cp);
          if (b.kind === "rocket") this.explosionAt(cp, 5);
          b.life = 0;
          break;
        }
      }
      if (b.life <= 0) continue;
      // ships (only the player's team hurts them)
      if (b.team === 0 && b.pos.y < 40) {
        for (const s of this.ships) {
          if (s.alive && this.shipContains(s, b.pos)) {
            if (b.kind === "rocket") {
              this.explosionAt(b.pos, 7);
              this.damageShip(s, ROCKET_DAMAGE, b.pos);
            } else {
              this.particle("spark", b.pos, this.jitter(15), 0.3, 1.5, 0);
              this.damageShip(s, 3, b.pos);
            }
            b.life = 0;
            break;
          }
        }
      }
      if (b.life <= 0) continue;
      const gh = terrainHeight(b.pos.x, b.pos.z);
      if (b.pos.y <= Math.max(gh, 0)) {
        if (b.kind === "rocket") this.explosionAt(b.pos, 6);
        else if (gh < 0) this.particle("splash", b.pos, v3(0, 12, 0), 0.5, 1.5, 4);
        else this.particle("smoke", b.pos, v3(0, 3, 0), 0.6, 1, 3);
        b.life = 0;
      }
    }
    this.bullets = this.bullets.filter((b) => b.life > 0);
  }

  // ---------- AI ----------
  private steerEnemy(e: Plane, dt: number) {
    const c = e.ctl;
    const tgt = this.player;
    c.fire = false;
    c.throttle = 0.95;
    const up = planeUp(e);
    const right = planeRight(e);
    const fwd = planeForward(e);
    let floor = surfaceHeight(e.pos.x, e.pos.z);
    const look = addScaled(e.pos, e.vel, 4);
    floor = Math.max(floor, surfaceHeight(look.x, look.z));
    if (look.x > CITY.x0 - 400 && look.x < CITY.x1 + 400 && look.z > CITY.z0 - 400 && look.z < CITY.z1 + 400) {
      floor = Math.max(floor, this.world.maxBuildingTop);
    }
    const alt = e.pos.y - floor;
    const levelRoll = clamp(-right.y * 3, -1, 1) * (up.y < 0 ? -1 : 1) + (up.y < 0 ? 1 : 0);
    if (alt < 260 || (alt < 600 && fwd.y < -0.35)) {
      // terrain avoidance: wings level, pull
      c.roll = clamp(levelRoll, -1, 1);
      c.pitch = up.y > 0.3 ? 1 : 0;
      c.yaw = 0;
      return;
    }
    if (e.speed < e.spec.vStall * 1.35 || e.hp <= 0) {
      c.roll = clamp(levelRoll, -1, 1);
      c.pitch = fwd.y > -0.1 ? -0.3 : 0.1;
      c.yaw = 0;
      return;
    }
    let aim: V3;
    if (tgt.alive) {
      const d = dist(tgt.pos, e.pos);
      aim = addScaled(tgt.pos, tgt.vel, d / BULLET_SPEED);
    } else {
      aim = v3(e.pos.x + fwd.x * 1000, 900, e.pos.z + fwd.z * 1000);
    }
    const to = sub(aim, e.pos);
    const d = len(to);
    const tb = qinvrot(e.q, scale(to, 1 / Math.max(d, 1)));
    const off = Math.acos(clamp(-tb.z, -1, 1));
    if (off < 0.25) {
      c.pitch = clamp(tb.y * 6, -1, 1);
      c.yaw = clamp(tb.x * 6, -1, 1);
      c.roll = clamp(tb.x * 4 + levelRoll * 0.3, -1, 1);
    } else {
      const rollErr = Math.atan2(tb.x, tb.y);
      c.roll = clamp(rollErr * 2, -1, 1);
      c.pitch = Math.abs(rollErr) < 0.7 ? clamp(off * 2, 0, 0.9) : 0.1;
      c.yaw = 0;
    }
    if (tgt.alive && off < 0.07 && d < 750) c.fire = true;
    void dt;
  }

  private stepShips(dt: number) {
    for (const s of this.ships) {
      if (!s.alive) {
        s.sink = Math.min(s.height + 6, s.sink + dt * 0.5);
        if (s.sink < s.height && Math.random() < 0.5) {
          const at = v3(s.pos.x + (Math.random() - 0.5) * s.len * 0.5, s.height * 0.6 - s.sink, s.pos.z + (Math.random() - 0.5) * s.len * 0.5);
          this.particle(Math.random() < 0.5 ? "fire" : "smoke", at, v3(0, 10, 0), 2.5, 8, 9);
        }
        continue;
      }
      s.pos.x += -Math.sin(s.heading) * s.speed * dt;
      s.pos.z += -Math.cos(s.heading) * s.speed * dt;
      if (s.hp < s.maxHp * 0.5 && Math.random() < 0.3) {
        this.particle("smoke", add(s.pos, v3(0, s.height, 0)), v3(0, 8, 0), 3, 6, 8);
      }
      if (this.mode !== "combat" || !this.player.alive) continue;
      s.aaCd -= dt;
      const gun = add(s.pos, v3(0, s.height, 0));
      const d = dist(gun, this.player.pos);
      if (s.aaCd <= 0 && d < 2600) {
        s.aaCd = s.kind === "patrol" ? 0.5 : 0.3;
        const t = d / 700;
        const aim = add(addScaled(this.player.pos, this.player.vel, t), this.jitter(d * 0.07));
        aim.y += 0.5 * 9.81 * t * t;
        this.bullets.push({ pos: gun, vel: scale(norm(sub(aim, gun)), 700), life: 4, team: 1, kind: "aa" });
      }
    }
  }

  private stepDebris(dt: number) {
    for (const d of this.debris) {
      if (d.fire > 0) {
        d.fire -= dt;
        if (Math.random() < 0.7) this.particle("fire", add(d.pos, this.jitter(2)), v3(0, 4, 0), 0.7, 2.2, 2);
        if (Math.random() < 0.4) this.particle("smoke", d.pos, v3(0, 6, 0), 3, 2.5, 4);
      }
      if (d.resting) continue;
      d.vel.y -= 9.81 * dt;
      d.vel = scale(d.vel, Math.exp(-0.25 * dt));
      d.pos = addScaled(d.pos, d.vel, dt);
      d.rot = addScaled(d.rot, d.spin, dt);
      const gh = surfaceHeight(d.pos.x, d.pos.z);
      if (d.pos.y <= gh + 0.5) {
        d.pos.y = gh + 0.5;
        d.resting = true;
        if (terrainHeight(d.pos.x, d.pos.z) < 0) d.fire = Math.min(d.fire, 1);
      } else if (buildingAt(this.world, d.pos)) {
        d.vel = v3(0, d.vel.y, 0);
      }
    }
  }

  private emitPlaneFx(p: Plane) {
    if (!p.alive) return;
    const back = addScaled(p.pos, planeForward(p), -p.spec.length * 0.2);
    if (p.onFire) {
      this.particle("fire", add(back, this.jitter(1.5)), add(scale(p.vel, 0.2), this.jitter(3)), 0.5, 2.4, 3);
      if (Math.random() < 0.6) this.particle("smoke", back, add(scale(p.vel, 0.1), v3(0, 3, 0)), 2.5, 2.5, 5);
    } else if (p.hp < 60 && Math.random() < 0.5) {
      this.particle("smoke", back, add(scale(p.vel, 0.1), v3(0, 2, 0)), 2, 1.8, 4);
    }
    if (p.wingFire > 0) {
      const side = !p.wingL ? "L" : "R";
      const root = wingPoint(p, side, 0.15);
      this.particle("fire", add(root, this.jitter(0.8)), add(scale(p.vel, 0.2), this.jitter(3)), 0.45, 1.8, 2.5);
      if (Math.random() < 0.5) this.particle("smoke", root, scale(p.vel, 0.1), 2, 1.8, 4);
    }
  }

  // ---------- main step ----------
  step(dtRaw: number) {
    const dt = Math.min(dtRaw, 0.05);
    this.time += dt;
    if (this.messageT > 0) this.messageT -= dt;
    if (this.status === "dead") this.deadT += dt;

    for (const e of this.enemies) if (e.alive) this.steerEnemy(e, dt);

    this.acc += dt;
    while (this.acc >= SUBSTEP) {
      this.acc -= SUBSTEP;
      stepPlane(this.player, SUBSTEP, this.world, this.hooks);
      for (const e of this.enemies) stepPlane(e, SUBSTEP, this.world, this.hooks);
    }

    const planes = [this.player, ...this.enemies];
    for (const p of planes) {
      if (!p.alive) continue;
      this.fireGuns(p, dt);
      this.emitPlaneFx(p);
      // ramming a ship
      for (const s of this.ships) {
        if (s.sink < s.height && this.shipContains(s, p.pos)) {
          this.damageShip(s, 150, p.pos);
          this.explodePlane(p, "collision");
        }
      }
    }
    // mid-air collision
    if (this.player.alive) {
      for (const e of this.enemies) {
        if (e.alive && dist(e.pos, this.player.pos) < 9) {
          this.explodePlane(e, "collision");
          this.explodePlane(this.player, "collision");
        }
      }
    }
    this.stepBullets(dt);
    this.stepShips(dt);
    this.stepDebris(dt);

    for (const pt of this.particles) {
      pt.age += dt;
      pt.pos = addScaled(pt.pos, pt.vel, dt);
      pt.size += pt.grow * dt;
      if (pt.kind === "spark" || pt.kind === "splash") pt.vel.y -= 9.81 * dt * (pt.kind === "splash" ? 3 : 1);
      else pt.vel = scale(pt.vel, Math.exp(-1.5 * dt));
    }
    this.particles = this.particles.filter((p) => p.age < p.life);

    if (this.mode === "combat" && this.status === "playing") {
      this.enemies = this.enemies.filter((e) => e.alive);
      const spawned = this.kills + this.enemies.length;
      if (this.enemies.length < ENEMIES_AT_ONCE && spawned < ENEMIES_TOTAL) this.spawnEnemy();
      if (this.enemiesLeft === 0 && this.ships.every((s) => !s.alive)) this.status = "won";
    }
  }
}

function buildingAt(world: World, p: V3) {
  return worldBuildingAt(world, p.x, p.y, p.z);
}

export type { Controls, Plane };
