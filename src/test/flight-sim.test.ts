import { describe, expect, it } from "vitest";
import { Game } from "@/game/sim/game";
import { cycleFlaps, toggleGear, toggleSpoilers } from "@/game/sim/flight";
import { getSpec } from "@/game/sim/specs";
import { qFromYawPitchRoll, v3 } from "@/game/sim/math";
import { FLAT_H, createWorld } from "@/game/sim/world";

const world = createWorld();
const tower = world.buildings.reduce((a, b) => (b.h > a.h && b.w > 60 ? b : a));

function sim(game: Game, seconds: number) {
  for (let t = 0; t < seconds; t += 1 / 60) game.step(1 / 60);
}

/** Put the player in level flight heading -Z at a given point. */
function place(game: Game, x: number, y: number, z: number, speed = 80) {
  const p = game.player;
  p.pos = v3(x, y, z);
  p.q = qFromYawPitchRoll(0, 0);
  p.vel = v3(0, 0, -speed);
  p.onGround = false;
  p.gearDown = false;
  p.gearPos = 0;
  p.ctl.throttle = 0.8;
  return p;
}

describe("flight rules", () => {
  it("takes off from the runway with full throttle and back stick", () => {
    const g = new Game("free", getSpec("falcao"), world);
    g.player.ctl.throttle = 1;
    sim(g, 12);
    expect(g.player.speed).toBeGreaterThan(45);
    g.player.ctl.pitch = 0.6;
    sim(g, 10);
    expect(g.player.alive).toBe(true);
    expect(g.player.onGround).toBe(false);
    expect(g.player.pos.y).toBeGreaterThan(FLAT_H + 30);
  });

  it("flies level hands-off without falling out of the sky", () => {
    const g = new Game("free", getSpec("falcao"), world);
    place(g, -3000, 1000, 9000, 100);
    sim(g, 20);
    expect(g.player.alive).toBe(true);
    expect(g.player.pos.y).toBeGreaterThan(700);
  });

  it("explodes when it hits a building head-on", () => {
    const g = new Game("free", getSpec("falcao"), world);
    place(g, tower.x, FLAT_H + tower.h * 0.5, tower.z + tower.d / 2 + 60);
    sim(g, 2);
    expect(g.player.alive).toBe(false);
    expect(g.player.deathReason).toBe("building");
    expect(g.status).toBe("dead");
  });

  it("only breaks the wing, which burns, when just the wing clips a building", () => {
    const g = new Game("free", getSpec("falcao"), world);
    const span = g.player.spec.span;
    // fuselage passes 2 m outside the right wall... so the left wing tip clips it
    place(g, tower.x + tower.w / 2 + span / 2 - 2, FLAT_H + tower.h * 0.5, tower.z + tower.d / 2 + 40);
    sim(g, 0.6);
    expect(g.player.alive).toBe(true);
    expect(g.player.wingL).toBe(false);
    expect(g.player.wingR).toBe(true);
    expect(g.player.wingFire).toBeGreaterThan(0);
    expect(g.debris.length).toBe(1);
    expect(g.debris[0]?.fire).toBeGreaterThan(0);
  });

  it("flaps, spoilers, gear and brakes change how the plane flies", () => {
    const g = new Game("free", getSpec("falcao"), world);
    const p = g.player;
    expect(p.gearDown).toBe(true);
    toggleGear(p); // refused on the ground
    expect(p.gearDown).toBe(true);
    cycleFlaps(p);
    expect(p.flaps).toBe(2);
    // brakes stop a rolling plane much sooner
    const roll = (brake: boolean) => {
      const g2 = new Game("free", getSpec("falcao"), world);
      g2.player.vel = v3(0, 0, -30);
      g2.player.ctl.brake = brake;
      sim(g2, 5);
      return g2.player.speed;
    };
    expect(roll(true)).toBeLessThan(roll(false) - 10);
    // spoilers slow the plane in the air
    const glide = (spoilers: boolean) => {
      const g3 = new Game("free", getSpec("falcao"), world);
      place(g3, -3000, 1500, 9000, 120);
      g3.player.ctl.throttle = 0.3;
      if (spoilers) toggleSpoilers(g3.player);
      sim(g3, 6);
      return g3.player.speed;
    };
    expect(glide(true)).toBeLessThan(glide(false) - 5);
  });

  it("shoots down an enemy plane and sinks ships with rockets", () => {
    const g = new Game("combat", getSpec("falcao"), world);
    const e = g.enemies[0]!;
    g.bullets.push({ pos: { ...e.pos }, vel: v3(0, 0, -1), life: 1, team: 0, kind: "rocket" });
    g.step(1 / 60);
    expect(e.alive).toBe(false);
    expect(g.kills).toBe(1);
    const ship = g.ships[4]!;
    for (let i = 0; i < 3; i++) {
      g.bullets.push({ pos: v3(ship.pos.x, 3, ship.pos.z), vel: v3(0, -1, 0), life: 1, team: 0, kind: "rocket" });
      g.step(1 / 60);
    }
    expect(ship.alive).toBe(false);
    expect(g.shipsSunk).toBe(1);
  });
});
